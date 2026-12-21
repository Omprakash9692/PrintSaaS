import Razorpay from "razorpay";
import dotenv from "dotenv";

dotenv.config();

let platformInstance = null;

export const isRazorpayConfigured = () => {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  return Boolean(
    keyId &&
    keySecret &&
    !keyId.includes("your_") &&
    !keySecret.includes("your_") &&
    keyId.trim().length > 0 &&
    keySecret.trim().length > 0
  );
};

export const getRazorpayInstance = () => {
  if (!isRazorpayConfigured()) {
    return null;
  }

  if (!platformInstance) {
    platformInstance = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID.trim(),
      key_secret: process.env.RAZORPAY_KEY_SECRET.trim(),
    });
  }

  return platformInstance;
};

export const getRazorpayKeyId = () => {
  return process.env.RAZORPAY_KEY_ID?.trim() || "";
};

/**
 * Resolve Razorpay instance for a specific merchant shop
 * Supports Direct-to-Shop BYOK credentials with Platform fallback
 */
export const getShopRazorpayInstance = (customKeys = null) => {
  if (customKeys && customKeys.keyId && customKeys.keySecret) {
    try {
      return new Razorpay({
        key_id: customKeys.keyId.trim(),
        key_secret: customKeys.keySecret.trim(),
      });
    } catch (e) {
      console.warn("⚠️ Invalid shop Razorpay credentials, falling back to platform instance:", e.message);
    }
  }

  return getRazorpayInstance();
};
