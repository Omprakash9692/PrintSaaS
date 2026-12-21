import dotenv from "dotenv";
import dns from "dns";
dns.setServers(["1.1.1.1", "8.8.8.8"]);

import mongoose from "mongoose";
import crypto from "crypto";
import path from "path";
import fs from "fs";

const envPath = fs.existsSync(path.resolve(process.cwd(), "backend", ".env"))
    ? path.resolve(process.cwd(), "backend", ".env")
    : path.resolve(process.cwd(), ".env");
dotenv.config({ path: envPath });

import User from "../models/User.js";
import PrintAgent, { migrateExistingAgents } from "../models/PrintAgent.js";
import Order from "../models/Order.js";
import {
    registerAgent,
    listAgents,
    rotateAgentToken,
    updateAgent,
    deleteAgent,
    getAgentJobs,
    getAgentJobDocument,
    updateAgentJobStatus,
    agentHeartbeat
} from "../controllers/agentController.js";

const runTests = async () => {
    console.log("=========================================================");
    console.log("  🚀 PrintSaaS Phase 1: Multi-Agent Acceptance Tests     ");
    console.log("=========================================================\n");

    try {
        await mongoose.connect(process.env.MONGO_URI);
        console.log(" Connected to MongoDB for test execution.\n");

        // Helper mock Response object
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

        const testShopCode1 = "TEST_SHOP_ALPHA";
        const testShopCode2 = "TEST_SHOP_BETA";

        // Clean any old test artifacts
        await PrintAgent.deleteMany({ shopCode: { $in: [testShopCode1, testShopCode2] } });
        await Order.deleteMany({ shopCode: { $in: [testShopCode1, testShopCode2] } });

        // -------------------------------------------------------------
        // TEST 1: Two agents belonging to one shop (Independent Registration)
        // -------------------------------------------------------------
        console.log("▶ TEST 1: Register Two Independent Agents for One Shop...");
        const resA1 = createMockRes();
        await registerAgent({ user: { shopCode: testShopCode1 }, body: { name: "Counter 1 - Laser" } }, resA1);
        const agent1Token = resA1.jsonData.token;
        const agent1Id = resA1.jsonData.agent.agentId;

        const resA2 = createMockRes();
        await registerAgent({ user: { shopCode: testShopCode1 }, body: { name: "Counter 2 - Inkjet" } }, resA2);
        const agent2Token = resA2.jsonData.token;
        const agent2Id = resA2.jsonData.agent.agentId;

        const allAgentsShop1 = await PrintAgent.find({ shopCode: testShopCode1 });
        if (allAgentsShop1.length === 2 && agent1Id !== agent2Id && agent1Token !== agent2Token) {
            console.log(`  ✅ [PASS] Both agents registered with distinct agentIds: ${agent1Id}, ${agent2Id}\n`);
        } else {
            throw new Error(`Failed Test 1: Expected 2 agents, found ${allAgentsShop1.length}`);
        }

        // -------------------------------------------------------------
        // TEST 2: Agents belonging to different shops (Shop Isolation)
        // -------------------------------------------------------------
        console.log("▶ TEST 2: Register Agent for Shop 2 & Verify Fleet Scoping...");
        const resB1 = createMockRes();
        await registerAgent({ user: { shopCode: testShopCode2 }, body: { name: "Shop 2 Main PC" } }, resB1);
        const agentShop2Token = resB1.jsonData.token;
        const agentShop2Id = resB1.jsonData.agent.agentId;

        const resList1 = createMockRes();
        await listAgents({ user: { shopCode: testShopCode1 } }, resList1);

        const resList2 = createMockRes();
        await listAgents({ user: { shopCode: testShopCode2 } }, resList2);

        if (resList1.jsonData.count === 2 && resList2.jsonData.count === 1) {
            console.log("  ✅ [PASS] Fleet queries strictly scoped by shopCode. Shop 1 has 2, Shop 2 has 1.\n");
        } else {
            throw new Error("Failed Test 2: Cross-shop agent list leakage detected");
        }

        // -------------------------------------------------------------
        // TEST 3: Credential Rotation (Targeted without collateral damage)
        // -------------------------------------------------------------
        console.log("▶ TEST 3: Credential Rotation for Agent 1...");
        const resRotate = createMockRes();
        await rotateAgentToken({ params: { agentId: agent1Id }, user: { shopCode: testShopCode1 } }, resRotate);
        const newAgent1Token = resRotate.jsonData.token;

        const agent1Doc = await PrintAgent.findOne({ agentId: agent1Id });
        const oldHashMatchesNew = crypto.createHash("sha256").update(agent1Token).digest("hex") === agent1Doc.tokenHash;
        const newHashMatchesNew = crypto.createHash("sha256").update(newAgent1Token).digest("hex") === agent1Doc.tokenHash;

        // Verify Agent 2's token is STILL completely intact!
        const agent2Doc = await PrintAgent.findOne({ agentId: agent2Id });
        const agent2Intact = crypto.createHash("sha256").update(agent2Token).digest("hex") === agent2Doc.tokenHash;

        if (!oldHashMatchesNew && newHashMatchesNew && agent2Intact) {
            console.log("  ✅ [PASS] Agent 1 token rotated successfully. Agent 2 token remained completely intact.\n");
        } else {
            throw new Error("Failed Test 3: Token rotation failed or broke other agent");
        }

        // -------------------------------------------------------------
        // TEST 4: Individual Revocation (Deactivating Agent 1)
        // -------------------------------------------------------------
        console.log("▶ TEST 4: Individual Revocation (Deactivating Agent 1)...");
        const resRevoke = createMockRes();
        await updateAgent({ params: { agentId: agent1Id }, body: { active: false }, user: { shopCode: testShopCode1 } }, resRevoke);

        const a1Revoked = await PrintAgent.findOne({ agentId: agent1Id });
        const a2Active = await PrintAgent.findOne({ agentId: agent2Id });

        if (a1Revoked.active === false && a1Revoked.revokedAt && a2Active.active === true) {
            console.log("  ✅ [PASS] Agent 1 deactivated with revokedAt timestamp. Agent 2 remained active.\n");
        } else {
            throw new Error("Failed Test 4: Revocation did not isolate correctly");
        }

        // Re-activate Agent 1 for subsequent concurrency tests
        await updateAgent({ params: { agentId: agent1Id }, body: { active: true }, user: { shopCode: testShopCode1 } }, createMockRes());

        // -------------------------------------------------------------
        // TEST 5: Cross-Shop Access Denial
        // -------------------------------------------------------------
        console.log("▶ TEST 5: Cross-Shop Access Denial...");
        // Create an order for Shop 2
        const shop2Order = await Order.create({
            orderId: "ORD-SHOP2-001",
            shopCode: testShopCode2,
            document: { filename: "shop2_secret.pdf", size: 1024, path: "uploads/fake.pdf" },
            copies: 1,
            colorMode: "B/W",
            sides: "SINGLE",
            paperSize: "A4",
            status: "PENDING",
            paymentStatus: "PAID"
        });

        // Try downloading Shop 2's document using Agent 1 (who belongs to Shop 1)
        const agent1Instance = await PrintAgent.findOne({ agentId: agent1Id });
        const resCrossDoc = createMockRes();
        await getAgentJobDocument({ params: { orderId: "ORD-SHOP2-001" }, agent: agent1Instance }, resCrossDoc);

        if (resCrossDoc.statusCode === 404) {
            console.log("  ✅ [PASS] Agent 1 from Shop 1 rejected with 404 when querying Shop 2 document.\n");
        } else {
            throw new Error(`Failed Test 5: Expected 404 for cross-shop document access, got ${resCrossDoc.statusCode}`);
        }

        // -------------------------------------------------------------
        // TEST 6: Duplicate Job-Claim Prevention (Atomic Concurrency)
        // -------------------------------------------------------------
        console.log("▶ TEST 6: Atomic Concurrency (Two Agents Claiming 1 Pending Job)...");
        const singleJobOrder = await Order.create({
            orderId: "ORD-CONCUR-001",
            shopCode: testShopCode1,
            document: { filename: "shared_doc.pdf", size: 2048, path: "uploads/fake.pdf" },
            copies: 1,
            colorMode: "B/W",
            sides: "SINGLE",
            paperSize: "A4",
            status: "PENDING",
            paymentStatus: "PAID"
        });

        const agent2Instance = await PrintAgent.findOne({ agentId: agent2Id });

        // Simulate simultaneous parallel requests
        const resClaimA = createMockRes();
        const resClaimB = createMockRes();

        await Promise.all([
            getAgentJobs({ agent: agent1Instance }, resClaimA),
            getAgentJobs({ agent: agent2Instance }, resClaimB)
        ]);

        const countA = resClaimA.jsonData.count;
        const countB = resClaimB.jsonData.count;

        const claimedDoc = await Order.findOne({ orderId: "ORD-CONCUR-001" });

        if ((countA === 1 && countB === 0) || (countA === 0 && countB === 1)) {
            console.log(`  ✅ [PASS] Exactly ONE agent claimed the job atomically! Winner: ${claimedDoc.claimedBy.agentId}`);
            console.log(`            Job status transitioned to: ${claimedDoc.status} with leaseExpiresAt set.\n`);
        } else {
            throw new Error(`Failed Test 6: Concurrency violation! CountA: ${countA}, CountB: ${countB}`);
        }

        // -------------------------------------------------------------
        // TEST 7: Unpaid Job Rejection
        // -------------------------------------------------------------
        console.log("▶ TEST 7: Unpaid Job Rejection...");
        const unpaidOrder = await Order.create({
            orderId: "ORD-UNPAID-001",
            shopCode: testShopCode1,
            document: { filename: "unpaid.pdf", size: 1024, path: "uploads/fake.pdf" },
            copies: 1,
            colorMode: "B/W",
            sides: "SINGLE",
            paperSize: "A4",
            status: "PAYMENT_PENDING",
            paymentStatus: "UNPAID"
        });

        // Agent polls for jobs
        const resUnpaidPoll = createMockRes();
        await getAgentJobs({ agent: agent1Instance }, resUnpaidPoll);

        // Direct document stream attempt
        const resUnpaidDoc = createMockRes();
        await getAgentJobDocument({ params: { orderId: "ORD-UNPAID-001" }, agent: agent1Instance }, resUnpaidDoc);

        if (resUnpaidPoll.jsonData.count === 0 && resUnpaidDoc.statusCode === 403) {
            console.log("  ✅ [PASS] Unpaid job is NEVER leased by getAgentJobs and returns 403 Forbidden on document stream.\n");
        } else {
            throw new Error("Failed Test 7: Unpaid job was not blocked!");
        }

        // -------------------------------------------------------------
        // TEST 8: Recovery After Agent Disconnection (Stale Lease)
        // -------------------------------------------------------------
        console.log("▶ TEST 8: Stale Lease Recovery After Agent Disconnection...");
        // Manually backdate leaseExpiresAt to 10 minutes in the past (simulating a crashed agent)
        await Order.updateOne(
            { orderId: "ORD-CONCUR-001" },
            {
                $set: {
                    status: "PRINTING",
                    "claimedBy.leaseExpiresAt": new Date(Date.now() - 10 * 60 * 1000)
                }
            }
        );

        // Agent 2 now polls for jobs
        const resRecoveryPoll = createMockRes();
        await getAgentJobs({ agent: agent2Instance }, resRecoveryPoll);

        const recoveredOrder = await Order.findOne({ orderId: "ORD-CONCUR-001" });

        if (resRecoveryPoll.jsonData.count === 1 && recoveredOrder.claimedBy.agentId === agent2Id) {
            console.log(`  ✅ [PASS] Stale job was automatically recovered and re-leased to active Agent 2: ${agent2Id}!\n`);
        } else {
            throw new Error("Failed Test 8: Stale lease recovery did not work");
        }

        // Cleanup test data
        await PrintAgent.deleteMany({ shopCode: { $in: [testShopCode1, testShopCode2] } });
        await Order.deleteMany({ shopCode: { $in: [testShopCode1, testShopCode2] } });

        console.log("=========================================================");
        console.log("  🎉 ALL 8 ACCEPTANCE TESTS PASSED WITH 100% SUCCESS!    ");
        console.log("=========================================================");

        process.exit(0);

    } catch (err) {
        console.error("\n❌ Acceptance Test Failed:", err);
        process.exit(1);
    }
};

runTests();
