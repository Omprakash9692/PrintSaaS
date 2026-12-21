import mongoose from "mongoose";
import crypto from "crypto";

const printAgentSchema = new mongoose.Schema({
    agentId: {
        type: String,
        unique: true,
        sparse: true,
        index: true
    },
    shopCode: {
        type: String,
        required: true,
        index: true
    },
    name: {
        type: String,
        required: true,
        trim: true
    },
    tokenHash: {
        type: String,
        required: true,
        unique: true
    },
    deviceId: {
        type: String,
        default: null
    },
    tokenUpdatedAt: {
        type: Date,
        default: Date.now
    },
    revokedAt: {
        type: Date,
        default: null
    },
    ipAddress: {
        type: String,
        default: null
    },
    agentVersion: {
        type: String,
        default: "1.0.0"
    },
    active: {
        type: Boolean,
        default: true
    },
    printers: [
        {
            deviceId: { type: String, required: true },
            name: { type: String, required: true },
            alias: { type: String, default: null },
            isOnline: { type: Boolean, default: true },
            isDefault: { type: Boolean, default: false },
            supportsColor: { type: Boolean, default: false },
            supportsDuplex: { type: Boolean, default: false },
            supportedPapers: [{ type: String }],
            priority: { type: Number, default: 10 },
            enabled: { type: Boolean, default: true },
            status: { type: String, enum: ["READY", "OFFLINE", "PRINTING", "ERROR"], default: "READY" },
            lastSyncedAt: { type: Date, default: Date.now }
        }
    ],
    lastSeenAt: {
        type: Date
    }
}, { timestamps: true });

printAgentSchema.index({ shopCode: 1, active: 1 });

export const migrateExistingAgents = async () => {
    try {
        const unmigrated = await PrintAgent.find({
            $or: [
                { agentId: { $exists: false } },
                { agentId: null }
            ]
        });

        if (unmigrated.length > 0) {
            console.log(`🔄 Migrating ${unmigrated.length} legacy print agent(s) to multi-agent schema...`);
            for (const agent of unmigrated) {
                const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
                agent.agentId = `AGT-${suffix}`;
                agent.tokenUpdatedAt = agent.updatedAt || agent.createdAt || new Date();
                await agent.save();
                console.log(`✅ Assigned agentId ${agent.agentId} to legacy agent: ${agent.name} (${agent.shopCode})`);
            }
        }
    } catch (err) {
        console.error("⚠️ Agent migration warning:", err.message);
    }
};

const PrintAgent = mongoose.model("PrintAgent", printAgentSchema);

export default PrintAgent;