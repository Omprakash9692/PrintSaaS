import { useEffect, useState } from "react";
import { RefreshCw, Plus, Save } from "lucide-react";
import { adminFetch, formatPaise } from "../services/api";

const SubscriptionManager = () => {
  const [tab, setTab] = useState("subscriptions");
  const [summary, setSummary] = useState(null);
  const [subs, setSubs] = useState([]);
  const [plans, setPlans] = useState([]);
  const [txns, setTxns] = useState([]);
  const [txnSummary, setTxnSummary] = useState(null);
  const [form, setForm] = useState({ shopCode: "", plan: "PRO", billingCycle: "MONTHLY", status: "ACTIVE" });
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const [subRes, planRes, txnRes] = await Promise.all([
        adminFetch("/admin/subscriptions"),
        adminFetch("/admin/subscriptions/plans"),
        adminFetch("/admin/subscriptions/transactions"),
      ]);
      setSummary(subRes.summary);
      setSubs(subRes.subscriptions || []);
      setPlans(planRes.plans || []);
      setTxns(txnRes.transactions || []);
      setTxnSummary(txnRes.summary || null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const handleAssign = async (e) => {
    e.preventDefault();
    try {
      await adminFetch("/admin/subscriptions/plan", {
        method: "POST",
        body: JSON.stringify(form),
      });
      setForm({ shopCode: "", plan: "PRO", billingCycle: "MONTHLY", status: "ACTIVE" });
      load();
    } catch (err) {
      alert(err.message);
    }
  };

  const handlePlanField = (code, path, value) => {
    setPlans((prev) =>
      prev.map((p) => {
        if (p.code !== code) return p;
        if (path.startsWith("limits.")) {
          const key = path.split(".")[1];
          return { ...p, limits: { ...p.limits, [key]: Number(value) } };
        }
        if (path.startsWith("features.")) {
          const key = path.split(".")[1];
          return { ...p, features: { ...p.features, [key]: Boolean(value) } };
        }
        return { ...p, [path]: value };
      })
    );
  };

  const savePlan = async (plan) => {
    try {
      await adminFetch(`/admin/subscriptions/plans/${plan.code}`, {
        method: "PUT",
        body: JSON.stringify(plan),
      });
      alert(`Plan ${plan.code} saved!`);
      load();
    } catch (err) {
      alert(err.message);
    }
  };

  const statusPill = (s) => {
    if (s === "ACTIVE" || s === "PAID") return "pill pill-green";
    if (s === "GRACE_PERIOD" || s === "CREATED") return "pill pill-amber";
    if (s === "EXPIRED" || s === "FAILED" || s === "CANCELLED") return "pill pill-red";
    return "pill pill-gray";
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Platform Subscriptions &amp; Plans</h1>
          <p>PrintSaaS SaaS recurring revenue (strictly separated from customer printing GMV).</p>
        </div>
        <button type="button" className="btn" onClick={load} disabled={loading}>
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      {summary && (
        <div className="kpi-grid">
          <div className="card" style={{ borderLeft: "4px solid #4f46e5" }}>
            <div className="kpi-label">Platform MRR</div>
            <div className="kpi-value">{formatPaise(summary.mrrPaise)}</div>
          </div>
          <div className="card">
            <div className="kpi-label">Projected ARR</div>
            <div className="kpi-value">{formatPaise(summary.arrPaise)}</div>
          </div>
          <div className="card">
            <div className="kpi-label">Collected Subscription Revenue</div>
            <div className="kpi-value" style={{ color: "#059669" }}>
              {formatPaise(txnSummary?.totalPlatformRevenuePaise ?? summary.collectedRevenuePaise)}
            </div>
          </div>
          <div className="card">
            <div className="kpi-label">Total Subscriptions</div>
            <div className="kpi-value">{summary.totalSubscriptions}</div>
          </div>
        </div>
      )}

      <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1.25rem" }}>
        <button type="button" className={`btn ${tab === "subscriptions" ? "btn-primary" : ""}`} onClick={() => setTab("subscriptions")}>
          Shop Subscriptions
        </button>
        <button type="button" className={`btn ${tab === "plans" ? "btn-primary" : ""}`} onClick={() => setTab("plans")}>
          Plan Configuration
        </button>
        <button type="button" className={`btn ${tab === "transactions" ? "btn-primary" : ""}`} onClick={() => setTab("transactions")}>
          Revenue Ledger ({txns.length})
        </button>
      </div>

      {tab === "subscriptions" && (
        <>
          <form onSubmit={handleAssign} className="card" style={{ marginBottom: "1.25rem", display: "flex", gap: "0.75rem", flexWrap: "wrap", alignItems: "center" }}>
            <input
              className="input"
              placeholder="Shop Code (e.g. A1B2C3D4)"
              value={form.shopCode}
              onChange={(e) => setForm({ ...form, shopCode: e.target.value.toUpperCase() })}
              required
            />
            <select className="select" value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value })}>
              <option value="FREE">FREE</option>
              <option value="BASIC">BASIC</option>
              <option value="PRO">PRO</option>
            </select>
            <select className="select" value={form.billingCycle} onChange={(e) => setForm({ ...form, billingCycle: e.target.value })}>
              <option value="MONTHLY">MONTHLY</option>
              <option value="ANNUAL">ANNUAL</option>
            </select>
            <select className="select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="ACTIVE">ACTIVE</option>
              <option value="GRACE_PERIOD">GRACE_PERIOD</option>
              <option value="EXPIRED">EXPIRED</option>
              <option value="CANCELLED">CANCELLED</option>
            </select>
            <button type="submit" className="btn btn-primary">
              <Plus size={15} /> Assign / Update
            </button>
          </form>

          <div className="card table-wrap" style={{ padding: 0 }}>
            <table>
              <thead>
                <tr>
                  <th>Shop</th>
                  <th>Plan</th>
                  <th>Cycle</th>
                  <th>Fee</th>
                  <th>Status</th>
                  <th>Period Ends</th>
                  <th>Orders Used</th>
                </tr>
              </thead>
              <tbody>
                {subs.length === 0 ? (
                  <tr><td colSpan={7} style={{ textAlign: "center", color: "#64748b", padding: "2rem" }}>No subscriptions yet</td></tr>
                ) : (
                  subs.map((s) => (
                    <tr key={s._id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{s.shopId?.shopName || s.shopCode}</div>
                        <div style={{ fontFamily: "monospace", fontSize: "0.75rem", color: "#64748b" }}>{s.shopCode}</div>
                      </td>
                      <td><span className="pill pill-blue">{s.plan}</span></td>
                      <td>{s.billingCycle}</td>
                      <td style={{ fontWeight: 700 }}>{formatPaise(s.amountPaise)}</td>
                      <td><span className={statusPill(s.status)}>{s.status}</span></td>
                      <td style={{ fontSize: "0.78rem", color: "#64748b" }}>
                        {(s.currentPeriodEnd || s.renewalDate) ? new Date(s.currentPeriodEnd || s.renewalDate).toLocaleDateString() : "—"}
                      </td>
                      <td>{s.usage?.ordersThisMonth || 0}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === "plans" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "1rem" }}>
          {plans.map((p) => (
            <div className="card" key={p.code} style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <h3>{p.code}</h3>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => savePlan(p)}>
                  <Save size={13} /> Save
                </button>
              </div>
              <label style={{ fontSize: "0.78rem" }}>
                Name
                <input className="input" style={{ width: "100%", marginTop: 4 }} value={p.name} onChange={(e) => handlePlanField(p.code, "name", e.target.value)} />
              </label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
                <label style={{ fontSize: "0.76rem" }}>
                  Monthly (paise)
                  <input type="number" className="input" style={{ width: "100%", marginTop: 3 }} value={p.monthlyPricePaise} onChange={(e) => handlePlanField(p.code, "monthlyPricePaise", Number(e.target.value))} />
                </label>
                <label style={{ fontSize: "0.76rem" }}>
                  Annual (paise)
                  <input type="number" className="input" style={{ width: "100%", marginTop: 3 }} value={p.annualPricePaise} onChange={(e) => handlePlanField(p.code, "annualPricePaise", Number(e.target.value))} />
                </label>
                <label style={{ fontSize: "0.76rem" }}>
                  Max Agents
                  <input type="number" className="input" style={{ width: "100%", marginTop: 3 }} value={p.limits?.maxAgents || 1} onChange={(e) => handlePlanField(p.code, "limits.maxAgents", e.target.value)} />
                </label>
                <label style={{ fontSize: "0.76rem" }}>
                  Monthly Orders
                  <input type="number" className="input" style={{ width: "100%", marginTop: 3 }} value={p.limits?.maxMonthlyOrders || 100} onChange={(e) => handlePlanField(p.code, "limits.maxMonthlyOrders", e.target.value)} />
                </label>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem", fontSize: "0.8rem" }}>
                <label style={{ display: "flex", gap: "0.45rem", alignItems: "center" }}>
                  <input type="checkbox" checked={Boolean(p.features?.allowShopAnalytics)} onChange={(e) => handlePlanField(p.code, "features.allowShopAnalytics", e.target.checked)} />
                  Allow Shop Analytics
                </label>
                <label style={{ display: "flex", gap: "0.45rem", alignItems: "center" }}>
                  <input type="checkbox" checked={Boolean(p.features?.allowDirectRazorpay)} onChange={(e) => handlePlanField(p.code, "features.allowDirectRazorpay", e.target.checked)} />
                  Allow Direct Razorpay
                </label>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === "transactions" && (
        <div className="card table-wrap" style={{ padding: 0 }}>
          <table>
            <thead>
              <tr>
                <th>Txn ID</th>
                <th>Shop</th>
                <th>Type</th>
                <th>Plan</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Provider</th>
                <th>Date</th>
              </tr>
            </thead>
            <tbody>
              {txns.length === 0 ? (
                <tr><td colSpan={8} style={{ textAlign: "center", color: "#64748b", padding: "2rem" }}>No subscription transactions yet</td></tr>
              ) : (
                txns.map((t) => (
                  <tr key={t.transactionId}>
                    <td style={{ fontFamily: "monospace", fontWeight: 700 }}>{t.transactionId}</td>
                    <td style={{ fontFamily: "monospace" }}>{t.shopCode}</td>
                    <td>{t.type}</td>
                    <td>{t.plan} ({t.billingCycle})</td>
                    <td style={{ fontWeight: 700 }}>{formatPaise(t.amountPaise)}</td>
                    <td><span className={statusPill(t.status)}>{t.status}</span></td>
                    <td>{t.gatewayProvider}</td>
                    <td style={{ fontSize: "0.78rem", color: "#64748b" }}>{new Date(t.createdAt).toLocaleString()}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default SubscriptionManager;
