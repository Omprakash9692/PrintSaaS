import express from "express";
import {
    adminLogin,
    getPlatformOverview,
    listShops,
    createShopByAdmin,
    updateShopStatus,
    listAllAgents,
    listAllOrders,
    listPaymentTransactions,
    listSubscriptions,
    upsertSubscription,
    listAdminPlans,
    updateAdminPlan,
    listAdminSubscriptionTransactions,
    getPlatformAnalytics,
    listAuditLogs,
    listSupportTickets,
    updateSupportTicket
} from "../controllers/adminController.js";
import { protect } from "../middleware/authMiddleware.js";
import { requireAnyAdmin, requirePlatformAdmin } from "../middleware/rbacMiddleware.js";

const router = express.Router();

// Public Admin Authentication
router.post("/auth/login", adminLogin);

// All routes below require authenticated PLATFORM_ADMIN or SUPPORT_ADMIN
router.use(protect, requireAnyAdmin);

// Shared monitoring routes (PLATFORM_ADMIN & SUPPORT_ADMIN)
router.get("/overview", getPlatformOverview);
router.get("/shops", listShops);
router.get("/agents", listAllAgents);
router.get("/orders", listAllOrders);
router.get("/analytics", getPlatformAnalytics);
router.get("/support", listSupportTickets);
router.patch("/support/:ticketId", updateSupportTicket);

// Strictly PLATFORM_ADMIN only routes (SUPPORT_ADMIN blocked with 403)
router.post("/shops", requirePlatformAdmin, createShopByAdmin);
router.patch("/shops/:shopCode/status", requirePlatformAdmin, updateShopStatus);
router.get("/payments", requirePlatformAdmin, listPaymentTransactions);
router.get("/subscriptions", requirePlatformAdmin, listSubscriptions);
router.post("/subscriptions/plan", requirePlatformAdmin, upsertSubscription);
router.get("/subscriptions/plans", requirePlatformAdmin, listAdminPlans);
router.put("/subscriptions/plans/:code", requirePlatformAdmin, updateAdminPlan);
router.get("/subscriptions/transactions", requirePlatformAdmin, listAdminSubscriptionTransactions);
router.get("/audit-logs", requirePlatformAdmin, listAuditLogs);

export default router;
