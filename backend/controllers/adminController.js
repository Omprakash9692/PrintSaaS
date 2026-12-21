import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import User from "../models/User.js";
import Order from "../models/Order.js";
import PrintAgent from "../models/PrintAgent.js";
import ShopSettings from "../models/ShopSettings.js";
import Subscription, { PLAN_PRICING_PAISE } from "../models/Subscription.js";
import SubscriptionPlan, { seedDefaultPlans } from "../models/SubscriptionPlan.js";
import SubscriptionTransaction from "../models/SubscriptionTransaction.js";
import AdminAuditLog, { recordAdminAudit } from "../models/AdminAuditLog.js";
import SupportTicket from "../models/SupportTicket.js";

const AGENT_ONLINE_THRESHOLD_MS = 5 * 60 * 1000; // 5 minutes

/**
 * POST /api/admin/auth/login
 * Authenticate PLATFORM_ADMIN or SUPPORT_ADMIN only.
 */
export const adminLogin = async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({ message: "Email and password are required" });
        }

        const user = await User.findOne({ email: email.trim().toLowerCase() });
        if (!user) {
            return res.status(401).json({ message: "Invalid admin credentials" });
        }

        if (!["PLATFORM_ADMIN", "SUPPORT_ADMIN"].includes(user.role)) {
            return res.status(403).json({
                message: "Forbidden: This portal is restricted to platform administrators"
            });
        }

        if (user.status === "SUSPENDED") {
            return res.status(403).json({ message: "Administrator account is suspended" });
        }

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(401).json({ message: "Invalid admin credentials" });
        }

        user.lastLoginAt = new Date();
        await user.save();

        const token = jwt.sign(
            { id: user._id, role: user.role, email: user.email },
            process.env.JWT_SECRET,
            { expiresIn: "12h" }
        );

        await AdminAuditLog.create({
            adminId: user._id,
            adminEmail: user.email,
            adminRole: user.role,
            action: "ADMIN_LOGIN",
            targetType: "SYSTEM",
            targetId: user._id.toString(),
            details: { email: user.email },
            ipAddress: req.ip || req.headers?.["x-forwarded-for"] || null,
            userAgent: req.headers?.["user-agent"] || null
        });

        return res.status(200).json({
            message: "Admin login successful",
            token,
            admin: {
                id: user._id,
                name: user.ownerName,
                email: user.email,
                role: user.role
            }
        });
    } catch (error) {
        console.error("adminLogin error:", error);
        return res.status(500).json({ message: "Internal server error" });
    }
};

/**
 * GET /api/admin/overview
 * Executive platform overview. Strictly separates Customer Printing GMV
 * from PrintSaaS Platform Subscription Revenue.
 */
export const getPlatformOverview = async (req, res) => {
    try {
        const now = new Date();
        const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const onlineCutoff = new Date(now.getTime() - AGENT_ONLINE_THRESHOLD_MS);

        const [
            shopStatsAgg,
            agentStatsAgg,
            orderStatsAgg,
            subscriptionStatsAgg,
            openTicketsCount
        ] = await Promise.all([
            User.aggregate([
                { $match: { role: "SHOP_OWNER" } },
                {
                    $group: {
                        _id: "$status",
                        count: { $sum: 1 }
                    }
                }
            ]),
            PrintAgent.aggregate([
                {
                    $group: {
                        _id: null,
                        totalAgents: { $sum: 1 },
                        activeAgents: { $sum: { $cond: ["$active", 1, 0] } },
                        onlineAgents: {
                            $sum: {
                                $cond: [
                                    { $and: ["$active", { $gte: ["$lastSeenAt", onlineCutoff] }] },
                                    1,
                                    0
                                ]
                            }
                        },
                        totalPrinters: { $sum: { $size: { $ifNull: ["$printers", []] } } }
                    }
                }
            ]),
            Order.aggregate([
                {
                    $group: {
                        _id: null,
                        totalOrders: { $sum: 1 },
                        ordersToday: {
                            $sum: { $cond: [{ $gte: ["$createdAt", startOfDay] }, 1, 0] }
                        },
                        paidOrders: {
                            $sum: { $cond: [{ $eq: ["$paymentStatus", "PAID"] }, 1, 0] }
                        },
                        completedOrders: {
                            $sum: { $cond: [{ $eq: ["$status", "COMPLETED"] }, 1, 0] }
                        },
                        failedOrders: {
                            $sum: { $cond: [{ $eq: ["$status", "PRINT_FAILED"] }, 1, 0] }
                        },
                        // Customer GMV belongs to shops — NEVER counted as PrintSaaS revenue
                        customerGmvPaise: {
                            $sum: {
                                $cond: [
                                    { $eq: ["$paymentStatus", "PAID"] },
                                    { $ifNull: ["$pricing.totalAmountPaise", 0] },
                                    0
                                ]
                            }
                        }
                    }
                }
            ]),
            Subscription.aggregate([
                {
                    $group: {
                        _id: null,
                        totalSubscriptions: { $sum: 1 },
                        activeSubscriptions: {
                            $sum: { $cond: [{ $in: ["$status", ["ACTIVE", "TRIALING"]] }, 1, 0] }
                        },
                        // Strictly PrintSaaS Platform MRR from active subscriptions
                        platformMrrPaise: {
                            $sum: {
                                $cond: [
                                    { $eq: ["$status", "ACTIVE"] },
                                    {
                                        $cond: [
                                            { $eq: ["$billingCycle", "ANNUAL"] },
                                            { $divide: ["$amountPaise", 12] },
                                            "$amountPaise"
                                        ]
                                    },
                                    0
                                ]
                            }
                        }
                    }
                }
            ]),
            SupportTicket.countDocuments({ status: { $in: ["OPEN", "IN_PROGRESS"] } })
        ]);

        const shopsByStatus = { ACTIVE: 0, PENDING_APPROVAL: 0, SUSPENDED: 0, REJECTED: 0 };
        let totalShops = 0;
        for (const row of shopStatsAgg) {
            const key = row._id || "ACTIVE";
            shopsByStatus[key] = (shopsByStatus[key] || 0) + row.count;
            totalShops += row.count;
        }

        const agents = agentStatsAgg[0] || {
            totalAgents: 0,
            activeAgents: 0,
            onlineAgents: 0,
            totalPrinters: 0
        };
        const orders = orderStatsAgg[0] || {
            totalOrders: 0,
            ordersToday: 0,
            paidOrders: 0,
            completedOrders: 0,
            failedOrders: 0,
            customerGmvPaise: 0
        };
        const subs = subscriptionStatsAgg[0] || {
            totalSubscriptions: 0,
            activeSubscriptions: 0,
            platformMrrPaise: 0
        };

        const isFullAdmin = req.user.role === "PLATFORM_ADMIN";

        return res.status(200).json({
            shops: {
                total: totalShops,
                ...shopsByStatus
            },
            agents: {
                total: agents.totalAgents,
                active: agents.activeAgents,
                online: agents.onlineAgents,
                offline: Math.max(0, agents.activeAgents - agents.onlineAgents),
                totalPrinters: agents.totalPrinters
            },
            orders: {
                total: orders.totalOrders,
                today: orders.ordersToday,
                paid: orders.paidOrders,
                completed: orders.completedOrders,
                failed: orders.failedOrders,
                failureRatePercent: orders.paidOrders > 0
                    ? Number(((orders.failedOrders / orders.paidOrders) * 100).toFixed(2))
                    : 0
            },
            financials: isFullAdmin
                ? {
                    // Explicit separation between Shop Customer GMV and PrintSaaS Platform Revenue
                    customerPrintingGmvPaise: Math.round(orders.customerGmvPaise),
                    customerPrintingGmv: Number((orders.customerGmvPaise / 100).toFixed(2)),
                    platformSubscriptionMrrPaise: Math.round(subs.platformMrrPaise),
                    platformSubscriptionMrr: Number((subs.platformMrrPaise / 100).toFixed(2)),
                    activeSubscriptions: subs.activeSubscriptions,
                    totalSubscriptions: subs.totalSubscriptions,
                    note: "Customer printing GMV flows directly to shops and is excluded from PrintSaaS platform revenue."
                }
                : null,
            support: {
                openTickets: openTicketsCount
            }
        });
    } catch (error) {
        console.error("getPlatformOverview error:", error);
        return res.status(500).json({ message: "Failed to load platform overview" });
    }
};

/**
 * GET /api/admin/shops
 * Paginated list of shops with agent counts and order metrics.
 */
export const listShops = async (req, res) => {
    try {
        const { status, search, page = 1, limit = 25 } = req.query;
        const match = { role: "SHOP_OWNER" };

        if (status && status !== "ALL") {
            match.status = status;
        }
        if (search && search.trim()) {
            const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            match.$or = [
                { shopName: new RegExp(escaped, "i") },
                { ownerName: new RegExp(escaped, "i") },
                { email: new RegExp(escaped, "i") },
                { shopCode: new RegExp(escaped, "i") }
            ];
        }

        const skip = (Math.max(1, parseInt(page, 10)) - 1) * Math.min(100, Math.max(1, parseInt(limit, 10)));
        const pageSize = Math.min(100, Math.max(1, parseInt(limit, 10)));

        const [shops, total] = await Promise.all([
            User.find(match, { password: 0 })
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(pageSize)
                .lean(),
            User.countDocuments(match)
        ]);

        const shopCodes = shops.map((s) => s.shopCode).filter(Boolean);

        const [agentCounts, orderCounts, subscriptions] = await Promise.all([
            PrintAgent.aggregate([
                { $match: { shopCode: { $in: shopCodes } } },
                {
                    $group: {
                        _id: "$shopCode",
                        totalAgents: { $sum: 1 },
                        onlineAgents: {
                            $sum: {
                                $cond: [
                                    {
                                        $and: [
                                            "$active",
                                            { $gte: ["$lastSeenAt", new Date(Date.now() - AGENT_ONLINE_THRESHOLD_MS)] }
                                        ]
                                    },
                                    1,
                                    0
                                ]
                            }
                        }
                    }
                }
            ]),
            Order.aggregate([
                { $match: { shopCode: { $in: shopCodes }, paymentStatus: "PAID" } },
                {
                    $group: {
                        _id: "$shopCode",
                        paidOrders: { $sum: 1 },
                        gmvPaise: { $sum: { $ifNull: ["$pricing.totalAmountPaise", 0] } }
                    }
                }
            ]),
            Subscription.find({ shopCode: { $in: shopCodes } }).lean()
        ]);

        const agentMap = Object.fromEntries(agentCounts.map((a) => [a._id, a]));
        const orderMap = Object.fromEntries(orderCounts.map((o) => [o._id, o]));
        const subMap = Object.fromEntries(subscriptions.map((s) => [s.shopCode, s]));

        const enriched = shops.map((shop) => {
            const sub = subMap[shop.shopCode];
            return {
                ...shop,
                agentsCount: agentMap[shop.shopCode]?.totalAgents || 0,
                onlineAgentsCount: agentMap[shop.shopCode]?.onlineAgents || 0,
                paidOrdersCount: orderMap[shop.shopCode]?.paidOrders || 0,
                customerGmvPaise: req.user.role === "PLATFORM_ADMIN" ? (orderMap[shop.shopCode]?.gmvPaise || 0) : undefined,
                subscription: req.user.role === "PLATFORM_ADMIN" && sub
                    ? { plan: sub.plan, status: sub.status, amountPaise: sub.amountPaise, renewalDate: sub.renewalDate }
                    : null
            };
        });

        return res.status(200).json({
            shops: enriched,
            pagination: { total, page: parseInt(page, 10), limit: pageSize }
        });
    } catch (error) {
        console.error("listShops error:", error);
        return res.status(500).json({ message: "Failed to list shops" });
    }
};

/**
 * POST /api/admin/shops
 * PLATFORM_ADMIN: Register a new shop directly.
 */
export const createShopByAdmin = async (req, res) => {
    try {
        const { shopName, ownerName, email, password, plan = "BASIC", status = "ACTIVE" } = req.body;
        if (!shopName || !ownerName || !email || !password) {
            return res.status(400).json({ message: "shopName, ownerName, email, and password are required" });
        }

        const existing = await User.findOne({ email: email.trim().toLowerCase() });
        if (existing) {
            return res.status(400).json({ message: "A user with this email already exists" });
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        const shopCode = crypto.randomBytes(4).toString("hex").toUpperCase();

        const shop = await User.create({
            shopName,
            ownerName,
            email: email.trim().toLowerCase(),
            password: hashedPassword,
            shopCode,
            role: "SHOP_OWNER",
            status,
            approvedBy: req.user.id,
            approvedAt: status === "ACTIVE" ? new Date() : null
        });

        const renewalDate = new Date();
        renewalDate.setMonth(renewalDate.getMonth() + 1);
        await Subscription.create({
            shopCode,
            shopId: shop._id,
            plan: PLAN_PRICING_PAISE[plan] !== undefined ? plan : "BASIC",
            status: plan === "FREE_TRIAL" ? "TRIALING" : "ACTIVE",
            amountPaise: PLAN_PRICING_PAISE[plan] ?? PLAN_PRICING_PAISE.BASIC,
            billingCycle: "MONTHLY",
            renewalDate
        });

        await recordAdminAudit(req, {
            action: "SHOP_CREATED",
            targetType: "SHOP",
            targetId: shopCode,
            details: { shopName, email: shop.email, plan, status }
        });

        return res.status(201).json({
            message: "Shop created successfully",
            shop: {
                id: shop._id,
                shopName: shop.shopName,
                ownerName: shop.ownerName,
                email: shop.email,
                shopCode: shop.shopCode,
                status: shop.status
            }
        });
    } catch (error) {
        console.error("createShopByAdmin error:", error);
        return res.status(500).json({ message: "Failed to create shop" });
    }
};

/**
 * PATCH /api/admin/shops/:shopCode/status
 * PLATFORM_ADMIN only: Approve, activate, suspend, or reject a shop.
 */
export const updateShopStatus = async (req, res) => {
    try {
        const { shopCode } = req.params;
        const { status, reason = "" } = req.body;

        const allowed = ["PENDING_APPROVAL", "ACTIVE", "SUSPENDED", "REJECTED"];
        if (!allowed.includes(status)) {
            return res.status(400).json({ message: `Invalid status. Allowed: ${allowed.join(", ")}` });
        }

        const shop = await User.findOne({ shopCode, role: "SHOP_OWNER" });
        if (!shop) {
            return res.status(404).json({ message: "Shop not found" });
        }

        const previousStatus = shop.status;
        shop.status = status;

        if (status === "SUSPENDED") {
            shop.suspensionReason = reason || "Suspended by platform administrator";
            shop.suspendedAt = new Date();
        } else if (status === "ACTIVE") {
            shop.suspensionReason = null;
            shop.suspendedAt = null;
            shop.approvedBy = req.user.id;
            shop.approvedAt = new Date();
        }

        await shop.save();

        await recordAdminAudit(req, {
            action: `SHOP_STATUS_${status}`,
            targetType: "SHOP",
            targetId: shopCode,
            details: { previousStatus, newStatus: status, reason }
        });

        return res.status(200).json({
            message: `Shop ${shopCode} status updated to ${status}`,
            shop: {
                shopCode: shop.shopCode,
                shopName: shop.shopName,
                status: shop.status,
                suspensionReason: shop.suspensionReason
            }
        });
    } catch (error) {
        console.error("updateShopStatus error:", error);
        return res.status(500).json({ message: "Failed to update shop status" });
    }
};

/**
 * GET /api/admin/agents
 * Platform-wide print agent & printer monitoring with online/offline status & version breakdown.
 */
export const listAllAgents = async (req, res) => {
    try {
        const { status, shopCode } = req.query;
        const query = {};
        if (shopCode) query.shopCode = shopCode.trim().toUpperCase();

        const agents = await PrintAgent.find(query, { tokenHash: 0 })
            .sort({ lastSeenAt: -1 })
            .lean();

        const now = Date.now();
        const versionCounts = {};
        let onlineCount = 0;
        let offlineCount = 0;

        const mapped = agents.map((a) => {
            const lastSeenMs = a.lastSeenAt ? new Date(a.lastSeenAt).getTime() : 0;
            const isOnline = Boolean(a.active && lastSeenMs && (now - lastSeenMs) <= AGENT_ONLINE_THRESHOLD_MS);
            if (isOnline) onlineCount++;
            else offlineCount++;

            const ver = a.agentVersion || "1.0.0";
            versionCounts[ver] = (versionCounts[ver] || 0) + 1;

            return {
                ...a,
                isOnline,
                printersCount: (a.printers || []).length,
                onlinePrintersCount: (a.printers || []).filter((p) => p.isOnline && p.enabled).length
            };
        });

        const filtered = status === "ONLINE"
            ? mapped.filter((a) => a.isOnline)
            : status === "OFFLINE"
                ? mapped.filter((a) => !a.isOnline)
                : mapped;

        return res.status(200).json({
            summary: {
                total: agents.length,
                online: onlineCount,
                offline: offlineCount,
                versions: versionCounts
            },
            agents: filtered
        });
    } catch (error) {
        console.error("listAllAgents error:", error);
        return res.status(500).json({ message: "Failed to list platform agents" });
    }
};

/**
 * GET /api/admin/orders
 * Platform-wide order monitoring stream.
 */
export const listAllOrders = async (req, res) => {
    try {
        const { status, paymentStatus, shopCode, limit = 50 } = req.query;
        const match = {};
        if (status && status !== "ALL") match.status = status;
        if (paymentStatus && paymentStatus !== "ALL") match.paymentStatus = paymentStatus;
        if (shopCode) match.shopCode = shopCode.trim().toUpperCase();

        const orders = await Order.find(match, {
            orderId: 1,
            shopCode: 1,
            "document.filename": 1,
            documents: {
                docId: 1,
                filename: 1,
                status: 1,
                pageCount: 1,
                selectedPagesCount: 1,
                printOptions: 1,
                "routedTo.printerName": 1
            },
            colorMode: 1,
            sides: 1,
            paperSize: 1,
            copies: 1,
            status: 1,
            paymentStatus: 1,
            pricing: 1,
            "paymentDetails.razorpayOrderId": 1,
            "paymentDetails.paidAt": 1,
            createdAt: 1,
            completedAt: 1
        })
            .sort({ createdAt: -1 })
            .limit(Math.min(200, parseInt(limit, 10) || 50))
            .lean();

        return res.status(200).json({
            count: orders.length,
            orders
        });
    } catch (error) {
        console.error("listAllOrders error:", error);
        return res.status(500).json({ message: "Failed to load platform orders" });
    }
};

/**
 * GET /api/admin/payments
 * PLATFORM_ADMIN only: Customer printing payment transactions audit.
 * Clearly labeled as customer printing GMV (not PrintSaaS subscription revenue).
 */
export const listPaymentTransactions = async (req, res) => {
    try {
        const { paymentStatus = "PAID", shopCode, limit = 50 } = req.query;
        const match = {};
        if (paymentStatus !== "ALL") match.paymentStatus = paymentStatus;
        if (shopCode) match.shopCode = shopCode.trim().toUpperCase();

        const [transactions, settingsList, totalsAgg] = await Promise.all([
            Order.find(match, {
                orderId: 1,
                shopCode: 1,
                paymentStatus: 1,
                pricing: 1,
                paymentDetails: 1,
                createdAt: 1
            })
                .sort({ createdAt: -1 })
                .limit(Math.min(200, parseInt(limit, 10) || 50))
                .lean(),
            ShopSettings.find({}, { shopCode: 1, "paymentConfig.mode": 1 }).lean(),
            Order.aggregate([
                { $match: { paymentStatus: "PAID" } },
                {
                    $group: {
                        _id: null,
                        totalPaidOrders: { $sum: 1 },
                        totalCustomerGmvPaise: { $sum: { $ifNull: ["$pricing.totalAmountPaise", 0] } }
                    }
                }
            ])
        ]);

        const modeMap = Object.fromEntries(settingsList.map((s) => [s.shopCode, s.paymentConfig?.mode || "PLATFORM_MANAGED"]));

        return res.status(200).json({
            classification: "CUSTOMER_PRINTING_GMV_NOT_PLATFORM_REVENUE",
            summary: {
                totalPaidOrders: totalsAgg[0]?.totalPaidOrders || 0,
                totalCustomerGmvPaise: totalsAgg[0]?.totalCustomerGmvPaise || 0,
                totalCustomerGmv: Number(((totalsAgg[0]?.totalCustomerGmvPaise || 0) / 100).toFixed(2))
            },
            transactions: transactions.map((t) => ({
                orderId: t.orderId,
                shopCode: t.shopCode,
                paymentStatus: t.paymentStatus,
                amountPaise: t.pricing?.totalAmountPaise || 0,
                amount: Number(((t.pricing?.totalAmountPaise || 0) / 100).toFixed(2)),
                currency: t.pricing?.currency || "INR",
                razorpayOrderId: t.paymentDetails?.razorpayOrderId || null,
                razorpayPaymentId: t.paymentDetails?.razorpayPaymentId || null,
                settlementMode: modeMap[t.shopCode] || "PLATFORM_MANAGED",
                paidAt: t.paymentDetails?.paidAt || null,
                createdAt: t.createdAt
            }))
        });
    } catch (error) {
        console.error("listPaymentTransactions error:", error);
        return res.status(500).json({ message: "Failed to load payment transactions" });
    }
};

/**
 * GET /api/admin/subscriptions
 * PLATFORM_ADMIN only: PrintSaaS SaaS subscription revenue & plans.
 */
export const listSubscriptions = async (req, res) => {
    try {
        const subscriptions = await Subscription.find({})
            .populate("shopId", "shopName ownerName email status")
            .sort({ updatedAt: -1 })
            .lean();

        let mrrPaise = 0;
        let collectedRevenuePaise = 0;
        const planDistribution = { FREE_TRIAL: 0, BASIC: 0, PRO: 0, ENTERPRISE: 0 };

        for (const sub of subscriptions) {
            planDistribution[sub.plan] = (planDistribution[sub.plan] || 0) + 1;
            if (sub.status === "ACTIVE") {
                mrrPaise += sub.billingCycle === "ANNUAL" ? Math.round(sub.amountPaise / 12) : sub.amountPaise;
            }
            for (const p of sub.paymentHistory || []) {
                if (p.status === "PAID") collectedRevenuePaise += p.amountPaise;
            }
        }

        return res.status(200).json({
            classification: "PRINTSAAS_PLATFORM_REVENUE",
            summary: {
                totalSubscriptions: subscriptions.length,
                mrrPaise,
                mrr: Number((mrrPaise / 100).toFixed(2)),
                arrPaise: mrrPaise * 12,
                collectedRevenuePaise,
                collectedRevenue: Number((collectedRevenuePaise / 100).toFixed(2)),
                planDistribution
            },
            subscriptions
        });
    } catch (error) {
        console.error("listSubscriptions error:", error);
        return res.status(500).json({ message: "Failed to load subscriptions" });
    }
};

/**
 * POST /api/admin/subscriptions/plan
 * PLATFORM_ADMIN only: Create or update a shop's PrintSaaS subscription plan.
 */
export const upsertSubscription = async (req, res) => {
    try {
        const { shopCode, plan, status = "ACTIVE", billingCycle = "MONTHLY", amountPaise } = req.body;
        if (!shopCode || !plan) {
            return res.status(400).json({ message: "shopCode and plan are required" });
        }

        const shop = await User.findOne({ shopCode: shopCode.trim().toUpperCase(), role: "SHOP_OWNER" });
        if (!shop) {
            return res.status(404).json({ message: "Shop not found" });
        }

        const basePrice = amountPaise !== undefined
            ? Math.max(0, parseInt(amountPaise, 10) || 0)
            : (PLAN_PRICING_PAISE[plan] ?? PLAN_PRICING_PAISE.BASIC);
        const computedAmountPaise = billingCycle === "ANNUAL" && amountPaise === undefined
            ? basePrice * 10 // 2 months free discount
            : basePrice;

        const renewalDate = new Date();
        if (billingCycle === "ANNUAL") renewalDate.setFullYear(renewalDate.getFullYear() + 1);
        else renewalDate.setMonth(renewalDate.getMonth() + 1);

        const subscription = await Subscription.findOneAndUpdate(
            { shopCode: shop.shopCode },
            {
                $set: {
                    shopId: shop._id,
                    plan,
                    status,
                    billingCycle,
                    amountPaise: computedAmountPaise,
                    renewalDate
                }
            },
            { upsert: true, new: true }
        );

        await recordAdminAudit(req, {
            action: "SUBSCRIPTION_UPDATED",
            targetType: "SUBSCRIPTION",
            targetId: shop.shopCode,
            details: { plan, status, billingCycle, amountPaise: computedAmountPaise }
        });

        return res.status(200).json({
            message: "Subscription updated successfully",
            subscription
        });
    } catch (error) {
        console.error("upsertSubscription error:", error);
        return res.status(500).json({ message: "Failed to update subscription" });
    }
};

/**
 * GET /api/admin/analytics
 * Platform-wide aggregated analytics trends (orders, color vs B/W, paper size, peak hours).
 */
export const getPlatformAnalytics = async (req, res) => {
    try {
        const { days = 30 } = req.query;
        const lookbackDays = Math.min(365, Math.max(1, parseInt(days, 10) || 30));
        const startDate = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000);

        const [orderAgg] = await Order.aggregate([
            {
                $match: {
                    paymentStatus: "PAID",
                    createdAt: { $gte: startDate }
                }
            },
            {
                $facet: {
                    dailyTrend: [
                        {
                            $group: {
                                _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
                                orders: { $sum: 1 },
                                customerGmvPaise: { $sum: { $ifNull: ["$pricing.totalAmountPaise", 0] } }
                            }
                        },
                        { $sort: { _id: 1 } }
                    ],
                    colorVsBw: [
                        {
                            $project: {
                                items: {
                                    $cond: [
                                        { $gt: [{ $size: { $ifNull: ["$documents", []] } }, 0] },
                                        "$documents",
                                        [{ printOptions: { colorMode: "$colorMode", paperSize: "$paperSize" }, selectedPagesCount: "$pricing.pages" }]
                                    ]
                                }
                            }
                        },
                        { $unwind: "$items" },
                        {
                            $group: {
                                _id: "$items.printOptions.colorMode",
                                count: { $sum: 1 },
                                pages: { $sum: { $ifNull: ["$items.selectedPagesCount", 1] } }
                            }
                        }
                    ],
                    paperSizes: [
                        {
                            $project: {
                                items: {
                                    $cond: [
                                        { $gt: [{ $size: { $ifNull: ["$documents", []] } }, 0] },
                                        "$documents",
                                        [{ printOptions: { paperSize: "$paperSize" }, selectedPagesCount: "$pricing.pages" }]
                                    ]
                                }
                            }
                        },
                        { $unwind: "$items" },
                        {
                            $group: {
                                _id: "$items.printOptions.paperSize",
                                count: { $sum: 1 },
                                pages: { $sum: { $ifNull: ["$items.selectedPagesCount", 1] } }
                            }
                        }
                    ],
                    peakHours: [
                        {
                            $group: {
                                _id: { $hour: "$createdAt" },
                                orders: { $sum: 1 }
                            }
                        },
                        { $sort: { _id: 1 } }
                    ]
                }
            }
        ]);

        const subRevenueAgg = req.user.role === "PLATFORM_ADMIN"
            ? await Subscription.aggregate([
                { $unwind: "$paymentHistory" },
                {
                    $match: {
                        "paymentHistory.status": "PAID",
                        "paymentHistory.paidAt": { $gte: startDate }
                    }
                },
                {
                    $group: {
                        _id: { $dateToString: { format: "%Y-%m-%d", date: "$paymentHistory.paidAt" } },
                        platformRevenuePaise: { $sum: "$paymentHistory.amountPaise" }
                    }
                },
                { $sort: { _id: 1 } }
            ])
            : [];

        return res.status(200).json({
            periodDays: lookbackDays,
            dailyTrend: orderAgg?.dailyTrend || [],
            colorVsBw: orderAgg?.colorVsBw || [],
            paperSizes: orderAgg?.paperSizes || [],
            peakHours: orderAgg?.peakHours || [],
            platformSubscriptionRevenueTrend: subRevenueAgg
        });
    } catch (error) {
        console.error("getPlatformAnalytics error:", error);
        return res.status(500).json({ message: "Failed to load platform analytics" });
    }
};

/**
 * GET /api/admin/audit-logs
 * PLATFORM_ADMIN only: Immutable audit trail.
 */
export const listAuditLogs = async (req, res) => {
    try {
        const { action, targetType, limit = 100 } = req.query;
        const match = {};
        if (action) match.action = action;
        if (targetType) match.targetType = targetType;

        const logs = await AdminAuditLog.find(match)
            .sort({ timestamp: -1 })
            .limit(Math.min(250, parseInt(limit, 10) || 100))
            .lean();

        return res.status(200).json({
            count: logs.length,
            logs
        });
    } catch (error) {
        console.error("listAuditLogs error:", error);
        return res.status(500).json({ message: "Failed to load audit logs" });
    }
};

/**
 * GET /api/admin/support
 * PLATFORM_ADMIN & SUPPORT_ADMIN: List support tickets.
 */
export const listSupportTickets = async (req, res) => {
    try {
        const { status, priority } = req.query;
        const match = {};
        if (status && status !== "ALL") match.status = status;
        if (priority && priority !== "ALL") match.priority = priority;

        const tickets = await SupportTicket.find(match)
            .sort({ updatedAt: -1 })
            .lean();

        return res.status(200).json({
            count: tickets.length,
            tickets
        });
    } catch (error) {
        console.error("listSupportTickets error:", error);
        return res.status(500).json({ message: "Failed to load support tickets" });
    }
};

/**
 * PATCH /api/admin/support/:ticketId
 * PLATFORM_ADMIN & SUPPORT_ADMIN: Reply to or update support ticket status.
 */
export const updateSupportTicket = async (req, res) => {
    try {
        const { ticketId } = req.params;
        const { status, reply, priority } = req.body;

        const ticket = await SupportTicket.findOne({ ticketId });
        if (!ticket) {
            return res.status(404).json({ message: "Support ticket not found" });
        }

        if (status && ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"].includes(status)) {
            ticket.status = status;
            if (status === "RESOLVED" || status === "CLOSED") {
                ticket.resolvedAt = new Date();
            }
        }
        if (priority && ["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(priority)) {
            ticket.priority = priority;
        }
        if (reply && reply.trim()) {
            ticket.messages.push({
                sender: req.user.email || "Support Team",
                senderRole: req.user.role,
                message: reply.trim(),
                timestamp: new Date()
            });
            if (ticket.status === "OPEN") ticket.status = "IN_PROGRESS";
        }
        ticket.assignedTo = req.user.id;
        await ticket.save();

        await recordAdminAudit(req, {
            action: "SUPPORT_TICKET_UPDATED",
            targetType: "SUPPORT",
            targetId: ticketId,
            details: { status: ticket.status, priority: ticket.priority, replied: Boolean(reply) }
        });

        return res.status(200).json({
            message: "Support ticket updated",
            ticket
        });
    } catch (error) {
        console.error("updateSupportTicket error:", error);
        return res.status(500).json({ message: "Failed to update support ticket" });
    }
};

/**
 * GET /api/admin/subscriptions/plans
 * PLATFORM_ADMIN only: Retrieve all commercial plan configurations.
 */
export const listAdminPlans = async (req, res) => {
    try {
        await seedDefaultPlans();
        const plans = await SubscriptionPlan.find({}).sort({ sortOrder: 1 }).lean();
        return res.status(200).json({ plans });
    } catch (error) {
        console.error("listAdminPlans error:", error);
        return res.status(500).json({ message: "Failed to load subscription plans" });
    }
};

/**
 * PUT /api/admin/subscriptions/plans/:code
 * PLATFORM_ADMIN only: Configure plan pricing (integer paise), limits, and features.
 */
export const updateAdminPlan = async (req, res) => {
    try {
        const code = String(req.params.code || "").trim().toUpperCase();
        if (!["FREE", "BASIC", "PRO"].includes(code)) {
            return res.status(400).json({ message: "Invalid plan code. Allowed: FREE, BASIC, PRO" });
        }

        const update = {};
        if (req.body.name !== undefined) update.name = String(req.body.name).trim();
        if (req.body.description !== undefined) update.description = String(req.body.description).trim();
        if (req.body.monthlyPricePaise !== undefined) {
            update.monthlyPricePaise = Math.max(0, parseInt(req.body.monthlyPricePaise, 10) || 0);
        }
        if (req.body.annualPricePaise !== undefined) {
            update.annualPricePaise = Math.max(0, parseInt(req.body.annualPricePaise, 10) || 0);
        }
        if (req.body.isActive !== undefined) update.isActive = Boolean(req.body.isActive);
        if (req.body.limits && typeof req.body.limits === "object") {
            update.limits = {
                maxAgents: Math.max(1, parseInt(req.body.limits.maxAgents, 10) || 1),
                maxPrintersPerAgent: Math.max(1, parseInt(req.body.limits.maxPrintersPerAgent, 10) || 1),
                maxMonthlyOrders: Math.max(1, parseInt(req.body.limits.maxMonthlyOrders, 10) || 100),
                maxDocsPerOrder: Math.max(1, parseInt(req.body.limits.maxDocsPerOrder, 10) || 2)
            };
        }
        if (req.body.features && typeof req.body.features === "object") {
            update.features = {
                allowColorPrinting: Boolean(req.body.features.allowColorPrinting),
                allowDuplexPrinting: Boolean(req.body.features.allowDuplexPrinting),
                allowMultiPdfOrders: Boolean(req.body.features.allowMultiPdfOrders),
                allowShopAnalytics: Boolean(req.body.features.allowShopAnalytics),
                allowDirectRazorpay: Boolean(req.body.features.allowDirectRazorpay),
                allowCustomPricing: Boolean(req.body.features.allowCustomPricing)
            };
        }

        const plan = await SubscriptionPlan.findOneAndUpdate(
            { code },
            { $set: update },
            { returnDocument: "after", upsert: true }
        );

        await recordAdminAudit(req, {
            action: "SUBSCRIPTION_PLAN_CONFIG_UPDATED",
            targetType: "SUBSCRIPTION",
            targetId: code,
            details: update
        });

        return res.status(200).json({
            message: `Plan ${code} updated successfully`,
            plan
        });
    } catch (error) {
        console.error("updateAdminPlan error:", error);
        return res.status(500).json({ message: "Failed to update subscription plan" });
    }
};

/**
 * GET /api/admin/subscriptions/transactions
 * PLATFORM_ADMIN only: PrintSaaS SaaS subscription revenue transaction ledger.
 * Strictly NEVER includes customer printing Order payments.
 */
export const listAdminSubscriptionTransactions = async (req, res) => {
    try {
        const { status, shopCode, limit = 100 } = req.query;
        const match = {};
        if (status && status !== "ALL") match.status = status;
        if (shopCode) match.shopCode = shopCode.trim().toUpperCase();

        const [transactions, paidAgg] = await Promise.all([
            SubscriptionTransaction.find(match)
                .sort({ createdAt: -1 })
                .limit(Math.min(250, parseInt(limit, 10) || 100))
                .lean(),
            SubscriptionTransaction.aggregate([
                { $match: { status: "PAID", type: { $in: ["PURCHASE", "RENEWAL", "UPGRADE"] } } },
                {
                    $group: {
                        _id: null,
                        totalPaidCount: { $sum: 1 },
                        totalPlatformRevenuePaise: { $sum: "$amountPaise" }
                    }
                }
            ])
        ]);

        return res.status(200).json({
            classification: "PRINTSAAS_PLATFORM_SUBSCRIPTION_REVENUE_ONLY",
            summary: {
                totalPaidCount: paidAgg[0]?.totalPaidCount || 0,
                totalPlatformRevenuePaise: paidAgg[0]?.totalPlatformRevenuePaise || 0,
                totalPlatformRevenue: Number(((paidAgg[0]?.totalPlatformRevenuePaise || 0) / 100).toFixed(2))
            },
            transactions
        });
    } catch (error) {
        console.error("listAdminSubscriptionTransactions error:", error);
        return res.status(500).json({ message: "Failed to load subscription transactions" });
    }
};
