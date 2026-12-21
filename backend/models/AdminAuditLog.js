import mongoose from "mongoose";

const adminAuditLogSchema = new mongoose.Schema(
    {
        adminId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true
        },
        adminEmail: {
            type: String,
            required: true
        },
        adminRole: {
            type: String,
            enum: ["PLATFORM_ADMIN", "SUPPORT_ADMIN"],
            required: true
        },
        action: {
            type: String,
            required: true,
            index: true
        },
        targetType: {
            type: String,
            enum: ["SHOP", "USER", "ORDER", "AGENT", "SUBSCRIPTION", "SUPPORT", "SYSTEM"],
            required: true
        },
        targetId: {
            type: String,
            required: true,
            index: true
        },
        details: {
            type: mongoose.Schema.Types.Mixed,
            default: {}
        },
        ipAddress: {
            type: String,
            default: null
        },
        userAgent: {
            type: String,
            default: null
        },
        timestamp: {
            type: Date,
            default: Date.now,
            index: true
        }
    },
    {
        timestamps: false,
        versionKey: false
    }
);

adminAuditLogSchema.index({ timestamp: -1 });
adminAuditLogSchema.index({ targetType: 1, targetId: 1, timestamp: -1 });

export const recordAdminAudit = async (req, { action, targetType, targetId, details = {} }) => {
    try {
        if (!req?.user?.id) return null;
        return await AdminAuditLog.create({
            adminId: req.user.id,
            adminEmail: req.user.email || "unknown@printsaas.local",
            adminRole: req.user.role || "PLATFORM_ADMIN",
            action,
            targetType,
            targetId: String(targetId),
            details,
            ipAddress: req.ip || req.headers?.["x-forwarded-for"] || null,
            userAgent: req.headers?.["user-agent"] || null,
            timestamp: new Date()
        });
    } catch (err) {
        console.error("⚠️ Failed to write AdminAuditLog:", err.message);
        return null;
    }
};

const AdminAuditLog = mongoose.model("AdminAuditLog", adminAuditLogSchema);
export default AdminAuditLog;
