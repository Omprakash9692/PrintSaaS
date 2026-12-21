import { useEffect, useState } from "react";
import { adminFetch, formatPaise } from "../services/api";

const PlatformAnalytics = () => {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);

  useEffect(() => {
    adminFetch(`/admin/analytics?days=${days}`).then(setData).catch(() => {});
  }, [days]);

  const maxOrders = Math.max(1, ...(data?.dailyTrend || []).map((d) => d.orders));
  const totalColorPages = (data?.colorVsBw || []).reduce((acc, r) => acc + r.pages, 0) || 1;
  const totalPaperPages = (data?.paperSizes || []).reduce((acc, r) => acc + r.pages, 0) || 1;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Platform Analytics</h1>
          <p>Aggregated cross-shop print volume, color vs B/W trends, and paper usage.</p>
        </div>
        <select className="select" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
        </select>
      </div>

      {data && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "1rem" }}>
          <div className="card">
            <h3 style={{ marginBottom: "1rem", fontSize: "1rem" }}>Color vs B/W Usage</h3>
            {(data.colorVsBw || []).length === 0 ? (
              <p style={{ color: "#64748b", fontSize: "0.85rem" }}>No print data in selected period.</p>
            ) : (
              data.colorVsBw.map((r) => (
                <div className="bar-row" key={r._id || "UNKNOWN"}>
                  <span style={{ width: 65, fontWeight: 600 }}>{r._id || "B/W"}</span>
                  <div className="bar-track">
                    <div
                      className="bar-fill"
                      style={{
                        width: `${Math.round((r.pages / totalColorPages) * 100)}%`,
                        background: r._id === "COLOR" ? "#4f46e5" : "#475569",
                      }}
                    />
                  </div>
                  <span style={{ width: 90, textAlign: "right", fontSize: "0.78rem" }}>{r.pages} pgs</span>
                </div>
              ))
            )}
          </div>

          <div className="card">
            <h3 style={{ marginBottom: "1rem", fontSize: "1rem" }}>Paper Size Distribution</h3>
            {(data.paperSizes || []).length === 0 ? (
              <p style={{ color: "#64748b", fontSize: "0.85rem" }}>No print data in selected period.</p>
            ) : (
              data.paperSizes.map((r) => (
                <div className="bar-row" key={r._id || "A4"}>
                  <span style={{ width: 65, fontWeight: 600 }}>{r._id || "A4"}</span>
                  <div className="bar-track">
                    <div
                      className="bar-fill"
                      style={{
                        width: `${Math.round((r.pages / totalPaperPages) * 100)}%`,
                        background: r._id === "A3" ? "#059669" : "#2563eb",
                      }}
                    />
                  </div>
                  <span style={{ width: 90, textAlign: "right", fontSize: "0.78rem" }}>{r.pages} pgs</span>
                </div>
              ))
            )}
          </div>

          <div className="card" style={{ gridColumn: "1 / -1" }}>
            <h3 style={{ marginBottom: "1rem", fontSize: "1rem" }}>Daily Paid Order Volume & Shop GMV</h3>
            {(data.dailyTrend || []).length === 0 ? (
              <p style={{ color: "#64748b", fontSize: "0.85rem" }}>No paid orders in selected period.</p>
            ) : (
              data.dailyTrend.map((d) => (
                <div className="bar-row" key={d._id}>
                  <span style={{ width: 95, fontFamily: "monospace", fontSize: "0.78rem" }}>{d._id}</span>
                  <div className="bar-track">
                    <div className="bar-fill" style={{ width: `${Math.round((d.orders / maxOrders) * 100)}%` }} />
                  </div>
                  <span style={{ width: 170, textAlign: "right", fontSize: "0.78rem" }}>
                    {d.orders} orders • {formatPaise(d.customerGmvPaise)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default PlatformAnalytics;
