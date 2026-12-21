import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { adminFetch, formatPaise, getAdminUser } from "../services/api";

const PlatformDashboard = () => {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const user = getAdminUser();
  const isFullAdmin = user?.role === "PLATFORM_ADMIN";

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await adminFetch("/admin/overview");
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Platform Overview</h1>
          <p>Real-time health of PrintSaaS shops, print agents, orders, and subscriptions.</p>
        </div>
        <button type="button" className="btn" onClick={load} disabled={loading}>
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      {error && <div className="card" style={{ color: "#dc2626", marginBottom: "1rem" }}>{error}</div>}

      {isFullAdmin && (
        <div className="notice-banner">
          <strong>Revenue Separation Rule:</strong> Customer printing GMV flows directly to print shops and is <strong>never</strong> counted as PrintSaaS platform subscription revenue (MRR).
        </div>
      )}

      {data && (
        <>
          <div className="kpi-grid">
            <div className="card">
              <div className="kpi-label">Registered Shops</div>
              <div className="kpi-value">{data.shops.total}</div>
              <div className="kpi-sub">
                {data.shops.ACTIVE} Active • {data.shops.PENDING_APPROVAL} Pending • {data.shops.SUSPENDED} Suspended
              </div>
            </div>

            <div className="card">
              <div className="kpi-label">Agent Fleet</div>
              <div className="kpi-value">
                {data.agents.online} / {data.agents.active}
              </div>
              <div className="kpi-sub">
                Online now • {data.agents.offline} Offline • {data.agents.totalPrinters} Printers synced
              </div>
            </div>

            <div className="card">
              <div className="kpi-label">Orders Today / Total</div>
              <div className="kpi-value">
                {data.orders.today} / {data.orders.total}
              </div>
              <div className="kpi-sub">
                {data.orders.completed} Completed • {data.orders.failed} Failed ({data.orders.failureRatePercent}%)
              </div>
            </div>

            <div className="card">
              <div className="kpi-label">Open Support Tickets</div>
              <div className="kpi-value">{data.support.openTickets}</div>
              <div className="kpi-sub">Awaiting support response</div>
            </div>
          </div>

          {isFullAdmin && data.financials && (
            <div className="kpi-grid">
              <div className="card" style={{ borderLeft: "4px solid #4f46e5" }}>
                <div className="kpi-label">PrintSaaS Platform MRR (Subscriptions)</div>
                <div className="kpi-value">{formatPaise(data.financials.platformSubscriptionMrrPaise)}</div>
                <div className="kpi-sub">
                  {data.financials.activeSubscriptions} active of {data.financials.totalSubscriptions} subscriptions
                </div>
              </div>

              <div className="card" style={{ borderLeft: "4px solid #059669" }}>
                <div className="kpi-label">Customer Printing GMV (Shop Revenue)</div>
                <div className="kpi-value">{formatPaise(data.financials.customerPrintingGmvPaise)}</div>
                <div className="kpi-sub">Excluded from PrintSaaS platform revenue</div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default PlatformDashboard;
