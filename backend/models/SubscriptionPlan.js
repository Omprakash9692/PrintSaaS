import mongoose from "mongoose";

const planLimitsSchema = new mongoose.Schema(
    {
        maxAgents: { type: Number, default: 1, min: 1 },
        maxPrintersPerAgent: { type: Number, default: 1, min: 1 },
        maxMonthlyOrders: { type: Number, default: 100, min: 1 },
        maxDocsPerOrder: { type: Number, default: 2, min: 1 }
    },
    { _id: false }
);

const planFeaturesSchema = new mongoose.Schema(
    {
        allowColorPrinting: { type: Boolean, default: true },
        allowDuplexPrinting: { type: Boolean, default: true },
        allowMultiPdfOrders: { type: Boolean, default: true },
        allowShopAnalytics: { type: Boolean, default: false },
        allowDirectRazorpay: { type: Boolean, default: false },
        allowCustomPricing: { type: Boolean, default: true }
    },
    { _id: false }
);

const subscriptionPlanSchema = new mongoose.Schema(
    {
        code: {
            type: String,
            enum: ["FREE", "BASIC", "PRO"],
            required: true,
            unique: true,
            uppercase: true,
            trim: true,
            index: true
        },
        name: { type: String, required: true, trim: true },
        description: { type: String, default: "", trim: true },
        // Strictly integer paise (1 INR = 100 paise)
        monthlyPricePaise: { type: Number, required: true, min: 0 },
        annualPricePaise: { type: Number, required: true, min: 0 },
        isActive: { type: Boolean, default: true },
        isDefault: { type: Boolean, default: false },
        sortOrder: { type: Number, default: 0 },
        limits: { type: planLimitsSchema, default: () => ({}) },
        features: { type: planFeaturesSchema, default: () => ({}) },
        razorpayPlanIdMonthly: { type: String, default: null },
        razorpayPlanIdAnnual: { type: String, default: null }
    },
    { timestamps: true }
);

export const DEFAULT_PLANS = [
    {
        code: "FREE",
        name: "Free Starter",
        description: "Get started with 1 print agent and essential counter printing.",
        monthlyPricePaise: 0,
        annualPricePaise: 0,
        isActive: true,
        isDefault: true,
        sortOrder: 1,
        limits: {
            maxAgents: 1,
            maxPrintersPerAgent: 1,
            maxMonthlyOrders: 100,
            maxDocsPerOrder: 2
        },
        features: {
            allowColorPrinting: true,
            allowDuplexPrinting: true,
            allowMultiPdfOrders: true,
            allowShopAnalytics: false,
            allowDirectRazorpay: false,
            allowCustomPricing: true
        }
    },
    {
        code: "BASIC",
        name: "Basic Shop",
        description: "For growing print shops needing analytics, direct Razorpay, and multiple agents.",
        monthlyPricePaise: 49900,   // ₹499/mo
        annualPricePaise: 499000,   // ₹4,990/yr (2 months free)
        isActive: true,
        isDefault: false,
        sortOrder: 2,
        limits: {
            maxAgents: 3,
            maxPrintersPerAgent: 3,
            maxMonthlyOrders: 1500,
            maxDocsPerOrder: 10
        },
        features: {
            allowColorPrinting: true,
            allowDuplexPrinting: true,
            allowMultiPdfOrders: true,
            allowShopAnalytics: true,
            allowDirectRazorpay: true,
            allowCustomPricing: true
        }
    },
    {
        code: "PRO",
        name: "Pro Multi-Counter",
        description: "High-volume commercial tier with multi-counter fleets and maximum quotas.",
        monthlyPricePaise: 99900,   // ₹999/mo
        annualPricePaise: 999000,   // ₹9,990/yr (2 months free)
        isActive: true,
        isDefault: false,
        sortOrder: 3,
        limits: {
            maxAgents: 10,
            maxPrintersPerAgent: 10,
            maxMonthlyOrders: 10000,
            maxDocsPerOrder: 25
        },
        features: {
            allowColorPrinting: true,
            allowDuplexPrinting: true,
            allowMultiPdfOrders: true,
            allowShopAnalytics: true,
            allowDirectRazorpay: true,
            allowCustomPricing: true
        }
    }
];

export const seedDefaultPlans = async () => {
    for (const plan of DEFAULT_PLANS) {
        await SubscriptionPlan.findOneAndUpdate(
            { code: plan.code },
            { $setOnInsert: plan },
            { upsert: true, returnDocument: "after" }
        );
    }
};

export const getPlanByCode = async (code) => {
    const normalized = normalizePlanCode(code);
    const plan = await SubscriptionPlan.findOne({ code: normalized }).lean();
    if (plan) return plan;
    return DEFAULT_PLANS.find((p) => p.code === normalized) || DEFAULT_PLANS[0];
};

export const normalizePlanCode = (code) => {
    const upper = String(code || "FREE").trim().toUpperCase();
    if (upper === "FREE_TRIAL" || upper === "FREE") return "FREE";
    if (upper === "BASIC") return "BASIC";
    if (upper === "PRO" || upper === "ENTERPRISE") return "PRO";
    return "FREE";
};

const SubscriptionPlan = mongoose.model("SubscriptionPlan", subscriptionPlanSchema);
export default SubscriptionPlan;
