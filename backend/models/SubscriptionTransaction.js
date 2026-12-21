import mongoose from "mongoose";

/**
 * Standalone immutable ledger strictly for PrintSaaS platform subscription revenue.
 * Customer printing payments (Order.pricing.totalAmountPaise) MUST NEVER be stored here.
 */
const subscriptionTransactionSchema = new mongoose.Schema(
    {
        transactionId: {
            type: String,
            required: true,
            unique: true,
            index: true
        },
        shopCode: {
            type: String,
            required: true,
            uppercase: true,
            trim: true,
            index: true
        },
        shopId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true
        },
        subscriptionId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Subscription",
            default: null
        },
        type: {
            type: String,
            enum: ["PURCHASE", "RENEWAL", "UPGRADE", "DOWNGRADE_SCHEDULED", "REFUND"],
            required: true
        },
        plan: {
            type: String,
            enum: ["FREE", "BASIC", "PRO"],
            required: true
        },
        previousPlan: {
            type: String,
            default: null
        },
        billingCycle: {
            type: String,
            enum: ["MONTHLY", "ANNUAL"],
            default: "MONTHLY"
        },
        // Strictly integer paise
        amountPaise: {
            type: Number,
            required: true,
            min: 0
        },
        currency: {
            type: String,
            default: "INR"
        },
        status: {
            type: String,
            enum: ["CREATED", "PAID", "FAILED", "REFUNDED"],
            default: "CREATED",
            index: true
        },
        gatewayProvider: {
            type: String,
            enum: ["RAZORPAY", "MOCK"],
            default: "RAZORPAY"
        },
        gatewayOrderId: {
            type: String,
            default: null,
            index: true
        },
        gatewayPaymentId: {
            type: String,
            default: null,
            index: true
        },
        gatewaySignature: {
            type: String,
            default: null
        },
        webhookEventId: {
            type: String,
            unique: true,
            sparse: true,
            default: undefined
        },
        paidAt: {
            type: Date,
            default: null
        },
        failureReason: {
            type: String,
            default: null
        },
        metadata: {
            type: mongoose.Schema.Types.Mixed,
            default: {}
        }
    },
    { timestamps: true }
);

subscriptionTransactionSchema.index({ shopCode: 1, createdAt: -1 });
subscriptionTransactionSchema.index({ status: 1, paidAt: -1 });

const SubscriptionTransaction = mongoose.model("SubscriptionTransaction", subscriptionTransactionSchema);
export default SubscriptionTransaction;
