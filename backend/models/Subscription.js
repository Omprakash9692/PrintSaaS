import mongoose from "mongoose";

const subscriptionPaymentSchema = new mongoose.Schema(
    {
        paymentId: { type: String, required: true },
        amountPaise: { type: Number, required: true, min: 0 },
        paidAt: { type: Date, default: Date.now },
        method: { type: String, default: "RAZORPAY" },
        status: { type: String, enum: ["PAID", "FAILED", "REFUNDED"], default: "PAID" },
        notes: { type: String, default: "" }
    },
    { _id: false }
);

const pendingPlanSchema = new mongoose.Schema(
    {
        plan: { type: String, enum: ["FREE", "BASIC", "PRO"], default: null },
        billingCycle: { type: String, enum: ["MONTHLY", "ANNUAL"], default: "MONTHLY" },
        effectiveAt: { type: Date, default: null }
    },
    { _id: false }
);

const gatewayMetadataSchema = new mongoose.Schema(
    {
        provider: { type: String, enum: ["RAZORPAY", "MOCK", "NONE"], default: "NONE" },
        subscriptionId: { type: String, default: null }, // Optional Razorpay Subscriptions auto-debit ID
        lastOrderId: { type: String, default: null },
        lastPaymentId: { type: String, default: null }
    },
    { _id: false }
);

const usageSchema = new mongoose.Schema(
    {
        periodKey: { type: String, default: () => new Date().toISOString().slice(0, 7) }, // "YYYY-MM"
        ordersThisMonth: { type: Number, default: 0, min: 0 },
        lastResetAt: { type: Date, default: Date.now }
    },
    { _id: false }
);

const subscriptionSchema = new mongoose.Schema(
    {
        shopCode: {
            type: String,
            required: true,
            unique: true,
            index: true,
            uppercase: true,
            trim: true
        },
        shopId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true
        },
        plan: {
            type: String,
            enum: ["FREE", "FREE_TRIAL", "BASIC", "PRO", "ENTERPRISE"],
            default: "FREE",
            index: true
        },
        status: {
            type: String,
            enum: ["TRIALING", "ACTIVE", "GRACE_PERIOD", "EXPIRED", "CANCELLED", "PAST_DUE"],
            default: "ACTIVE",
            index: true
        },
        // Strictly PrintSaaS platform subscription fee in integer paise.
        // NEVER mix with customer printing GMV.
        amountPaise: {
            type: Number,
            required: true,
            default: 0,
            min: 0
        },
        billingCycle: {
            type: String,
            enum: ["MONTHLY", "ANNUAL"],
            default: "MONTHLY"
        },
        startDate: {
            type: Date,
            default: Date.now
        },
        currentPeriodStart: {
            type: Date,
            default: Date.now
        },
        currentPeriodEnd: {
            type: Date,
            default: null,
            index: true
        },
        renewalDate: {
            type: Date,
            required: true,
            index: true
        },
        gracePeriodEndsAt: {
            type: Date,
            default: null,
            index: true
        },
        cancelAtPeriodEnd: {
            type: Boolean,
            default: false
        },
        pendingPlan: {
            type: pendingPlanSchema,
            default: null
        },
        gateway: {
            type: gatewayMetadataSchema,
            default: () => ({})
        },
        usage: {
            type: usageSchema,
            default: () => ({})
        },
        paymentHistory: {
            type: [subscriptionPaymentSchema],
            default: []
        }
    },
    { timestamps: true }
);

subscriptionSchema.index({ status: 1, plan: 1 });
subscriptionSchema.index({ status: 1, currentPeriodEnd: 1 });
subscriptionSchema.index({ status: 1, gracePeriodEndsAt: 1 });

export const GRACE_PERIOD_DAYS = 7;

export const PLAN_PRICING_PAISE = {
    FREE: 0,
    FREE_TRIAL: 0,
    BASIC: 49900,      // ₹499/mo
    PRO: 99900,        // ₹999/mo
    ENTERPRISE: 249900 // legacy alias
};

const Subscription = mongoose.model("Subscription", subscriptionSchema);
export default Subscription;
