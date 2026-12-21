import PrintAgent from "../models/PrintAgent.js";
import { getOrCreateShopSubscription } from "../utils/subscriptionService.js";

/**
 * Express middleware: gate a shop-owner endpoint behind a plan feature flag.
 */
export const requireFeature = (featureKey, label = null) => {
    return async (req, res, next) => {
        try {
            const shopCode = req.user?.shopCode;
            if (!shopCode) {
                return res.status(403).json({ message: "Shop context required" });
            }

            const result = await getOrCreateShopSubscription(shopCode);
            if (!result) return next();

            const { subscription, planConfig } = result;
            const allowed = Boolean(planConfig?.features?.[featureKey]);

            if (!allowed) {
                return res.status(403).json({
                    message: `${label || featureKey} is not included in your current ${planConfig.name} plan. Please upgrade to unlock this feature.`,
                    code: "PLAN_FEATURE_LOCKED",
                    currentPlan: subscription.plan,
                    requiredFeature: featureKey,
                    upgradeUrl: "/subscription"
                });
            }

            req.subscription = subscription;
            req.planConfig = planConfig;
            next();
        } catch (err) {
            console.error("requireFeature error:", err);
            next();
        }
    };
};

/**
 * Check whether a shop can register another active print agent.
 */
export const canRegisterAnotherAgent = async (shopCode) => {
    const result = await getOrCreateShopSubscription(shopCode);
    if (!result) return { allowed: true };

    const { subscription, planConfig } = result;
    const activeAgentsCount = await PrintAgent.countDocuments({ shopCode, active: true });
    const maxAgents = planConfig?.limits?.maxAgents ?? 1;

    if (activeAgentsCount >= maxAgents) {
        return {
            allowed: false,
            currentCount: activeAgentsCount,
            limit: maxAgents,
            currentPlan: subscription.plan,
            planName: planConfig.name
        };
    }

    return { allowed: true, currentCount: activeAgentsCount, limit: maxAgents };
};

/**
 * Check whether a shop can accept a new customer order (monthly order & docs-per-order limits).
 * Note: Existing already-paid orders are NEVER blocked from printing.
 */
export const canCreateOrderForShop = async (shopCode, docsCount = 1) => {
    const result = await getOrCreateShopSubscription(shopCode);
    if (!result) return { allowed: true };

    const { subscription, planConfig } = result;
    const maxMonthlyOrders = planConfig?.limits?.maxMonthlyOrders ?? 100;
    const maxDocsPerOrder = planConfig?.limits?.maxDocsPerOrder ?? 2;

    if (docsCount > maxDocsPerOrder) {
        return {
            allowed: false,
            reason: `This shop's ${planConfig.name} plan supports up to ${maxDocsPerOrder} PDF(s) per order.`,
            code: "DOCS_PER_ORDER_LIMIT",
            limit: maxDocsPerOrder,
            currentPlan: subscription.plan
        };
    }

    const used = subscription.usage?.ordersThisMonth || 0;
    if (used >= maxMonthlyOrders) {
        return {
            allowed: false,
            reason: `This shop has reached its monthly limit of ${maxMonthlyOrders} orders on the ${planConfig.name} plan.`,
            code: "MONTHLY_ORDER_LIMIT",
            limit: maxMonthlyOrders,
            used,
            currentPlan: subscription.plan
        };
    }

    return { allowed: true, subscription, planConfig };
};
