import dotenv from "dotenv";
import dns from "dns";
dns.setServers(["8.8.8.8", "1.1.1.1"]);

import mongoose from "mongoose";
import crypto from "crypto";
import path from "path";
import fs from "fs";

const envPath = fs.existsSync(path.resolve(process.cwd(), "backend", ".env"))
    ? path.resolve(process.cwd(), "backend", ".env")
    : path.resolve(process.cwd(), ".env");
dotenv.config({ path: envPath });

import User from "../models/User.js";
import Order from "../models/Order.js";
import ShopSettings, { getOrCreateShopSettings } from "../models/ShopSettings.js";
import { encryptSecret, decryptSecret } from "../utils/encryption.js";
import { calculatePrintQuote, resolveRateKey, resolveRatePaise } from "../utils/pricingEngine.js";
import {
    getShopSettings,
    updateShopSettings,
    updateShopPaymentSettings,
    getShop
} from "../controllers/shopController.js";
import {
    calculateQuote,
    createOrder,
    verifyPayment
} from "../controllers/orderController.js";

const runPhase4Tests = async () => {
    console.log("=========================================================");
    console.log("  🚀 PrintSaaS Phase 4: Dynamic Pricing & Shop Settings  ");
    console.log("=========================================================\n");

    let passed = 0;
    let failed = 0;

    const test = async (name, fn) => {
        try {
            await fn();
            console.log(`  ✅ [PASS] ${name}`);
            passed++;
        } catch (err) {
            console.error(`  ❌ [FAIL] ${name}`);
            console.error(`     Error: ${err.message}\n`);
            failed++;
        }
    };

    const createMockRes = () => {
        const res = {
            statusCode: 200,
            jsonData: null,
            status(code) {
                this.statusCode = code;
                return this;
            },
            json(data) {
                this.jsonData = data;
                return this;
            },
            setHeader() {},
            sendFile() { this.statusCode = 200; return this; }
        };
        return res;
    };

    try {
        await mongoose.connect(process.env.MONGO_URI);
        console.log(" Connected to MongoDB for Phase 4 acceptance test execution.\n");

        const timestamp = Date.now();
        const shopCodeA = `SHOP_P4_A_${timestamp}`;
        const shopCodeB = `SHOP_P4_B_${timestamp}`;

        // Create test shop users
        await User.create([
            {
                ownerName: "Alpha Owner",
                email: `alpha_${timestamp}@test.com`,
                password: "hashedpassword123",
                shopName: "Alpha Print Store",
                shopCode: shopCodeA
            },
            {
                ownerName: "Beta Owner",
                email: `beta_${timestamp}@test.com`,
                password: "hashedpassword123",
                shopName: "Beta Budget Xerox",
                shopCode: shopCodeB
            }
        ]);

        const mockUserA = { shopCode: shopCodeA, role: "shop_owner" };
        const mockUserB = { shopCode: shopCodeB, role: "shop_owner" };

        // TEST 1: Default Settings Auto-Provisioning
        await test("1. Auto-provision default ShopSettings for new shops on initial access", async () => {
            const settingsA = await getOrCreateShopSettings(shopCodeA);
            if (!settingsA || settingsA.shopCode !== shopCodeA) {
                throw new Error("Failed to auto-provision settings for Shop A");
            }
            if (settingsA.pricing.a4_bw_single !== 200) {
                throw new Error(`Expected default A4 B/W single 200p, got ${settingsA.pricing.a4_bw_single}`);
            }
            if (settingsA.services.allowColor !== true || settingsA.services.serviceFeePaise !== 0) {
                throw new Error("Default services not properly initialized");
            }
        });

        // TEST 2: Independent Custom Settings Configuration (Tenant Isolation)
        await test("2. Configure distinct pricing and capabilities independently for two shops", async () => {
            // Configure Shop A (Premium: Color, A3, Duplex, Custom rates + ₹5 convenience fee)
            const reqA = {
                user: mockUserA,
                body: {
                    services: {
                        allowColor: true,
                        allowA3: true,
                        allowDuplex: true,
                        serviceFeePaise: 500, // ₹5.00
                        minimumOrderPaise: 1000 // ₹10.00
                    },
                    pricing: {
                        a4_bw_single: 300,    // ₹3.00
                        a4_bw_double: 500,    // ₹5.00
                        a4_color_single: 1500,// ₹15.00
                        a4_color_double: 2500,// ₹25.00
                        a3_bw_single: 800,    // ₹8.00
                        a3_bw_double: 1200,   // ₹12.00
                        a3_color_single: 3000,// ₹30.00
                        a3_color_double: 5000 // ₹50.00
                    }
                }
            };
            const resA = createMockRes();
            await updateShopSettings(reqA, resA);
            if (resA.statusCode !== 200) {
                throw new Error(`Failed to update Shop A settings: ${JSON.stringify(resA.jsonData)}`);
            }

            // Configure Shop B (Budget monochrome-only: No Color, No A3, Duplex allowed, 0 fee)
            const reqB = {
                user: mockUserB,
                body: {
                    services: {
                        allowColor: false,
                        allowA3: false,
                        allowDuplex: true,
                        serviceFeePaise: 0,
                        minimumOrderPaise: 100 // ₹1.00
                    },
                    pricing: {
                        a4_bw_single: 150,    // ₹1.50
                        a4_bw_double: 250     // ₹2.50
                    }
                }
            };
            const resB = createMockRes();
            await updateShopSettings(reqB, resB);
            if (resB.statusCode !== 200) {
                throw new Error(`Failed to update Shop B settings: ${JSON.stringify(resB.jsonData)}`);
            }

            // Verify strict tenant isolation
            const freshA = await ShopSettings.findOne({ shopCode: shopCodeA });
            const freshB = await ShopSettings.findOne({ shopCode: shopCodeB });

            if (freshA.pricing.a4_bw_single !== 300 || freshB.pricing.a4_bw_single !== 150) {
                throw new Error("Pricing cross-contamination detected between shops!");
            }
            if (freshA.services.allowColor !== true || freshB.services.allowColor !== false) {
                throw new Error("Service settings cross-contamination detected between shops!");
            }
        });

        // TEST 3: AES-256-GCM Direct-to-Shop Encryption & Decryption
        await test("3. Secure Direct-to-Shop BYOK credentials with AES-256-GCM encryption", async () => {
            const rawSecret = "rzp_sec_AlphaLiveSecret_9999XYZ";
            const reqPay = {
                user: mockUserA,
                body: {
                    mode: "DIRECT_RAZORPAY",
                    razorpayKeyId: "rzp_live_alpha123",
                    razorpayKeySecret: rawSecret,
                    upiId: "alpha@hdfcbank"
                }
            };
            const resPay = createMockRes();
            await updateShopPaymentSettings(reqPay, resPay);

            if (resPay.statusCode !== 200) {
                throw new Error(`Failed to update payment settings: ${JSON.stringify(resPay.jsonData)}`);
            }

            // Verify raw secret is NOT stored in DB plaintext
            const doc = await ShopSettings.findOne({ shopCode: shopCodeA });
            if (!doc.paymentConfig.razorpayKeySecretEncrypted) {
                throw new Error("Encrypted secret missing in database");
            }
            if (doc.paymentConfig.razorpayKeySecretEncrypted === rawSecret) {
                throw new Error("SECURITY FAILURE: Secret stored in raw plaintext!");
            }

            // Verify correct decryption
            const decrypted = decryptSecret(doc.paymentConfig.razorpayKeySecretEncrypted);
            if (decrypted !== rawSecret) {
                throw new Error(`Decrypted secret mismatch: expected "${rawSecret}", got "${decrypted}"`);
            }

            // Verify public/owner API hides the raw secret
            const reqGet = { user: mockUserA };
            const resGet = createMockRes();
            await getShopSettings(reqGet, resGet);
            if (resGet.jsonData.paymentConfig.hasSecretConfigured !== true) {
                throw new Error("Expected hasSecretConfigured to be true");
            }
            if (resGet.jsonData.paymentConfig.razorpayKeySecret || resGet.jsonData.paymentConfig.razorpayKeySecretEncrypted) {
                throw new Error("SECURITY FAILURE: Raw or encrypted secret leaked in settings API response!");
            }
        });

        // TEST 4: Backend Dynamic Pricing Engine Quotation Accuracy
        await test("4. Calculate exact integer-paise quotations for B&W vs Color, Single vs Double Sided", async () => {
            const settingsA = await ShopSettings.findOne({ shopCode: shopCodeA });

            // Case A1: 5 pages, 2 copies, B/W Single-Sided on Shop A
            // Total impressions = 5 * 2 = 10. Rate = 300p. Cost = 3000p. Fee = 500p. Total = 3500p (₹35.00)
            const quote1 = calculatePrintQuote(settingsA, {
                pages: 5,
                copies: 2,
                colorMode: "B/W",
                paperSize: "A4",
                side: "SINGLE"
            });
            if (quote1.printCostPaise !== 3000 || quote1.serviceFeePaise !== 500 || quote1.totalAmountPaise !== 3500) {
                throw new Error(`Shop A B/W quote mismatch: expected 3500p, got ${quote1.totalAmountPaise}p`);
            }
            if (quote1.totalAmount !== 35) {
                throw new Error(`Expected totalAmount ₹35.00, got ${quote1.totalAmount}`);
            }

            // Case A2: 5 pages, 2 copies, B/W Double-Sided on Shop A
            // Sheets per copy = ceil(5/2) = 3. Total sheets = 3 * 2 = 6. Rate = 500p. Cost = 3000p. Fee = 500p. Total = 3500p
            const quote2 = calculatePrintQuote(settingsA, {
                pages: 5,
                copies: 2,
                colorMode: "B/W",
                paperSize: "A4",
                side: "DOUBLE"
            });
            if (quote2.sheets !== 6 || quote2.printCostPaise !== 3000 || quote2.totalAmountPaise !== 3500) {
                throw new Error(`Shop A Double-Sided quote mismatch: expected 6 sheets, 3500p, got ${quote2.sheets} sheets, ${quote2.totalAmountPaise}p`);
            }

            // Case A3: 4 pages, 1 copy, Color Double-Sided on Shop A
            // Sheets = ceil(4/2) = 2. Rate = 2500p. Cost = 5000p. Fee = 500p. Total = 5500p (₹55.00)
            const quote3 = calculatePrintQuote(settingsA, {
                pages: 4,
                copies: 1,
                colorMode: "Color",
                paperSize: "A4",
                side: "DOUBLE"
            });
            if (quote3.printCostPaise !== 5000 || quote3.totalAmountPaise !== 5500) {
                throw new Error(`Shop A Color quote mismatch: expected 5500p, got ${quote3.totalAmountPaise}p`);
            }

            // Case B1: Shop B for the exact same order (5 pages, 2 copies, B/W Single-Sided)
            // Total impressions = 10. Rate = 150p. Cost = 1500p. Fee = 0p. Total = 1500p (₹15.00)
            const settingsB = await ShopSettings.findOne({ shopCode: shopCodeB });
            const quoteB = calculatePrintQuote(settingsB, {
                pages: 5,
                copies: 2,
                colorMode: "B/W",
                paperSize: "A4",
                side: "SINGLE"
            });
            if (quoteB.totalAmountPaise !== 1500 || quoteB.totalAmount !== 15) {
                throw new Error(`Shop B quote mismatch: expected 1500p (₹15), got ${quoteB.totalAmountPaise}p (₹${quoteB.totalAmount})`);
            }
        });

        // TEST 5: Strict Service Restriction Enforcement
        await test("5. Reject quotation requests for unsupported services (Color, A3, Duplex)", async () => {
            const settingsB = await ShopSettings.findOne({ shopCode: shopCodeB });

            // Shop B disabled Color
            let rejectedColor = false;
            try {
                calculatePrintQuote(settingsB, {
                    pages: 2,
                    copies: 1,
                    colorMode: "Color",
                    paperSize: "A4",
                    side: "SINGLE"
                });
            } catch (err) {
                rejectedColor = true;
                if (!err.message.includes("Color printing is not supported")) {
                    throw new Error(`Unexpected error message: ${err.message}`);
                }
            }
            if (!rejectedColor) throw new Error("Failed to reject Color print request on monochrome-only shop");

            // Shop B disabled A3
            let rejectedA3 = false;
            try {
                calculatePrintQuote(settingsB, {
                    pages: 2,
                    copies: 1,
                    colorMode: "B/W",
                    paperSize: "A3",
                    side: "SINGLE"
                });
            } catch (err) {
                rejectedA3 = true;
                if (!err.message.includes("A3 paper size is not supported")) {
                    throw new Error(`Unexpected error message: ${err.message}`);
                }
            }
            if (!rejectedA3) throw new Error("Failed to reject A3 print request on non-A3 shop");
        });

        // TEST 6: Anti-Tampering & Zero Client Pricing Trust
        await test("6. Reject or strip client-tampered pricing amounts on order creation", async () => {
            // Customer attempts to submit client-side manipulated amount of ₹1.00 (100 paise)
            // for an order that genuinely costs ₹35.00 (3500 paise)
            const fakeOrderId = `ORD_TAMPER_${Date.now()}`;
            const reqCreate = {
                body: {
                    orderId: fakeOrderId,
                    shopCode: shopCodeA,
                    customerName: "Attacker Bob",
                    customerPhone: "9876543210",
                    document: {
                        fileName: "invoice.pdf",
                        fileUrl: "https://example.com/invoice.pdf",
                        fileType: "application/pdf",
                        pageCount: 5
                    },
                    printOptions: {
                        colorMode: "B/W",
                        paperSize: "A4",
                        copies: 2,
                        side: "SINGLE"
                    },
                    // Malicious attempt to forge price
                    amount: 1,
                    pricing: {
                        totalAmount: 1,
                        totalAmountPaise: 100,
                        ratePerPage: 0.1
                    }
                }
            };
            const resCreate = createMockRes();
            await createOrder(reqCreate, resCreate);

            if (resCreate.statusCode !== 201) {
                throw new Error(`Order creation failed: ${JSON.stringify(resCreate.jsonData)}`);
            }

            // Verify order in database has authoritative backend-calculated price
            const createdOrder = await Order.findOne({ orderId: fakeOrderId });
            if (!createdOrder) throw new Error("Created order not found in database");

            if (createdOrder.pricing.totalAmountPaise !== 3500 || createdOrder.pricing.totalAmount !== 35) {
                throw new Error(`ANTI-TAMPERING FAILURE: Order amount was manipulated! Stored: ₹${createdOrder.pricing.totalAmount}`);
            }
            if (createdOrder.pricing.ratePerPagePaise !== 300) {
                throw new Error("Authoritative ratePerPagePaise was not preserved");
            }
        });

        // TEST 7: Immutable Pricing Snapshot Retention
        await test("7. Preserve immutable price snapshot when shop owner subsequently alters rates", async () => {
            const orderId = `ORD_SNAPSHOT_${Date.now()}`;
            const reqOrder = {
                body: {
                    orderId,
                    shopCode: shopCodeA,
                    customerName: "Alice Customer",
                    customerPhone: "9876543211",
                    document: {
                        fileName: "contract.pdf",
                        fileUrl: "https://example.com/contract.pdf",
                        fileType: "application/pdf",
                        pageCount: 2
                    },
                    printOptions: {
                        colorMode: "B/W",
                        paperSize: "A4",
                        copies: 1,
                        side: "SINGLE"
                    }
                }
            };
            const resOrder = createMockRes();
            await createOrder(reqOrder, resOrder);
            if (resOrder.statusCode !== 201) throw new Error("Order creation failed");

            const savedOrderBefore = await Order.findOne({ orderId });
            // Initial: 2 pages * 300p + 500p fee = 1100p (₹11.00)
            if (savedOrderBefore.pricing.totalAmountPaise !== 1100) {
                throw new Error(`Expected 1100p, got ${savedOrderBefore.pricing.totalAmountPaise}p`);
            }

            // Shop Owner updates prices significantly (e.g. rate triples to ₹10 / 1000p)
            await ShopSettings.updateOne(
                { shopCode: shopCodeA },
                { $set: { "pricing.a4_bw_single": 1000, "services.serviceFeePaise": 1500 } }
            );

            // Fetch order again; verify snapshot remained 100% immutable
            const savedOrderAfter = await Order.findOne({ orderId });
            if (savedOrderAfter.pricing.totalAmountPaise !== 1100) {
                throw new Error(`IMMUTABILITY VIOLATION: Order price changed to ${savedOrderAfter.pricing.totalAmountPaise}`);
            }
            if (savedOrderAfter.pricing.ratePerPagePaise !== 300) {
                throw new Error("IMMUTABILITY VIOLATION: Order snapshot rate was altered");
            }
        });

        // TEST 8: Direct-to-Shop Merchant Gateway Signature Verification
        await test("8. Verify payment using shop-specific merchant secret (Direct-to-Shop BYOK)", async () => {
            // Part A: Cryptographic HMAC SHA-256 verification using shop's encrypted/decrypted secret
            const merchantSecret = "shop_custom_secret_key_8888";
            await ShopSettings.updateOne(
                { shopCode: shopCodeA },
                {
                    $set: {
                        "paymentConfig.mode": "DIRECT_RAZORPAY",
                        "paymentConfig.razorpayKeyId": "rzp_test_shop_8888",
                        "paymentConfig.razorpayKeySecretEncrypted": encryptSecret(merchantSecret)
                    }
                }
            );

            const testOrderIdA = `ORD_HMAC_${Date.now()}`;
            const reqOrderA = {
                body: {
                    orderId: testOrderIdA,
                    shopCode: shopCodeA,
                    customerName: "Crypto Verified Customer",
                    customerPhone: "9876543212",
                    document: {
                        fileName: "thesis.pdf",
                        fileUrl: "https://example.com/thesis.pdf",
                        fileType: "application/pdf",
                        pageCount: 10
                    },
                    printOptions: {
                        colorMode: "B/W",
                        paperSize: "A4",
                        copies: 1,
                        side: "SINGLE"
                    }
                }
            };
            const resOrderA = createMockRes();
            await createOrder(reqOrderA, resOrderA);

            const rzpOrderId = `order_rzp_${Date.now()}`;
            const rzpPaymentId = `pay_rzp_${Date.now()}`;

            // 1. Attempt with invalid/tampered signature -> MUST REJECT
            const reqTampered = {
                body: {
                    razorpay_order_id: rzpOrderId,
                    razorpay_payment_id: rzpPaymentId,
                    razorpay_signature: "tampered_fake_signature_xxxx",
                    orderId: testOrderIdA
                }
            };
            const resTampered = createMockRes();
            await verifyPayment(reqTampered, resTampered);
            if (resTampered.statusCode !== 400) {
                throw new Error("SECURITY FAILURE: Invalid HMAC signature was accepted!");
            }

            // 2. Compute authentic HMAC SHA-256 using shop's merchant secret
            const validPayload = `${rzpOrderId}|${rzpPaymentId}`;
            const authenticSignature = crypto
                .createHmac("sha256", merchantSecret)
                .update(validPayload)
                .digest("hex");

            const reqValid = {
                body: {
                    razorpay_order_id: rzpOrderId,
                    razorpay_payment_id: rzpPaymentId,
                    razorpay_signature: authenticSignature,
                    orderId: testOrderIdA
                }
            };
            const resValid = createMockRes();
            await verifyPayment(reqValid, resValid);

            if (resValid.statusCode !== 200) {
                throw new Error(`Valid HMAC payment verification failed: ${JSON.stringify(resValid.jsonData)}`);
            }

            const paidOrderA = await Order.findOne({ orderId: testOrderIdA });
            if (paidOrderA.paymentStatus !== "PAID" || paidOrderA.status !== "PENDING") {
                throw new Error(`Expected PAID and PENDING, got ${paidOrderA.paymentStatus} and ${paidOrderA.status}`);
            }

            // Part B: Mock mode verification for sandbox/offline testing
            await ShopSettings.updateOne(
                { shopCode: shopCodeB },
                { $set: { "paymentConfig.mode": "MOCK" } }
            );

            const testOrderIdB = `ORD_MOCK_${Date.now()}`;
            const reqOrderB = {
                body: {
                    orderId: testOrderIdB,
                    shopCode: shopCodeB,
                    document: { fileName: "memo.pdf", pageCount: 1 },
                    printOptions: { colorMode: "B/W", paperSize: "A4", copies: 1, side: "SINGLE" }
                }
            };
            const resOrderB = createMockRes();
            await createOrder(reqOrderB, resOrderB);

            const reqVerifyMock = {
                body: {
                    razorpay_order_id: `mock_order_${testOrderIdB}`,
                    razorpay_payment_id: `mock_pay_${Date.now()}`,
                    razorpay_signature: "mock_signature",
                    orderId: testOrderIdB
                }
            };
            const resVerifyMock = createMockRes();
            await verifyPayment(reqVerifyMock, resVerifyMock);
            if (resVerifyMock.statusCode !== 200) {
                throw new Error("Mock payment verification failed");
            }
        });

        // Cleanup test data
        console.log("\n🧹 Cleaning up test artifacts...");
        await User.deleteMany({ shopCode: { $in: [shopCodeA, shopCodeB] } });
        await ShopSettings.deleteMany({ shopCode: { $in: [shopCodeA, shopCodeB] } });
        await Order.deleteMany({ shopCode: { $in: [shopCodeA, shopCodeB] } });

        console.log("\n=========================================================");
        console.log(`  Phase 4 Acceptance Test Results: ${passed} Passed, ${failed} Failed`);
        console.log("=========================================================\n");

        if (failed > 0) {
            process.exit(1);
        } else {
            console.log("🎉 ALL PHASE 4 ACCEPTANCE TESTS PASSED!\n");
            process.exit(0);
        }
    } catch (error) {
        console.error("Fatal test execution error:", error);
        process.exit(1);
    }
};

runPhase4Tests();
