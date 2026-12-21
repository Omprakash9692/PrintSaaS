import mongoose from "mongoose";

const pricingMatrixSchema = new mongoose.Schema(
    {
        // All prices stored strictly in integer paise (1 INR = 100 paise)
        a4_bw_single: { type: Number, default: 200, min: 0 },    // ₹2.00
        a4_bw_double: { type: Number, default: 150, min: 0 },    // ₹1.50 per page
        a4_color_single: { type: Number, default: 1000, min: 0 },// ₹10.00
        a4_color_double: { type: Number, default: 900, min: 0 }, // ₹9.00 per page
        a3_bw_single: { type: Number, default: 500, min: 0 },    // ₹5.00
        a3_bw_double: { type: Number, default: 400, min: 0 },    // ₹4.00 per page
        a3_color_single: { type: Number, default: 2000, min: 0 },// ₹20.00
        a3_color_double: { type: Number, default: 1800, min: 0 } // ₹18.00 per page
    },
    { _id: false }
);

const serviceConfigSchema = new mongoose.Schema(
    {
        allowColor: { type: Boolean, default: true },
        allowA3: { type: Boolean, default: true },
        allowDuplex: { type: Boolean, default: true },
        allowCustomCopies: { type: Boolean, default: true },
        serviceFeePaise: { type: Number, default: 0, min: 0 },       // Optional flat fee (e.g. 500 = ₹5.00)
        minimumOrderPaise: { type: Number, default: 100, min: 0 },   // Minimum ₹1.00
        maxPagesPerOrder: { type: Number, default: 500, min: 1 },
        maxCopiesPerOrder: { type: Number, default: 100, min: 1 }
    },
    { _id: false }
);

const paymentConfigSchema = new mongoose.Schema(
    {
        mode: {
            type: String,
            enum: ["PLATFORM_MANAGED", "DIRECT_RAZORPAY", "MOCK"],
            default: "PLATFORM_MANAGED"
        },
        razorpayKeyId: { type: String, default: null, trim: true },
        razorpayKeySecretEncrypted: { type: String, default: null }, // AES-256-GCM encrypted
        upiId: { type: String, default: null, trim: true }           // e.g. "printshop@upi"
    },
    { _id: false }
);

const shopSettingsSchema = new mongoose.Schema(
    {
        shopCode: {
            type: String,
            required: true,
            unique: true,
            index: true,
            uppercase: true,
            trim: true
        },
        services: {
            type: serviceConfigSchema,
            default: () => ({})
        },
        pricing: {
            type: pricingMatrixSchema,
            default: () => ({})
        },
        paymentConfig: {
            type: paymentConfigSchema,
            default: () => ({})
        }
    },
    {
        timestamps: true
    }
);

/**
 * Helper to ensure a shop always has provisioned settings
 */
export const getOrCreateShopSettings = async (shopCode) => {
    const cleanCode = (shopCode || "").trim().toUpperCase();
    let settings = await ShopSettings.findOne({ shopCode: cleanCode });

    if (!settings) {
        settings = await ShopSettings.create({
            shopCode: cleanCode,
            services: {},
            pricing: {},
            paymentConfig: {}
        });
        console.log(`⚙️ Auto-provisioned default ShopSettings for [${cleanCode}]`);
    }

    return settings;
};

const ShopSettings = mongoose.model("ShopSettings", shopSettingsSchema);

export default ShopSettings;

