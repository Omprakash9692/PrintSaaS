import mongoose from "mongoose";

const ticketMessageSchema = new mongoose.Schema(
    {
        sender: { type: String, required: true },
        senderRole: {
            type: String,
            enum: ["SHOP_OWNER", "SUPPORT_ADMIN", "PLATFORM_ADMIN"],
            required: true
        },
        message: { type: String, required: true, trim: true },
        timestamp: { type: Date, default: Date.now }
    },
    { _id: false }
);

const supportTicketSchema = new mongoose.Schema(
    {
        ticketId: {
            type: String,
            unique: true,
            required: true,
            index: true
        },
        shopCode: {
            type: String,
            required: true,
            index: true
        },
        shopName: {
            type: String,
            required: true
        },
        contactEmail: {
            type: String,
            required: true
        },
        subject: {
            type: String,
            required: true,
            trim: true
        },
        category: {
            type: String,
            enum: ["AGENT_HARDWARE", "PAYMENT_BILLING", "ORDER_MANAGEMENT", "ACCOUNT", "OTHER"],
            default: "OTHER",
            index: true
        },
        priority: {
            type: String,
            enum: ["LOW", "MEDIUM", "HIGH", "CRITICAL"],
            default: "MEDIUM",
            index: true
        },
        status: {
            type: String,
            enum: ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"],
            default: "OPEN",
            index: true
        },
        messages: {
            type: [ticketMessageSchema],
            default: []
        },
        assignedTo: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },
        resolvedAt: {
            type: Date,
            default: null
        }
    },
    { timestamps: true }
);

supportTicketSchema.index({ status: 1, priority: 1, createdAt: -1 });

const SupportTicket = mongoose.model("SupportTicket", supportTicketSchema);
export default SupportTicket;
