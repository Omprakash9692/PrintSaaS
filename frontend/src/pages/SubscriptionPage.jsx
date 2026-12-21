import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  CreditCard,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Crown,
} from "lucide-react";
import API_URL from "../services/api";
import Navbar from "../components/Navbar";

const fmt = (paise = 0) =>
  `₹${(Number(paise || 0) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const SubscriptionPage = () => {
  const [plans, setPlans] = useState([]);
  const [subData, setSubData] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [billingCycle, setBillingCycle] = useState("MONTHLY");
  const [loading, setLoading] = useState(true);
  const [busyPlan, setBusyPlan] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const headers = () => ({
    "Content-Type": "application/json",
    Authorization: `Bearer ${localStorage.getItem("token")}`,
  });

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const [plansRes, meRes, txnRes] = await Promise.all([
        fetch(`${API_URL}/subscriptions/plans`),
        fetch(`${API_URL}/subscriptions/me`, { headers: headers() }),
        fetch(`${API_URL}/subscriptions/transactions`, { headers: headers() }),
      ]);
      const [plansJson, meJson, txnJson] = await Promise.all([
        plansRes.json(),
        meRes.json(),
        txnRes.json(),
      ]);
      if (!meRes.ok) throw new Error(meJson.message || "Failed to load subscription");
      setPlans(plansJson.plans || []);
      setSubData(meJson);
      setTransactions(txnJson.transactions || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const loadRazorpay = () =>
    new Promise((resolve) => {
      if (window.Razorpay) return resolve(true);
      const s = document.createElement("script");
      s.src = "https://checkout.razorpay.com/v1/checkout.js";
      s.onload = () => resolve(true);
      s.onerror = () => resolve(false);
      document.body.appendChild(s);
    });

  const handleCheckout = async (planCode) => {
    setBusyPlan(planCode);
    setError("");
    setMessage("");
    try {
      const res = await fetch(`${API_URL}/subscriptions/checkout`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ plan: planCode, billingCycle }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to create checkout");

      const { transaction, payment } = data;

      if (payment.isMock) {
        const vRes = await fetch(`${API_URL}/subscriptions/verify`, {
          method: "POST",
          headers: headers(),
          body: JSON.stringify({
            transactionId: transaction.transactionId,
            razorpay_order_id: payment.razorpayOrderId,
            razorpay_payment_id: `mock_sub_pay_${Date.now()}`,
            isMock: true,
          }),
        });
        const vData = await vRes.json();
        if (!vRes.ok) throw new Error(vData.message || "Verification failed");
        setMessage(`Activated ${planCode} plan (Test Mode — ${fmt(transaction.amountPaise)})`);
        await load();
        return;
      }

      const ok = await loadRazorpay();
      if (!ok) throw new Error("Unable to load Razorpay Checkout SDK");

      const rzp = new window.Razorpay({
        key: payment.keyId,
        amount: payment.amountPaise,
        currency: "INR",
        name: "PrintSaaS Subscription",
        description: `${planCode} Plan (${billingCycle})`,
        order_id: payment.razorpayOrderId,
        handler: async (resp) => {
          const vRes = await fetch(`${API_URL}/subscriptions/verify`, {
            method: "POST",
            headers: headers(),
            body: JSON.stringify({
              transactionId: transaction.transactionId,
              razorpay_order_id: resp.razorpay_order_id,
              razorpay_payment_id: resp.razorpay_payment_id,
              razorpay_signature: resp.razorpay_signature,
            }),
          });
          const vData = await vRes.json();
          if (!vRes.ok) {
            setError(vData.message || "Signature verification failed");
          } else {
            setMessage(`Subscription activated on ${planCode} plan!`);
            load();
          }
        },
        theme: { color: "#4f46e5" },
      });
      rzp.open();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyPlan(null);
    }
  };

  const handleDowngrade = async (planCode) => {
    setBusyPlan(planCode);
    setError("");
    setMessage("");
    try {
      const res = await fetch(`${API_URL}/subscriptions/downgrade`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ plan: planCode, billingCycle }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Downgrade failed");
      setMessage(data.message);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyPlan(null);
    }
  };

  const handleCancel = async () => {
    if (!window.confirm("Cancel auto-renewal at the end of your current billing period?")) return;
    setError("");
    setMessage("");
    try {
      const res = await fetch(`${API_URL}/subscriptions/cancel`, {
        method: "POST",
        headers: headers(),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Cancel failed");
      setMessage(data.message);
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  const sub = subData?.subscription;
  const activePlan = subData?.planConfig;
  const rank = { FREE: 0, BASIC: 1, PRO: 2 };

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("shopCode");
    localStorage.removeItem("shopName");
    window.location.href = "/login";
  };

  return (
    <div className="app-container">
      <Navbar showLogout={true} onLogout={handleLogout} />
      <main className="main-content">
        <div className="dashboard-header" style={{ marginBottom: "1.5rem" }}>
          <div>
            <Link
              to="/dashboard"
              className="btn-secondary"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.4rem",
                fontSize: "0.82rem",
                padding: "0.35rem 0.7rem",
                marginBottom: "0.65rem",
                textDecoration: "none",
              }}
            >
              <ArrowLeft size={14} /> Back to Dashboard
            </Link>
            <h1 style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <Crown size={24} style={{ color: "var(--primary)" }} />
              Subscription &amp; Plan
            </h1>
            <p>Manage your PrintSaaS platform plan, renewals, usage limits, and billing history.</p>
          </div>

          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
            <button
              type="button"
              className={billingCycle === "MONTHLY" ? "btn-primary" : "btn-secondary"}
              onClick={() => setBillingCycle("MONTHLY")}
            >
              Monthly
            </button>
            <button
              type="button"
              className={billingCycle === "ANNUAL" ? "btn-primary" : "btn-secondary"}
              onClick={() => setBillingCycle("ANNUAL")}
            >
              Annual (Save ~17%)
            </button>
            <button type="button" className="btn-secondary" onClick={load} disabled={loading}>
              <RefreshCw size={15} /> Refresh
            </button>
          </div>
        </div>

        {message && (
          <div className="saas-card" style={{ background: "#ecfdf5", color: "#047857", border: "1px solid #a7f3d0", padding: "0.85rem 1rem", marginBottom: "1rem" }}>
            {message}
          </div>
        )}
        {error && (
          <div className="saas-card" style={{ background: "#fef2f2", color: "#dc2626", border: "1px solid #fecaca", padding: "0.85rem 1rem", marginBottom: "1rem" }}>
            {error}
          </div>
        )}

        {sub?.status === "GRACE_PERIOD" && (
          <div className="saas-card" style={{ background: "#fffbeb", color: "#92400e", border: "1px solid #fde68a", padding: "1rem", marginBottom: "1rem", display: "flex", gap: "0.65rem", alignItems: "center" }}>
            <AlertTriangle size={20} />
            <span>
              <strong>Grace Period Active:</strong> Your <strong>{sub.plan}</strong> plan expired. Renew within{" "}
              <strong>{sub.graceDaysRemaining} day(s)</strong> to avoid falling back to FREE limits.
            </span>
          </div>
        )}

        {sub && activePlan && (
          <div className="saas-card" style={{ padding: "1.25rem", marginBottom: "1.5rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "1rem", alignItems: "center" }}>
              <div>
                <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", fontWeight: 700, textTransform: "uppercase" }}>
                  Current Plan
                </div>
                <div style={{ fontSize: "1.4rem", fontWeight: 800 }}>
                  {activePlan.name} ({sub.plan}) •{" "}
                  <span style={{ fontSize: "0.85rem", color: sub.status === "GRACE_PERIOD" ? "#d97706" : "#059669" }}>
                    {sub.status}
                  </span>
                </div>
                <div style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                  {sub.plan === "FREE"
                    ? "No renewal required"
                    : `Period ends: ${new Date(sub.currentPeriodEnd).toLocaleDateString()} • ${sub.billingCycle}`}
                  {sub.pendingPlan?.plan && ` • Scheduled downgrade to ${sub.pendingPlan.plan}`}
                  {sub.cancelAtPeriodEnd && " • Will not renew"}
                </div>
              </div>

              <div style={{ display: "flex", gap: "1.25rem", flexWrap: "wrap", fontSize: "0.85rem" }}>
                <div>
                  <strong>Agents:</strong> {sub.usage.activeAgents} / {activePlan.limits?.maxAgents}
                </div>
                <div>
                  <strong>Monthly Orders:</strong> {sub.usage.ordersThisMonth} / {activePlan.limits?.maxMonthlyOrders}
                </div>
                {sub.plan !== "FREE" && !sub.cancelAtPeriodEnd && (
                  <button type="button" className="btn-secondary" style={{ fontSize: "0.78rem", padding: "0.35rem 0.7rem" }} onClick={handleCancel}>
                    Cancel Renewal
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Plan Comparison Cards */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
            gap: "1rem",
            marginBottom: "1.75rem",
          }}
        >
          {plans.map((p) => {
            const currentCode = sub?.plan || "FREE";
            const isCurrent = p.code === currentCode;
            const isUpgrade = (rank[p.code] || 0) > (rank[currentCode] || 0);
            const pricePaise = billingCycle === "ANNUAL" ? p.annualPricePaise : p.monthlyPricePaise;

            return (
              <div
                key={p.code}
                className="saas-card"
                style={{
                  padding: "1.5rem",
                  border: isCurrent ? "2px solid var(--primary)" : "1px solid var(--border-color)",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                }}
              >
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.4rem" }}>
                    <h3>{p.name}</h3>
                    {isCurrent && (
                      <span className="badge badge-completed">Current</span>
                    )}
                  </div>
                  <p style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginBottom: "0.85rem" }}>
                    {p.description}
                  </p>
                  <div style={{ fontSize: "1.75rem", fontWeight: 800, marginBottom: "1rem" }}>
                    {pricePaise === 0 ? "Free" : fmt(pricePaise)}
                    {pricePaise > 0 && (
                      <span style={{ fontSize: "0.8rem", fontWeight: 500, color: "var(--text-muted)" }}>
                        {" "}/ {billingCycle === "ANNUAL" ? "year" : "month"}
                      </span>
                    )}
                  </div>
                  <ul style={{ listStyle: "none", display: "flex", flexDirection: "column", gap: "0.45rem", fontSize: "0.83rem", marginBottom: "1.25rem" }}>
                    <li><CheckCircle2 size={14} style={{ color: "#10b981", marginRight: 6 }} />Up to {p.limits?.maxAgents} Print Agent(s)</li>
                    <li><CheckCircle2 size={14} style={{ color: "#10b981", marginRight: 6 }} />{p.limits?.maxMonthlyOrders} Orders / month</li>
                    <li><CheckCircle2 size={14} style={{ color: "#10b981", marginRight: 6 }} />Up to {p.limits?.maxDocsPerOrder} PDFs / order</li>
                    <li><CheckCircle2 size={14} style={{ color: p.features?.allowShopAnalytics ? "#10b981" : "#cbd5e1", marginRight: 6 }} />Business Analytics {p.features?.allowShopAnalytics ? "Included" : "—"}</li>
                    <li><CheckCircle2 size={14} style={{ color: p.features?.allowDirectRazorpay ? "#10b981" : "#cbd5e1", marginRight: 6 }} />Direct Razorpay {p.features?.allowDirectRazorpay ? "Included" : "—"}</li>
                  </ul>
                </div>

                {isCurrent && p.code !== "FREE" ? (
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={busyPlan === p.code}
                    onClick={() => handleCheckout(p.code)}
                  >
                    <CreditCard size={15} /> Renew {p.name}
                  </button>
                ) : isUpgrade ? (
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={busyPlan === p.code}
                    onClick={() => handleCheckout(p.code)}
                  >
                    <CreditCard size={15} /> Upgrade to {p.name}
                  </button>
                ) : !isCurrent ? (
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={busyPlan === p.code}
                    onClick={() => handleDowngrade(p.code)}
                  >
                    Schedule Downgrade
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>

        {/* Subscription Transaction History */}
        <div className="saas-card" style={{ padding: "1.25rem" }}>
          <h3 style={{ marginBottom: "0.85rem", fontSize: "1.05rem" }}>Subscription Billing History</h3>
          {transactions.length === 0 ? (
            <p style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>No subscription transactions recorded yet.</p>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.84rem" }}>
                <thead>
                  <tr style={{ textAlign: "left", borderBottom: "1px solid var(--border-color)" }}>
                    <th style={{ padding: "0.55rem" }}>Transaction ID</th>
                    <th style={{ padding: "0.55rem" }}>Type</th>
                    <th style={{ padding: "0.55rem" }}>Plan</th>
                    <th style={{ padding: "0.55rem" }}>Amount</th>
                    <th style={{ padding: "0.55rem" }}>Status</th>
                    <th style={{ padding: "0.55rem" }}>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {transactions.map((t) => (
                    <tr key={t.transactionId} style={{ borderBottom: "1px solid var(--border-color)" }}>
                      <td style={{ padding: "0.55rem", fontFamily: "monospace", fontWeight: 600 }}>{t.transactionId}</td>
                      <td style={{ padding: "0.55rem" }}>{t.type}</td>
                      <td style={{ padding: "0.55rem" }}>{t.plan} ({t.billingCycle})</td>
                      <td style={{ padding: "0.55rem", fontWeight: 700 }}>{fmt(t.amountPaise)}</td>
                      <td style={{ padding: "0.55rem" }}>{t.status}</td>
                      <td style={{ padding: "0.55rem", color: "var(--text-muted)" }}>
                        {new Date(t.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

export default SubscriptionPage;
