import dotenv from "dotenv";
import dns from "dns";
dns.setServers(["1.1.1.1", "8.8.8.8"]);

import mongoose from "mongoose";
import crypto from "crypto";
import path from "path";
import fs from "fs";
import { PDFDocument, rgb } from "pdf-lib";

const envPath = fs.existsSync(path.resolve(process.cwd(), "backend", ".env"))
  ? path.resolve(process.cwd(), "backend", ".env")
  : path.resolve(process.cwd(), ".env");
dotenv.config({ path: envPath });

import User from "../models/User.js";
import Order from "../models/Order.js";
import PrintAgent from "../models/PrintAgent.js";
import ShopSettings, { getOrCreateShopSettings } from "../models/ShopSettings.js";
import { parseAndValidatePageRange } from "../utils/pageRangeValidator.js";
import { calculatePrintQuote, calculateMultiDocQuote } from "../utils/pricingEngine.js";
import {
  createOrder,
  verifyPayment,
  calculateQuote,
  getOrderById,
} from "../controllers/orderController.js";
import {
  getAgentJobs,
  getAgentJobDocument,
  updateAgentJobStatus,
} from "../controllers/agentController.js";

const runPhase5Tests = async () => {
  console.log("=========================================================");
  console.log("  🚀 PrintSaaS Phase 5: Multi-PDF & Config Acceptance     ");
  console.log("=========================================================\n");

  let passed = 0;
  let failed = 0;

  const test = async (name, fn) => {
    try {
      await fn();
      console.log(`  ✅ [PASS] ${name}`);
      passed++;
    } catch (err) {
      console.error(`  ❌ [FAIL] ${name}`);
      console.error(`     Error: ${err.message}\n`);
      failed++;
    }
  };

  const createMockRes = () => {
    const res = {
      statusCode: 200,
      jsonData: null,
      headers: {},
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(data) {
        this.jsonData = data;
        return this;
      },
      setHeader(name, val) {
        this.headers[name] = val;
      },
      sendFile(filePath, options) {
        this.statusCode = 200;
        this.sentFile = filePath;
        return this;
      },
    };
    return res;
  };

  // Helper: create a valid in-memory PDF buffer with specified number of pages
  const createTestPdfBuffer = async (pageCount = 3, label = "Page") => {
    const pdfDoc = await PDFDocument.create();
    for (let i = 1; i <= pageCount; i++) {
      const page = pdfDoc.addPage([400, 600]);
      page.drawText(`${label} ${i}`, { x: 50, y: 550, size: 24, color: rgb(0, 0, 0) });
    }
    return Buffer.from(await pdfDoc.save());
  };

  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log(" Connected to MongoDB for Phase 5 acceptance tests.\n");

    const timestamp = Date.now();
    const shopCode = `SHOP_P5_${timestamp}`;

    // Create test shop
    await User.create({
      ownerName: "Phase5 Owner",
      email: `p5_${timestamp}@test.com`,
      password: "hashedpassword123",
      shopName: "Phase5 Multi-Doc Prints",
      shopCode,
    });

    // Configure test ShopSettings
    const settings = await getOrCreateShopSettings(shopCode);
    settings.services.allowColor = true;
    settings.services.allowA3 = true;
    settings.services.allowDuplex = true;
    settings.services.serviceFeePaise = 150; // ₹1.50 handling fee
    settings.services.minimumOrderPaise = 200;
    settings.pricing.a4_bw_single = 200; // ₹2.00 / page
    settings.pricing.a4_bw_double = 300; // ₹3.00 / sheet
    settings.pricing.a3_color_single = 2000; // ₹20.00 / page
    settings.pricing.a3_color_double = 3500; // ₹35.00 / sheet
    await settings.save();

    // Create test Print Agent with 2 registered printers (1 B/W A4, 1 Color A3/A4)
    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
    const agentId = `AGT-P5-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;

    const agent = await PrintAgent.create({
      agentId,
      shopCode,
      name: "Phase5 Office Agent",
      tokenHash,
      active: true,
      printers: [
        {
          deviceId: "PTR_BW_01",
          name: "HP LaserJet Monochromic",
          isDefault: true,
          status: "READY",
          supportsColor: false,
          supportsDuplex: true,
          supportedPapers: ["A4"],
          enabled: true,
        },
        {
          deviceId: "PTR_COLOR_02",
          name: "Canon ImagePRO Color",
          isDefault: false,
          status: "READY",
          supportsColor: true,
          supportsDuplex: true,
          supportedPapers: ["A4", "A3"],
          enabled: true,
        },
      ],
    });

    // =========================================================================
    // TEST 1: Page Range Parsing & Strict Validation
    // =========================================================================
    await test("1. Page Range parsing, comma lists, ranges, deduplication, and bounds checking", async () => {
      // 1.1 "ALL" parses to entire document
      const allRes = parseAndValidatePageRange("ALL", 8);
      if (!allRes.valid || allRes.pagesCount !== 8 || allRes.pagesList.length !== 8) {
        throw new Error(`Expected 8 pages for 'ALL', got ${allRes.pagesCount}`);
      }

      // 1.2 "1-4" on 10 pages -> 4 pages
      const rangeRes = parseAndValidatePageRange("1-4", 10);
      if (!rangeRes.valid || rangeRes.pagesCount !== 4) {
        throw new Error(`Expected 4 pages for '1-4', got ${rangeRes.pagesCount}`);
      }

      // 1.3 Comma list & ranges with deduplication: "1, 3, 5-7, 6" -> pages 1,3,5,6,7 (count 5)
      const mixedRes = parseAndValidatePageRange("1, 3, 5-7, 6", 10);
      if (!mixedRes.valid || mixedRes.pagesCount !== 5) {
        throw new Error(`Expected 5 unique pages for '1, 3, 5-7, 6', got ${mixedRes.pagesCount}`);
      }

      // 1.4 Exceeding upper bound returns valid: false
      const oobRes = parseAndValidatePageRange("1-15", 10);
      if (oobRes.valid || !oobRes.error.includes("exceeds total document pages")) {
        throw new Error(`Expected error for range 1-15 on 10-page doc, got: ${JSON.stringify(oobRes)}`);
      }

      // 1.5 Inverted range "5-2" returns valid: false
      const invRes = parseAndValidatePageRange("5-2", 10);
      if (invRes.valid || !invRes.error.includes("cannot be greater than end")) {
        throw new Error(`Expected invalid range error for inverted range 5-2, got: ${JSON.stringify(invRes)}`);
      }
    });

    // =========================================================================
    // TEST 2: Multi-Document Pricing Engine with Integer Paise Precision
    // =========================================================================
    await test("2. calculateMultiDocQuote computes itemized and combined integer paise totals", async () => {
      const documents = [
        {
          docId: "DOC-1",
          pageCount: 10,
          pageRange: "1-4", // 4 pages selected
          copies: 2,
          colorMode: "B/W",
          sides: "SINGLE", // single-sided: 4 pages * 2 copies = 8 impressions @ 200 paise = 1600 paise
          paperSize: "A4",
        },
        {
          docId: "DOC-2",
          pageCount: 5,
          pageRange: "ALL", // 5 pages selected
          copies: 1,
          colorMode: "COLOR",
          sides: "DOUBLE", // double-sided: ceil(5/2) = 3 sheets * 1 copy = 3 sheets @ 3500 paise = 10500 paise
          paperSize: "A3",
        },
      ];

      const quote = calculateMultiDocQuote(settings, documents);

      if (quote.documents.length !== 2) {
        throw new Error(`Expected 2 document quotes, got ${quote.documents.length}`);
      }

      const doc1 = quote.documents[0];
      if (doc1.subtotalPaise !== 1600) {
        throw new Error(`Doc 1 subtotal expected 1600 paise, got ${doc1.subtotalPaise}`);
      }

      const doc2 = quote.documents[1];
      if (doc2.subtotalPaise !== 10500) {
        throw new Error(`Doc 2 subtotal expected 10500 paise, got ${doc2.subtotalPaise}`);
      }

      // Total = Doc1 (1600) + Doc2 (10500) + serviceFee (150) = 12250 paise (₹122.50)
      if (quote.serviceFeePaise !== 150) {
        throw new Error(`Expected serviceFee 150 paise, got ${quote.serviceFeePaise}`);
      }
      if (quote.totalAmountPaise !== 12250) {
        throw new Error(`Expected total 12250 paise, got ${quote.totalAmountPaise}`);
      }
      if (quote.totalAmount !== 122.5) {
        throw new Error(`Expected totalAmount 122.5, got ${quote.totalAmount}`);
      }
    });

    // =========================================================================
    // TEST 3: Multi-PDF Order Creation & Single Combined Payment Generation
    // =========================================================================
    let multiDocOrderId = null;
    await test("3. createOrder creates multi-document order with individual configs and single combined payment", async () => {
      const pdfBuffer1 = await createTestPdfBuffer(6, "Proposal Doc 1");
      const pdfBuffer2 = await createTestPdfBuffer(4, "Poster Doc 2");

      const req = {
        params: { shopCode },
        files: {
          documents: [
            {
              originalname: "proposal_report.pdf",
              buffer: pdfBuffer1,
              size: pdfBuffer1.length,
            },
            {
              originalname: "event_poster.pdf",
              buffer: pdfBuffer2,
              size: pdfBuffer2.length,
            },
          ],
        },
        body: {
          documentConfigs: JSON.stringify([
            {
              copies: 2,
              colorMode: "B/W",
              sides: "SINGLE",
              paperSize: "A4",
              pageRange: "1-3", // 3 pages selected * 2 copies = 6 impressions @ 200 = 1200 paise
            },
            {
              copies: 1,
              colorMode: "COLOR",
              sides: "DOUBLE",
              paperSize: "A3",
              pageRange: "ALL", // 4 pages selected -> ceil(4/2) = 2 sheets * 1 copy = 2 sheets @ 3500 = 7000 paise
            },
          ]),
        },
      };

      const res = createMockRes();
      await createOrder(req, res);

      if (res.statusCode !== 201) {
        throw new Error(`Order creation failed with status ${res.statusCode}: ${JSON.stringify(res.jsonData)}`);
      }

      const orderData = res.jsonData.order;
      multiDocOrderId = orderData.orderId;

      if (!orderData.documents || orderData.documents.length !== 2) {
        throw new Error(`Expected 2 documents in order, found: ${orderData.documents?.length}`);
      }

      // Check Document 1
      const d1 = orderData.documents[0];
      if (d1.filename !== "proposal_report.pdf" || d1.pageCount !== 6 || d1.pageRange !== "1-3") {
        throw new Error(`Doc 1 properties mismatch: ${JSON.stringify(d1)}`);
      }
      if (d1.status !== "PAYMENT_PENDING") {
        throw new Error(`Expected Doc 1 status PAYMENT_PENDING, got ${d1.status}`);
      }

      // Check Document 2
      const d2 = orderData.documents[1];
      if (d2.filename !== "event_poster.pdf" || d2.pageCount !== 4 || d2.colorMode !== "COLOR") {
        throw new Error(`Doc 2 properties mismatch: ${JSON.stringify(d2)}`);
      }
      if (d2.status !== "PAYMENT_PENDING") {
        throw new Error(`Expected Doc 2 status PAYMENT_PENDING, got ${d2.status}`);
      }

      // Check Combined Pricing: 1200 + 7000 + 150 = 8350 paise (₹83.50)
      if (res.jsonData.payment.amountPaise !== 8350) {
        throw new Error(`Expected combined payment 8350 paise, got ${res.jsonData.payment.amountPaise}`);
      }

      // Ensure files were written to uploads directory
      if (!fs.existsSync(d1.path) || !fs.existsSync(d2.path)) {
        throw new Error("Document files not found on disk");
      }
    });

    // =========================================================================
    // TEST 4: Rejection of Invalid Page Range Exceeding PDF Page Count
    // =========================================================================
    await test("4. createOrder rejects page range exceeding verified PDF page count", async () => {
      const pdfBuffer = await createTestPdfBuffer(3, "Small Doc"); // 3 pages
      const req = {
        params: { shopCode },
        files: {
          documents: [
            {
              originalname: "small.pdf",
              buffer: pdfBuffer,
              size: pdfBuffer.length,
            },
          ],
        },
        body: {
          documentConfigs: JSON.stringify([
            {
              copies: 1,
              colorMode: "B/W",
              pageRange: "1-10", // exceeds 3 pages!
            },
          ]),
        },
      };

      const res = createMockRes();
      await createOrder(req, res);

      if (res.statusCode !== 400) {
        throw new Error(`Expected status 400 for out of bounds page range, got ${res.statusCode}`);
      }
      if (!res.jsonData.message.includes("exceeds total document pages (3)")) {
        throw new Error(`Unexpected error message: ${res.jsonData.message}`);
      }
    });

    // =========================================================================
    // TEST 5: Single-PDF Backward Compatibility
    // =========================================================================
    await test("5. Preserves backward compatibility for legacy single-document upload", async () => {
      const singleBuffer = await createTestPdfBuffer(2, "Legacy Doc");
      const req = {
        params: { shopCode },
        file: {
          originalname: "single_legacy.pdf",
          buffer: singleBuffer,
          size: singleBuffer.length,
        },
        body: {
          copies: "3",
          colorMode: "B/W",
          sides: "SINGLE",
          paperSize: "A4",
        },
      };

      const res = createMockRes();
      await createOrder(req, res);

      if (res.statusCode !== 201) {
        throw new Error(`Single doc creation failed with status ${res.statusCode}: ${JSON.stringify(res.jsonData)}`);
      }

      const ord = res.jsonData.order;
      // Verifies root fields exist
      if (ord.copies !== 3 || ord.colorMode !== "B/W" || ord.document?.filename !== "single_legacy.pdf") {
        throw new Error(`Root legacy fields not preserved: ${JSON.stringify(ord)}`);
      }
      // Verifies documents array also populated
      if (!ord.documents || ord.documents.length !== 1 || ord.documents[0].filename !== "single_legacy.pdf") {
        throw new Error("Documents sub-array not populated for legacy upload");
      }
    });

    // =========================================================================
    // TEST 6: Payment Verification Transitions All Documents to PENDING
    // =========================================================================
    await test("6. verifyPayment transitions order and all subdocuments from PAYMENT_PENDING to PENDING", async () => {
      // Before verification, agent cannot claim unpaid jobs
      const agentReq = {
        agent: {
          _id: agent._id,
          shopCode,
          printers: agent.printers,
        },
      };
      const agentRes1 = createMockRes();
      await getAgentJobs(agentReq, agentRes1);
      const jobsBeforePayment = agentRes1.jsonData.jobs || [];
      const hasUnpaid = jobsBeforePayment.some((j) => j.orderId === multiDocOrderId);
      if (hasUnpaid) {
        throw new Error("Agent was able to view/claim unpaid order jobs!");
      }

      // Verify payment
      const verifyReq = {
        params: { orderId: multiDocOrderId },
        body: {
          isMock: true,
          razorpay_order_id: `mock_rzp_${timestamp}`,
        },
      };
      const verifyRes = createMockRes();
      await verifyPayment(verifyReq, verifyRes);

      if (verifyRes.statusCode !== 200) {
        throw new Error(`verifyPayment failed: ${JSON.stringify(verifyRes.jsonData)}`);
      }

      const updatedOrder = await Order.findOne({ orderId: multiDocOrderId });
      if (updatedOrder.paymentStatus !== "PAID") {
        throw new Error(`Expected paymentStatus PAID, got ${updatedOrder.paymentStatus}`);
      }
      if (updatedOrder.status !== "PENDING") {
        throw new Error(`Expected order status PENDING, got ${updatedOrder.status}`);
      }
      for (const d of updatedOrder.documents) {
        if (d.status !== "PENDING") {
          throw new Error(`Expected doc ${d.docId} status PENDING, got ${d.status}`);
        }
      }
    });

    // =========================================================================
    // TEST 7: Document-Level Hardware-Aware Job Leasing
    // =========================================================================
    let leasedDoc1 = null;
    let leasedDoc2 = null;
    await test("7. Atomic job leasing routes documents to hardware-compatible printers", async () => {
      // Poll jobs for our agent (which has a B/W printer PTR_BW_01 and Color printer PTR_COLOR_02)
      const agentReq = {
        agent: {
          _id: agent._id,
          shopCode,
          printers: agent.printers,
        },
      };
      // Poll #1: Claims first available document
      const agentRes1 = createMockRes();
      await getAgentJobs(agentReq, agentRes1);
      const jobs1 = agentRes1.jsonData?.jobs || [];

      // Poll #2: Claims second available document
      const agentRes2 = createMockRes();
      await getAgentJobs(agentReq, agentRes2);
      const jobs2 = agentRes2.jsonData?.jobs || [];

      const orderJobs = [...jobs1, ...jobs2].filter((j) => j.orderId === multiDocOrderId);

      if (orderJobs.length !== 2) {
        throw new Error(`Expected 2 leased jobs across polls for multi-doc order, got ${orderJobs.length}`);
      }

      leasedDoc1 = orderJobs.find((j) => j.docId === "DOC-1");
      leasedDoc2 = orderJobs.find((j) => j.docId === "DOC-2");

      if (!leasedDoc1 || !leasedDoc2) {
        throw new Error("Could not find both DOC-1 and DOC-2 in leased jobs");
      }

      // Doc 1 (B/W) should be routed to HP LaserJet (PTR_BW_01 or PTR_COLOR_02)
      if (leasedDoc1.printerId !== "PTR_BW_01" && leasedDoc1.printerId !== "PTR_COLOR_02") {
        throw new Error(`Doc 1 routed to invalid printer: ${leasedDoc1.printerId}`);
      }
      if (leasedDoc1.pageRange !== "1-3") {
        throw new Error(`Doc 1 leased job missing pageRange '1-3': ${leasedDoc1.pageRange}`);
      }

      // Doc 2 (Color) MUST be routed to Canon ImagePRO (PTR_COLOR_02) because PTR_BW_01 has color: false
      if (leasedDoc2.printerId !== "PTR_COLOR_02") {
        throw new Error(`Doc 2 (Color) routed incorrectly to monochrome printer: ${leasedDoc2.printerId}`);
      }

      // Verify database reflects PRINTING status on both documents
      const dbOrder = await Order.findOne({ orderId: multiDocOrderId });
      if (dbOrder.status !== "PRINTING") {
        throw new Error(`Parent order status should be PRINTING, got ${dbOrder.status}`);
      }
      const dbDoc1 = dbOrder.documents.find((d) => d.docId === "DOC-1");
      const dbDoc2 = dbOrder.documents.find((d) => d.docId === "DOC-2");
      if (dbDoc1.status !== "PRINTING" || dbDoc2.status !== "PRINTING") {
        throw new Error(`Subdocuments not transitioned to PRINTING: ${dbDoc1.status}, ${dbDoc2.status}`);
      }

      // Concurrency check: Third polling attempt cannot re-claim already leased jobs
      const agentRes3 = createMockRes();
      await getAgentJobs(agentReq, agentRes3);
      const thirdPollJobs = (agentRes3.jsonData?.jobs || []).filter((j) => j.orderId === multiDocOrderId);
      if (thirdPollJobs.length > 0) {
        throw new Error("Concurrency failure: already leased jobs were claimed a second time!");
      }
    });

    // =========================================================================
    // TEST 8: Document Streaming by docId
    // =========================================================================
    await test("8. Agent document streaming supports specific document retrieval", async () => {
      const streamReq = {
        params: {
          orderId: multiDocOrderId,
          docId: "DOC-1",
        },
        agent: {
          _id: agent._id,
          agentId: agent.agentId,
          shopCode,
        },
      };
      const streamRes = createMockRes();
      await getAgentJobDocument(streamReq, streamRes);

      if (streamRes.statusCode !== 200 || !streamRes.sentFile) {
        throw new Error(`Failed to stream document DOC-1: ${JSON.stringify(streamRes.jsonData)}`);
      }
      if (!fs.existsSync(streamRes.sentFile)) {
        throw new Error(`Sent file does not exist on disk: ${streamRes.sentFile}`);
      }
    });

    // =========================================================================
    // TEST 9: Selective Per-Document Cleanup & Status Aggregation
    // =========================================================================
    await test("9. Selective file cleanup deletes only completed document and aggregates order status correctly", async () => {
      const dbOrderBefore = await Order.findOne({ orderId: multiDocOrderId });
      const doc1Path = dbOrderBefore.documents.find((d) => d.docId === "DOC-1").path;
      const doc2Path = dbOrderBefore.documents.find((d) => d.docId === "DOC-2").path;

      if (!fs.existsSync(doc1Path) || !fs.existsSync(doc2Path)) {
        throw new Error("Both files should exist before completion");
      }

      // 9.1 Mark DOC-1 as COMPLETED
      const updateReq1 = {
        params: {
          orderId: multiDocOrderId,
          docId: "DOC-1",
        },
        body: {
          status: "COMPLETED",
          pagesPrinted: 3,
        },
        agent: {
          _id: agent._id,
          agentId: agent.agentId,
          shopCode,
        },
      };
      const updateRes1 = createMockRes();
      await updateAgentJobStatus(updateReq1, updateRes1);

      if (updateRes1.statusCode !== 200) {
        throw new Error(`updateAgentJobStatus DOC-1 failed: ${JSON.stringify(updateRes1.jsonData)}`);
      }

      // Verify DOC-1 file is cleaned up, but DOC-2 file STILL EXISTS!
      if (fs.existsSync(doc1Path)) {
        throw new Error("DOC-1 file was NOT cleaned up upon completion!");
      }
      if (!fs.existsSync(doc2Path)) {
        throw new Error("DOC-2 file was prematurely deleted before its print completed!");
      }

      // Verify Order Status has NOT prematurely become COMPLETED
      const midOrder = await Order.findOne({ orderId: multiDocOrderId });
      if (midOrder.status === "COMPLETED") {
        throw new Error("Order was prematurely marked COMPLETED while DOC-2 was still in progress!");
      }
      if (midOrder.status !== "PRINTING") {
        throw new Error(`Order should remain PRINTING, got ${midOrder.status}`);
      }

      // 9.2 Complete DOC-2
      const updateReq2 = {
        params: {
          orderId: multiDocOrderId,
          docId: "DOC-2",
        },
        body: {
          status: "COMPLETED",
          pagesPrinted: 4,
        },
        agent: {
          _id: agent._id,
          agentId: agent.agentId,
          shopCode,
        },
      };
      const updateRes2 = createMockRes();
      await updateAgentJobStatus(updateReq2, updateRes2);

      if (updateRes2.statusCode !== 200) {
        throw new Error(`updateAgentJobStatus DOC-2 failed: ${JSON.stringify(updateRes2.jsonData)}`);
      }

      // Verify DOC-2 file is now also cleaned up
      if (fs.existsSync(doc2Path)) {
        throw new Error("DOC-2 file was NOT cleaned up upon completion!");
      }

      // Verify Order Status is now fully COMPLETED
      const finalOrder = await Order.findOne({ orderId: multiDocOrderId });
      if (finalOrder.status !== "COMPLETED") {
        throw new Error(`Expected order status COMPLETED, got ${finalOrder.status}`);
      }
    });

    // =========================================================================
    // TEST 10: Failed Document Job Isolation
    // =========================================================================
    await test("10. Document-level print failure is isolated and accurately updates order to PRINT_FAILED", async () => {
      // Create a 2-doc order to test failure aggregation
      const buf1 = await createTestPdfBuffer(2, "Pass Doc");
      const buf2 = await createTestPdfBuffer(2, "Fail Doc");

      const req = {
        params: { shopCode },
        files: {
          documents: [
            { originalname: "pass.pdf", buffer: buf1, size: buf1.length },
            { originalname: "fail.pdf", buffer: buf2, size: buf2.length },
          ],
        },
        body: {
          documentConfigs: JSON.stringify([
            { copies: 1, colorMode: "B/W" },
            { copies: 1, colorMode: "B/W" },
          ]),
        },
      };
      const res = createMockRes();
      await createOrder(req, res);
      const failOrderId = res.jsonData.order.orderId;

      // Verify payment
      await verifyPayment(
        {
          params: { orderId: failOrderId },
          body: { isMock: true, razorpay_order_id: `rzp_fail_${timestamp}` },
        },
        createMockRes()
      );

      // Lease jobs (Doc 1 and Doc 2)
      await getAgentJobs(
        { agent: { _id: agent._id, shopCode, printers: agent.printers } },
        createMockRes()
      );
      await getAgentJobs(
        { agent: { _id: agent._id, shopCode, printers: agent.printers } },
        createMockRes()
      );

      // Complete Doc 1
      await updateAgentJobStatus(
        {
          params: { orderId: failOrderId, docId: "DOC-1" },
          body: { status: "COMPLETED" },
          agent: { _id: agent._id, agentId: agent.agentId, shopCode },
        },
        createMockRes()
      );

      // Set doc 2 to retryCount: 2 so this failure reaches maxRetries (3) and becomes terminal PRINT_FAILED
      await Order.updateOne(
        { orderId: failOrderId, "documents.docId": "DOC-2" },
        { $set: { "documents.$.retryCount": 2 } }
      );

      // Fail Doc 2
      await updateAgentJobStatus(
        {
          params: { orderId: failOrderId, docId: "DOC-2" },
          body: { status: "PRINT_FAILED", errorMessage: "Paper jam in tray 2" },
          agent: { _id: agent._id, agentId: agent.agentId, shopCode },
        },
        createMockRes()
      );

      // Check Order status: should be PRINT_FAILED (not COMPLETED!)
      const failedOrder = await Order.findOne({ orderId: failOrderId });
      if (failedOrder.status !== "PRINT_FAILED") {
        throw new Error(`Expected order status PRINT_FAILED, got ${failedOrder.status}`);
      }
    });

    console.log("\n=========================================================");
    console.log(`  Phase 5 Acceptance Results: ${passed} Passed, ${failed} Failed`);
    console.log("=========================================================\n");

    // Clean up test data
    await User.deleteMany({ shopCode });
    await ShopSettings.deleteMany({ shopCode });
    await PrintAgent.deleteMany({ shopCode });
    await Order.deleteMany({ shopCode });

    await mongoose.disconnect();
    process.exit(failed > 0 ? 1 : 0);
  } catch (err) {
    console.error("Fatal Test Suite Error:", err);
    process.exit(1);
  }
};

runPhase5Tests();