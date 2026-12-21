import mongoose from "mongoose";

const userSchema = mongoose.Schema({
    shopName: {
        type: String,
        required: function () { return this.role === "SHOP_OWNER"; },
        trim: true,
        default: null
    },
    ownerName: {
        type: String,
        required: true,
        trim: true
    },
    email: {
        type: String,
        required: true,
        unique: true,
        trim: true,
        lowercase: true
    },
    password: {
        type: String,
        required: true,
        trim: true
    },
    shopCode: {
        type: String,
        required: function () { return this.role === "SHOP_OWNER"; },
        unique: true,
        sparse: true,
        trim: true,
        default: undefined
    },
    role: {
        type: String,
        enum: ["SHOP_OWNER", "PLATFORM_ADMIN", "SUPPORT_ADMIN"],
        default: "SHOP_OWNER",
        index: true
    },
    status: {
        type: String,
        enum: ["PENDING_APPROVAL", "ACTIVE", "SUSPENDED", "REJECTED"],
        default: "ACTIVE",
        index: true
    },
    suspensionReason: {
        type: String,
        default: null
    },
    suspendedAt: {
        type: Date,
        default: null
    },
    approvedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null
    },
    approvedAt: {
        type: Date,
        default: null
    },
    lastLoginAt: {
        type: Date,
        default: Date.now
    }
}, {
    timestamps: true
});

userSchema.index({ role: 1, status: 1 });

const User = mongoose.model("User", userSchema);
export default User;