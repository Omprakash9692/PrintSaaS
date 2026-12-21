import express from "express";
import {
  createOrder,
  calculateQuote,
  getShopOrders,
  getOrderById,
  updateOrderStatus,
  getOrderForPrint,
  verifyPayment,
} from "../controllers/orderController.js";
import upload, { uploadDocuments } from "../middleware/uploadMiddleware.js";
import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

// Public Quotation Calculator (Pre-upload quote preview)
router.post("/shop/:shopCode/quote", calculateQuote);

// Customer Order Creation & Payment Verification
router.post(
  "/shop/:shopCode",
  uploadDocuments,
  createOrder
);

router.post("/:orderId/verify-payment", verifyPayment);
// Shop Owner Order Management (static routes MUST come before /:orderId)
router.get("/shop", protect, getShopOrders);
router.patch("/:orderId/status", protect, updateOrderStatus);
router.get("/:orderId/print", protect, getOrderForPrint);
router.get("/:orderId/:docId/print", protect, getOrderForPrint);

// Single order lookup (keep param route last)
router.get("/:orderId", getOrderById);

export default router;
