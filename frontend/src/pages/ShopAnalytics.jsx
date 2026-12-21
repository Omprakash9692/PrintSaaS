import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  BarChart3,
  IndianRupee,
  Printer,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
} from "lucide-react";
import API_URL from "../services/api";
import Navbar from "../components/Navbar";

const fmt = (paise = 0) =>
  `₹${(Number(paise || 0) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const ShopAnalytics = () => {
  const [period, setPeriod] = useState("month");
  const [summaryData, setSummaryData] = useState(null);
  const [timeseries, setTimeseries] = useState([]);
  const [printers, setPrinters] = useState({ agents: [], printerPerformance: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadAnalytics = async () => {
    setLoading(true);
    setError("");
    const token = localStorage.getItem("token");
    const headers = { Authorization: `Bearer ${token}` };

    try {
      const [sumRes, tsRes, prtRes] = await Promise.all([
        fetch(`${API_URL}/shops/analytics/summary?period=${period}`, { headers }),
        fetch(`${API_URL}/shops/analytics/timeseries?period=${period}`, { headers }),
        fetch(`${API_URL}/shops/analytics/printers`, { headers }),
      ]);

      const [sumJson, tsJson, prtJson] = await Promise.all([
        sumRes.json(),
        tsRes.json(),
        prtRes.json(),
      ]);

      if (!sumRes.ok) throw new Error(sumJson.message || "Failed to load summary");
      setSummaryData(sumJson);
      setTimeseries(tsJson.series || []);
      setPrinters({
        agents: prtJson.agents || [],
        printerPerformance: prtJson.printerPerformance || [],
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnalytics();
  }, [period]);

  const s = summaryData?.summary;
  const maxSeriesOrders = Math.max(1, ...timeseries.map((t) => t.orders));
  const totalColorPages =
    (summaryData?.colorBreakdown || []).reduce((acc, r) => acc + r.pages, 0) || 1;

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
              <ArrowLeft size={14} /> Back to Order Queue
            </Link>
            <h1 style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <BarChart3 size={24} style={{ color: "var(--primary)" }} />
              Shop Business Analytics
            </h1>
            <p>Verified printing revenue, order trends, B&amp;W vs Color usage, and printer health.</p>
          </div>

          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              style={{
                padding: "0.5rem 0.85rem",
                borderRadius: "var(--radius-sm)",
                border: "1px solid var(--border-color)",
                background: "#fff",
                fontWeight: 600,
              }}
            >
              <option value="day">Today (Daily)</option>
              <option value="week">Last 7 Days (Weekly)</option>
              <option value="month">Last 30 Days (Monthly)</option>
              <option value="year">Last 365 Days</option>
            </select>

            <button
              type="button"
              className="btn-secondary"
              onClick={loadAnalytics}
              disabled={loading}
            >
              <RefreshCw size={15} className={loading ? "spin-icon" : ""} /> Refresh
            </button>
          </div>
        </div>

        {error && (
          <div className="saas-card" style={{ color: "#dc2626", marginBottom: "1rem", padding: "1rem" }}>
            {error}
          </div>
        )}

        {s && (
          <>
            <div className="metrics-grid" style={{ marginBottom: "1.5rem" }}>
              <div className="metric-card">
                <div className="metric-info">
                  <p>Verified Revenue (PAID)</p>
                  <div className="metric-value">{fmt(s.verifiedRevenuePaise)}</div>
                  <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                    Print: {fmt(s.printCostRevenuePaise)} • Fee: {fmt(s.serviceFeeRevenuePaise)}
                  </span>
                </div>
                <div className="metric-icon-box completed">
                  <IndianRupee size={22} />
                </div>
              </div>

              <div className="metric-card">
                <div className="metric-info">
                  <p>Paid / Total Orders</p>
                  <div className="metric-value">
                    {s.paidOrders} / {s.totalOrders}
                  </div>
                  <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                    Avg order: {fmt(s.averageOrderValuePaise)}
                  </span>
                </div>
                <div className="metric-icon-box printing">
                  <Printer size={22} />
                </div>
              </div>

              <div className="metric-card">
                <div className="metric-info">
                  <p>Completed Jobs</p>
                  <div className="metric-value">{s.completedOrders}</div>
                  <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                    Success rate: {s.completionRatePercent}%
                  </span>
                </div>
                <div className="metric-icon-box completed">
                  <CheckCircle2 size={22} />
                </div>
              </div>

              <div className="metric-card">
                <div className="metric-info">
                  <p>Failed Jobs</p>
                  <div className="metric-value">{s.failedOrders}</div>
                  <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                    {s.totalPagesPrinted} total pages printed
                  </span>
                </div>
                <div className="metric-icon-box failed">
                  <AlertCircle size={22} />
                </div>
              </div>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
                gap: "1rem",
                marginBottom: "1.5rem",
              }}
            >
              <div className="saas-card" style={{ padding: "1.25rem" }}>
                <h3 style={{ marginBottom: "1rem", fontSize: "1.05rem" }}>B&amp;W vs Color Statistics</h3>
                {(summaryData?.colorBreakdown || []).length === 0 ? (
                  <p style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>No paid print jobs yet.</p>
                ) : (
                  summaryData.colorBreakdown.map((item) => {
                    const pct = Math.round((item.pages / totalColorPages) * 100);
                    return (
                      <div key={item._id || "BW"} style={{ marginBottom: "0.85rem" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.85rem", marginBottom: "0.3rem" }}>
                          <strong>{item._id || "B/W"}</strong>
                          <span>
                            {item.pages} pgs ({pct}%) • {fmt(item.revenuePaise)}
                          </span>
                        </div>
                        <div style={{ height: 10, background: "#e2e8f0", borderRadius: 999, overflow: "hidden" }}>
                          <div
                            style={{
                              width: `${pct}%`,
                              height: "100%",
                              background: item._id === "COLOR" ? "#4f46e5" : "#334155",
                            }}
                          />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="saas-card" style={{ padding: "1.25rem" }}>
                <h3 style={{ marginBottom: "1rem", fontSize: "1.05rem" }}>Service Usage Breakdown</h3>
                {(summaryData?.serviceUsage || []).length === 0 ? (
                  <p style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>No service usage data yet.</p>
                ) : (
                  summaryData.serviceUsage.map((item, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        padding: "0.55rem 0",
                        borderBottom: "1px solid var(--border-color)",
                        fontSize: "0.85rem",
                      }}
                    >
                      <span>
                        <strong>{item._id?.paperSize || "A4"}</strong> • {item._id?.sides || "SINGLE"}
                      </span>
                      <span>
                        {item.jobs} docs • {item.pages} pages
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="saas-card" style={{ padding: "1.25rem", marginBottom: "1.5rem" }}>
              <h3 style={{ marginBottom: "1rem", fontSize: "1.05rem" }}>Orders &amp; Revenue Trend</h3>
              {timeseries.length === 0 ? (
                <p style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>No paid orders in this period.</p>
              ) : (
                timeseries.map((row) => (
                  <div
                    key={row.bucket}
                    style={{ display: "flex", alignItems: "center", gap: "0.75rem", marginBottom: "0.6rem", fontSize: "0.82rem" }}
                  >
                    <span style={{ width: 110, fontFamily: "monospace" }}>{row.bucket}</span>
                    <div style={{ flex: 1, height: 10, background: "#e2e8f0", borderRadius: 999, overflow: "hidden" }}>
                      <div
                        style={{
                          width: `${Math.round((row.orders / maxSeriesOrders) * 100)}%`,
                          height: "100%",
                          background: "var(--primary)",
                        }}
                      />
                    </div>
                    <span style={{ width: 170, textAlign: "right" }}>
                      {row.orders} orders • {fmt(row.revenuePaise)}
                    </span>
                  </div>
                ))
              )}
            </div>

            <div className="saas-card" style={{ padding: "1.25rem" }}>
              <h3 style={{ marginBottom: "1rem", fontSize: "1.05rem" }}>Agent &amp; Printer Performance</h3>
              {printers.printerPerformance.length === 0 ? (
                <p style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>
                  No printer performance records yet ({printers.agents.length} registered agent(s)).
                </p>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
                    <thead>
                      <tr style={{ textAlign: "left", borderBottom: "1px solid var(--border-color)" }}>
                        <th style={{ padding: "0.6rem" }}>Printer</th>
                        <th style={{ padding: "0.6rem" }}>Agent</th>
                        <th style={{ padding: "0.6rem" }}>Completed</th>
                        <th style={{ padding: "0.6rem" }}>Failed</th>
                        <th style={{ padding: "0.6rem" }}>Pages Spooled</th>
                        <th style={{ padding: "0.6rem" }}>Success Rate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {printers.printerPerformance.map((p, i) => (
                        <tr key={i} style={{ borderBottom: "1px solid var(--border-color)" }}>
                          <td style={{ padding: "0.6rem", fontWeight: 600 }}>{p.printerName}</td>
                          <td style={{ padding: "0.6rem", fontFamily: "monospace" }}>{p.agentId}</td>
                          <td style={{ padding: "0.6rem", color: "#059669" }}>{p.completedJobs}</td>
                          <td style={{ padding: "0.6rem", color: "#dc2626" }}>{p.failedJobs}</td>
                          <td style={{ padding: "0.6rem" }}>{p.pagesSpooled}</td>
                          <td style={{ padding: "0.6rem", fontWeight: 700 }}>{p.successRatePercent}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
};

export default ShopAnalytics;
