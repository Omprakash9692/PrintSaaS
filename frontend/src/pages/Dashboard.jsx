import React, { useState, useEffect } from "react";
import API_URL from "../services/api";
import Navbar from "../components/Navbar";
import StatusBadge from "../components/StatusBadge";
import { QRCodeSVG } from "qrcode.react";
import {
  Clock,
  Printer,
  CheckCircle,
  FileText,
  Copy,
  Layers,
  FileSpreadsheet,
  Inbox,
  RefreshCw,
  Play,
  Check,
  LayoutGrid,
  QrCode,
  X,
  Store,
  ShieldCheck,
  IndianRupee,
  Settings,
  CreditCard,
  Save,
  Sliders,
  AlertCircle,
} from "lucide-react";

const Dashboard = () => {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [agentStatus, setAgentStatus] = useState(null);
  const [activeTab, setActiveTab] = useState("ALL");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isQRModalOpen, setIsQRModalOpen] = useState(false);
  const [printingOrderId, setPrintingOrderId] = useState(null);
  const [agent, setAgent] = useState(null);
  const [agentToken, setAgentToken] = useState(null);
  const [registeringAgent, setRegisteringAgent] = useState(false);

  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState("pricing");
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSuccess, setSettingsSuccess] = useState("");
  const [settingsError, setSettingsError] = useState("");

  const [shopServices, setShopServices] = useState({
    allowColor: true,
    allowA3: true,
    allowDuplex: true,
    allowCustomCopies: true,
    serviceFee: "0",
    minimumOrder: "1.00",
    maxPagesPerOrder: 500,
    maxCopiesPerOrder: 100,
  });

  const [shopPricing, setShopPricing] = useState({
    a4_bw_single: "2.00",
    a4_bw_double: "3.00",
    a4_color_single: "10.00",
    a4_color_double: "18.00",
    a3_bw_single: "5.00",
    a3_bw_double: "8.00",
    a3_color_single: "20.00",
    a3_color_double: "35.00",
  });

  const [shopPayment, setShopPayment] = useState({
    mode: "PLATFORM_MANAGED",
    razorpayKeyId: "",
    razorpayKeySecret: "",
    hasSecretConfigured: false,
    upiId: "",
  });

  const fetchShopSettings = async () => {
    try {
      setLoadingSettings(true);
      setSettingsError("");
      const token = localStorage.getItem("token");
      const res = await fetch(`${API_URL}/shops/settings/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to load shop settings");

      if (data.services) {
        setShopServices({
          allowColor: data.services.allowColor !== false,
          allowA3: data.services.allowA3 !== false,
          allowDuplex: data.services.allowDuplex !== false,
          allowCustomCopies: data.services.allowCustomCopies !== false,
          serviceFee: ((data.services.serviceFeePaise || 0) / 100).toFixed(2),
          minimumOrder: ((data.services.minimumOrderPaise || 100) / 100).toFixed(2),
          maxPagesPerOrder: data.services.maxPagesPerOrder || 500,
          maxCopiesPerOrder: data.services.maxCopiesPerOrder || 100,
        });
      }

      if (data.pricing) {
        setShopPricing({
          a4_bw_single: ((data.pricing.a4_bw_single ?? 200) / 100).toFixed(2),
          a4_bw_double: ((data.pricing.a4_bw_double ?? 300) / 100).toFixed(2),
          a4_color_single: ((data.pricing.a4_color_single ?? 1000) / 100).toFixed(2),
          a4_color_double: ((data.pricing.a4_color_double ?? 1800) / 100).toFixed(2),
          a3_bw_single: ((data.pricing.a3_bw_single ?? 500) / 100).toFixed(2),
          a3_bw_double: ((data.pricing.a3_bw_double ?? 800) / 100).toFixed(2),
          a3_color_single: ((data.pricing.a3_color_single ?? 2000) / 100).toFixed(2),
          a3_color_double: ((data.pricing.a3_color_double ?? 3500) / 100).toFixed(2),
        });
      }

      if (data.paymentConfig) {
        setShopPayment({
          mode: data.paymentConfig.mode || "PLATFORM_MANAGED",
          razorpayKeyId: data.paymentConfig.razorpayKeyId || "",
          razorpayKeySecret: "",
          hasSecretConfigured: data.paymentConfig.hasSecretConfigured || false,
          upiId: data.paymentConfig.upiId || "",
        });
      }
    } catch (err) {
      console.error("fetchShopSettings error:", err);
      setSettingsError(err.message);
    } finally {
      setLoadingSettings(false);
    }
  };

  const handleSavePricingAndServices = async (e) => {
    e.preventDefault();
    try {
      setSavingSettings(true);
      setSettingsError("");
      setSettingsSuccess("");
      const token = localStorage.getItem("token");

      const payload = {
        services: {
          allowColor: shopServices.allowColor,
          allowA3: shopServices.allowA3,
          allowDuplex: shopServices.allowDuplex,
          allowCustomCopies: shopServices.allowCustomCopies,
          serviceFeePaise: Math.round(parseFloat(shopServices.serviceFee || 0) * 100),
          minimumOrderPaise: Math.round(parseFloat(shopServices.minimumOrder || 1) * 100),
          maxPagesPerOrder: parseInt(shopServices.maxPagesPerOrder, 10) || 500,
          maxCopiesPerOrder: parseInt(shopServices.maxCopiesPerOrder, 10) || 100,
        },
        pricing: {
          a4_bw_single: Math.round(parseFloat(shopPricing.a4_bw_single || 2) * 100),
          a4_bw_double: Math.round(parseFloat(shopPricing.a4_bw_double || 3) * 100),
          a4_color_single: Math.round(parseFloat(shopPricing.a4_color_single || 10) * 100),
          a4_color_double: Math.round(parseFloat(shopPricing.a4_color_double || 18) * 100),
          a3_bw_single: Math.round(parseFloat(shopPricing.a3_bw_single || 5) * 100),
          a3_bw_double: Math.round(parseFloat(shopPricing.a3_bw_double || 8) * 100),
          a3_color_single: Math.round(parseFloat(shopPricing.a3_color_single || 20) * 100),
          a3_color_double: Math.round(parseFloat(shopPricing.a3_color_double || 35) * 100),
        },
      };

      const res = await fetch(`${API_URL}/shops/settings/me`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to update pricing settings");

      setSettingsSuccess("Pricing and service settings updated successfully!");
      setTimeout(() => setSettingsSuccess(""), 4000);
    } catch (err) {
      setSettingsError(err.message);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSavePaymentConfig = async (e) => {
    e.preventDefault();
    try {
      setSavingSettings(true);
      setSettingsError("");
      setSettingsSuccess("");
      const token = localStorage.getItem("token");

      const payload = {
        mode: shopPayment.mode,
        razorpayKeyId: shopPayment.razorpayKeyId,
        upiId: shopPayment.upiId,
      };
      if (shopPayment.razorpayKeySecret && shopPayment.razorpayKeySecret.trim().length > 0) {
        payload.razorpayKeySecret = shopPayment.razorpayKeySecret.trim();
      }

      const res = await fetch(`${API_URL}/shops/settings/payment`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to update payment settings");

      setSettingsSuccess("Payment configuration updated securely!");
      if (data.paymentConfig) {
        setShopPayment((prev) => ({
          ...prev,
          razorpayKeySecret: "",
          hasSecretConfigured: data.paymentConfig.hasSecretConfigured,
        }));
      }
      setTimeout(() => setSettingsSuccess(""), 4000);
    } catch (err) {
      setSettingsError(err.message);
    } finally {
      setSavingSettings(false);
    }
  };

  const fetchOrders = async () => {
    try {
      const token = localStorage.getItem("token");

      const response = await fetch(`${API_URL}/orders/shop`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message || "Failed to fetch orders");
      }
      setOrders(data.orders);
    } catch (error) {
      alert(error.message);
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchOrders();
    fetchAgentStatus();
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      fetchAgentStatus();
    }, 10000);

    return () => {
      clearInterval(interval);
    };
  }, []);

  const handleManualRefresh = () => {
    setIsRefreshing(true);
    fetchOrders();
    fetchAgentStatus();
  };

  const registerPrintAgent = async () => {
    try {
      setRegisteringAgent(true);
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_URL}/agents/register`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: "Main Shop Computer",
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Failed to register agent");
      }
      setAgent(data.agent);
      setAgentToken(data.token);
    } catch (error) {
      alert(error.message);
    } finally {
      setRegisteringAgent(false);
    }
  };
  const fetchAgentStatus = async () => {
    try {
      const token = localStorage.getItem("token");

      const response = await fetch(`${API_URL}/agents/status`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await response.json();

      if (!response.ok) {
        setAgentStatus(null);
        return;
      }
      setAgentStatus(data.agent);
    } catch (error) {
      console.error("Failed to fetch agent status:", error);
      setAgentStatus(null);
    }
  };

  const updateStatus = async (orderId, status) => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_URL}/orders/${orderId}/status`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          status,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Failed to update status");
      }

      setOrders((previousOrders) =>
        previousOrders.map((order) =>
          order.orderId === orderId
            ? {
                ...order,
                ...data.order,
                document: data.order.document || order.document,
              }
            : order,
        ),
      );
    } catch (error) {
      alert(error.message);
    }
  };

  const handlePrint = async (orderId, docId = null) => {
    try {
      const targetKey = docId ? `${orderId}_${docId}` : orderId;
      setPrintingOrderId(targetKey);
      const token = localStorage.getItem("token");

      const url = docId
        ? `${API_URL}/orders/${orderId}/${docId}/print`
        : `${API_URL}/orders/${orderId}/print`;

      const response = await fetch(url, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(
          data.message || "Failed to download document for printing",
        );
      }

      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const iframe = document.createElement("iframe");
      iframe.style.display = "none";
      iframe.src = blobUrl;
      document.body.appendChild(iframe);

      iframe.onload = () => {
        iframe.contentWindow.print();
        // Revoke blob URL after a delay to free memory
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
        setPrintingOrderId(null);
      };
    } catch (error) {
      alert(error.message);
      setPrintingOrderId(null);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("shopCode");
    localStorage.removeItem("shopName");
    window.location.href = "/login";
  };

  const handlePrintCounterPoster = () => {
    window.print();
  };

  const storedShopCode = localStorage.getItem("shopCode") || "";
  const storedShopName = localStorage.getItem("shopName") || "Print Shop";

  if (loading) {
    return (
      <div className="app-container">
        <Navbar showLogout={true} onLogout={handleLogout} />
        <main className="main-content">
          <div className="saas-card empty-state">
            <div
              className="empty-state-icon"
              style={{ animation: "pulse 1.5s infinite" }}
            >
              <RefreshCw size={28} />
            </div>
            <h3 className="empty-state-title">Loading dashboard orders...</h3>
            <p className="empty-state-subtitle">
              Fetching incoming customer documents
            </p>
          </div>
        </main>
      </div>
    );
  }

  const pendingCount = orders.filter(
    (order) => order.status === "PENDING",
  ).length;
  const printingCount = orders.filter(
    (order) => order.status === "PRINTING",
  ).length;
  const completedCount = orders.filter(
    (order) => order.status === "COMPLETED",
  ).length;
  const failedCount = orders.filter(
    (order) => order.status === "PRINT_FAILED",
  ).length;

  const totalRevenue = orders
    .filter((order) => order.paymentStatus === "PAID")
    .reduce((sum, order) => sum + (order.pricing?.totalAmount || 0), 0);

  const filteredOrders = orders.filter((order) => {
    if (activeTab === "ALL") return true;
    return order.status === activeTab;
  });

  const shopURL = storedShopCode
    ? `${window.location.origin}/shop/${storedShopCode}`
    : `${window.location.origin}`;

  return (
    <div className="app-container">
      <Navbar showLogout={true} onLogout={handleLogout} />

      <main className="main-content">
        {/* Header Title Section */}
        <div className="dashboard-header">
          <div className="dashboard-title-group">
            <h1>{storedShopName} Dashboard</h1>
            <p>
              Shop Code:{" "}
              <strong
                style={{
                  color: "var(--primary)",
                  fontFamily: "monospace",
                  fontSize: "1rem",
                }}
              >
                {storedShopCode || "N/A"}
              </strong>{" "}
              | Manage print queue & print files securely.
            </p>
          </div>

          {agentStatus && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.5rem",
                padding: "0.5rem 0.75rem",
                borderRadius: "var(--radius-sm)",
                background: agentStatus.online
                  ? "var(--completed-bg)"
                  : "var(--printing-bg)",
                fontSize: "0.8rem",
                fontWeight: "600",
              }}
            >
              <span>{agentStatus.online ? "🟢" : "🔴"}</span>

              <span>
                Print Agent {agentStatus.online ? "Online" : "Offline"}
              </span>
            </div>
          )}

          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <a
              href="/subscription"
              className="btn-secondary"
              style={{ fontSize: "0.875rem", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "0.4rem" }}
            >
              <CreditCard size={16} />
              Plan &amp; Billing
            </a>

            <a
              href="/analytics"
              className="btn-secondary"
              style={{ fontSize: "0.875rem", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "0.4rem" }}
            >
              <Sliders size={16} />
              Analytics
            </a>

            <button
              type="button"
              onClick={() => {
                fetchShopSettings();
                setIsSettingsModalOpen(true);
              }}
              className="btn-secondary"
              style={{ fontSize: "0.875rem" }}
            >
              <Settings size={16} />
              Pricing & Services
            </button>

            <button
              type="button"
              onClick={() => setIsQRModalOpen(true)}
              className="btn-secondary"
              style={{ fontSize: "0.875rem" }}
            >
              <QrCode size={16} />
              My Counter QR Code
            </button>

            <button
              type="button"
              onClick={handleManualRefresh}
              className="btn-secondary"
              disabled={isRefreshing}
              style={{ fontSize: "0.875rem" }}
            >
              <RefreshCw
                size={15}
                className={isRefreshing ? "spin-icon" : ""}
              />
              {isRefreshing ? "Refreshing..." : "Refresh Queue"}
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={registerPrintAgent}
              disabled={registeringAgent}
            >
              {registeringAgent ? "Connecting..." : "Connect Print Agent"}
            </button>
          </div>
        </div>

        {agentToken && (
          <div
            className="saas-card"
            style={{
              marginBottom: "1.5rem",
              padding: "1rem 1.25rem",
            }}
          >
            <h3>Print Agent Token</h3>

            <p
              style={{
                fontSize: "0.85rem",
                color: "var(--text-muted)",
                marginBottom: "0.75rem",
              }}
            >
              Copy this token to the Print Agent computer and add it to the
              agent's .env file.
            </p>

            <code
              style={{
                display: "block",
                padding: "0.75rem",
                background: "var(--bg-secondary)",
                borderRadius: "var(--radius-sm)",
                wordBreak: "break-all",
                fontSize: "0.8rem",
              }}
            >
              {agentToken}
            </code>
          </div>
        )}

        {/* Metric / Summary Cards */}
        <div className="summary-cards-grid">
          <div className="metric-card">
            <div className="metric-info">
              <p>Pending Orders</p>
              <div className="metric-value">{pendingCount}</div>
            </div>
            <div className="metric-icon-box pending">
              <Clock size={22} />
            </div>
          </div>

          <div className="metric-card">
            <div className="metric-info">
              <p>Currently Printing</p>
              <div className="metric-value">{printingCount}</div>
            </div>
            <div className="metric-icon-box printing">
              <Printer size={22} />
            </div>
          </div>

          <div className="metric-card">
            <div className="metric-info">
              <p>Completed</p>
              <div className="metric-value">{completedCount}</div>
            </div>
            <div className="metric-icon-box completed">
              <CheckCircle size={22} />
            </div>
          </div>

          <div className="metric-card">
            <div className="metric-info">
              <p>Print Failed</p>
              <div className="metric-value">{failedCount}</div>
            </div>

            <div className="metric-icon-box failed">
              <X size={22} />
            </div>
          </div>

          <div className="metric-card">
            <div className="metric-info">
              <p>Total Revenue</p>
              <div className="metric-value">₹{totalRevenue}</div>
            </div>
            <div className="metric-icon-box completed">
              <IndianRupee size={22} />
            </div>
          </div>
        </div>

        {/* Filter Navigation Bar */}
        <div style={{ marginBottom: "1.5rem" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: "0.75rem",
            }}
          >
            <h3 style={{ fontSize: "1.15rem" }}>Orders Queue</h3>
            <span style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
              Showing {filteredOrders.length} of {orders.length} orders
            </span>
          </div>

          <div className="filter-bar">
            <button
              className={`filter-tab ${activeTab === "ALL" ? "active" : ""}`}
              onClick={() => setActiveTab("ALL")}
            >
              All Orders ({orders.length})
            </button>
            <button
              className={`filter-tab ${activeTab === "PENDING" ? "active" : ""}`}
              onClick={() => setActiveTab("PENDING")}
            >
              Pending ({pendingCount})
            </button>
            <button
              className={`filter-tab ${activeTab === "PRINTING" ? "active" : ""}`}
              onClick={() => setActiveTab("PRINTING")}
            >
              Printing ({printingCount})
            </button>
            <button
              className={`filter-tab ${activeTab === "COMPLETED" ? "active" : ""}`}
              onClick={() => setActiveTab("COMPLETED")}
            >
              Completed ({completedCount})
            </button>
            <button
              className={`filter-tab ${activeTab === "PRINT_FAILED" ? "active" : ""}`}
              onClick={() => setActiveTab("PRINT_FAILED")}
            >
              Print Failed ({failedCount})
            </button>
          </div>
        </div>

        {/* Orders List / Cards Grid */}
        {filteredOrders.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon">
              <Inbox size={32} />
            </div>
            <h3 className="empty-state-title">
              {activeTab === "ALL"
                ? "No orders yet"
                : `No ${activeTab.toLowerCase()} orders`}
            </h3>
            <p className="empty-state-subtitle">
              New customer print orders will appear here automatically when
              uploaded.
            </p>
          </div>
        ) : (
          <div className="orders-grid">
            {filteredOrders.map((order) => (
              <div
                key={order.orderId}
                className={`order-card ${
                  order.status === "PENDING"
                    ? "pending-card"
                    : order.status === "PRINTING"
                      ? "printing-card"
                      : "completed-card"
                }`}
              >
                <div>
                  {/* Order Card Header */}
                  <div className="order-card-header">
                    <span className="order-id-badge">{order.orderId}</span>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                      <span
                        style={{
                          fontSize: "0.75rem",
                          fontWeight: "700",
                          padding: "0.2rem 0.5rem",
                          borderRadius: "var(--radius-sm)",
                          background:
                            order.paymentStatus === "PAID"
                              ? "rgba(16, 185, 129, 0.12)"
                              : "rgba(239, 68, 68, 0.12)",
                          color:
                            order.paymentStatus === "PAID"
                              ? "#059669"
                              : "#dc2626",
                          border: `1px solid ${
                            order.paymentStatus === "PAID"
                              ? "rgba(16, 185, 129, 0.3)"
                              : "rgba(239, 68, 68, 0.3)"
                          }`,
                        }}
                      >
                        {order.paymentStatus === "PAID"
                          ? `₹${order.pricing?.totalAmount || 0} PAID`
                          : "UNPAID"}
                      </span>
                      <StatusBadge status={order.status} />
                    </div>
                  </div>

                  {/* Document Name & Specs (Single or Multi-Document) */}
                  {order.documents && order.documents.length > 1 ? (
                    <div style={{ margin: "0.75rem 0" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.5rem" }}>
                        <span style={{ fontSize: "0.8rem", fontWeight: "700", color: "var(--primary)" }}>
                          📁 {order.documents.length} Documents in Order
                        </span>
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                        {order.documents.map((doc, idx) => (
                          <div
                            key={doc.docId || idx}
                            style={{
                              background: "var(--bg-secondary, #f8fafc)",
                              border: "1px solid var(--border-color)",
                              borderRadius: "var(--radius-sm)",
                              padding: "0.5rem 0.65rem",
                              fontSize: "0.8rem",
                            }}
                          >
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.25rem" }}>
                              <span style={{ fontWeight: "600", textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap", maxWidth: "160px" }}>
                                {doc.filename}
                              </span>
                              <span
                                style={{
                                  fontSize: "0.7rem",
                                  fontWeight: "700",
                                  padding: "0.15rem 0.4rem",
                                  borderRadius: "4px",
                                  background:
                                    doc.status === "COMPLETED"
                                      ? "rgba(16, 185, 129, 0.15)"
                                      : doc.status === "PRINTING"
                                        ? "rgba(59, 130, 246, 0.15)"
                                        : doc.status === "PRINT_FAILED"
                                          ? "rgba(239, 68, 68, 0.15)"
                                          : "rgba(245, 158, 11, 0.15)",
                                  color:
                                    doc.status === "COMPLETED"
                                      ? "#059669"
                                      : doc.status === "PRINTING"
                                        ? "#2563eb"
                                        : doc.status === "PRINT_FAILED"
                                          ? "#dc2626"
                                          : "#d97706",
                                }}
                              >
                                {doc.status || "PENDING"}
                              </span>
                            </div>
                            <div style={{ color: "var(--text-muted)", fontSize: "0.725rem", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                              <span>
                                {doc.copies}x • {doc.colorMode} • {doc.sides} • {doc.paperSize}
                                {doc.pageRange && doc.pageRange !== "ALL" ? ` • Pgs: ${doc.pageRange}` : ""}
                              </span>
                              {order.status === "PRINTING" && doc.status !== "COMPLETED" && (
                                <button
                                  type="button"
                                  onClick={() => handlePrint(order.orderId, doc.docId)}
                                  style={{
                                    border: "none",
                                    background: "none",
                                    color: "var(--primary)",
                                    cursor: "pointer",
                                    fontWeight: "600",
                                    fontSize: "0.725rem",
                                    textDecoration: "underline",
                                  }}
                                >
                                  Print PDF
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Document Name */}
                      <div className="order-document-row">
                        <FileText size={20} className="file-icon" />
                        <div style={{ overflow: "hidden" }}>
                          <div
                            style={{
                              fontWeight: "600",
                              fontSize: "0.9rem",
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {order.documents?.[0]?.filename || order.document?.filename || "document.pdf"}
                          </div>
                          <div
                            style={{
                              fontSize: "0.775rem",
                              color: "var(--text-muted)",
                            }}
                          >
                            PDF Document {order.documents?.[0]?.pageRange && order.documents[0].pageRange !== "ALL" ? `(Pages ${order.documents[0].pageRange})` : ""}
                          </div>
                        </div>
                      </div>

                      {/* Print Specifications */}
                      <div className="order-specs-grid">
                        <div className="spec-item">
                          <Copy size={14} style={{ color: "var(--text-muted)" }} />
                          <span>Copies:</span>
                          <span className="spec-value">{order.documents?.[0]?.copies || order.copies}</span>
                        </div>

                        <div className="spec-item">
                          <FileSpreadsheet
                            size={14}
                            style={{ color: "var(--text-muted)" }}
                          />
                          <span>Color:</span>
                          <span className="spec-value">{order.documents?.[0]?.colorMode || order.colorMode}</span>
                        </div>

                        <div className="spec-item">
                          <Layers
                            size={14}
                            style={{ color: "var(--text-muted)" }}
                          />
                          <span>Sides:</span>
                          <span className="spec-value">{order.documents?.[0]?.sides || order.sides}</span>
                        </div>

                        <div className="spec-item">
                          <FileText
                            size={14}
                            style={{ color: "var(--text-muted)" }}
                          />
                          <span>Paper:</span>
                          <span className="spec-value">{order.documents?.[0]?.paperSize || order.paperSize}</span>
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {/* Actions */}
                <div className="order-card-actions">
                  {order.status === "PENDING" && (
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ fontSize: "0.875rem", padding: "0.5rem 1rem" }}
                      onClick={() => updateStatus(order.orderId, "PRINTING")}
                      disabled={order.paymentStatus !== "PAID"}
                    >
                      <Play size={15} />
                      {order.paymentStatus === "PAID" ? "Start Printing" : "Payment Pending"}
                    </button>
                  )}

                  {order.status === "PRINTING" && (
                    <>
                      <button
                        type="button"
                        className="btn-primary"
                        style={{
                          fontSize: "0.875rem",
                          padding: "0.5rem 0.85rem",
                          flex: 1,
                        }}
                        onClick={() => handlePrint(order.orderId)}
                        disabled={printingOrderId === order.orderId}
                      >
                        <Printer size={15} />
                        {printingOrderId === order.orderId
                          ? "Loading PDF..."
                          : "Print Document"}
                      </button>

                      <button
                        type="button"
                        className="btn-success"
                        style={{
                          fontSize: "0.875rem",
                          padding: "0.5rem 0.85rem",
                        }}
                        onClick={() => updateStatus(order.orderId, "COMPLETED")}
                      >
                        <Check size={15} />
                        Complete
                      </button>

                      {printingOrderId === order.orderId && (
                        <div
                          style={{
                            width: "100%",
                            marginTop: "0.35rem",
                            fontSize: "0.775rem",
                            color: "var(--printing-text)",
                            background: "var(--printing-bg)",
                            border: "1px solid var(--printing-border)",
                            borderRadius: "var(--radius-sm)",
                            padding: "0.4rem 0.6rem",
                            display: "flex",
                            alignItems: "center",
                            gap: "0.35rem",
                          }}
                        >
                          🖨️ When the dialog opens, select your{" "}
                          <strong>physical printer</strong> — not "Save as PDF"
                        </div>
                      )}
                    </>
                  )}
                  {order.status === "PRINT_FAILED" && (
                    <button
                      type="button"
                      className="btn-primary"
                      style={{
                        fontSize: "0.875rem",
                        padding: "0.5rem 1rem",
                      }}
                      onClick={() => updateStatus(order.orderId, "PENDING")}
                    >
                      <RefreshCw size={15} />
                      Retry Print
                    </button>
                  )}

                  {order.status === "COMPLETED" && (
                    <div
                      style={{
                        width: "100%",
                        textAlign: "center",
                        fontSize: "0.85rem",
                        color: "var(--completed-text)",
                        fontWeight: "600",
                        padding: "0.4rem",
                        backgroundColor: "var(--completed-bg)",
                        borderRadius: "var(--radius-sm)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "0.375rem",
                      }}
                    >
                      <CheckCircle size={15} />
                      Order Completed
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* Shop Counter QR Poster Modal */}
      {isQRModalOpen && (
        <div className="modal-backdrop">
          <div
            className="saas-card modal-content"
            style={{ maxWidth: "420px", textAlign: "center", padding: "2rem" }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                marginBottom: "0.5rem",
              }}
            >
              <button
                type="button"
                className="btn-secondary"
                style={{ padding: "0.35rem 0.6rem", borderRadius: "50%" }}
                onClick={() => setIsQRModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ marginBottom: "1.25rem" }}>
              <div
                className="shop-avatar-icon"
                style={{
                  width: "48px",
                  height: "48px",
                  marginBottom: "0.5rem",
                }}
              >
                <Store size={22} />
              </div>
              <h2 style={{ fontSize: "1.35rem", marginBottom: "0.25rem" }}>
                Print Shop Counter QR
              </h2>
              <p style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
                Display or print this QR code at your shop counter for customers
                to scan.
              </p>
            </div>

            <div
              style={{
                background: "#ffffff",
                padding: "1.5rem",
                borderRadius: "var(--radius-md)",
                border: "2px solid var(--primary-border)",
                display: "inline-block",
                marginBottom: "1.25rem",
                boxShadow: "var(--shadow-md)",
              }}
            >
              <QRCodeSVG value={shopURL} size={200} level="H" />
            </div>

            <div style={{ marginBottom: "1.25rem" }}>
              <div
                style={{
                  fontSize: "0.75rem",
                  color: "var(--text-muted)",
                  marginBottom: "0.25rem",
                  textTransform: "uppercase",
                  letterSpacing: "0.05em",
                  fontWeight: "700",
                }}
              >
                Shop Code (encoded in QR)
              </div>
              <div
                style={{
                  fontSize: "1rem",
                  fontWeight: "800",
                  color: "var(--primary)",
                  fontFamily: "monospace",
                  letterSpacing: "0.1em",
                }}
              >
                {storedShopCode || "—"}
              </div>
              <div
                style={{
                  fontSize: "0.78rem",
                  color: "var(--text-muted)",
                  marginTop: "0.35rem",
                  wordBreak: "break-all",
                }}
              >
                {shopURL}
              </div>
            </div>

            <button
              type="button"
              className="btn-primary"
              onClick={handlePrintCounterPoster}
              style={{ fontSize: "0.9rem" }}
            >
              <Printer size={16} />
              Print Counter Poster
            </button>
          </div>
        </div>
      )}

      {/* Shop Settings & Dynamic Pricing Modal */}
      {isSettingsModalOpen && (
        <div className="modal-backdrop">
          <div
            className="saas-card modal-content"
            style={{ maxWidth: "680px", width: "95%", maxHeight: "90vh", overflowY: "auto", padding: "1.75rem", textAlign: "left" }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "1rem",
                borderBottom: "1px solid var(--border)",
                paddingBottom: "0.75rem",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
                <Settings size={22} color="var(--primary)" />
                <h2 style={{ fontSize: "1.25rem", margin: 0 }}>Shop Settings & Dynamic Pricing</h2>
              </div>
              <button
                type="button"
                className="btn-secondary"
                style={{ padding: "0.35rem 0.6rem", borderRadius: "50%" }}
                onClick={() => setIsSettingsModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Tabs */}
            <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1.25rem", borderBottom: "1px solid var(--border)", paddingBottom: "0.5rem" }}>
              <button
                type="button"
                className={`filter-tab ${settingsTab === "pricing" ? "active" : ""}`}
                onClick={() => setSettingsTab("pricing")}
                style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}
              >
                <Sliders size={15} />
                Rates & Services
              </button>
              <button
                type="button"
                className={`filter-tab ${settingsTab === "payment" ? "active" : ""}`}
                onClick={() => setSettingsTab("payment")}
                style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}
              >
                <CreditCard size={15} />
                Direct Payment Gateway (BYOK)
              </button>
            </div>

            {settingsError && (
              <div style={{ padding: "0.75rem", background: "#fee2e2", color: "#991b1b", borderRadius: "var(--radius-sm)", marginBottom: "1rem", fontSize: "0.85rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <AlertCircle size={16} />
                <span>{settingsError}</span>
              </div>
            )}

            {settingsSuccess && (
              <div style={{ padding: "0.75rem", background: "#dcfce7", color: "#166534", borderRadius: "var(--radius-sm)", marginBottom: "1rem", fontSize: "0.85rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <CheckCircle size={16} />
                <span>{settingsSuccess}</span>
              </div>
            )}

            {loadingSettings ? (
              <div style={{ textAlign: "center", padding: "2rem", color: "var(--text-muted)" }}>
                <RefreshCw size={24} className="spin-icon" style={{ marginBottom: "0.5rem" }} />
                <p>Loading shop settings...</p>
              </div>
            ) : settingsTab === "pricing" ? (
              <form onSubmit={handleSavePricingAndServices}>
                {/* Services Toggles */}
                <h4 style={{ fontSize: "0.95rem", marginBottom: "0.75rem", color: "var(--text)" }}>Supported Print Capabilities</h4>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "0.75rem", marginBottom: "1.25rem" }}>
                  <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.875rem", cursor: "pointer", background: "var(--bg-secondary)", padding: "0.6rem 0.8rem", borderRadius: "var(--radius-sm)" }}>
                    <input
                      type="checkbox"
                      checked={shopServices.allowColor}
                      onChange={(e) => setShopServices({ ...shopServices, allowColor: e.target.checked })}
                    />
                    <span>Allow Color Printing</span>
                  </label>
                  <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.875rem", cursor: "pointer", background: "var(--bg-secondary)", padding: "0.6rem 0.8rem", borderRadius: "var(--radius-sm)" }}>
                    <input
                      type="checkbox"
                      checked={shopServices.allowA3}
                      onChange={(e) => setShopServices({ ...shopServices, allowA3: e.target.checked })}
                    />
                    <span>Allow A3 Paper Size</span>
                  </label>
                  <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.875rem", cursor: "pointer", background: "var(--bg-secondary)", padding: "0.6rem 0.8rem", borderRadius: "var(--radius-sm)" }}>
                    <input
                      type="checkbox"
                      checked={shopServices.allowDuplex}
                      onChange={(e) => setShopServices({ ...shopServices, allowDuplex: e.target.checked })}
                    />
                    <span>Allow Double-Sided (Duplex)</span>
                  </label>
                </div>

                {/* Additional Fees and Limits */}
                <h4 style={{ fontSize: "0.95rem", marginBottom: "0.75rem", color: "var(--text)" }}>Fees & Order Constraints</h4>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem", marginBottom: "1.25rem" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", fontWeight: "600", color: "var(--text-muted)", marginBottom: "0.25rem" }}>
                      Convenience / Service Fee (₹)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={shopServices.serviceFee}
                      onChange={(e) => setShopServices({ ...shopServices, serviceFee: e.target.value })}
                      className="form-input"
                      style={{ width: "100%", padding: "0.5rem" }}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", fontWeight: "600", color: "var(--text-muted)", marginBottom: "0.25rem" }}>
                      Minimum Order Amount (₹)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="1"
                      value={shopServices.minimumOrder}
                      onChange={(e) => setShopServices({ ...shopServices, minimumOrder: e.target.value })}
                      className="form-input"
                      style={{ width: "100%", padding: "0.5rem" }}
                    />
                  </div>
                </div>

                {/* Dynamic Pricing Rate Matrix */}
                <h4 style={{ fontSize: "0.95rem", marginBottom: "0.75rem", color: "var(--text)" }}>Dynamic Rate Matrix (Rate per Page/Sheet in ₹)</h4>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem", marginBottom: "1.5rem" }}>
                  {/* A4 Rates */}
                  <div style={{ background: "var(--bg-secondary)", padding: "0.85rem", borderRadius: "var(--radius-sm)" }}>
                    <strong style={{ fontSize: "0.85rem", display: "block", marginBottom: "0.6rem", color: "var(--primary)" }}>A4 Rates (Standard)</strong>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem", marginBottom: "0.5rem" }}>
                      <div>
                        <label style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>B/W Single (₹)</label>
                        <input
                          type="number"
                          step="0.1"
                          min="0.1"
                          value={shopPricing.a4_bw_single}
                          onChange={(e) => setShopPricing({ ...shopPricing, a4_bw_single: e.target.value })}
                          className="form-input"
                          style={{ width: "100%", padding: "0.4rem" }}
                        />
                      </div>
                      <div>
                        <label style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>B/W Double (₹)</label>
                        <input
                          type="number"
                          step="0.1"
                          min="0.1"
                          value={shopPricing.a4_bw_double}
                          onChange={(e) => setShopPricing({ ...shopPricing, a4_bw_double: e.target.value })}
                          className="form-input"
                          style={{ width: "100%", padding: "0.4rem" }}
                        />
                      </div>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
                      <div>
                        <label style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Color Single (₹)</label>
                        <input
                          type="number"
                          step="0.5"
                          min="0.5"
                          value={shopPricing.a4_color_single}
                          onChange={(e) => setShopPricing({ ...shopPricing, a4_color_single: e.target.value })}
                          className="form-input"
                          style={{ width: "100%", padding: "0.4rem" }}
                        />
                      </div>
                      <div>
                        <label style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Color Double (₹)</label>
                        <input
                          type="number"
                          step="0.5"
                          min="0.5"
                          value={shopPricing.a4_color_double}
                          onChange={(e) => setShopPricing({ ...shopPricing, a4_color_double: e.target.value })}
                          className="form-input"
                          style={{ width: "100%", padding: "0.4rem" }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* A3 Rates */}
                  <div style={{ background: "var(--bg-secondary)", padding: "0.85rem", borderRadius: "var(--radius-sm)" }}>
                    <strong style={{ fontSize: "0.85rem", display: "block", marginBottom: "0.6rem", color: "var(--primary)" }}>A3 Rates (Large Format)</strong>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem", marginBottom: "0.5rem" }}>
                      <div>
                        <label style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>B/W Single (₹)</label>
                        <input
                          type="number"
                          step="0.1"
                          min="0.1"
                          value={shopPricing.a3_bw_single}
                          onChange={(e) => setShopPricing({ ...shopPricing, a3_bw_single: e.target.value })}
                          className="form-input"
                          style={{ width: "100%", padding: "0.4rem" }}
                        />
                      </div>
                      <div>
                        <label style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>B/W Double (₹)</label>
                        <input
                          type="number"
                          step="0.1"
                          min="0.1"
                          value={shopPricing.a3_bw_double}
                          onChange={(e) => setShopPricing({ ...shopPricing, a3_bw_double: e.target.value })}
                          className="form-input"
                          style={{ width: "100%", padding: "0.4rem" }}
                        />
                      </div>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
                      <div>
                        <label style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Color Single (₹)</label>
                        <input
                          type="number"
                          step="0.5"
                          min="0.5"
                          value={shopPricing.a3_color_single}
                          onChange={(e) => setShopPricing({ ...shopPricing, a3_color_single: e.target.value })}
                          className="form-input"
                          style={{ width: "100%", padding: "0.4rem" }}
                        />
                      </div>
                      <div>
                        <label style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Color Double (₹)</label>
                        <input
                          type="number"
                          step="0.5"
                          min="0.5"
                          value={shopPricing.a3_color_double}
                          onChange={(e) => setShopPricing({ ...shopPricing, a3_color_double: e.target.value })}
                          className="form-input"
                          style={{ width: "100%", padding: "0.4rem" }}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
                  <button type="button" className="btn-secondary" onClick={() => setIsSettingsModalOpen(false)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn-primary" disabled={savingSettings}>
                    <Save size={16} />
                    {savingSettings ? "Saving Rates..." : "Save Pricing & Services"}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleSavePaymentConfig}>
                <div style={{ background: "var(--bg-secondary)", padding: "1rem", borderRadius: "var(--radius-sm)", marginBottom: "1.25rem", fontSize: "0.85rem", lineHeight: "1.4" }}>
                  <p style={{ margin: "0 0 0.5rem 0", fontWeight: "600" }}>Direct-to-Shop Merchant Model</p>
                  <p style={{ margin: 0, color: "var(--text-muted)" }}>
                    Configure your own Razorpay Merchant credentials to receive customer print payments directly into your bank account. Customer payments are never pooled into platform escrow.
                  </p>
                </div>

                <div style={{ marginBottom: "1rem" }}>
                  <label style={{ display: "block", fontSize: "0.85rem", fontWeight: "600", marginBottom: "0.35rem" }}>
                    Payment Processing Mode
                  </label>
                  <select
                    className="form-input"
                    value={shopPayment.mode}
                    onChange={(e) => setShopPayment({ ...shopPayment, mode: e.target.value })}
                    style={{ width: "100%", padding: "0.5rem" }}
                  >
                    <option value="PLATFORM_MANAGED">Platform Managed (Default Platform Gateway)</option>
                    <option value="DIRECT_RAZORPAY">Direct Razorpay (Shop Merchant BYOK)</option>
                    <option value="MOCK">Mock Payment Mode (Instant Simulated Payments for Testing)</option>
                  </select>
                </div>

                {shopPayment.mode === "DIRECT_RAZORPAY" && (
                  <>
                    <div style={{ marginBottom: "1rem" }}>
                      <label style={{ display: "block", fontSize: "0.85rem", fontWeight: "600", marginBottom: "0.35rem" }}>
                        Shop Razorpay Key ID
                      </label>
                      <input
                        type="text"
                        placeholder="rzp_test_..."
                        value={shopPayment.razorpayKeyId}
                        onChange={(e) => setShopPayment({ ...shopPayment, razorpayKeyId: e.target.value })}
                        className="form-input"
                        style={{ width: "100%", padding: "0.5rem" }}
                        required={shopPayment.mode === "DIRECT_RAZORPAY"}
                      />
                    </div>

                    <div style={{ marginBottom: "1rem" }}>
                      <label style={{ display: "block", fontSize: "0.85rem", fontWeight: "600", marginBottom: "0.35rem" }}>
                        Shop Razorpay Key Secret
                      </label>
                      <input
                        type="password"
                        placeholder={shopPayment.hasSecretConfigured ? "•••••••••••••••• (Leave blank to keep current secret)" : "Enter Razorpay Key Secret"}
                        value={shopPayment.razorpayKeySecret}
                        onChange={(e) => setShopPayment({ ...shopPayment, razorpayKeySecret: e.target.value })}
                        className="form-input"
                        style={{ width: "100%", padding: "0.5rem" }}
                      />
                      <small style={{ color: shopPayment.hasSecretConfigured ? "#16a34a" : "var(--text-muted)", display: "block", marginTop: "0.25rem", fontSize: "0.75rem" }}>
                        {shopPayment.hasSecretConfigured
                          ? "✓ Encrypted Key Secret is securely stored using AES-256-GCM."
                          : "⚠️ No Secret configured yet."}
                      </small>
                    </div>

                    <div style={{ marginBottom: "1rem" }}>
                      <label style={{ display: "block", fontSize: "0.85rem", fontWeight: "600", marginBottom: "0.35rem" }}>
                        Shop Counter UPI ID (Optional)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. printshop@okhdfcbank"
                        value={shopPayment.upiId}
                        onChange={(e) => setShopPayment({ ...shopPayment, upiId: e.target.value })}
                        className="form-input"
                        style={{ width: "100%", padding: "0.5rem" }}
                      />
                    </div>
                  </>
                )}

                <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", marginTop: "1.5rem" }}>
                  <button type="button" className="btn-secondary" onClick={() => setIsSettingsModalOpen(false)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn-primary" disabled={savingSettings}>
                    <Save size={16} />
                    {savingSettings ? "Saving Gateway..." : "Save Payment Configuration"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default Dashboard;
