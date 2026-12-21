import dotenv from "dotenv";
import dns from "dns";
dns.setServers(["8.8.8.8", "8.8.4.4", "1.1.1.1"]);

import mongoose from "mongoose";
import crypto from "crypto";
import path from "path";
import fs from "fs";

const envPath = fs.existsSync(path.resolve(process.cwd(), "backend", ".env"))
    ? path.resolve(process.cwd(), "backend", ".env")
    : path.resolve(process.cwd(), ".env");
dotenv.config({ path: envPath });

import User from "../models/User.js";
import PrintAgent from "../models/PrintAgent.js";
import Order from "../models/Order.js";
import {
    registerAgent,
    agentHeartbeat,
    getAgentJobs,
    updateAgentJobStatus,
    listAgentPrinters,
    updateAgentPrinterConfig
} from "../controllers/agentController.js";
import { discoverPrinters } from "../../print-agent/src/printerDiscovery.js";
import { printDocument } from "../../print-agent/printService.js";

const runPhase3Tests = async () => {
    console.log("=========================================================");
    console.log("  🚀 PrintSaaS Phase 3: Multi-Printer & Routing Tests    ");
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
            status(code) {
                this.statusCode = code;
                return this;
            },
            json(data) {
                this.jsonData = data;
                return this;
            },
            setHeader() {},
            sendFile() { this.statusCode = 200; return this; }
        };
        return res;
    };

    try {
        await mongoose.connect(process.env.MONGO_URI);
        console.log(" Connected to MongoDB for Phase 3 test execution.\n");

        const testShopCode = `TEST_SHOP_P3_${Date.now()}`;
        const mockOwnerUser = { shopCode: testShopCode, role: "shop_owner" };

        // TEST 1: Printer Discovery Capabilities
        await test("1. Discover dual mock printers with distinct hardware profiles", async () => {
            const printers = await discoverPrinters("mock");
            if (!Array.isArray(printers) || printers.length !== 2) {
                throw new Error("Expected 2 mock printers");
            }
            const laser = printers.find(p => p.name.includes("Laser"));
            const inkjet = printers.find(p => p.name.includes("PhotoJet"));

            if (!laser || laser.supportsColor !== false || laser.supportsDuplex !== true) {
                throw new Error("Laser printer profile invalid");
            }
            if (!inkjet || inkjet.supportsColor !== true || !inkjet.supportedPapers.includes("A3")) {
                throw new Error("Color PhotoJet printer profile invalid");
            }
        });

        // TEST 2: Synchronize Hardware Capabilities via Heartbeat
        let registeredAgent = null;
        await test("2. Synchronize discovered printers to backend via agentHeartbeat", async () => {
            const rawToken = crypto.randomBytes(32).toString("hex");
            const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
            const agentId = `AGT-P3-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;

            registeredAgent = await PrintAgent.create({
                agentId,
                shopCode: testShopCode,
                name: "Multi-Printer Counter PC",
                tokenHash,
                active: true,
                printers: []
            });

            const discovered = await discoverPrinters("mock");
            const mockReq = {
                agent: registeredAgent,
                body: {
                    version: "2.1.0",
                    printers: discovered
                }
            };
            const mockRes = createMockRes();
            await agentHeartbeat(mockReq, mockRes);

            const updatedAgent = await PrintAgent.findById(registeredAgent._id);
            if (updatedAgent.printers.length !== 2) {
                throw new Error(`Expected 2 synchronized printers, found ${updatedAgent.printers.length}`);
            }
            registeredAgent = updatedAgent;
        });

        // TEST 3: Shop Owner Printer Fleet Configuration & Customization
        await test("3. Shop Owner updates printer alias, priority & enabled toggle", async () => {
            const targetPrinter = registeredAgent.printers[0];
            const mockReq = {
                user: mockOwnerUser,
                params: {
                    agentId: registeredAgent.agentId,
                    deviceId: targetPrinter.deviceId
                },
                body: {
                    alias: "Primary Counter Fast Laser",
                    priority: 1,
                    enabled: true
                }
            };
            const mockRes = createMockRes();
            await updateAgentPrinterConfig(mockReq, mockRes);

            if (mockRes.statusCode !== 200 || mockRes.jsonData.printer.alias !== "Primary Counter Fast Laser") {
                throw new Error("Failed to update printer configuration");
            }
        });

        // TEST 4: Color vs Monochrome Driver Parameter Enforcement
        await test("4. printDocument correctly maps colorMode to monochrome parameter", async () => {
            const tempPdf = path.join(process.cwd(), "print-agent", "temp", "test_param_check.pdf");
            const tempDir = path.dirname(tempPdf);
            if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
            fs.writeFileSync(tempPdf, "%PDF-1.4 test dummy content");

            // 4A: B/W
            const bwSpool = await printDocument(tempPdf, {
                copies: 1,
                colorMode: "B/W",
                sides: "SINGLE",
                paperSize: "A4"
            }, "Test Laser");
            if (!bwSpool || !bwSpool.success) throw new Error("B/W print failed");

            // 4B: COLOR
            const colorSpool = await printDocument(tempPdf, {
                copies: 1,
                colorMode: "COLOR",
                sides: "SINGLE",
                paperSize: "A4"
            }, "Test Color");
            if (!colorSpool || !colorSpool.success) throw new Error("COLOR print failed");

            fs.unlinkSync(tempPdf);
        });

        // TEST 5: Automatic Routing - Color Job Routes Exclusively to Color Printer
        await test("5. Order with colorMode COLOR is routed exclusively to Color printer", async () => {
            const colorOrder = await Order.create({
                orderId: `ORD-P3-COLOR-${Date.now()}`,
                shopCode: testShopCode,
                document: { filename: "poster.pdf", size: 50000 },
                copies: 1,
                colorMode: "COLOR",
                sides: "SINGLE",
                paperSize: "A4",
                status: "PENDING",
                paymentStatus: "PAID"
            });

            const mockReq = { agent: registeredAgent };
            const mockRes = createMockRes();
            await getAgentJobs(mockReq, mockRes);

            if (mockRes.jsonData.count !== 1) {
                throw new Error(`Expected 1 claimed job, got ${mockRes.jsonData.count}`);
            }

            const leased = mockRes.jsonData.jobs[0];
            if (leased.targetPrinter.name !== "Mock PhotoJet Color") {
                throw new Error(`Expected route to Mock PhotoJet Color, got ${leased.targetPrinter.name}`);
            }
        });

        // TEST 6: Automatic Routing - B/W Job Routes to B/W Laser (Toner Optimization)
        await test("6. Order with colorMode B/W is routed to B/W Laser to save color ink", async () => {
            const bwOrder = await Order.create({
                orderId: `ORD-P3-BW-${Date.now()}`,
                shopCode: testShopCode,
                document: { filename: "report.pdf", size: 25000 },
                copies: 1,
                colorMode: "B/W",
                sides: "SINGLE",
                paperSize: "A4",
                status: "PENDING",
                paymentStatus: "PAID"
            });

            const mockReq = { agent: registeredAgent };
            const mockRes = createMockRes();
            await getAgentJobs(mockReq, mockRes);

            if (mockRes.jsonData.count !== 1) {
                throw new Error(`Expected 1 claimed job, got ${mockRes.jsonData.count}`);
            }

            const leased = mockRes.jsonData.jobs[0];
            if (leased.targetPrinter.name !== "Mock High-Speed Laser") {
                throw new Error(`Expected route to Mock High-Speed Laser, got ${leased.targetPrinter.name}`);
            }
        });

        // TEST 7: Incompatible Hardware Rejection - Monochrome Agent Rejects Color Job
        await test("7. Agent with only B/W printer NEVER leases a COLOR job", async () => {
            // Create a monochrome-only agent
            const monoAgent = await PrintAgent.create({
                agentId: `AGT-MONO-${Date.now()}`,
                shopCode: testShopCode,
                name: "Mono-Only PC",
                tokenHash: crypto.randomBytes(32).toString("hex"),
                active: true,
                printers: [{
                    deviceId: "MONO_ONLY",
                    name: "Mono Laser 1020",
                    supportsColor: false,
                    supportsDuplex: false,
                    supportedPapers: ["A4"],
                    isOnline: true,
                    enabled: true,
                    priority: 1
                }]
            });

            // Pending Color Job
            await Order.create({
                orderId: `ORD-P3-REJECT-${Date.now()}`,
                shopCode: testShopCode,
                document: { filename: "color_chart.pdf", size: 30000 },
                copies: 1,
                colorMode: "COLOR",
                sides: "SINGLE",
                paperSize: "A4",
                status: "PENDING",
                paymentStatus: "PAID"
            });

            const mockReq = { agent: monoAgent };
            const mockRes = createMockRes();
            await getAgentJobs(mockReq, mockRes);

            if (mockRes.jsonData.count !== 0) {
                throw new Error("SECURITY/QUALITY VIOLATION: Monochrome agent was allowed to lease a COLOR job!");
            }
        });

        // TEST 8: Duplicate Print Prevention After Spooling
        await test("8. Stale recovery NEVER re-leases a job that has already spooled", async () => {
            const spooledOrder = await Order.create({
                orderId: `ORD-P3-SPOOL-${Date.now()}`,
                shopCode: testShopCode,
                document: { filename: "thesis.pdf", size: 90000 },
                copies: 1,
                colorMode: "B/W",
                sides: "SINGLE",
                paperSize: "A4",
                status: "PRINTING",
                paymentStatus: "PAID",
                claimedBy: {
                    agentId: registeredAgent.agentId,
                    agentName: registeredAgent.name,
                    leaseExpiresAt: new Date(Date.now() - 10000) // Expired lease
                },
                printSpool: {
                    spooledAt: new Date(),
                    spoolerJobId: "WIN-SPOOL-TEST-999"
                }
            });

            const mockReq = { agent: registeredAgent };
            const mockRes = createMockRes();
            await getAgentJobs(mockReq, mockRes);

            const check = await Order.findById(spooledOrder._id);
            if (check.status === "PENDING") {
                throw new Error("DUPLICATE PRINT RISK: Spooled job was incorrectly recovered to PENDING!");
            }
        });

        // TEST 9: Auto-Retry with Backoff on PRINT_FAILED
        await test("9. Job failure triggers automatic retry count increment and re-queue", async () => {
            const failOrder = await Order.create({
                orderId: `ORD-P3-FAIL-${Date.now()}`,
                shopCode: testShopCode,
                document: { filename: "damaged.pdf", size: 10000 },
                copies: 1,
                colorMode: "B/W",
                sides: "SINGLE",
                paperSize: "A4",
                status: "PRINTING",
                paymentStatus: "PAID",
                retryCount: 0,
                maxRetries: 3
            });

            const mockReq = {
                agent: registeredAgent,
                params: { orderId: failOrder.orderId },
                body: {
                    status: "PRINT_FAILED",
                    failureReason: "Paper tray empty"
                }
            };
            const mockRes = createMockRes();
            await updateAgentJobStatus(mockReq, mockRes);

            const updated = await Order.findById(failOrder._id);
            if (updated.status !== "PENDING" || updated.retryCount !== 1) {
                throw new Error(`Expected status PENDING and retryCount 1, got ${updated.status} / ${updated.retryCount}`);
            }
        });

        // Cleanup test data
        await PrintAgent.deleteMany({ shopCode: testShopCode });
        await Order.deleteMany({ shopCode: testShopCode });

        console.log("\n=========================================================");
        console.log(`  🎉 Phase 3 Acceptance Results: ${passed} PASSED, ${failed} FAILED`);
        console.log("=========================================================\n");

        await mongoose.disconnect();

        if (failed > 0) {
            process.exit(1);
        }

    } catch (criticalErr) {
        console.error("Critical Test Failure:", criticalErr);
        await mongoose.disconnect();
        process.exit(1);
    }
};

runPhase3Tests();

