import User from "../models/User.js";
import ShopSettings, { getOrCreateShopSettings } from "../models/ShopSettings.js";
import { encryptSecret } from "../utils/encryption.js";

/**
 * Public: Get Shop Profile, Enabled Services and Pricing for Customers
 */
export const getShop = async (req, res) => {
  try {
    let { shopCode } = req.params;
    if (!shopCode) {
      return res.status(400).json({ message: "Shop code is required" });
    }

    let cleanParam = shopCode;
    try {
      cleanParam = decodeURIComponent(cleanParam);
    } catch (e) {
      // keep raw param if decode fails
    }
    cleanParam = cleanParam.trim();

    const escapedParam = cleanParam.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const flexPattern = escapedParam.replace(/[-_\s]+/g, "[\\s-_]*");

    let shopNameRegex = null;
    try {
      shopNameRegex = new RegExp(`^${flexPattern}$`, "i");
    } catch (e) {
      shopNameRegex = null;
    }

    const queryConditions = [
      { shopCode: cleanParam.toUpperCase() },
      { shopCode: cleanParam },
    ];

    if (shopNameRegex) {
      queryConditions.push({ shopName: shopNameRegex });
    }

    let shop = null;
    try {
      shop = await User.findOne(
        { $or: queryConditions },
        { shopName: 1, shopCode: 1, status: 1, suspensionReason: 1 }
      );
    } catch (dbError) {
      shop = null;
    }

    if (!shop) {
      return res.status(404).json({ message: "Shop not found" });
    }

    if (shop.status === "SUSPENDED") {
      return res.status(403).json({
        message: "This print shop is currently suspended and not accepting orders.",
        suspended: true
      });
    }

    // Fetch or provision shop settings
    const settings = await getOrCreateShopSettings(shop.shopCode);

    return res.status(200).json({
      shop: {
        shopName: shop.shopName,
        shopCode: shop.shopCode
      },
      services: settings.services,
      pricing: settings.pricing
    });
  } catch (error) {
    console.error("getShop error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * Protected (Shop Owner): Get Shop Operational Settings & Gateway Configuration
 */
export const getShopSettings = async (req, res) => {
  try {
    const shopCode = req.user.shopCode;
    const settings = await getOrCreateShopSettings(shopCode);

    return res.status(200).json({
      shopCode: settings.shopCode,
      services: settings.services,
      pricing: settings.pricing,
      paymentConfig: {
        mode: settings.paymentConfig.mode,
        razorpayKeyId: settings.paymentConfig.razorpayKeyId,
        hasSecretConfigured: Boolean(settings.paymentConfig.razorpayKeySecretEncrypted),
        upiId: settings.paymentConfig.upiId
      }
    });
  } catch (error) {
    console.error("getShopSettings error:", error);
    return res.status(500).json({ message: "Failed to fetch shop settings" });
  }
};

/**
 * Protected (Shop Owner): Update Services & Dynamic Pricing Matrix
 */
export const updateShopSettings = async (req, res) => {
  try {
    const shopCode = req.user.shopCode;
    const { services, pricing } = req.body;

    const settings = await getOrCreateShopSettings(shopCode);

    if (services && typeof services === "object") {
      if (typeof services.allowColor === "boolean") settings.services.allowColor = services.allowColor;
      if (typeof services.allowA3 === "boolean") settings.services.allowA3 = services.allowA3;
      if (typeof services.allowDuplex === "boolean") settings.services.allowDuplex = services.allowDuplex;
      if (typeof services.allowCustomCopies === "boolean") settings.services.allowCustomCopies = services.allowCustomCopies;

      if (services.serviceFeePaise !== undefined) {
        settings.services.serviceFeePaise = Math.max(0, parseInt(services.serviceFeePaise, 10) || 0);
      }
      if (services.minimumOrderPaise !== undefined) {
        settings.services.minimumOrderPaise = Math.max(0, parseInt(services.minimumOrderPaise, 10) || 100);
      }
      if (services.maxPagesPerOrder !== undefined) {
        settings.services.maxPagesPerOrder = Math.max(1, parseInt(services.maxPagesPerOrder, 10) || 500);
      }
      if (services.maxCopiesPerOrder !== undefined) {
        settings.services.maxCopiesPerOrder = Math.max(1, parseInt(services.maxCopiesPerOrder, 10) || 100);
      }
    }

    if (pricing && typeof pricing === "object") {
      const allowedPricingFields = [
        "a4_bw_single", "a4_bw_double",
        "a4_color_single", "a4_color_double",
        "a3_bw_single", "a3_bw_double",
        "a3_color_single", "a3_color_double"
      ];

      for (const field of allowedPricingFields) {
        if (pricing[field] !== undefined) {
          const val = parseInt(pricing[field], 10);
          if (!isNaN(val) && val >= 0) {
            settings.pricing[field] = val;
          }
        }
      }
    }

    await settings.save();

    console.log(`⚙️ Updated ShopSettings for shop [${shopCode}]`);

    return res.status(200).json({
      message: "Shop settings updated successfully",
      services: settings.services,
      pricing: settings.pricing
    });
  } catch (error) {
    console.error("updateShopSettings error:", error);
    return res.status(500).json({ message: "Failed to update shop settings" });
  }
};

/**
 * Protected (Shop Owner): Update Direct-to-Shop Merchant Gateway Credentials
 */
export const updateShopPaymentSettings = async (req, res) => {
  try {
    const shopCode = req.user.shopCode;
    const { mode, razorpayKeyId, razorpayKeySecret, upiId } = req.body;

    const settings = await getOrCreateShopSettings(shopCode);

    if (mode && ["PLATFORM_MANAGED", "DIRECT_RAZORPAY", "MOCK"].includes(mode)) {
      settings.paymentConfig.mode = mode;
    }

    if (razorpayKeyId !== undefined) {
      settings.paymentConfig.razorpayKeyId = (razorpayKeyId || "").trim() || null;
    }

    if (razorpayKeySecret && razorpayKeySecret.trim().length > 0) {
      // Securely encrypt the secret using AES-256-GCM
      settings.paymentConfig.razorpayKeySecretEncrypted = encryptSecret(razorpayKeySecret.trim());
    }

    if (upiId !== undefined) {
      settings.paymentConfig.upiId = (upiId || "").trim() || null;
    }

    await settings.save();

    console.log(`💳 Updated Payment Configuration for shop [${shopCode}] (Mode: ${settings.paymentConfig.mode})`);

    return res.status(200).json({
      message: "Payment configuration updated successfully",
      paymentConfig: {
        mode: settings.paymentConfig.mode,
        razorpayKeyId: settings.paymentConfig.razorpayKeyId,
        hasSecretConfigured: Boolean(settings.paymentConfig.razorpayKeySecretEncrypted),
        upiId: settings.paymentConfig.upiId
      }
    });
  } catch (error) {
    console.error("updateShopPaymentSettings error:", error);
    return res.status(500).json({ message: "Failed to update payment configuration" });
  }
};
