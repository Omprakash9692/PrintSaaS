import express from "express";
import {
    getPlans,
    getMySubscription,
    createSubscriptionCheckout,
    verifySubscriptionPayment,
    scheduleDowngrade,
    cancelSubscription,
    getMySubscriptionTransactions,
    handleSubscriptionWebhook
} from "../controllers/subscriptionController.js";
import { protect } from "../middleware/authMiddleware.js";
import { requireShopOwner } from "../middleware/rbacMiddleware.js";

const router = express.Router();

// Public plan catalog
router.get("/plans", getPlans);

// Webhook endpoint (uses rawBody attached in server.js before JSON parsing)
router.post("/webhook", handleSubscriptionWebhook);

// Shop Owner subscription management routes
router.get("/me", protect, requireShopOwner, getMySubscription);
router.post("/checkout", protect, requireShopOwner, createSubscriptionCheckout);
router.post("/verify", protect, requireShopOwner, verifySubscriptionPayment);
router.post("/downgrade", protect, requireShopOwner, scheduleDowngrade);
router.post("/cancel", protect, requireShopOwner, cancelSubscription);
router.get("/transactions", protect, requireShopOwner, getMySubscriptionTransactions);

export default router;
