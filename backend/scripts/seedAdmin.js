import dotenv from "dotenv";
import dns from "dns";
import path from "path";
import fs from "fs";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import User from "../models/User.js";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

const envPath = fs.existsSync(path.resolve(process.cwd(), "backend", ".env"))
    ? path.resolve(process.cwd(), "backend", ".env")
    : path.resolve(process.cwd(), ".env");
dotenv.config({ path: envPath });

const seedAdmins = async () => {
    await mongoose.connect(process.env.MONGO_URI);
    console.log("Connected to MongoDB for admin seeding.");

    // Ensure legacy non-sparse unique index on shopCode is replaced with a sparse unique index
    // so multiple PLATFORM_ADMIN / SUPPORT_ADMIN accounts can exist without a shopCode.
    try {
        const indexes = await User.collection.indexes();
        const shopCodeIdx = indexes.find((idx) => idx.name === "shopCode_1");
        if (shopCodeIdx && !shopCodeIdx.sparse) {
            await User.collection.dropIndex("shopCode_1");
            await User.collection.createIndex({ shopCode: 1 }, { unique: true, sparse: true });
            console.log("🔄 Migrated shopCode_1 index to sparse unique.");
        }
    } catch (idxErr) {
        console.warn("⚠️ Index migration check warning:", idxErr.message);
    }

    const platformEmail = (process.env.ADMIN_EMAIL || "admin@printsaas.in").toLowerCase();
    const platformPass = process.env.ADMIN_PASSWORD || "Admin@12345";

    const supportEmail = (process.env.SUPPORT_ADMIN_EMAIL || "support@printsaas.in").toLowerCase();
    const supportPass = process.env.SUPPORT_ADMIN_PASSWORD || "Support@12345";

    for (const cfg of [
        { email: platformEmail, password: platformPass, name: "Platform Super Admin", role: "PLATFORM_ADMIN" },
        { email: supportEmail, password: supportPass, name: "Support Admin", role: "SUPPORT_ADMIN" }
    ]) {
        const existing = await User.findOne({ email: cfg.email });
        if (existing) {
            existing.role = cfg.role;
            existing.status = "ACTIVE";
            await existing.save();
            console.log(`✅ Updated existing admin: ${cfg.email} (${cfg.role})`);
        } else {
            const hash = await bcrypt.hash(cfg.password, 10);
            await User.create({
                ownerName: cfg.name,
                email: cfg.email,
                password: hash,
                role: cfg.role,
                status: "ACTIVE"
            });
            console.log(`🚀 Created admin: ${cfg.email} (${cfg.role})`);
        }
    }

    await mongoose.disconnect();
    console.log("Admin seeding complete.");
};

seedAdmins().catch((err) => {
    console.error("Seed admin error:", err);
    process.exit(1);
});
