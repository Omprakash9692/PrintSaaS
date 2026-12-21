import dotenv from "dotenv";
import dns from "dns";
import path from "path";
import fs from "fs";
import mongoose from "mongoose";
import User from "../models/User.js";
import Subscription from "../models/Subscription.js";
import { seedDefaultPlans, normalizePlanCode } from "../models/SubscriptionPlan.js";
import { getCurrentPeriodKey } from "../utils/subscriptionService.js";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

const envPath = fs.existsSync(path.resolve(process.cwd(), "backend", ".env"))
    ? path.resolve(process.cwd(), "backend", ".env")
    : path.resolve(process.cwd(), ".env");
dotenv.config({ path: envPath });

const migrateAndSeed = async () => {
    await mongoose.connect(process.env.MONGO_URI);
    console.log("Connected to MongoDB for Phase 7 plan seeding & subscription migration.");

    await seedDefaultPlans();
    console.log("✅ Seeded FREE, BASIC, PRO subscription plans.");

    // 1. Migrate legacy plan codes on existing Subscription documents
    const legacySubs = await Subscription.find({ plan: { $in: ["FREE_TRIAL", "ENTERPRISE"] } });
    for (const sub of legacySubs) {
        const nextPlan = normalizePlanCode(sub.plan);
        console.log(`🔄 Migrating subscription [${sub.shopCode}]: ${sub.plan} -> ${nextPlan}`);
        sub.plan = nextPlan;
        if (!sub.currentPeriodEnd) sub.currentPeriodEnd = sub.renewalDate;
        await sub.save();
    }

    // 2. Provision FREE subscription for any existing SHOP_OWNER lacking one
    const shops = await User.find({ role: "SHOP_OWNER" }, { _id: 1, shopCode: 1 }).lean();
    let provisioned = 0;
    const now = new Date();
    const farFuture = new Date(now);
    farFuture.setFullYear(farFuture.getFullYear() + 10);

    for (const shop of shops) {
        if (!shop.shopCode) continue;
        const exists = await Subscription.exists({ shopCode: shop.shopCode.toUpperCase() });
        if (!exists) {
            await Subscription.create({
                shopCode: shop.shopCode.toUpperCase(),
                shopId: shop._id,
                plan: "FREE",
                status: "ACTIVE",
                amountPaise: 0,
                billingCycle: "MONTHLY",
                startDate: now,
                currentPeriodStart: now,
                currentPeriodEnd: farFuture,
                renewalDate: farFuture,
                usage: { periodKey: getCurrentPeriodKey(now), ordersThisMonth: 0, lastResetAt: now }
            });
            provisioned++;
        }
    }

    console.log(`✅ Provisioned FREE subscriptions for ${provisioned} existing shop(s).`);
    await mongoose.disconnect();
};

migrateAndSeed().catch((err) => {
    console.error("Phase 7 migration error:", err);
    process.exit(1);
});
