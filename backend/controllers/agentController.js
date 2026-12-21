import crypto from "crypto";
import path from "path";
import https from "https";
import PrintAgent from "../models/PrintAgent.js";
import Order from "../models/Order.js";
import fs from "fs";
import { deleteFromImageKit } from "../config/imagekit.js";
import { canRegisterAnotherAgent } from "../middleware/subscriptionMiddleware.js";

// Register a NEW independent agent for this shop (Multi-Agent Support)
export const registerAgent = async (req, res) => {
    try {
        const quota = await canRegisterAnotherAgent(req.user.shopCode);
        if (!quota.allowed) {
            return res.status(403).json({
                message: `Agent limit reached (${quota.currentCount}/${quota.limit}) on your ${quota.planName} plan. Please upgrade to add more agents.`,
                code: "AGENT_LIMIT_REACHED",
                currentPlan: quota.currentPlan,
                limit: quota.limit,
                upgradeUrl: "/subscription"
            });
        }

        const { name, deviceId } = req.body;

        const agentName = (name || "").trim() || `Agent ${crypto.randomBytes(2).toString("hex").toUpperCase()}`;

        // Generate unique Agent Identifier (e.g. AGT-8F2B1A)
        const agentId = `AGT-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

        // Generate secure raw 32-byte token
        const rawToken = crypto.randomBytes(32).toString("hex");

        // Hash token for secure storage
        const tokenHash = crypto
            .createHash("sha256")
            .update(rawToken)
            .digest("hex");

        // Create independent agent record (does NOT overwrite other agents!)
        const agent = await PrintAgent.create({
            shopCode: req.user.shopCode,
            agentId,
            name: agentName,
            tokenHash,
            deviceId: deviceId || null,
            active: true,
            tokenUpdatedAt: new Date(),
        });

        console.log(`🤖 Registered new agent [${agent.agentId}] "${agent.name}" for shop ${agent.shopCode}`);

        res.status(201).json({
            message: "Print agent registered successfully",
            agent: {
                id: agent._id,
                agentId: agent.agentId,
                name: agent.name,
                shopCode: agent.shopCode,
                active: agent.active,
                createdAt: agent.createdAt
            },
            token: rawToken
        });

    } catch (error) {
        console.error("Register Agent Error:", error);
        res.status(500).json({
            message: "Failed to register print agent"
        });
    }
};

// List all registered agents for the shop owner
export const listAgents = async (req, res) => {
    try {
        const shopCode = req.user.shopCode;
        const agents = await PrintAgent.find({ shopCode }).sort({ createdAt: -1 });

        const now = Date.now();
        const formattedAgents = agents.map((agent) => {
            const lastSeen = agent.lastSeenAt ? new Date(agent.lastSeenAt).getTime() : 0;
            const isOnline = Boolean(agent.active && lastSeen > 0 && (now - lastSeen < 30 * 1000));

            return {
                id: agent._id,
                agentId: agent.agentId || `AGT-${agent._id.toString().slice(-6).toUpperCase()}`,
                name: agent.name,
                shopCode: agent.shopCode,
                deviceId: agent.deviceId,
                active: agent.active,
                online: isOnline,
                printers: agent.printers || [],
                lastSeenAt: agent.lastSeenAt,
                ipAddress: agent.ipAddress,
                tokenUpdatedAt: agent.tokenUpdatedAt,
                createdAt: agent.createdAt
            };
        });

        res.status(200).json({
            count: formattedAgents.length,
            agents: formattedAgents
        });
    } catch (error) {
        console.error("List Agents Error:", error);
        res.status(500).json({
            message: "Failed to fetch agents list"
        });
    }
};

// Rotate token for a SPECIFIC agent (without affecting other agents!)
export const rotateAgentToken = async (req, res) => {
    try {
        const { agentId } = req.params;
        const shopCode = req.user.shopCode;

        const agent = await PrintAgent.findOne({
            $or: [{ agentId }, { _id: agentId.length === 24 ? agentId : null }],
            shopCode
        });

        if (!agent) {
            return res.status(404).json({
                message: "Agent not found in this shop"
            });
        }

        // Generate new raw token and hash
        const rawToken = crypto.randomBytes(32).toString("hex");
        const tokenHash = crypto
            .createHash("sha256")
            .update(rawToken)
            .digest("hex");

        agent.tokenHash = tokenHash;
        agent.tokenUpdatedAt = new Date();
        agent.active = true;
        agent.revokedAt = null;
        await agent.save();

        console.log(`🔑 Rotated token for agent [${agent.agentId}] "${agent.name}" (${shopCode})`);

        res.status(200).json({
            message: `Token rotated for agent "${agent.name}"`,
            agentId: agent.agentId,
            token: rawToken
        });
    } catch (error) {
        console.error("Rotate Agent Token Error:", error);
        res.status(500).json({
            message: "Failed to rotate agent token"
        });
    }
};

// Update agent name or toggle active status (individual revocation)
export const updateAgent = async (req, res) => {
    try {
        const { agentId } = req.params;
        const { name, active } = req.body;
        const shopCode = req.user.shopCode;

        const agent = await PrintAgent.findOne({
            $or: [{ agentId }, { _id: agentId.length === 24 ? agentId : null }],
            shopCode
        });

        if (!agent) {
            return res.status(404).json({
                message: "Agent not found"
            });
        }

        if (name && name.trim()) {
            agent.name = name.trim();
        }

        if (typeof active === "boolean") {
            agent.active = active;
            if (!active) {
                agent.revokedAt = new Date();
                console.log(`🚫 Agent [${agent.agentId}] "${agent.name}" revoked by shop owner.`);
            } else {
                agent.revokedAt = null;
            }
        }

        await agent.save();

        res.status(200).json({
            message: "Agent updated successfully",
            agent: {
                agentId: agent.agentId,
                name: agent.name,
                active: agent.active,
                revokedAt: agent.revokedAt
            }
        });
    } catch (error) {
        console.error("Update Agent Error:", error);
        res.status(500).json({
            message: "Failed to update agent"
        });
    }
};

// Delete/Remove an agent completely
export const deleteAgent = async (req, res) => {
    try {
        const { agentId } = req.params;
        const shopCode = req.user.shopCode;

        const agent = await PrintAgent.findOneAndDelete({
            $or: [{ agentId }, { _id: agentId.length === 24 ? agentId : null }],
            shopCode
        });

        if (!agent) {
            return res.status(404).json({
                message: "Agent not found"
            });
        }

        console.log(`🗑️ Deleted agent [${agent.agentId}] "${agent.name}" (${shopCode})`);

        res.status(200).json({
            message: `Agent "${agent.name}" removed successfully`,
            agentId: agent.agentId
        });
    } catch (error) {
        console.error("Delete Agent Error:", error);
        res.status(500).json({
            message: "Failed to delete agent"
        });
    }
};

// Atomic Job Polling & Claiming with Hardware Capability Matching & Routing
export const getAgentJobs = async (req, res) => {
    try {
        const shopCode = req.agent.shopCode;
        const agentId = req.agent.agentId || (req.agent._id ? `AGT-${req.agent._id.toString().slice(-6).toUpperCase()}` : "AGT-DEVICE");
        const agentName = req.agent.name || "Print Agent";
        const now = new Date();

        // 1. Safe Stale Lease Recovery:
        // Recover root-level jobs where lease expired and never spooled
        const recoveryResult = await Order.updateMany(
            {
                shopCode,
                status: "PRINTING",
                "claimedBy.leaseExpiresAt": { $lt: now },
                "printSpool.spooledAt": null
            },
            {
                $set: {
                    status: "PENDING",
                    "claimedBy.agentId": null,
                    "claimedBy.agentName": null,
                    "claimedBy.leaseExpiresAt": null
                }
            }
        );

        // Also recover sub-document level stale leases
        const subDocStaleOrders = await Order.find({
            shopCode,
            paymentStatus: "PAID",
            "documents.status": "PRINTING",
            "documents.claimedBy.leaseExpiresAt": { $lt: now },
            "documents.printSpool.spooledAt": null
        });

        for (const stOrder of subDocStaleOrders) {
            let modified = false;
            for (const doc of stOrder.documents) {
                if (doc.status === "PRINTING" && doc.claimedBy?.leaseExpiresAt && doc.claimedBy.leaseExpiresAt < now && !doc.printSpool?.spooledAt) {
                    doc.status = "PENDING";
                    doc.claimedBy = { agentId: null, agentName: null, claimedAt: null, leaseExpiresAt: null };
                    modified = true;
                }
            }
            if (modified) {
                stOrder.status = stOrder.aggregateStatus();
                await stOrder.save();
            }
        }

        if (recoveryResult.modifiedCount > 0 || subDocStaleOrders.length > 0) {
            console.log(`♻️ Recovered unspooled stale print job(s) back to queue for shop ${shopCode}`);
        }

        // 2. Discover Available Printers for this Agent:
        let agentPrinters = req.agent.printers || [];

        // Backward-compatibility: If agent has no registered printers array yet, create default entry
        if (agentPrinters.length === 0) {
            agentPrinters = [{
                deviceId: "DEFAULT",
                name: "Default System Spooler",
                alias: "Default Printer",
                supportsColor: true,
                supportsDuplex: true,
                supportedPapers: ["A4", "A3", "LETTER"],
                enabled: true,
                isOnline: true,
                priority: 1
            }];
        }

        const activePrinters = agentPrinters.filter(p => p.enabled !== false && p.isOnline !== false);

        // If this agent has no online & enabled printers, return 0 jobs
        if (activePrinters.length === 0) {
            return res.status(200).json({ count: 0, jobs: [] });
        }

        // 3. Find FIFO candidate orders (PAID and PENDING or PRINTING)
        const candidateOrders = await Order.find({
            shopCode,
            status: { $in: ["PENDING", "PRINTING"] },
            paymentStatus: "PAID"
        }).sort({ createdAt: 1 }).limit(10);

        let claimedJob = null;
        let selectedPrinter = null;

        for (const order of candidateOrders) {
            // Case A: Multi-PDF Order with documents array
            if (Array.isArray(order.documents) && order.documents.length > 0) {
                const pendingDoc = order.documents.find(d => d.status === "PENDING");
                if (!pendingDoc) continue;

                const docOptions = {
                    colorMode: pendingDoc.printOptions?.colorMode || "B/W",
                    paperSize: pendingDoc.printOptions?.paperSize || "A4",
                    sides: pendingDoc.printOptions?.sides || "SINGLE"
                };

                const eligiblePrinters = activePrinters.filter(p => {
                    if (docOptions.colorMode === "COLOR" && !p.supportsColor) return false;
                    if (docOptions.paperSize) {
                        const hasPaper = (p.supportedPapers || []).some(
                            paper => paper.toUpperCase() === docOptions.paperSize.toUpperCase()
                        );
                        if (!hasPaper) return false;
                    }
                    if (docOptions.sides === "DOUBLE" && !p.supportsDuplex) return false;
                    return true;
                });

                if (eligiblePrinters.length === 0) continue;

                eligiblePrinters.sort((a, b) => {
                    let scoreA = (a.priority || 10);
                    let scoreB = (b.priority || 10);
                    if (docOptions.colorMode === "B/W") {
                        if (!a.supportsColor) scoreA -= 50;
                        if (!b.supportsColor) scoreB -= 50;
                    }
                    if (a.isDefault) scoreA -= 5;
                    if (b.isDefault) scoreB -= 5;
                    return scoreA - scoreB;
                });

                const bestPrinter = eligiblePrinters[0];
                const leaseDurationMs = 5 * 60 * 1000;
                const leaseExpiresAt = new Date(now.getTime() + leaseDurationMs);

                // Claim the document atomically
                const claimed = await Order.findOneAndUpdate(
                    {
                        _id: order._id,
                        "documents.docId": pendingDoc.docId,
                        "documents.status": "PENDING",
                        paymentStatus: "PAID"
                    },
                    {
                        $set: {
                            "documents.$.status": "PRINTING",
                            "documents.$.claimedBy.agentId": agentId,
                            "documents.$.claimedBy.agentName": agentName,
                            "documents.$.claimedBy.claimedAt": now,
                            "documents.$.claimedBy.leaseExpiresAt": leaseExpiresAt,
                            "documents.$.routedTo.agentId": agentId,
                            "documents.$.routedTo.printerDeviceId": bestPrinter.deviceId,
                            "documents.$.routedTo.printerName": bestPrinter.name,
                            "documents.$.routedTo.routedAt": now,
                            status: "PRINTING"
                        }
                    },
                    { returnDocument: 'after' }
                );

                if (claimed) {
                    claimedJob = {
                        orderId: order.orderId,
                        docId: pendingDoc.docId,
                        jobId: `${order.orderId}__${pendingDoc.docId}`,
                        filename: pendingDoc.filename,
                        copies: pendingDoc.printOptions?.copies || 1,
                        colorMode: pendingDoc.printOptions?.colorMode || "B/W",
                        sides: pendingDoc.printOptions?.sides || "SINGLE",
                        paperSize: pendingDoc.printOptions?.paperSize || "A4",
                        pageRange: pendingDoc.pageRange || "ALL",
                        selectedPagesCount: pendingDoc.selectedPagesCount || pendingDoc.pageCount || 1,
                        status: "PRINTING",
                        paymentStatus: "PAID",
                        createdAt: order.createdAt
                    };
                    selectedPrinter = bestPrinter;
                    break;
                }
            } else {
                // Case B: Legacy single-PDF order without documents array
                if (order.status !== "PENDING") continue;

                const eligiblePrinters = activePrinters.filter(p => {
                    if (order.colorMode === "COLOR" && !p.supportsColor) return false;
                    if (order.paperSize) {
                        const hasPaper = (p.supportedPapers || []).some(
                            paper => paper.toUpperCase() === order.paperSize.toUpperCase()
                        );
                        if (!hasPaper) return false;
                    }
                    if (order.sides === "DOUBLE" && !p.supportsDuplex) return false;
                    return true;
                });

                if (eligiblePrinters.length === 0) continue;

                eligiblePrinters.sort((a, b) => {
                    let scoreA = (a.priority || 10);
                    let scoreB = (b.priority || 10);
                    if (order.colorMode === "B/W") {
                        if (!a.supportsColor) scoreA -= 50;
                        if (!b.supportsColor) scoreB -= 50;
                    }
                    if (a.isDefault) scoreA -= 5;
                    if (b.isDefault) scoreB -= 5;
                    return scoreA - scoreB;
                });

                const bestPrinter = eligiblePrinters[0];
                const leaseDurationMs = 5 * 60 * 1000;
                const leaseExpiresAt = new Date(now.getTime() + leaseDurationMs);

                const claimed = await Order.findOneAndUpdate(
                    {
                        _id: order._id,
                        status: "PENDING",
                        paymentStatus: "PAID"
                    },
                    {
                        $set: {
                            status: "PRINTING",
                            "claimedBy.agentId": agentId,
                            "claimedBy.agentName": agentName,
                            "claimedBy.claimedAt": now,
                            "claimedBy.leaseExpiresAt": leaseExpiresAt,
                            "routedTo.agentId": agentId,
                            "routedTo.printerDeviceId": bestPrinter.deviceId,
                            "routedTo.printerName": bestPrinter.name,
                            "routedTo.routedAt": now
                        }
                    },
                    {
                        returnDocument: 'after',
                        projection: {
                            orderId: 1,
                            "document.filename": 1,
                            "document.size": 1,
                            copies: 1,
                            colorMode: 1,
                            sides: 1,
                            paperSize: 1,
                            status: 1,
                            paymentStatus: 1,
                            claimedBy: 1,
                            routedTo: 1,
                            createdAt: 1
                        }
                    }
                );

                if (claimed) {
                    claimedJob = {
                        ...claimed.toObject(),
                        jobId: claimed.orderId
                    };
                    selectedPrinter = bestPrinter;
                    break;
                }
            }
        }

        const jobData = claimedJob ? (claimedJob.toObject ? claimedJob.toObject() : claimedJob) : null;
        const jobs = jobData ? [
            {
                ...jobData,
                printerId: selectedPrinter.deviceId || selectedPrinter.name,
                printerName: selectedPrinter.name,
                targetPrinter: {
                    deviceId: selectedPrinter.deviceId,
                    name: selectedPrinter.name,
                    alias: selectedPrinter.alias || selectedPrinter.name
                }
            }
        ] : [];

        if (claimedJob) {
            console.log(`🖨️ Job [${claimedJob.orderId}] (${claimedJob.colorMode} • ${claimedJob.paperSize}) routed to [${agentId}] -> [${selectedPrinter.name}]`);
        }

        res.status(200).json({
            count: jobs.length,
            jobs
        });
    } catch (err) {
        console.error("Get Agent Jobs Error:", err);
        res.status(500).json({
            message: "Failed to fetch agent jobs"
        });
    }
};

// Secure Document Streaming for Authenticated Agent
export const getAgentJobDocument = async (req, res) => {
    try {
        let rawOrderId = req.params?.orderId;
        let docId = req.params?.docId || req.query?.docId || null;

        if (rawOrderId.includes("__")) {
            const parts = rawOrderId.split("__");
            rawOrderId = parts[0];
            docId = parts[1];
        }

        const shopCode = req.agent.shopCode;
        const agentId = req.agent.agentId || (req.agent._id ? `AGT-${req.agent._id.toString().slice(-6).toUpperCase()}` : "AGT-DEVICE");

        // Strictly enforce shop isolation
        const order = await Order.findOne({
            orderId: rawOrderId,
            shopCode
        });

        if (!order) {
            return res.status(404).json({
                message: "Order not found"
            });
        }

        // Mandatory payment check
        if (order.paymentStatus !== "PAID") {
            return res.status(403).json({
                message: "Payment required before printing document"
            });
        }

        if (order.status === "CANCELLED") {
            return res.status(400).json({
                message: "Cancelled order cannot be printed"
            });
        }

        // Resolve document: check sub-documents first if docId provided, or first document
        let docToStream = null;
        if (docId && Array.isArray(order.documents) && order.documents.length > 0) {
            docToStream = order.documents.find(d => d.docId === docId);
        }
        if (!docToStream && Array.isArray(order.documents) && order.documents.length > 0) {
            docToStream = order.documents[0];
        }
        if (!docToStream) {
            docToStream = order.document;
        }

        if (!docToStream || (!docToStream.url && !docToStream.path)) {
            return res.status(404).json({
                message: "Document file location not found"
            });
        }

        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
        res.setHeader("Pragma", "no-cache");
        res.setHeader("Expires", "0");
        res.setHeader("Content-Type", "application/pdf");

        // 1. If stored in ImageKit / Cloud storage
        if (docToStream.url) {
            https.get(docToStream.url, (stream) => {
                stream.pipe(res);
            }).on("error", (err) => {
                console.error("Cloud Storage Stream Error:", err);
                res.status(500).json({ message: "Failed to stream document from Cloud storage" });
            });
            return;
        }

        // 2. Fallback if stored on local disk
        if (docToStream.path) {
            const absoluteDocPath = path.resolve(process.cwd(), docToStream.path);

            if (!fs.existsSync(absoluteDocPath)) {
                console.warn(`⚠️ Document missing on disk for order ${rawOrderId}: ${docToStream.path}`);
                return res.status(404).json({
                    message: "Document no longer exists on server disk"
                });
            }

            res.sendFile(absoluteDocPath);
            return;
        }

        return res.status(404).json({
            message: "Document file location not found"
        });

    } catch (error) {
        console.error("Get Agent Document Error:", error);
        res.status(500).json({
            message: "Failed to access document"
        });
    }
};

// Update Job Status with Lease Ownership Validation
export const updateAgentJobStatus = async (req, res) => {
    try {
        let rawOrderId = req.params?.orderId;
        let docId = req.params?.docId || req.body?.docId || null;

        if (rawOrderId.includes("__")) {
            const parts = rawOrderId.split("__");
            rawOrderId = parts[0];
            docId = parts[1];
        }

        const { status } = req.body;
        const shopCode = req.agent.shopCode;
        const agentId = req.agent.agentId || (req.agent._id ? `AGT-${req.agent._id.toString().slice(-6).toUpperCase()}` : "AGT-DEVICE");

        const allowedStatuses = [
            "PRINTING",
            "COMPLETED",
            "PRINT_FAILED"
        ];

        if (!allowedStatuses.includes(status)) {
            return res.status(400).json({
                message: "Invalid agent status"
            });
        }

        // Strict tenant query
        const order = await Order.findOne({
            orderId: rawOrderId,
            shopCode
        });

        if (!order) {
            return res.status(404).json({
                message: "Order not found"
            });
        }

        let targetDoc = null;
        if (docId && Array.isArray(order.documents) && order.documents.length > 0) {
            targetDoc = order.documents.find(d => d.docId === docId);
        }

        if (targetDoc) {
            // Document-level lifecycle handling
            if (status === "PRINTING") {
                targetDoc.status = "PRINTING";
                targetDoc.claimedBy = {
                    agentId,
                    agentName: req.agent.name,
                    claimedAt: new Date(),
                    leaseExpiresAt: new Date(Date.now() + 5 * 60 * 1000)
                };
            } else if (status === "COMPLETED") {
                targetDoc.status = "COMPLETED";
                targetDoc.completedAt = new Date();
                if (req.body.spoolerJobId) {
                    targetDoc.printSpool = {
                        spoolerJobId: req.body.spoolerJobId,
                        spooledAt: req.body.spooledAt || new Date(),
                        uncertain: false
                    };
                }

                // Selective Cleanup for this specific document
                const cloudId = targetDoc.fileId || targetDoc.publicId;
                if (cloudId) {
                    try {
                        await deleteFromImageKit(cloudId);
                    } catch (e) {}
                    targetDoc.fileId = null;
                    targetDoc.publicId = null;
                    targetDoc.url = null;
                }
                if (targetDoc.path) {
                    const absPath = path.resolve(process.cwd(), targetDoc.path);
                    if (fs.existsSync(absPath)) {
                        try {
                            fs.unlinkSync(absPath);
                        } catch (e) {}
                    }
                    targetDoc.path = null;
                }
            } else if (status === "PRINT_FAILED") {
                const currentRetries = (targetDoc.retryCount || 0) + 1;
                targetDoc.retryCount = currentRetries;
                targetDoc.failureReason = req.body.failureReason || "Print execution failed";

                if (currentRetries < (targetDoc.maxRetries || 3)) {
                    targetDoc.status = "PENDING";
                    targetDoc.claimedBy = {
                        agentId: null,
                        agentName: null,
                        claimedAt: null,
                        leaseExpiresAt: null
                    };
                    console.log(`🔄 Retrying doc [${targetDoc.docId}] in order [${order.orderId}] (Attempt ${currentRetries}/${targetDoc.maxRetries || 3}): ${targetDoc.failureReason}`);
                } else {
                    targetDoc.status = "PRINT_FAILED";
                    console.warn(`❌ Doc [${targetDoc.docId}] in order [${order.orderId}] marked as PRINT_FAILED.`);
                }
            }

            // Recalculate parent order status
            order.status = order.aggregateStatus();
            if (order.status === "COMPLETED") {
                order.completedAt = new Date();
            }

            await order.save();

            return res.status(200).json({
                message: "Agent document job status updated",
                order: {
                    orderId: order.orderId,
                    docId: targetDoc.docId,
                    status: targetDoc.status,
                    orderStatus: order.status,
                    completedAt: targetDoc.completedAt
                }
            });
        }

        // Legacy root-level order update (if no targetDoc)
        // Ownership check: If claimed by an agent, verify it matches
        if (order.claimedBy?.agentId && order.claimedBy.agentId !== agentId) {
            return res.status(403).json({
                message: "Unauthorized: Job was claimed by another agent"
            });
        }

        // Idempotent PRINTING check (e.g. agent re-asserts status after atomic claim)
        if (status === "PRINTING") {
            if (order.status === "PRINTING" && order.claimedBy?.agentId === agentId) {
                return res.status(200).json({
                    message: "Order is already in PRINTING state",
                    order: {
                        orderId: order.orderId,
                        status: order.status
                    }
                });
            }

            if (order.status !== "PENDING" && order.status !== "PRINT_FAILED") {
                return res.status(400).json({
                    message: "Order is not in pending or failed status"
                });
            }

            order.status = "PRINTING";
            order.claimedBy = {
                agentId,
                agentName: req.agent.name,
                claimedAt: new Date(),
                leaseExpiresAt: new Date(Date.now() + 5 * 60 * 1000)
            };
        }

        if (status === "COMPLETED") {
            if (order.status !== "PRINTING") {
                return res.status(400).json({
                    message: "Order is not currently being printed"
                });
            }

            order.status = "COMPLETED";
            order.completedAt = new Date();

            if (req.body.spoolerJobId) {
                order.printSpool = {
                    spoolerJobId: req.body.spoolerJobId,
                    spooledAt: req.body.spooledAt || new Date(),
                    uncertain: false
                };
            }

            // Delete document from ImageKit if stored in cloud
            const cloudFileId = order.document?.fileId || order.document?.publicId;
            if (cloudFileId) {
                try {
                    await deleteFromImageKit(cloudFileId);
                } catch (e) {}
                order.document.fileId = null;
                order.document.publicId = null;
                order.document.url = null;
            }

            // Delete backend document from disk if stored locally
            if (order.document?.path) {
                const absoluteDocPath = path.resolve(process.cwd(), order.document.path);
                if (fs.existsSync(absoluteDocPath)) {
                    try {
                        fs.unlinkSync(absoluteDocPath);
                    } catch (e) {}
                }
                order.document.path = null;
            }
        }

        if (status === "PRINT_FAILED") {
            if (order.status !== "PRINTING" && order.status !== "PENDING") {
                return res.status(400).json({
                    message: "Order cannot be marked as failed from its current status"
                });
            }

            const currentRetries = (order.retryCount || 0) + 1;
            order.retryCount = currentRetries;
            order.failureReason = req.body.failureReason || "Print execution failed";

            if (currentRetries < (order.maxRetries || 3)) {
                // Auto-retry with backoff: return to PENDING so another eligible printer or subsequent poll can re-attempt
                order.status = "PENDING";
                order.claimedBy = {
                    agentId: null,
                    agentName: null,
                    claimedAt: null,
                    leaseExpiresAt: null
                };
                console.log(`🔄 Retrying order [${rawOrderId}] (Attempt ${currentRetries}/${order.maxRetries || 3}): ${order.failureReason}`);
            } else {
                order.status = "PRINT_FAILED";
                console.warn(`❌ Order [${rawOrderId}] reached maximum retries (${currentRetries}). Marked as PRINT_FAILED.`);
            }
        }

        await order.save();

        res.status(200).json({
            message: "Agent job status updated",
            order: {
                orderId: order.orderId,
                status: order.status,
                completedAt: order.completedAt
            }
        });

    } catch (error) {
        console.error("Update Agent Job Status Error:", error);
        res.status(500).json({
            message: "Failed to update agent job status"
        });
    }
};

// Heartbeat with Lease Extension and Hardware Printer Capabilities Sync
export const agentHeartbeat = async (req, res) => {
    try {
        req.agent.lastSeenAt = new Date();

        // Synchronize discovered hardware printers from the agent
        if (Array.isArray(req.body.printers) && req.body.printers.length > 0) {
            const incoming = req.body.printers;
            const currentPrinters = req.agent.printers || [];

            for (const item of incoming) {
                const existingIdx = currentPrinters.findIndex(
                    p => p.deviceId === item.deviceId || p.name === item.name
                );

                if (existingIdx !== -1) {
                    // Update dynamic status and capabilities, keep custom alias and priority
                    currentPrinters[existingIdx].isOnline = item.isOnline !== false;
                    currentPrinters[existingIdx].isDefault = Boolean(item.isDefault);
                    currentPrinters[existingIdx].supportsColor = Boolean(item.supportsColor);
                    currentPrinters[existingIdx].supportsDuplex = Boolean(item.supportsDuplex);
                    currentPrinters[existingIdx].supportedPapers = item.supportedPapers || ["A4"];
                    currentPrinters[existingIdx].status = item.isOnline !== false ? "READY" : "OFFLINE";
                    currentPrinters[existingIdx].lastSyncedAt = new Date();
                } else {
                    currentPrinters.push({
                        deviceId: item.deviceId || `PRN-${Date.now()}`,
                        name: item.name,
                        alias: item.alias || item.name,
                        isOnline: item.isOnline !== false,
                        isDefault: Boolean(item.isDefault),
                        supportsColor: Boolean(item.supportsColor),
                        supportsDuplex: Boolean(item.supportsDuplex),
                        supportedPapers: item.supportedPapers || ["A4"],
                        priority: item.priority || 10,
                        enabled: item.enabled !== false,
                        status: item.isOnline !== false ? "READY" : "OFFLINE",
                        lastSyncedAt: new Date()
                    });
                }
            }
            req.agent.printers = currentPrinters;
        }

        await req.agent.save();

        // If the agent is currently printing an order, extend its lease so it doesn't expire during long prints
        const agentId = req.agent.agentId || `AGT-${req.agent._id.toString().slice(-6).toUpperCase()}`;
        await Order.updateMany(
            {
                shopCode: req.agent.shopCode,
                status: "PRINTING",
                "claimedBy.agentId": agentId
            },
            {
                $set: {
                    "claimedBy.leaseExpiresAt": new Date(Date.now() + 5 * 60 * 1000)
                }
            }
        );

        res.status(200).json({
            message: "Agent is online",
            agentId,
            printersCount: req.agent.printers?.length || 0,
            lastSeenAt: req.agent.lastSeenAt
        });

    } catch (error) {
        console.error("Agent Heartbeat Error:", error);
        res.status(500).json({
            message: "Heartbeat failed"
        });
    }
};

// List discovered printers for a specific agent (Shop Owner View)
export const listAgentPrinters = async (req, res) => {
    try {
        const { agentId } = req.params;
        const shopCode = req.user.shopCode;

        const agent = await PrintAgent.findOne({
            $or: [{ agentId }, { _id: agentId.length === 24 ? agentId : null }],
            shopCode
        });

        if (!agent) {
            return res.status(404).json({ message: "Agent not found" });
        }

        res.status(200).json({
            agentId: agent.agentId,
            agentName: agent.name,
            printers: agent.printers || []
        });
    } catch (err) {
        console.error("List Agent Printers Error:", err);
        res.status(500).json({ message: "Failed to list agent printers" });
    }
};

// Update printer alias, priority, and enabled status (Shop Owner Configuration)
export const updateAgentPrinterConfig = async (req, res) => {
    try {
        const { agentId, deviceId } = req.params;
        const { alias, priority, enabled } = req.body;
        const shopCode = req.user.shopCode;

        const agent = await PrintAgent.findOne({
            $or: [{ agentId }, { _id: agentId.length === 24 ? agentId : null }],
            shopCode
        });

        if (!agent) {
            return res.status(404).json({ message: "Agent not found" });
        }

        const printer = (agent.printers || []).find(
            p => p.deviceId === deviceId || p.name === deviceId
        );

        if (!printer) {
            return res.status(404).json({ message: "Printer not found on this agent" });
        }

        if (alias !== undefined) printer.alias = alias.trim();
        if (priority !== undefined) printer.priority = Number(priority);
        if (typeof enabled === "boolean") printer.enabled = enabled;

        await agent.save();

        res.status(200).json({
            message: "Printer configuration updated successfully",
            printer
        });
    } catch (err) {
        console.error("Update Agent Printer Error:", err);
        res.status(500).json({ message: "Failed to update printer configuration" });
    }
};

// Legacy aggregate status endpoint (for backward compatibility)
export const getAgentStatus = async (req, res) => {
    try {
        const shopCode = req.user.shopCode;
        const agents = await PrintAgent.find({ shopCode });

        if (!agents || agents.length === 0) {
            return res.status(404).json({
                message: "No print Agent connected"
            });
        }

        const now = Date.now();
        const onlineAgents = agents.filter(
            (a) => a.active && a.lastSeenAt && (now - new Date(a.lastSeenAt).getTime() < 30 * 1000)
        );

        const isOnline = onlineAgents.length > 0;
        const mostRecentAgent = agents.sort(
            (a, b) => (new Date(b.lastSeenAt || 0).getTime()) - (new Date(a.lastSeenAt || 0).getTime())
        )[0];

        res.status(200).json({
            agent: {
                name: mostRecentAgent?.name || "Print Agent Fleet",
                active: isOnline,
                online: isOnline,
                lastSeenAt: mostRecentAgent?.lastSeenAt || null,
                totalAgents: agents.length,
                onlineCount: onlineAgents.length
            }
        });
    } catch (error) {
        console.error("Get Agent Status Error:", error);
        res.status(500).json({
            message: "Failed to fetch agent status"
        });
    }
};
