import express from "express";
import {
    registerAgent,
    listAgents,
    rotateAgentToken,
    updateAgent,
    deleteAgent,
    getAgentJobs,
    getAgentJobDocument,
    updateAgentJobStatus,
    agentHeartbeat,
    getAgentStatus,
    listAgentPrinters,
    updateAgentPrinterConfig,
} from "../controllers/agentController.js";
import { protect } from "../middleware/authMiddleware.js";
import { protectAgent } from "../middleware/agentMiddleware.js";

const router = express.Router();

// Shop Owner Fleet Management Routes (Protected by Shop Owner JWT)
router.get("/", protect, listAgents);
router.get("/list", protect, listAgents);
router.post("/register", protect, registerAgent);
router.post("/:agentId/rotate-token", protect, rotateAgentToken);
router.patch("/:agentId", protect, updateAgent);
router.delete("/:agentId", protect, deleteAgent);
router.get("/:agentId/printers", protect, listAgentPrinters);
router.patch("/:agentId/printers/:deviceId", protect, updateAgentPrinterConfig);
router.get("/status", protect, getAgentStatus); // Legacy aggregate status

// Agent Machine Communication Routes (Protected by Agent Bearer Token)
router.get(
    "/test",
    protectAgent,
    (req, res) => {
        res.status(200).json({
            message: "Agent authenticated successfully",
            agent: {
                id: req.agent._id,
                agentId: req.agent.agentId,
                name: req.agent.name,
                shopCode: req.agent.shopCode
            }
        });
    }
);

router.get("/jobs", protectAgent, getAgentJobs);
router.get("/jobs/:orderId/document", protectAgent, getAgentJobDocument);
router.get("/jobs/:orderId/:docId/document", protectAgent, getAgentJobDocument);
router.patch("/jobs/:orderId/status", protectAgent, updateAgentJobStatus);
router.patch("/jobs/:orderId/:docId/status", protectAgent, updateAgentJobStatus);
router.post("/heartbeat", protectAgent, agentHeartbeat);

export default router;
