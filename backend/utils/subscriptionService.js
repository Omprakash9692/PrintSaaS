import crypto from "crypto";
import Subscription, { GRACE_PERIOD_DAYS } from "../models/Subscription.js";
import SubscriptionPlan, { DEFAULT_PLANS, getPlanByCode, normalizePlanCode } from "../models/SubscriptionPlan.js";
import SubscriptionTransaction from "../models/SubscriptionTransaction.js";
import User from "../models/User.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const PLAN_RANK = { FREE: 0, BASIC: 1, PRO: 2 };

export const getPlanRank = (code) => PLAN_RANK[normalizePlanCode(code)] ?? 0;

export const getCurrentPeriodKey = (date = new Date()) => date.toISOString().slice(0, 7);

/**
 * Compute new period end given a starting date and billing cycle.
 */
export const computePeriodEnd = (startDate, billingCycle = "MONTHLY") => {
    const end = new Date(startDate);
    if (billingCycle === "ANNUAL") {
        end.setFullYear(end.getFullYear() + 1);
    } else {
        end.setMonth(end.getMonth() + 1);
    }
    return end;
};

/**
 * Pure helper: calculate checkout amount in integer paise.
 * Supports PURCHASE, RENEWAL, and prorated UPGRADE.
 */
export const calculateCheckoutAmountPaise = ({
    currentSub,
    targetPlan,
    billingCycle = "MONTHLY",
    now = new Date()
}) => {
    const targetPrice = billingCycle === "ANNUAL"
        ? targetPlan.annualPricePaise
        : targetPlan.monthlyPricePaise;

    const currentCode = normalizePlanCode(currentSub?.plan || "FREE");
    const targetCode = normalizePlanCode(targetPlan.code);

    if (targetCode === "FREE") {
        return { type: "DOWNGRADE_SCHEDULED", amountPaise: 0, proratedCreditPaise: 0 };
    }

    const currentRank = getPlanRank(currentCode);
    const targetRank = getPlanRank(targetCode);
    const isCurrentlyPaidActive =
        currentRank > 0 &&
        currentSub?.status === "ACTIVE" &&
        currentSub?.currentPeriodEnd &&
        new Date(currentSub.currentPeriodEnd).getTime() > now.getTime();

    // Immediate Upgrade with remaining-days proration credit
    if (isCurrentlyPaidActive && targetRank > currentRank) {
        const periodStartMs = new Date(currentSub.currentPeriodStart || currentSub.startDate || now).getTime();
        const periodEndMs = new Date(currentSub.currentPeriodEnd).getTime();
        const totalMs = Math.max(DAY_MS, periodEndMs - periodStartMs);
        const remainingMs = Math.max(0, periodEndMs - now.getTime());
        const remainingFraction = Math.min(1, remainingMs / totalMs);
        const proratedCreditPaise = Math.round((currentSub.amountPaise || 0) * remainingFraction);
        const duePaise = Math.max(100, targetPrice - proratedCreditPaise); // minimum ₹1.00
        return { type: "UPGRADE", amountPaise: duePaise, proratedCreditPaise };
    }

    // Renewal (same paid plan, active or in grace period)
    if (targetCode === currentCode && (currentSub?.status === "ACTIVE" || currentSub?.status === "GRACE_PERIOD")) {
        return { type: "RENEWAL", amountPaise: targetPrice, proratedCreditPaise: 0 };
    }

    // New purchase (from FREE / EXPIRED / CANCELLED)
    return { type: "PURCHASE", amountPaise: targetPrice, proratedCreditPaise: 0 };
};

/**
 * Pure helper: evaluate subscription status transitions for expiry & grace period.
 * Returns updated fields without mutating external state.
 */
export const evaluateLifecycleTransition = (sub, now = new Date()) => {
    const planCode = normalizePlanCode(sub.plan);
    const nowMs = now.getTime();
    const periodEnd = sub.currentPeriodEnd || sub.renewalDate;
    const periodEndMs = periodEnd ? new Date(periodEnd).getTime() : 0;

    // FREE plan never expires or enters grace period
    if (planCode === "FREE") {
        return { changed: false, nextStatus: sub.status || "ACTIVE", effectivePlan: "FREE" };
    }

    // Active paid plan passed its period end
    if ((sub.status === "ACTIVE" || sub.status === "TRIALING") && periodEndMs > 0 && nowMs > periodEndMs) {
        if (sub.cancelAtPeriodEnd || sub.pendingPlan?.plan) {
            const fallbackPlan = sub.pendingPlan?.plan ? normalizePlanCode(sub.pendingPlan.plan) : "FREE";
            return {
                changed: true,
                nextStatus: fallbackPlan === "FREE" ? "ACTIVE" : "GRACE_PERIOD",
                nextPlan: fallbackPlan,
                clearPending: true,
                gracePeriodEndsAt: fallbackPlan === "FREE" ? null : new Date(periodEndMs + GRACE_PERIOD_DAYS * DAY_MS),
                effectivePlan: fallbackPlan
            };
        }

        const graceEnd = new Date(periodEndMs + GRACE_PERIOD_DAYS * DAY_MS);
        return {
            changed: true,
            nextStatus: "GRACE_PERIOD",
            gracePeriodEndsAt: graceEnd,
            effectivePlan: planCode // full access retained during grace period
        };
    }

    // Grace period lapsed without renewal
    if (sub.status === "GRACE_PERIOD") {
        const graceMs = sub.gracePeriodEndsAt
            ? new Date(sub.gracePeriodEndsAt).getTime()
            : periodEndMs + GRACE_PERIOD_DAYS * DAY_MS;

        if (nowMs > graceMs) {
            return {
                changed: true,
                nextStatus: "EXPIRED",
                nextPlan: "FREE",
                gracePeriodEndsAt: null,
                effectivePlan: "FREE"
            };
        }
        return { changed: false, nextStatus: "GRACE_PERIOD", effectivePlan: planCode };
    }

    if (sub.status === "EXPIRED" || sub.status === "CANCELLED") {
        return { changed: false, nextStatus: sub.status, effectivePlan: "FREE" };
    }

    return { changed: false, nextStatus: sub.status, effectivePlan: planCode };
};

/**
 * Timing-safe HMAC-SHA256 verification for Razorpay Checkout payment signatures.
 */
export const verifyRazorpayCheckoutSignature = ({ orderId, paymentId, signature, secret }) => {
    if (!orderId || !paymentId || !signature || !secret) return false;
    const expected = crypto
        .createHmac("sha256", secret)
        .update(`${orderId}|${paymentId}`)
        .digest("hex");

    const sigBuf = Buffer.from(String(signature), "utf8");
    const expBuf = Buffer.from(expected, "utf8");
    if (sigBuf.length !== expBuf.length) return false;
    return crypto.timingSafeEqual(sigBuf, expBuf);
};

/**
 * Timing-safe HMAC-SHA256 verification for Razorpay Webhook raw body.
 */
export const verifyRazorpayWebhookSignature = ({ rawBody, signature, webhookSecret }) => {
    if (!rawBody || !signature || !webhookSecret) return false;
    const payload = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), "utf8");
    const expected = crypto
        .createHmac("sha256", webhookSecret)
        .update(payload)
        .digest("hex");

    const sigBuf = Buffer.from(String(signature), "utf8");
    const expBuf = Buffer.from(expected, "utf8");
    if (sigBuf.length !== expBuf.length) return false;
    return crypto.timingSafeEqual(sigBuf, expBuf);
};

/**
 * Ensure every shop has a Subscription document and apply lazy lifecycle checks.
 */
export const getOrCreateShopSubscription = async (shopCode) => {
    const cleanCode = String(shopCode || "").trim().toUpperCase();
    let sub = await Subscription.findOne({ shopCode: cleanCode });

    if (!sub) {
        const shop = await User.findOne({ shopCode: cleanCode }, { _id: 1 }).lean();
        if (!shop) return null;

        const now = new Date();
        const farFuture = new Date(now);
        farFuture.setFullYear(farFuture.getFullYear() + 10);

        sub = await Subscription.create({
            shopCode: cleanCode,
            shopId: shop._id,
            plan: "FREE",
            status: "ACTIVE",
            amountPaise: 0,
            billingCycle: "MONTHLY",
            startDate: now,
            currentPeriodStart: now,
            currentPeriodEnd: farFuture,
            renewalDate: farFuture,
            usage: { periodKey: getCurrentPeriodKey(now), ordersThisMonth: 0, lastResetAt: now }
        });
    }

    // Monthly usage counter reset
    const currentKey = getCurrentPeriodKey();
    let dirty = false;
    if (!sub.usage || sub.usage.periodKey !== currentKey) {
        sub.usage = { periodKey: currentKey, ordersThisMonth: 0, lastResetAt: new Date() };
        dirty = true;
    }

    // Apply lifecycle transition lazily
    const transition = evaluateLifecycleTransition(sub);
    if (transition.changed) {
        sub.status = transition.nextStatus;
        if (transition.nextPlan) {
            sub.plan = transition.nextPlan;
            if (transition.nextPlan === "FREE") sub.amountPaise = 0;
        }
        if (transition.gracePeriodEndsAt !== undefined) {
            sub.gracePeriodEndsAt = transition.gracePeriodEndsAt;
        }
        if (transition.clearPending) {
            sub.pendingPlan = null;
            sub.cancelAtPeriodEnd = false;
        }
        dirty = true;
    }

    if (dirty) {
        await sub.save();
    }

    const effectivePlan = await getPlanByCode(transition.effectivePlan || sub.plan);
    return { subscription: sub, planConfig: effectivePlan };
};

/**
 * Activate or extend a subscription idempotently from a verified SubscriptionTransaction.
 */
export const activateSubscriptionFromTransaction = async (txn, { paymentId, signature = null, webhookEventId = null } = {}) => {
    if (txn.status === "PAID") {
        const existingSub = await Subscription.findOne({ shopCode: txn.shopCode });
        return { subscription: existingSub, alreadyProcessed: true };
    }

    const now = new Date();
    const targetPlan = await getPlanByCode(txn.plan);
    let sub = await Subscription.findOne({ shopCode: txn.shopCode });

    if (!sub) {
        sub = new Subscription({
            shopCode: txn.shopCode,
            shopId: txn.shopId,
            plan: targetPlan.code,
            status: "ACTIVE",
            amountPaise: txn.billingCycle === "ANNUAL" ? targetPlan.annualPricePaise : targetPlan.monthlyPricePaise,
            billingCycle: txn.billingCycle,
            startDate: now,
            currentPeriodStart: now,
            currentPeriodEnd: computePeriodEnd(now, txn.billingCycle),
            renewalDate: computePeriodEnd(now, txn.billingCycle)
        });
    } else {
        const currentEndMs = sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd).getTime() : 0;
        const baseStart = txn.type === "RENEWAL" && currentEndMs > now.getTime()
            ? new Date(currentEndMs)
            : now;

        const newEnd = computePeriodEnd(baseStart, txn.billingCycle);
        sub.plan = targetPlan.code;
        sub.status = "ACTIVE";
        sub.billingCycle = txn.billingCycle;
        sub.amountPaise = txn.billingCycle === "ANNUAL" ? targetPlan.annualPricePaise : targetPlan.monthlyPricePaise;
        sub.currentPeriodStart = txn.type === "RENEWAL" ? (sub.currentPeriodStart || now) : now;
        sub.currentPeriodEnd = newEnd;
        sub.renewalDate = newEnd;
        sub.gracePeriodEndsAt = null;
        sub.cancelAtPeriodEnd = false;
        sub.pendingPlan = null;
    }

    sub.gateway = {
        provider: txn.gatewayProvider,
        subscriptionId: sub.gateway?.subscriptionId || null,
        lastOrderId: txn.gatewayOrderId,
        lastPaymentId: paymentId || txn.gatewayPaymentId
    };

    sub.paymentHistory.push({
        paymentId: paymentId || txn.transactionId,
        amountPaise: txn.amountPaise,
        paidAt: now,
        method: txn.gatewayProvider,
        status: "PAID",
        notes: `${txn.type} - ${txn.plan} (${txn.billingCycle})`
    });

    await sub.save();

    txn.status = "PAID";
    txn.subscriptionId = sub._id;
    txn.gatewayPaymentId = paymentId || txn.gatewayPaymentId;
    if (signature) txn.gatewaySignature = signature;
    if (webhookEventId) txn.webhookEventId = webhookEventId;
    txn.paidAt = now;
    await txn.save();

    return { subscription: sub, alreadyProcessed: false };
};

/**
 * Hourly background sweep for expiring subscriptions and grace-period transitions.
 */
export const processSubscriptionLifecycle = async () => {
    try {
        const now = new Date();
        const candidates = await Subscription.find({
            plan: { $nin: ["FREE", "FREE_TRIAL"] },
            status: { $in: ["ACTIVE", "TRIALING", "GRACE_PERIOD"] },
            $or: [
                { currentPeriodEnd: { $lte: now } },
                { renewalDate: { $lte: now } },
                { gracePeriodEndsAt: { $lte: now } }
            ]
        });

        let transitioned = 0;
        for (const sub of candidates) {
            const result = evaluateLifecycleTransition(sub, now);
            if (!result.changed) continue;

            sub.status = result.nextStatus;
            if (result.nextPlan) {
                sub.plan = result.nextPlan;
                if (result.nextPlan === "FREE") sub.amountPaise = 0;
            }
            if (result.gracePeriodEndsAt !== undefined) {
                sub.gracePeriodEndsAt = result.gracePeriodEndsAt;
            }
            if (result.clearPending) {
                sub.pendingPlan = null;
                sub.cancelAtPeriodEnd = false;
            }
            await sub.save();
            transitioned++;
        }

        if (transitioned > 0) {
            console.log(`🔄 Subscription lifecycle sweep updated ${transitioned} subscription(s).`);
        }
    } catch (err) {
        console.error("⚠️ Subscription lifecycle sweep warning:", err.message);
    }
};
