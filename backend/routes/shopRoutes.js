import express from "express";
import {
    getShop,
    getShopSettings,
    updateShopSettings,
    updateShopPaymentSettings
} from "../controllers/shopController.js";
import {
    getShopAnalyticsSummary,
    getShopAnalyticsTimeseries,
    getShopPrinterPerformance,
    createShopSupportTicket,
    getShopSupportTickets
} from "../controllers/analyticsController.js";
import { protect } from "../middleware/authMiddleware.js";
import { requireShopOwner } from "../middleware/rbacMiddleware.js";
import { requireFeature } from "../middleware/subscriptionMiddleware.js";

const router = express.Router();

// Protected Shop Owner Settings Routes
router.get("/settings/me", protect, requireShopOwner, getShopSettings);
router.put("/settings/me", protect, requireShopOwner, updateShopSettings);
router.put("/settings/payment", protect, requireShopOwner, updateShopPaymentSettings);

// Protected Shop Owner Business Analytics Routes (strictly scoped to JWT shopCode & gated by plan)
router.get("/analytics/summary", protect, requireShopOwner, requireFeature("allowShopAnalytics", "Shop Analytics"), getShopAnalyticsSummary);
router.get("/analytics/timeseries", protect, requireShopOwner, requireFeature("allowShopAnalytics", "Shop Analytics"), getShopAnalyticsTimeseries);
router.get("/analytics/printers", protect, requireShopOwner, requireFeature("allowShopAnalytics", "Shop Analytics"), getShopPrinterPerformance);

// Protected Shop Owner Support Desk Routes
router.post("/support", protect, requireShopOwner, createShopSupportTicket);
router.get("/support", protect, requireShopOwner, getShopSupportTickets);

// Public Shop Profile & Pricing Route (Keep param route last)
router.get("/:shopCode", getShop);

export default router;
