import Order from "../models/Order.js";
import User from "../models/User.js";
import ShopSettings, { getOrCreateShopSettings } from "../models/ShopSettings.js";
import { calculatePrintQuote, calculateMultiDocQuote } from "../utils/pricingEngine.js";
import { parseAndValidatePageRange } from "../utils/pageRangeValidator.js";
import { decryptSecret } from "../utils/encryption.js";
import { canCreateOrderForShop } from "../middleware/subscriptionMiddleware.js";
import Subscription from "../models/Subscription.js";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { uploadToImageKit, isImageKitConfigured } from "../config/imagekit.js";
import { PDFDocument } from "pdf-lib";
import {
  getRazorpayInstance,
  getShopRazorpayInstance,
  isRazorpayConfigured,
  getRazorpayKeyId,
} from "../config/razorpay.js";

/**
 * Public: Calculate Verified Backend Quotation without Creating an Order
 */
export const calculateQuote = async (req, res) => {
  try {
    const { shopCode } = req.params;
    const cleanCode = (shopCode || "").trim().toUpperCase();
    const shop = await User.findOne({
      $or: [{ shopCode: cleanCode }, { shopCode }]
    });

    if (!shop) {
      return res.status(404).json({ message: "Shop not found" });
    }

    const settings = await getOrCreateShopSettings(shop.shopCode);

    // Multi-document quotation
    if (req.body.documents && Array.isArray(req.body.documents) && req.body.documents.length > 0) {
      const multiQuote = calculateMultiDocQuote(settings, req.body.documents);
      return res.status(200).json({
        shopCode: shop.shopCode,
        quotation: multiQuote,
        isMultiDoc: true
      });
    }

    const { pageCount, copies, colorMode, sides, paperSize, pageRange } = req.body;
    const quotation = calculatePrintQuote(settings, {
      pageCount: parseInt(pageCount, 10) || 1,
      copies: parseInt(copies, 10) || 1,
      colorMode: colorMode || "B/W",
      sides: sides || "SINGLE",
      paperSize: paperSize || "A4",
      pageRange: pageRange || "ALL",
    });

    return res.status(200).json({
      shopCode: shop.shopCode,
      quotation,
      isMultiDoc: false
    });
  } catch (error) {
    return res.status(400).json({
      message: error.message || "Failed to calculate quote"
    });
  }
};

/**
 * Public: Create Order with Dynamic Pricing and Direct-to-Shop Gateway Support
 */
export const createOrder = async (req, res) => {
  try {
    const shopCode = req.params?.shopCode || req.body?.shopCode;

    let cleanParam = shopCode || "";
    try {
      cleanParam = decodeURIComponent(cleanParam);
    } catch (e) {
      // keep raw if decode fails
    }
    cleanParam = cleanParam.trim();

    const escapedParam = cleanParam.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const flexPattern = escapedParam.replace(/[-_\s]+/g, "[\\s_\\-]*");

    let shopNameRegex = null;
    try {
      shopNameRegex = new RegExp(`^${flexPattern}$`, "i");
    } catch (e) {
      shopNameRegex = null;
    }

    const queryConditions = [
      { shopCode: cleanParam.toUpperCase() },
      { shopCode: cleanParam },
    ];
    if (shopNameRegex) {
      queryConditions.push({ shopName: shopNameRegex });
    }

    // Check shop existence
    const shop = await User.findOne({ $or: queryConditions });

    if (!shop) {
      return res.status(404).json({
        message: "Shop not found",
      });
    }

    if (shop.status === "SUSPENDED") {
      return res.status(403).json({
        message: "This print shop is currently suspended and cannot accept new orders.",
      });
    }

    const settings = await getOrCreateShopSettings(shop.shopCode);

    // 1. Gather all incoming files / document representations
    let incomingFiles = [];
    if (req.files && Array.isArray(req.files.documents) && req.files.documents.length > 0) {
      incomingFiles = req.files.documents;
    } else if (req.files && Array.isArray(req.files.document) && req.files.document.length > 0) {
      incomingFiles = req.files.document;
    } else if (req.file) {
      incomingFiles = [req.file];
    }

    let jsonDocuments = [];
    if (req.body?.documents && Array.isArray(req.body.documents) && req.body.documents.length > 0) {
      jsonDocuments = req.body.documents;
    } else if (req.body?.document) {
      jsonDocuments = [req.body.document];
    }

    if (incomingFiles.length === 0 && jsonDocuments.length === 0) {
      return res.status(400).json({
        message: "PDF file(s) are required",
      });
    }

    // Parse documentConfigs passed from frontend (JSON array or string)
    let parsedConfigs = [];
    if (req.body.documentConfigs) {
      try {
        parsedConfigs = typeof req.body.documentConfigs === "string"
          ? JSON.parse(req.body.documentConfigs)
          : req.body.documentConfigs;
      } catch (err) {
        parsedConfigs = [];
      }
    }

    const totalDocsCount = incomingFiles.length > 0 ? incomingFiles.length : jsonDocuments.length;

    // Enforce shop subscription order & document quotas (never blocks already-paid orders)
    const quota = await canCreateOrderForShop(shop.shopCode, totalDocsCount);
    if (!quota.allowed) {
      return res.status(403).json({
        message: quota.reason,
        code: quota.code,
        limit: quota.limit,
        currentPlan: quota.currentPlan
      });
    }

    const rawDocSpecs = [];

    for (let i = 0; i < totalDocsCount; i++) {
      const cfg = (Array.isArray(parsedConfigs) && parsedConfigs[i]) ? parsedConfigs[i] : {};
      const fileObj = incomingFiles[i] || null;
      const jsonDoc = jsonDocuments[i] || {};

      let pageCount = 1;
      let filename = fileObj?.originalname || jsonDoc.fileName || jsonDoc.filename || `Document-${i + 1}.pdf`;
      let size = fileObj?.size || jsonDoc.size || 1024;
      let buffer = fileObj?.buffer || null;

      if (buffer) {
        try {
          const pdfDoc = await PDFDocument.load(buffer, { ignoreEncryption: true });
          pageCount = pdfDoc.getPageCount() || 1;
        } catch (pdfErr) {
          console.warn(`Could not count pages for ${filename}, defaulting to 1:`, pdfErr.message);
          pageCount = 1;
        }
      } else {
        pageCount = Math.max(1, parseInt(jsonDoc.pageCount || jsonDoc.pages || cfg.pageCount, 10) || 1);
      }

      const copies = Math.max(1, parseInt(cfg.copies || jsonDoc.copies || req.body.copies || req.body.printOptions?.copies, 10) || 1);
      const colorMode = (cfg.colorMode || jsonDoc.colorMode || req.body.colorMode || req.body.printOptions?.colorMode || "B/W").toUpperCase();
      const sides = (cfg.sides || cfg.side || jsonDoc.sides || req.body.sides || req.body.printOptions?.sides || "SINGLE").toUpperCase();
      const paperSize = (cfg.paperSize || jsonDoc.paperSize || req.body.paperSize || req.body.printOptions?.paperSize || "A4").toUpperCase();
      const pageRange = cfg.pageRange || jsonDoc.pageRange || req.body.pageRange || "ALL";

      rawDocSpecs.push({
        index: i,
        docId: `DOC-${i + 1}`,
        filename,
        size,
        buffer,
        jsonDoc,
        pageCount,
        copies,
        colorMode,
        sides,
        paperSize,
        pageRange
      });
    }

    // 2. Validate multi-document quotation & page ranges
    let multiQuote;
    try {
      multiQuote = calculateMultiDocQuote(settings, rawDocSpecs);
    } catch (quoteErr) {
      return res.status(400).json({ message: quoteErr.message });
    }

    // Generate human-friendly order ID or use specified one
    const orderId = (req.body?.orderId && req.body.orderId.trim())
      ? req.body.orderId.trim()
      : "ORD-" + crypto.randomBytes(3).toString("hex").toUpperCase();

    // 3. Storage Upload per Document
    const uploadsDir = path.join(process.cwd(), "uploads");
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }

    const orderDocuments = [];
    for (let i = 0; i < rawDocSpecs.length; i++) {
      const spec = rawDocSpecs[i];
      const docQuote = multiQuote.documents[i];
      let localPath = null;
      let cloudUrl = null;
      let cloudFileId = null;

      if (spec.buffer) {
        if (isImageKitConfigured()) {
          try {
            const ikResult = await uploadToImageKit(spec.buffer, spec.filename);
            cloudUrl = ikResult.url;
            cloudFileId = ikResult.fileId;
          } catch (uploadErr) {
            console.warn(`ImageKit upload failed for ${spec.filename}:`, uploadErr.message);
          }
        }

        if (!cloudUrl) {
          const uniqueFilename = `${orderId}-${spec.docId}-${spec.filename.replace(/[^a-zA-Z0-9.-]/g, "_")}`;
          const fullDiskPath = path.join(uploadsDir, uniqueFilename);
          fs.writeFileSync(fullDiskPath, spec.buffer);
          localPath = path.join("uploads", uniqueFilename);
        }
      } else if (spec.jsonDoc) {
        cloudUrl = spec.jsonDoc.fileUrl || spec.jsonDoc.url || null;
        cloudFileId = spec.jsonDoc.fileId || null;
        localPath = spec.jsonDoc.path || null;
      }

      orderDocuments.push({
        docId: spec.docId,
        filename: spec.filename,
        path: localPath,
        url: cloudUrl,
        fileId: cloudFileId,
        publicId: cloudFileId,
        size: spec.size,
        pageCount: docQuote.pageCount,
        pageRange: docQuote.pageRange,
        selectedPagesCount: docQuote.selectedPagesCount,
        selectedPagesList: docQuote.selectedPagesList,
        printOptions: {
          copies: docQuote.copies,
          colorMode: docQuote.colorMode,
          sides: docQuote.sides,
          paperSize: docQuote.paperSize,
        },
        pricing: {
          pages: docQuote.selectedPagesCount,
          copies: docQuote.copies,
          sheets: docQuote.sheetsCount,
          ratePerPagePaise: docQuote.ratePerPagePaise,
          ratePerPage: Number(docQuote.ratePerPage),
          docCostPaise: docQuote.docCostPaise,
          docCost: Number(docQuote.docCost),
        },
        status: "PAYMENT_PENDING"
      });
    }

    // 4. Resolve Gateway & Create Razorpay Order
    let razorpayOrderId = null;
    let activeKeyId = null;
    let isMockPayment = false;
    const paymentConfig = settings.paymentConfig || {};
    let rzpInstance = null;

    if (paymentConfig.mode === "DIRECT_RAZORPAY" && paymentConfig.razorpayKeyId && paymentConfig.razorpayKeySecretEncrypted) {
      const decryptedSecret = decryptSecret(paymentConfig.razorpayKeySecretEncrypted);
      if (decryptedSecret) {
        rzpInstance = getShopRazorpayInstance({
          keyId: paymentConfig.razorpayKeyId,
          keySecret: decryptedSecret,
        });
        activeKeyId = paymentConfig.razorpayKeyId;
      }
    }

    if (!rzpInstance && isRazorpayConfigured() && paymentConfig.mode !== "MOCK") {
      rzpInstance = getRazorpayInstance();
      activeKeyId = getRazorpayKeyId();
    }

    if (rzpInstance && activeKeyId) {
      try {
        const rzpOrder = await rzpInstance.orders.create({
          amount: multiQuote.totalAmountPaise,
          currency: "INR",
          receipt: orderId,
          notes: {
            orderId,
            shopCode: shop.shopCode,
          },
        });
        razorpayOrderId = rzpOrder.id;
      } catch (rzpErr) {
        console.warn("Razorpay order creation fallback:", rzpErr.message);
        razorpayOrderId = `order_mock_${Date.now()}`;
        isMockPayment = true;
      }
    } else {
      razorpayOrderId = `order_mock_${Date.now()}`;
      isMockPayment = true;
    }

    // 5. Create Order in MongoDB with Document Sub-Collection & Mirror Fields
    const firstDoc = orderDocuments[0];
    const order = await Order.create({
      orderId,
      shopCode: shop.shopCode,
      documents: orderDocuments,
      // Backward compatibility root mirrors
      document: {
        filename: firstDoc.filename,
        path: firstDoc.path,
        url: firstDoc.url,
        fileId: firstDoc.fileId,
        publicId: firstDoc.publicId,
        size: firstDoc.size,
      },
      copies: firstDoc.printOptions.copies,
      colorMode: firstDoc.printOptions.colorMode,
      sides: firstDoc.printOptions.sides,
      paperSize: firstDoc.printOptions.paperSize,
      status: "PAYMENT_PENDING",
      paymentStatus: "UNPAID",
      pricing: {
        pages: multiQuote.totalSelectedPages,
        copies: orderDocuments.reduce((sum, d) => sum + d.printOptions.copies, 0),
        sheets: multiQuote.totalSheets,
        ratePerPagePaise: firstDoc.pricing.ratePerPagePaise,
        ratePerPage: Number(firstDoc.pricing.ratePerPage),
        printCostPaise: multiQuote.totalPrintCostPaise,
        serviceFeePaise: multiQuote.serviceFeePaise,
        totalAmountPaise: multiQuote.totalAmountPaise,
        totalAmount: multiQuote.totalAmount,
        currency: "INR",
        snapshot: multiQuote.snapshot,
      },
      paymentDetails: {
        razorpayOrderId,
        paidAt: null,
      },
    });

    // Increment shop's monthly order usage counter (best-effort)
    try {
      const periodKey = new Date().toISOString().slice(0, 7);
      await Subscription.updateOne(
        { shopCode: shop.shopCode, "usage.periodKey": periodKey },
        { $inc: { "usage.ordersThisMonth": 1 } }
      );
    } catch (uErr) {
      // non-fatal
    }

    res.status(201).json({
      message: "Order created. Please complete payment to proceed with printing.",
      order: {
        orderId: order.orderId,
        shopCode: order.shopCode,
        filename: order.document?.filename || firstDoc.filename,
        document: order.document,
        documents: order.documents,
        copies: order.copies,
        colorMode: order.colorMode,
        sides: order.sides,
        paperSize: order.paperSize,
        status: order.status,
        paymentStatus: order.paymentStatus,
        pricing: order.pricing,
        createdAt: order.createdAt,
      },
      payment: {
        razorpayOrderId,
        amount: multiQuote.totalAmount,
        amountPaise: multiQuote.totalAmountPaise,
        currency: "INR",
        keyId: activeKeyId || getRazorpayKeyId(),
        isMock: isMockPayment || razorpayOrderId.startsWith("order_mock_"),
      },
    });
  } catch (error) {
    console.error("Error creating order:", error);
    res.status(500).json({
      message: "Failed to create order",
    });
  }
};

/**
 * Verify Customer Payment with Merchant-Specific or Platform HMAC Validation
 */
export const verifyPayment = async (req, res) => {
  try {
    const orderId = req.params?.orderId || req.body?.orderId;
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      isMock,
    } = req.body;

    const order = await Order.findOne({ orderId });

    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    if (order.paymentStatus === "PAID") {
      return res.status(200).json({
        message: "Order already paid",
        order: {
          orderId: order.orderId,
          status: order.status,
          paymentStatus: order.paymentStatus,
          pricing: order.pricing,
        },
      });
    }

    // Resolve Secret for HMAC Signature Verification
    const settings = await getOrCreateShopSettings(order.shopCode);
    let secretToUse = null;

    if (settings.paymentConfig?.mode === "DIRECT_RAZORPAY" && settings.paymentConfig?.razorpayKeySecretEncrypted) {
      secretToUse = decryptSecret(settings.paymentConfig.razorpayKeySecretEncrypted);
    }

    if (!secretToUse && process.env.RAZORPAY_KEY_SECRET) {
      secretToUse = process.env.RAZORPAY_KEY_SECRET.trim();
    }

    // Verify cryptographic signature if not mock
    const isMockTx = Boolean(
      isMock ||
      settings.paymentConfig?.mode === "MOCK" ||
      razorpay_order_id?.startsWith("order_mock_") ||
      razorpay_order_id?.startsWith("mock_order_")
    );

    if (secretToUse && !isMockTx) {
      const body = `${razorpay_order_id}|${razorpay_payment_id}`;
      const expectedSignature = crypto
        .createHmac("sha256", secretToUse)
        .update(body)
        .digest("hex");

      if (expectedSignature !== razorpay_signature) {
        order.paymentStatus = "FAILED";
        await order.save();
        return res.status(400).json({ message: "Payment verification signature mismatch" });
      }
    }

    // Mark as PAID and transition to PENDING
    order.paymentStatus = "PAID";
    order.status = "PENDING";
    if (Array.isArray(order.documents) && order.documents.length > 0) {
      order.documents.forEach((doc) => {
        if (doc.status === "PAYMENT_PENDING") {
          doc.status = "PENDING";
        }
      });
    }
    order.paymentDetails = {
      razorpayOrderId: razorpay_order_id || order.paymentDetails?.razorpayOrderId,
      razorpayPaymentId: razorpay_payment_id || `pay_mock_${Date.now()}`,
      paidAt: new Date(),
    };

    await order.save();

    console.log(`💰 Order ${order.orderId} PAID successfully (₹${order.pricing?.totalAmount || (order.pricing?.totalAmountPaise / 100)}). Queued for print.`);

    res.status(200).json({
      message: "Payment verified successfully. Order queued for printing.",
      order: {
        orderId: order.orderId,
        shopCode: order.shopCode,
        status: order.status,
        paymentStatus: order.paymentStatus,
        pricing: order.pricing,
        paymentDetails: order.paymentDetails,
        createdAt: order.createdAt,
      },
    });
  } catch (error) {
    console.error("Payment verification error:", error);
    res.status(500).json({
      message: "Failed to verify payment",
    });
  }
};

export const getShopOrders = async (req, res) => {
  try {
    const shopCode = req.user.shopCode;
    const orders = await Order.find(
      { shopCode },
      {
        orderId: 1,
        "document.filename": 1,
        "document.size": 1,
        copies: 1,
        colorMode: 1,
        sides: 1,
        paperSize: 1,
        status: 1,
        paymentStatus: 1,
        pricing: 1,
        paymentDetails: 1,
        completedAt: 1,
        documents: 1,
        createdAt: 1,
      }
    ).sort({ createdAt: -1 });

    res.status(200).json({
      count: orders.length,
      orders,
    });
  } catch (error) {
    console.error("Error fetching shop orders:", error);
    res.status(500).json({
      message: "Failed to fetch orders",
    });
  }
};

export const getOrderById = async (req, res) => {
  try {
    const { orderId } = req.params;

    const order = await Order.findOne(
      { orderId },
      {
        orderId: 1,
        shopCode: 1,
        "document.filename": 1,
        "document.size": 1,
        copies: 1,
        colorMode: 1,
        sides: 1,
        paperSize: 1,
        status: 1,
        paymentStatus: 1,
        pricing: 1,
        paymentDetails: 1,
        completedAt: 1,
        documents: 1,
        createdAt: 1,
      }
    );

    if (!order) {
      return res.status(404).json({
        message: "Order not found",
      });
    }

    res.status(200).json({
      order,
    });
  } catch (error) {
    console.error("Error fetching order by ID:", error);
    res.status(500).json({
      message: "Failed to fetch order",
    });
  }
};

export const cancelOrder = async (req, res) => {
  try {
    const { orderId } = req.params;
    const shopCode = req.user.shopCode;

    const order = await Order.findOne({ orderId, shopCode });

    if (!order) {
      return res.status(404).json({
        message: "Order not found",
      });
    }

    if (order.status === "COMPLETED") {
      return res.status(400).json({
        message: "Completed orders cannot be cancelled",
      });
    }

    order.status = "CANCELLED";
    await order.save();

    res.status(200).json({
      message: "Order cancelled successfully",
      order: {
        orderId: order.orderId,
        status: order.status,
      },
    });
  } catch (error) {
    console.error("Error cancelling order:", error);
    res.status(500).json({
      message: "Failed to cancel order",
    });
  }
};

export const updateOrderStatus = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { status } = req.body;

    const allowedStatuses = [
      "PAYMENT_PENDING",
      "PENDING",
      "PRINTING",
      "COMPLETED",
      "PRINT_FAILED",
      "CANCELLED",
    ];

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        message: "Invalid order status",
      });
    }

    const order = await Order.findOne({
      orderId,
      shopCode: req.user.shopCode,
    });

    if (!order) {
      return res.status(404).json({
        message: "Order not found",
      });
    }

    order.status = status;

    if (status === "COMPLETED") {
      order.completedAt = new Date();

      if (order.document?.path) {
        const absoluteDocPath = path.resolve(process.cwd(), order.document.path);
        if (fs.existsSync(absoluteDocPath)) {
          fs.unlinkSync(absoluteDocPath);
        }
        order.document.path = null;
      }
    }

    await order.save();

    res.status(200).json({
      message: "Order status updated",
      order: {
        orderId: order.orderId,
        status: order.status,
        paymentStatus: order.paymentStatus,
        completedAt: order.completedAt,
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      message: "Failed to update order status",
    });
  }
};

export const getOrderForPrint = async (req, res) => {
  try {
    const { orderId } = req.params;

    const order = await Order.findOne({
      orderId,
      shopCode: req.user.shopCode,
    });

    if (!order) {
      return res.status(404).json({
        message: "Order not found",
      });
    }

    if (order.paymentStatus !== "PAID") {
      return res.status(403).json({
        message: "Cannot print unpaid document. Customer must complete payment first.",
      });
    }

    if (order.status === "CANCELLED") {
      return res.status(400).json({
        message: "Cancelled order cannot be printed",
      });
    }

    if (order.status === "COMPLETED") {
      return res.status(400).json({
        message: "Completed order cannot be printed",
      });
    }

    const docId = req.params?.docId || req.query?.docId;
    let targetPath = order.document?.path;

    if (docId && Array.isArray(order.documents) && order.documents.length > 0) {
      const matchDoc = order.documents.find((d) => d.docId === docId);
      if (matchDoc?.path) targetPath = matchDoc.path;
    } else if (!targetPath && Array.isArray(order.documents) && order.documents.length > 0) {
      targetPath = order.documents[0]?.path;
    }

    if (!targetPath || !fs.existsSync(targetPath)) {
      return res.status(404).json({
        message: "Document no longer exists",
      });
    }

    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.setHeader("Content-Type", "application/pdf");

    res.sendFile(targetPath, {
      root: process.cwd(),
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: "Failed to access document",
    });
  }
};
