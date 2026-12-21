import assert from "assert";
import crypto from "crypto";
import { DEFAULT_PLANS, normalizePlanCode } from "../models/SubscriptionPlan.js";
import { GRACE_PERIOD_DAYS } from "../models/Subscription.js";
import {
    calculateCheckoutAmountPaise,
    evaluateLifecycleTransition,
    computePeriodEnd,
    verifyRazorpayCheckoutSignature,
    verifyRazorpayWebhookSignature
} from "../utils/subscriptionService.js";
import { requirePlatformAdmin, requireShopOwner } from "../middleware/rbacMiddleware.js";

console.log("=========================================================");
console.log("  🚀 PrintSaaS Phase 7: Subscription Billing Tests       ");
console.log("=========================================================\n");

let passed = 0;
let failed = 0;

const test = (name, fn) => {
    try {
        fn();
        console.log(`  ✅ [PASS] ${name}`);
        passed++;
    } catch (err) {
        console.error(`  ❌ [FAIL] ${name}: ${err.message}`);
        failed++;
    }
};

const getPlan = (code) => DEFAULT_PLANS.find((p) => p.code === code);

test("1. Default plan catalog defines FREE, BASIC, PRO with integer paise prices", () => {
    assert.strictEqual(DEFAULT_PLANS.length, 3);
    assert.deepStrictEqual(DEFAULT_PLANS.map((p) => p.code), ["FREE", "BASIC", "PRO"]);
    for (const p of DEFAULT_PLANS) {
        assert.strictEqual(Number.isInteger(p.monthlyPricePaise), true);
        assert.strictEqual(Number.isInteger(p.annualPricePaise), true);
    }
    assert.strictEqual(getPlan("FREE").monthlyPricePaise, 0);
    assert.strictEqual(getPlan("FREE").features.allowShopAnalytics, false);
    assert.strictEqual(getPlan("BASIC").features.allowShopAnalytics, true);
    assert.ok(getPlan("PRO").limits.maxAgents > getPlan("BASIC").limits.maxAgents);
});

test("2. Legacy plan codes normalize cleanly (FREE_TRIAL -> FREE, ENTERPRISE -> PRO)", () => {
    assert.strictEqual(normalizePlanCode("FREE_TRIAL"), "FREE");
    assert.strictEqual(normalizePlanCode("ENTERPRISE"), "PRO");
    assert.strictEqual(normalizePlanCode("basic"), "BASIC");
    assert.strictEqual(normalizePlanCode("unknown"), "FREE");
});

test("3. Checkout pricing: PURCHASE from FREE charges full plan price", () => {
    const res = calculateCheckoutAmountPaise({
        currentSub: { plan: "FREE", status: "ACTIVE" },
        targetPlan: getPlan("BASIC"),
        billingCycle: "MONTHLY"
    });
    assert.strictEqual(res.type, "PURCHASE");
    assert.strictEqual(res.amountPaise, 49900);
    assert.strictEqual(res.proratedCreditPaise, 0);
});

test("4. Checkout pricing: immediate UPGRADE applies remaining-days proration credit", () => {
    const now = new Date("2026-12-16T00:00:00Z");
    const sub = {
        plan: "BASIC",
        status: "ACTIVE",
        amountPaise: 49900,
        currentPeriodStart: new Date("2026-12-01T00:00:00Z"),
        currentPeriodEnd: new Date("2026-12-31T00:00:00Z") // halfway through 30-day cycle
    };
    const res = calculateCheckoutAmountPaise({
        currentSub: sub,
        targetPlan: getPlan("PRO"),
        billingCycle: "MONTHLY",
        now
    });
    assert.strictEqual(res.type, "UPGRADE");
    assert.ok(res.proratedCreditPaise > 24000 && res.proratedCreditPaise < 26000);
    assert.strictEqual(res.amountPaise, 99900 - res.proratedCreditPaise);
});

test("5. Checkout pricing: RENEWAL on same active or grace-period plan charges full price", () => {
    const res = calculateCheckoutAmountPaise({
        currentSub: { plan: "PRO", status: "GRACE_PERIOD", amountPaise: 99900 },
        targetPlan: getPlan("PRO"),
        billingCycle: "ANNUAL"
    });
    assert.strictEqual(res.type, "RENEWAL");
    assert.strictEqual(res.amountPaise, 999000);
});

test("6. Lifecycle: paid ACTIVE past period end enters 7-day GRACE_PERIOD keeping full access", () => {
    const periodEnd = new Date("2026-12-01T00:00:00Z");
    const now = new Date("2026-12-03T00:00:00Z");
    const t = evaluateLifecycleTransition(
        { plan: "PRO", status: "ACTIVE", currentPeriodEnd: periodEnd },
        now
    );
    assert.strictEqual(t.changed, true);
    assert.strictEqual(t.nextStatus, "GRACE_PERIOD");
    assert.strictEqual(t.effectivePlan, "PRO");
    assert.strictEqual(
        t.gracePeriodEndsAt.getTime(),
        periodEnd.getTime() + GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000
    );
});

test("7. Lifecycle: GRACE_PERIOD past gracePeriodEndsAt expires and falls back to FREE", () => {
    const t = evaluateLifecycleTransition(
        {
            plan: "PRO",
            status: "GRACE_PERIOD",
            currentPeriodEnd: new Date("2026-12-01T00:00:00Z"),
            gracePeriodEndsAt: new Date("2026-12-08T00:00:00Z")
        },
        new Date("2026-12-09T00:00:00Z")
    );
    assert.strictEqual(t.changed, true);
    assert.strictEqual(t.nextStatus, "EXPIRED");
    assert.strictEqual(t.nextPlan, "FREE");
    assert.strictEqual(t.effectivePlan, "FREE");
});

test("8. Lifecycle: scheduled downgrade applies at period end", () => {
    const t = evaluateLifecycleTransition(
        {
            plan: "PRO",
            status: "ACTIVE",
            currentPeriodEnd: new Date("2026-12-01T00:00:00Z"),
            pendingPlan: { plan: "FREE", billingCycle: "MONTHLY" }
        },
        new Date("2026-12-02T00:00:00Z")
    );
    assert.strictEqual(t.changed, true);
    assert.strictEqual(t.nextPlan, "FREE");
    assert.strictEqual(t.nextStatus, "ACTIVE");
    assert.strictEqual(t.clearPending, true);
});

test("9. Razorpay checkout HMAC-SHA256 verification accepts valid & rejects tampered signatures", () => {
    const secret = "test_platform_secret_123";
    const orderId = "order_sub_abc";
    const paymentId = "pay_sub_xyz";
    const validSig = crypto.createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");

    assert.strictEqual(verifyRazorpayCheckoutSignature({ orderId, paymentId, signature: validSig, secret }), true);
    assert.strictEqual(verifyRazorpayCheckoutSignature({ orderId, paymentId, signature: "tampered_sig", secret }), false);
    assert.strictEqual(verifyRazorpayCheckoutSignature({ orderId, paymentId, signature: validSig, secret: "wrong" }), false);
});

test("10. Razorpay webhook HMAC-SHA256 verification uses raw body", () => {
    const webhookSecret = "whsec_printsaas_test";
    const rawBody = Buffer.from(JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_1" } } } }));
    const validSig = crypto.createHmac("sha256", webhookSecret).update(rawBody).digest("hex");

    assert.strictEqual(verifyRazorpayWebhookSignature({ rawBody, signature: validSig, webhookSecret }), true);
    assert.strictEqual(verifyRazorpayWebhookSignature({ rawBody: Buffer.from("{}"), signature: validSig, webhookSecret }), false);
});

test("11. computePeriodEnd extends MONTHLY and ANNUAL accurately", () => {
    const start = new Date("2026-01-15T00:00:00Z");
    assert.strictEqual(computePeriodEnd(start, "MONTHLY").getUTCMonth(), 1);
    assert.strictEqual(computePeriodEnd(start, "ANNUAL").getUTCFullYear(), 2027);
});

test("12. RBAC blocks SUPPORT_ADMIN from plan management and enforces SHOP_OWNER on checkout", () => {
    const mockRun = (mw, user) => {
        let code = 200;
        let nextCalled = false;
        mw({ user }, { status(c) { code = c; return this; }, json() { return this; } }, () => { nextCalled = true; });
        return { code, nextCalled };
    };
    assert.strictEqual(mockRun(requirePlatformAdmin, { role: "SUPPORT_ADMIN" }).code, 403);
    assert.strictEqual(mockRun(requirePlatformAdmin, { role: "PLATFORM_ADMIN" }).nextCalled, true);
    assert.strictEqual(mockRun(requireShopOwner, { role: "SHOP_OWNER" }).nextCalled, true);
    assert.strictEqual(mockRun(requireShopOwner, { role: "PLATFORM_ADMIN" }).code, 403);
});

console.log(`\n=========================================================`);
console.log(`  Phase 7 Acceptance Results: ${passed} Passed, ${failed} Failed`);
console.log(`=========================================================\n`);
process.exit(failed > 0 ? 1 : 0);
