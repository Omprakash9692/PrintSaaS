import crypto from "crypto";
import Order from "../models/Order.js";
import PrintAgent from "../models/PrintAgent.js";
import User from "../models/User.js";
import SupportTicket from "../models/SupportTicket.js";

const getDateRangeFromPeriod = (period = "month") => {
    const now = new Date();
    let startDate;
    if (period === "day" || period === "today") {
        startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    } else if (period === "week") {
        startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    } else if (period === "year") {
        startDate = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
    } else {
        startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    }
    return { startDate, endDate: now };
};

/**
 * GET /api/shops/analytics/summary?period=day|week|month|year
 * Strictly scoped to req.user.shopCode from verified JWT.
 */
export const getShopAnalyticsSummary = async (req, res) => {
    try {
        const shopCode = req.user.shopCode;
        if (!shopCode) {
            return res.status(403).json({ message: "Shop context missing" });
        }

        const period = (req.query.period || "month").toLowerCase();
        const { startDate, endDate } = getDateRangeFromPeriod(period);

        const [result] = await Order.aggregate([
            {
                $match: {
                    shopCode,
                    createdAt: { $gte: startDate, $lte: endDate }
                }
            },
            {
                $facet: {
                    ordersAndRevenue: [
                        {
                            $group: {
                                _id: null,
                                totalOrders: { $sum: 1 },
                                paidOrders: {
                                    $sum: { $cond: [{ $eq: ["$paymentStatus", "PAID"] }, 1, 0] }
                                },
                                unpaidOrders: {
                                    $sum: { $cond: [{ $eq: ["$paymentStatus", "UNPAID"] }, 1, 0] }
                                },
                                completedOrders: {
                                    $sum: { $cond: [{ $eq: ["$status", "COMPLETED"] }, 1, 0] }
                                },
                                failedOrders: {
                                    $sum: { $cond: [{ $eq: ["$status", "PRINT_FAILED"] }, 1, 0] }
                                },
                                pendingOrders: {
                                    $sum: { $cond: [{ $eq: ["$status", "PENDING"] }, 1, 0] }
                                },
                                printingOrders: {
                                    $sum: { $cond: [{ $eq: ["$status", "PRINTING"] }, 1, 0] }
                                },
                                // Verified printing revenue ONLY from PAID orders
                                verifiedRevenuePaise: {
                                    $sum: {
                                        $cond: [
                                            { $eq: ["$paymentStatus", "PAID"] },
                                            { $ifNull: ["$pricing.totalAmountPaise", 0] },
                                            0
                                        ]
                                    }
                                },
                                printCostRevenuePaise: {
                                    $sum: {
                                        $cond: [
                                            { $eq: ["$paymentStatus", "PAID"] },
                                            { $ifNull: ["$pricing.printCostPaise", 0] },
                                            0
                                        ]
                                    }
                                },
                                serviceFeeRevenuePaise: {
                                    $sum: {
                                        $cond: [
                                            { $eq: ["$paymentStatus", "PAID"] },
                                            { $ifNull: ["$pricing.serviceFeePaise", 0] },
                                            0
                                        ]
                                    }
                                },
                                totalPagesPrinted: {
                                    $sum: {
                                        $cond: [
                                            { $eq: ["$paymentStatus", "PAID"] },
                                            { $ifNull: ["$pricing.pages", 0] },
                                            0
                                        ]
                                    }
                                }
                            }
                        }
                    ],
                    colorBreakdown: [
                        { $match: { paymentStatus: "PAID" } },
                        {
                            $project: {
                                items: {
                                    $cond: [
                                        { $gt: [{ $size: { $ifNull: ["$documents", []] } }, 0] },
                                        "$documents",
                                        [{
                                            printOptions: { colorMode: "$colorMode", sides: "$sides", paperSize: "$paperSize" },
                                            selectedPagesCount: "$pricing.pages",
                                            pricing: { docCostPaise: "$pricing.printCostPaise" }
                                        }]
                                    ]
                                }
                            }
                        },
                        { $unwind: "$items" },
                        {
                            $group: {
                                _id: "$items.printOptions.colorMode",
                                jobs: { $sum: 1 },
                                pages: { $sum: { $ifNull: ["$items.selectedPagesCount", 1] } },
                                revenuePaise: { $sum: { $ifNull: ["$items.pricing.docCostPaise", 0] } }
                            }
                        }
                    ],
                    serviceUsage: [
                        { $match: { paymentStatus: "PAID" } },
                        {
                            $project: {
                                items: {
                                    $cond: [
                                        { $gt: [{ $size: { $ifNull: ["$documents", []] } }, 0] },
                                        "$documents",
                                        [{
                                            printOptions: { sides: "$sides", paperSize: "$paperSize" },
                                            selectedPagesCount: "$pricing.pages"
                                        }]
                                    ]
                                }
                            }
                        },
                        { $unwind: "$items" },
                        {
                            $group: {
                                _id: {
                                    paperSize: "$items.printOptions.paperSize",
                                    sides: "$items.printOptions.sides"
                                },
                                jobs: { $sum: 1 },
                                pages: { $sum: { $ifNull: ["$items.selectedPagesCount", 1] } }
                            }
                        }
                    ],
                    peakHours: [
                        { $match: { paymentStatus: "PAID" } },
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

        const base = result?.ordersAndRevenue?.[0] || {
            totalOrders: 0,
            paidOrders: 0,
            unpaidOrders: 0,
            completedOrders: 0,
            failedOrders: 0,
            pendingOrders: 0,
            printingOrders: 0,
            verifiedRevenuePaise: 0,
            printCostRevenuePaise: 0,
            serviceFeeRevenuePaise: 0,
            totalPagesPrinted: 0
        };

        return res.status(200).json({
            shopCode,
            period,
            startDate,
            endDate,
            summary: {
                ...base,
                verifiedRevenue: Number((base.verifiedRevenuePaise / 100).toFixed(2)),
                printCostRevenue: Number((base.printCostRevenuePaise / 100).toFixed(2)),
                serviceFeeRevenue: Number((base.serviceFeeRevenuePaise / 100).toFixed(2)),
                averageOrderValuePaise: base.paidOrders > 0 ? Math.round(base.verifiedRevenuePaise / base.paidOrders) : 0,
                averagePagesPerOrder: base.paidOrders > 0 ? Number((base.totalPagesPrinted / base.paidOrders).toFixed(1)) : 0,
                completionRatePercent: base.paidOrders > 0
                    ? Number(((base.completedOrders / base.paidOrders) * 100).toFixed(1))
                    : 100
            },
            colorBreakdown: result?.colorBreakdown || [],
            serviceUsage: result?.serviceUsage || [],
            peakHours: result?.peakHours || []
        });
    } catch (error) {
        console.error("getShopAnalyticsSummary error:", error);
        return res.status(500).json({ message: "Failed to load shop analytics summary" });
    }
};

/**
 * GET /api/shops/analytics/timeseries?period=day|week|month|year
 */
export const getShopAnalyticsTimeseries = async (req, res) => {
    try {
        const shopCode = req.user.shopCode;
        const period = (req.query.period || "month").toLowerCase();
        const { startDate, endDate } = getDateRangeFromPeriod(period);
        const dateFormat = period === "day" ? "%Y-%m-%d %H:00" : "%Y-%m-%d";

        const series = await Order.aggregate([
            {
                $match: {
                    shopCode,
                    paymentStatus: "PAID",
                    createdAt: { $gte: startDate, $lte: endDate }
                }
            },
            {
                $group: {
                    _id: { $dateToString: { format: dateFormat, date: "$createdAt" } },
                    orders: { $sum: 1 },
                    revenuePaise: { $sum: { $ifNull: ["$pricing.totalAmountPaise", 0] } },
                    pages: { $sum: { $ifNull: ["$pricing.pages", 0] } },
                    completed: { $sum: { $cond: [{ $eq: ["$status", "COMPLETED"] }, 1, 0] } },
                    failed: { $sum: { $cond: [{ $eq: ["$status", "PRINT_FAILED"] }, 1, 0] } }
                }
            },
            { $sort: { _id: 1 } }
        ]);

        return res.status(200).json({
            shopCode,
            period,
            series: series.map((s) => ({
                bucket: s._id,
                orders: s.orders,
                revenuePaise: s.revenuePaise,
                revenue: Number((s.revenuePaise / 100).toFixed(2)),
                pages: s.pages,
                completed: s.completed,
                failed: s.failed
            }))
        });
    } catch (error) {
        console.error("getShopAnalyticsTimeseries error:", error);
        return res.status(500).json({ message: "Failed to load shop timeseries" });
    }
};

/**
 * GET /api/shops/analytics/printers
 * Per-agent and per-printer performance metrics strictly for req.user.shopCode.
 */
export const getShopPrinterPerformance = async (req, res) => {
    try {
        const shopCode = req.user.shopCode;

        const [agents, printerAgg] = await Promise.all([
            PrintAgent.find({ shopCode }, { tokenHash: 0 }).lean(),
            Order.aggregate([
                { $match: { shopCode, paymentStatus: "PAID" } },
                {
                    $project: {
                        items: {
                            $cond: [
                                { $gt: [{ $size: { $ifNull: ["$documents", []] } }, 0] },
                                "$documents",
                                [{ routedTo: "$routedTo", status: "$status", selectedPagesCount: "$pricing.pages" }]
                            ]
                        }
                    }
                },
                { $unwind: "$items" },
                { $match: { "items.routedTo.printerName": { $ne: null } } },
                {
                    $group: {
                        _id: {
                            agentId: "$items.routedTo.agentId",
                            printerName: "$items.routedTo.printerName"
                        },
                        totalJobs: { $sum: 1 },
                        completedJobs: { $sum: { $cond: [{ $eq: ["$items.status", "COMPLETED"] }, 1, 0] } },
                        failedJobs: { $sum: { $cond: [{ $eq: ["$items.status", "PRINT_FAILED"] }, 1, 0] } },
                        pagesSpooled: { $sum: { $ifNull: ["$items.selectedPagesCount", 1] } }
                    }
                }
            ])
        ]);

        const now = Date.now();
        return res.status(200).json({
            shopCode,
            agents: agents.map((a) => ({
                agentId: a.agentId,
                name: a.name,
                active: a.active,
                agentVersion: a.agentVersion,
                lastSeenAt: a.lastSeenAt,
                isOnline: Boolean(a.active && a.lastSeenAt && (now - new Date(a.lastSeenAt).getTime()) <= 5 * 60 * 1000),
                printers: a.printers || []
            })),
            printerPerformance: printerAgg.map((p) => ({
                agentId: p._id.agentId,
                printerName: p._id.printerName,
                totalJobs: p.totalJobs,
                completedJobs: p.completedJobs,
                failedJobs: p.failedJobs,
                pagesSpooled: p.pagesSpooled,
                successRatePercent: p.totalJobs > 0
                    ? Number(((p.completedJobs / p.totalJobs) * 100).toFixed(1))
                    : 100
            }))
        });
    } catch (error) {
        console.error("getShopPrinterPerformance error:", error);
        return res.status(500).json({ message: "Failed to load printer performance" });
    }
};

/**
 * POST /api/shops/support
 * Shop owner submits a support ticket.
 */
export const createShopSupportTicket = async (req, res) => {
    try {
        const shopCode = req.user.shopCode;
        const { subject, message, category = "OTHER", priority = "MEDIUM" } = req.body;

        if (!subject || !message) {
            return res.status(400).json({ message: "Subject and message are required" });
        }

        const shop = await User.findOne({ shopCode }, { shopName: 1, email: 1 }).lean();
        if (!shop) {
            return res.status(404).json({ message: "Shop not found" });
        }

        const ticketId = `TKT-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
        const ticket = await SupportTicket.create({
            ticketId,
            shopCode,
            shopName: shop.shopName || shopCode,
            contactEmail: shop.email,
            subject: subject.trim(),
            category,
            priority,
            status: "OPEN",
            messages: [
                {
                    sender: shop.email,
                    senderRole: "SHOP_OWNER",
                    message: message.trim(),
                    timestamp: new Date()
                }
            ]
        });

        return res.status(201).json({
            message: "Support ticket submitted",
            ticket
        });
    } catch (error) {
        console.error("createShopSupportTicket error:", error);
        return res.status(500).json({ message: "Failed to submit support ticket" });
    }
};

/**
 * GET /api/shops/support
 * Shop owner views their own support tickets.
 */
export const getShopSupportTickets = async (req, res) => {
    try {
        const shopCode = req.user.shopCode;
        const tickets = await SupportTicket.find({ shopCode })
            .sort({ updatedAt: -1 })
            .lean();

        return res.status(200).json({ count: tickets.length, tickets });
    } catch (error) {
        console.error("getShopSupportTickets error:", error);
        return res.status(500).json({ message: "Failed to load support tickets" });
    }
};
