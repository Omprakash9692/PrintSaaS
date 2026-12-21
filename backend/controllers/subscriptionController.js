import crypto from "crypto";
import Subscription, { GRACE_PERIOD_DAYS } from "../models/Subscription.js";
import SubscriptionPlan, { getPlanByCode, normalizePlanCode } from "../models/SubscriptionPlan.js";
import SubscriptionTransaction from "../models/SubscriptionTransaction.js";
import PrintAgent from "../models/PrintAgent.js";
import User from "../models/User.js";
import { getRazorpayInstance, getRazorpayKeyId, isRazorpayConfigured } from "../config/razorpay.js";
import {
    calculateCheckoutAmountPaise,
    getOrCreateShopSubscription,
    getPlanRank,
    activateSubscriptionFromTransaction,
    verifyRazorpayCheckoutSignature,
    verifyRazorpayWebhookSignature
} from "../utils/subscriptionService.js";

/**
 * GET /api/subscriptions/plans
 * Public/shop catalog of active SaaS plans.
 */
export const getPlans = async (req, res) => {
    try {
        const plans = await SubscriptionPlan.find({ isActive: true }).sort({ sortOrder: 1 }).lean();
        return res.status(200).json({ plans });
    } catch (error) {
        console.error("getPlans error:", error);
        return res.status(500).json({ message: "Failed to load subscription plans" });
    }
};

/**
 * GET /api/subscriptions/me
 * Shop owner's current subscription, limits, usage, grace period countdown.
 */
export const getMySubscription = async (req, res) => {
    try {
        const shopCode = req.user.shopCode;
        const result = await getOrCreateShopSubscription(shopCode);
        if (!result) {
            return res.status(404).json({ message: "Shop not found" });
        }

        const { subscription, planConfig } = result;
        const activeAgentsCount = await PrintAgent.countDocuments({ shopCode, active: true });

        const now = Date.now();
        const graceDaysRemaining = subscription.status === "GRACE_PERIOD" && subscription.gracePeriodEndsAt
            ? Math.max(0, Math.ceil((new Date(subscription.gracePeriodEndsAt).getTime() - now) / (24 * 60 * 60 * 1000)))
            : 0;

        return res.status(200).json({
            subscription: {
                shopCode: subscription.shopCode,
                plan: normalizePlanCode(subscription.plan),
                status: subscription.status,
                billingCycle: subscription.billingCycle,
                amountPaise: subscription.amountPaise,
                currentPeriodStart: subscription.currentPeriodStart,
                currentPeriodEnd: subscription.currentPeriodEnd || subscription.renewalDate,
                renewalDate: subscription.renewalDate,
                gracePeriodEndsAt: subscription.gracePeriodEndsAt,
                graceDaysRemaining,
                cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
                pendingPlan: subscription.pendingPlan,
                usage: {
                    periodKey: subscription.usage?.periodKey,
                    ordersThisMonth: subscription.usage?.ordersThisMonth || 0,
                    activeAgents: activeAgentsCount
                }
            },
            planConfig,
            gracePolicyDays: GRACE_PERIOD_DAYS
        });
    } catch (error) {
        console.error("getMySubscription error:", error);
        return res.status(500).json({ message: "Failed to load subscription status" });
    }
};

/**
 * POST /api/subscriptions/checkout
 * Create a PrintSaaS platform subscription checkout order (PURCHASE / RENEWAL / UPGRADE).
 * Strictly uses platform Razorpay credentials — NEVER shop BYOK keys.
 */
export const createSubscriptionCheckout = async (req, res) => {
    try {
        const shopCode = req.user.shopCode;
        const { plan: requestedPlan, billingCycle = "MONTHLY" } = req.body;

        const targetCode = normalizePlanCode(requestedPlan);
        const cycle = billingCycle === "ANNUAL" ? "ANNUAL" : "MONTHLY";

        if (!["BASIC", "PRO"].includes(targetCode)) {
            return res.status(400).json({
                message: "Select a paid plan (BASIC or PRO) for checkout. Use /downgrade to switch to FREE."
            });
        }

        const targetPlan = await SubscriptionPlan.findOne({ code: targetCode, isActive: true }).lean();
        if (!targetPlan) {
            return res.status(404).json({ message: "Selected subscription plan is not available" });
        }

        const shop = await User.findOne({ shopCode }, { _id: 1, shopName: 1, email: 1 }).lean();
        if (!shop) return res.status(404).json({ message: "Shop not found" });

        const { subscription: currentSub } = await getOrCreateShopSubscription(shopCode);
        const pricing = calculateCheckoutAmountPaise({
            currentSub,
            targetPlan,
            billingCycle: cycle
        });

        const transactionId = `SUBTXN-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
        const platformRzp = getRazorpayInstance();
        const isProd = process.env.NODE_ENV === "production";

        let gatewayProvider = "RAZORPAY";
        let gatewayOrderId = null;
        let isMock = false;

        if (platformRzp) {
            const rzpOrder = await platformRzp.orders.create({
                amount: pricing.amountPaise,
                currency: "INR",
                receipt: transactionId,
                notes: {
                    type: "PRINTSAAS_SUBSCRIPTION",
                    transactionId,
                    shopCode,
                    plan: targetCode,
                    billingCycle: cycle
                }
            });
            gatewayOrderId = rzpOrder.id;
        } else if (!isProd) {
            gatewayProvider = "MOCK";
            gatewayOrderId = `mock_sub_ord_${crypto.randomBytes(6).toString("hex")}`;
            isMock = true;
        } else {
            return res.status(503).json({
                message: "Platform subscription payment gateway is not configured."
            });
        }

        const txn = await SubscriptionTransaction.create({
            transactionId,
            shopCode,
            shopId: shop._id,
            subscriptionId: currentSub?._id || null,
            type: pricing.type,
            plan: targetCode,
            previousPlan: normalizePlanCode(currentSub?.plan || "FREE"),
            billingCycle: cycle,
            amountPaise: pricing.amountPaise,
            currency: "INR",
            status: "CREATED",
            gatewayProvider,
            gatewayOrderId,
            metadata: { proratedCreditPaise: pricing.proratedCreditPaise }
        });

        return res.status(201).json({
            transaction: {
                transactionId: txn.transactionId,
                type: txn.type,
                plan: txn.plan,
                billingCycle: txn.billingCycle,
                amountPaise: txn.amountPaise,
                amount: Number((txn.amountPaise / 100).toFixed(2)),
                proratedCreditPaise: pricing.proratedCreditPaise,
                status: txn.status
            },
            payment: {
                provider: gatewayProvider,
                keyId: isMock ? null : getRazorpayKeyId(),
                razorpayOrderId: gatewayOrderId,
                amountPaise: txn.amountPaise,
                currency: "INR",
                isMock
            }
        });
    } catch (error) {
        console.error("createSubscriptionCheckout error:", error);
        return res.status(500).json({ message: "Failed to initiate subscription checkout" });
    }
};

/**
 * POST /api/subscriptions/verify
 * Verify Razorpay Checkout signature (or dev-only mock) and activate subscription.
 */
export const verifySubscriptionPayment = async (req, res) => {
    try {
        const shopCode = req.user.shopCode;
        const {
            transactionId,
            razorpay_order_id,
            razorpay_payment_id,
            razorpay_signature,
            isMock = false
        } = req.body;

        if (!transactionId && !razorpay_order_id) {
            return res.status(400).json({ message: "transactionId or razorpay_order_id is required" });
        }

        const query = { shopCode };
        if (transactionId) query.transactionId = transactionId;
        else query.gatewayOrderId = razorpay_order_id;

        const txn = await SubscriptionTransaction.findOne(query);
        if (!txn) {
            return res.status(404).json({ message: "Subscription transaction not found" });
        }

        if (txn.status === "PAID") {
            const sub = await Subscription.findOne({ shopCode });
            return res.status(200).json({ message: "Subscription already activated", subscription: sub, transaction: txn });
        }

        if (txn.gatewayProvider === "MOCK" || isMock) {
            if (process.env.NODE_ENV === "production") {
                return res.status(403).json({ message: "Mock verification is disabled in production." });
            }
            if (txn.gatewayProvider !== "MOCK") {
                return res.status(400).json({ message: "Cannot use mock verification on a live gateway transaction." });
            }
        } else {
            const secret = process.env.RAZORPAY_KEY_SECRET?.trim();
            const valid = verifyRazorpayCheckoutSignature({
                orderId: txn.gatewayOrderId,
                paymentId: razorpay_payment_id,
                signature: razorpay_signature,
                secret
            });

            if (!valid) {
                txn.status = "FAILED";
                txn.failureReason = "Invalid Razorpay payment signature";
                await txn.save();
                return res.status(400).json({ message: "Payment verification failed: invalid signature" });
            }
        }

        const { subscription } = await activateSubscriptionFromTransaction(txn, {
            paymentId: razorpay_payment_id || `mock_sub_pay_${Date.now()}`,
            signature: razorpay_signature || null
        });

        return res.status(200).json({
            message: `Subscription activated on ${subscription.plan} plan`,
            subscription,
            transaction: txn
        });
    } catch (error) {
        console.error("verifySubscriptionPayment error:", error);
        return res.status(500).json({ message: "Failed to verify subscription payment" });
    }
};

/**
 * POST /api/subscriptions/downgrade
 * Schedule a downgrade for the end of the current paid billing cycle.
 */
export const scheduleDowngrade = async (req, res) => {
    try {
        const shopCode = req.user.shopCode;
        const targetCode = normalizePlanCode(req.body.plan);
        const targetCycle = req.body.billingCycle === "ANNUAL" ? "ANNUAL" : "MONTHLY";

        const { subscription } = await getOrCreateShopSubscription(shopCode);
        const currentCode = normalizePlanCode(subscription.plan);

        if (getPlanRank(targetCode) >= getPlanRank(currentCode)) {
            return res.status(400).json({
                message: "Use checkout to upgrade or renew. Downgrade applies only to a lower tier."
            });
        }

        const effectiveAt = subscription.currentPeriodEnd || subscription.renewalDate || new Date();
        subscription.pendingPlan = {
            plan: targetCode,
            billingCycle: targetCycle,
            effectiveAt
        };
        await subscription.save();

        await SubscriptionTransaction.create({
            transactionId: `SUBTXN-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
            shopCode,
            shopId: subscription.shopId,
            subscriptionId: subscription._id,
            type: "DOWNGRADE_SCHEDULED",
            plan: targetCode,
            previousPlan: currentCode,
            billingCycle: targetCycle,
            amountPaise: 0,
            status: "PAID",
            gatewayProvider: "MOCK",
            paidAt: new Date(),
            metadata: { effectiveAt }
        });

        return res.status(200).json({
            message: `Downgrade to ${targetCode} scheduled for ${new Date(effectiveAt).toLocaleDateString()}`,
            subscription
        });
    } catch (error) {
        console.error("scheduleDowngrade error:", error);
        return res.status(500).json({ message: "Failed to schedule downgrade" });
    }
};

/**
 * POST /api/subscriptions/cancel
 * Cancel renewal at period end (shop keeps access until currentPeriodEnd).
 */
export const cancelSubscription = async (req, res) => {
    try {
        const shopCode = req.user.shopCode;
        const { subscription } = await getOrCreateShopSubscription(shopCode);

        if (normalizePlanCode(subscription.plan) === "FREE") {
            return res.status(400).json({ message: "Free plan cannot be cancelled." });
        }

        subscription.cancelAtPeriodEnd = true;
        await subscription.save();

        return res.status(200).json({
            message: "Subscription will not renew at the end of the current billing period.",
            subscription
        });
    } catch (error) {
        console.error("cancelSubscription error:", error);
        return res.status(500).json({ message: "Failed to cancel subscription" });
    }
};

/**
 * GET /api/subscriptions/transactions
 * Shop owner's own subscription billing history.
 */
export const getMySubscriptionTransactions = async (req, res) => {
    try {
        const shopCode = req.user.shopCode;
        const transactions = await SubscriptionTransaction.find({ shopCode })
            .sort({ createdAt: -1 })
            .limit(100)
            .lean();

        return res.status(200).json({
            count: transactions.length,
            transactions
        });
    } catch (error) {
        console.error("getMySubscriptionTransactions error:", error);
        return res.status(500).json({ message: "Failed to load subscription transactions" });
    }
};

/**
 * POST /api/subscriptions/webhook
 * Raw-body Razorpay webhook receiver with timing-safe HMAC verification & idempotency.
 */
export const handleSubscriptionWebhook = async (req, res) => {
    try {
        const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
        const signature = req.headers["x-razorpay-signature"];
        const eventId = req.headers["x-razorpay-event-id"] || null;

        if (!webhookSecret) {
            return res.status(503).json({ message: "Webhook secret not configured" });
        }

        const rawBody = req.rawBody || req.body;
        const valid = verifyRazorpayWebhookSignature({ rawBody, signature, webhookSecret });
        if (!valid) {
            return res.status(400).json({ message: "Invalid webhook signature" });
        }

        const event = Buffer.isBuffer(rawBody) ? JSON.parse(rawBody.toString("utf8")) : rawBody;
        const eventType = event?.event;

        // Idempotency check on eventId
        if (eventId) {
            const alreadyHandled = await SubscriptionTransaction.findOne({ webhookEventId: eventId }).lean();
            if (alreadyHandled) {
                return res.status(200).json({ received: true, duplicate: true });
            }
        }

        if (eventType === "payment.captured" || eventType === "order.paid") {
            const paymentEntity = event?.payload?.payment?.entity;
            const orderId = paymentEntity?.order_id || event?.payload?.order?.entity?.id;
            const paymentId = paymentEntity?.id || null;

            if (orderId) {
                const txn = await SubscriptionTransaction.findOne({ gatewayOrderId: orderId });
                if (txn) {
                    await activateSubscriptionFromTransaction(txn, {
                        paymentId,
                        webhookEventId: eventId || undefined
                    });
                }
            }
        } else if (eventType === "payment.failed") {
            const paymentEntity = event?.payload?.payment?.entity;
            const orderId = paymentEntity?.order_id;
            if (orderId) {
                await SubscriptionTransaction.updateOne(
                    { gatewayOrderId: orderId, status: "CREATED" },
                    {
                        $set: {
                            status: "FAILED",
                            failureReason: paymentEntity?.error_description || "Payment failed",
                            ...(eventId ? { webhookEventId: eventId } : {})
                        }
                    }
                );
            }
        } else if (eventType === "subscription.halted" || eventType === "subscription.cancelled") {
            const subId = event?.payload?.subscription?.entity?.id;
            if (subId) {
                await Subscription.updateOne(
                    { "gateway.subscriptionId": subId },
                    { $set: { status: eventType === "subscription.halted" ? "PAST_DUE" : "CANCELLED" } }
                );
            }
        }

        return res.status(200).json({ received: true });
    } catch (error) {
        console.error("handleSubscriptionWebhook error:", error);
        return res.status(500).json({ message: "Webhook processing error" });
    }
};
