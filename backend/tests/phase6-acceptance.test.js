import assert from "assert";
import { requireRole, requirePlatformAdmin, requireAnyAdmin, requireShopOwner } from "../middleware/rbacMiddleware.js";
import { PLAN_PRICING_PAISE } from "../models/Subscription.js";

const runMockMiddleware = (middleware, user) => {
    let statusCode = 200;
    let body = null;
    let nextCalled = false;

    const req = { user };
    const res = {
        status(code) {
            statusCode = code;
            return this;
        },
        json(payload) {
            body = payload;
            return this;
        }
    };
    const next = () => {
        nextCalled = true;
    };

    middleware(req, res, next);
    return { statusCode, body, nextCalled };
};

console.log("=========================================================");
console.log("  🚀 PrintSaaS Phase 6: RBAC & Platform Admin Tests      ");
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

test("1. Unauthenticated request rejected with 401 by requireRole", () => {
    const r = runMockMiddleware(requireAnyAdmin, null);
    assert.strictEqual(r.statusCode, 401);
    assert.strictEqual(r.nextCalled, false);
});

test("2. SHOP_OWNER rejected with 403 on all admin routes", () => {
    const r1 = runMockMiddleware(requireAnyAdmin, { id: "u1", role: "SHOP_OWNER", shopCode: "SHOP1" });
    const r2 = runMockMiddleware(requirePlatformAdmin, { id: "u1", role: "SHOP_OWNER", shopCode: "SHOP1" });
    assert.strictEqual(r1.statusCode, 403);
    assert.strictEqual(r2.statusCode, 403);
});

test("3. SUPPORT_ADMIN allowed on shared monitoring routes", () => {
    const r = runMockMiddleware(requireAnyAdmin, { id: "s1", role: "SUPPORT_ADMIN" });
    assert.strictEqual(r.nextCalled, true);
    assert.strictEqual(r.statusCode, 200);
});

test("4. SUPPORT_ADMIN blocked with 403 on PLATFORM_ADMIN-only routes (billing, suspension, audit logs)", () => {
    const r = runMockMiddleware(requirePlatformAdmin, { id: "s1", role: "SUPPORT_ADMIN" });
    assert.strictEqual(r.statusCode, 403);
    assert.strictEqual(r.nextCalled, false);
});

test("5. PLATFORM_ADMIN allowed on all admin routes", () => {
    const r1 = runMockMiddleware(requireAnyAdmin, { id: "a1", role: "PLATFORM_ADMIN" });
    const r2 = runMockMiddleware(requirePlatformAdmin, { id: "a1", role: "PLATFORM_ADMIN" });
    assert.strictEqual(r1.nextCalled, true);
    assert.strictEqual(r2.nextCalled, true);
});

test("6. Shop analytics route restricted strictly to SHOP_OWNER", () => {
    const ok = runMockMiddleware(requireShopOwner, { id: "u1", role: "SHOP_OWNER", shopCode: "SHOP1" });
    const denyAdmin = runMockMiddleware(requireShopOwner, { id: "a1", role: "PLATFORM_ADMIN" });
    const denySupport = runMockMiddleware(requireShopOwner, { id: "s1", role: "SUPPORT_ADMIN" });
    assert.strictEqual(ok.nextCalled, true);
    assert.strictEqual(denyAdmin.statusCode, 403);
    assert.strictEqual(denySupport.statusCode, 403);
});

test("7. Custom requireRole enforces exact whitelist", () => {
    const mw = requireRole(["PLATFORM_ADMIN"]);
    assert.strictEqual(runMockMiddleware(mw, { id: "a1", role: "PLATFORM_ADMIN" }).nextCalled, true);
    assert.strictEqual(runMockMiddleware(mw, { id: "s1", role: "SUPPORT_ADMIN" }).statusCode, 403);
});

test("8. Subscription plan pricing stored in integer paise (separate from customer GMV)", () => {
    assert.strictEqual(Number.isInteger(PLAN_PRICING_PAISE.FREE_TRIAL), true);
    assert.strictEqual(Number.isInteger(PLAN_PRICING_PAISE.BASIC), true);
    assert.strictEqual(Number.isInteger(PLAN_PRICING_PAISE.PRO), true);
    assert.strictEqual(Number.isInteger(PLAN_PRICING_PAISE.ENTERPRISE), true);
    assert.strictEqual(PLAN_PRICING_PAISE.FREE_TRIAL, 0);
    assert.ok(PLAN_PRICING_PAISE.PRO > PLAN_PRICING_PAISE.BASIC);
});

console.log(`\n=========================================================`);
console.log(`  Phase 6 Unit/RBAC Results: ${passed} Passed, ${failed} Failed`);
console.log(`=========================================================\n`);
process.exit(failed > 0 ? 1 : 0);
