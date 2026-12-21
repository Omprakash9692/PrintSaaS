import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import API_URL from "../services/api";
import Navbar from "../components/Navbar";
import {
  Upload,
  FileText,
  CheckCircle2,
  Lock,
  Plus,
  Minus,
  AlertCircle,
  Copy,
  Check,
  Store,
  Printer,
  FileCheck,
  CreditCard,
  ShieldCheck,
  IndianRupee,
  RefreshCw,
  ArrowLeft,
  Trash2,
  Sliders,
  Layers,
  Sparkles,
  Info,
} from "lucide-react";

const CustomerShop = () => {
  const { shopCode } = useParams();
  const navigate = useNavigate();
  const [shop, setShop] = useState(null);
  const [services, setServices] = useState(null);
  const [pricing, setPricing] = useState(null);
  const [order, setOrder] = useState(null);
  const [pendingPayment, setPendingPayment] = useState(null);

  // Multi-document list state
  const [docs, setDocs] = useState([]);

  // Batch "Apply to All" defaults state
  const [batchSettings, setBatchSettings] = useState({
    copies: 1,
    colorMode: "B/W",
    sides: "SINGLE",
    paperSize: "A4",
  });

  const [loading, setLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState(false);

  const getRateFor = (color, size, side) => {
    const s = (size || "A4").toLowerCase().includes("a3") ? "a3" : "a4";
    const c = (color || "B/W").toUpperCase() === "COLOR" ? "color" : "bw";
    const sd = (side || "SINGLE").toUpperCase() === "DOUBLE" ? "double" : "single";
    const key = `${s}_${c}_${sd}`;
    const paise = pricing?.[key];
    return paise !== undefined ? (paise / 100).toFixed(2) : (c === "color" ? "10.00" : "2.00");
  };

  const detectPdfPageCount = async (file) => {
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const text = new TextDecoder("latin1").decode(bytes);
      const countMatch = text.match(/\/Count\s+(\d+)/);
      if (countMatch && countMatch[1]) {
        const cnt = parseInt(countMatch[1], 10);
        if (cnt > 0) return cnt;
      }
      const pageMatches = text.match(/\/Type\s*\/Page\b/g);
      if (pageMatches && pageMatches.length > 0) {
        return pageMatches.length;
      }
    } catch (err) {
      console.warn("Could not read PDF page count from arrayBuffer:", err);
    }
    return 1;
  };

  const parseClientPageRange = (rangeStr, totalPages) => {
    if (!rangeStr || rangeStr.trim().toUpperCase() === "ALL") {
      return { valid: true, pagesCount: totalPages, error: null };
    }
    const clean = rangeStr.replace(/\s+/g, "");
    const parts = clean.split(",");
    const pages = new Set();
    for (const part of parts) {
      if (!part) continue;
      if (part.includes("-")) {
        const [startStr, endStr] = part.split("-");
        const start = parseInt(startStr, 10);
        const end = parseInt(endStr, 10);
        if (isNaN(start) || isNaN(end) || start < 1 || end < start) {
          return { valid: false, pagesCount: 0, error: `Invalid format: ${part}` };
        }
        if (end > totalPages) {
          return { valid: false, pagesCount: 0, error: `Page ${end} exceeds total (${totalPages})` };
        }
        for (let p = start; p <= end; p++) pages.add(p);
      } else {
        const page = parseInt(part, 10);
        if (isNaN(page) || page < 1) {
          return { valid: false, pagesCount: 0, error: `Invalid page: ${part}` };
        }
        if (page > totalPages) {
          return { valid: false, pagesCount: 0, error: `Page ${page} exceeds total (${totalPages})` };
        }
        pages.add(page);
      }
    }
    return { valid: pages.size > 0, pagesCount: pages.size, error: null };
  };

  const getDocQuote = (doc) => {
    const pr = parseClientPageRange(doc.pageRange, doc.pageCount || 1);
    const pages = pr.valid ? pr.pagesCount : (doc.pageCount || 1);
    const copies = Math.max(1, parseInt(doc.copies, 10) || 1);
    const isDouble = doc.sides === "DOUBLE";
    const impressions = isDouble ? Math.ceil(pages / 2) * copies : pages * copies;
    const rateStr = getRateFor(doc.colorMode, doc.paperSize, doc.sides);
    const rate = parseFloat(rateStr) || 2.0;
    const cost = impressions * rate;
    return {
      impressions,
      cost: cost.toFixed(2),
      pages,
      validRange: pr.valid,
      rangeError: pr.error,
    };
  };

  useEffect(() => {
    const fetchShop = async () => {
      try {
        const cleanCode = shopCode ? shopCode.trim() : "";
        const response = await fetch(`${API_URL}/shops/${encodeURIComponent(cleanCode)}`);
        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || "Failed to load shop details");
        }

        setShop(data.shop);
        if (data.services) {
          setServices(data.services);
          setBatchSettings((prev) => ({
            ...prev,
            colorMode: data.services.allowColor === false ? "B/W" : prev.colorMode,
            paperSize: data.services.allowA3 === false ? "A4" : prev.paperSize,
            sides: data.services.allowDuplex === false ? "SINGLE" : prev.sides,
          }));
        }
        if (data.pricing) {
          setPricing(data.pricing);
        }

        if (data.shop?.shopCode && shopCode !== data.shop.shopCode) {
          navigate(`/shop/${data.shop.shopCode}`, { replace: true });
        }
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };
    fetchShop();
  }, [shopCode, navigate]);

  // Real-time polling for order progress tracking
  useEffect(() => {
    if (!order || !order.orderId) return;
    if (order.status === "COMPLETED" || order.status === "PRINT_FAILED") return;

    const interval = setInterval(async () => {
      try {
        const res = await fetch(`${API_URL}/orders/${order.orderId}`);
        if (res.ok) {
          const data = await res.json();
          if (data.order) {
            setOrder(data.order);
          }
        }
      } catch (e) {
        // quiet ignore
      }
    }, 3500);

    return () => clearInterval(interval);
  }, [order?.orderId, order?.status]);

  const handleFilesAdded = async (newFileList) => {
    if (!newFileList || newFileList.length === 0) return;
    const newItems = [];
    for (let i = 0; i < newFileList.length; i++) {
      const file = newFileList[i];
      if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
        const detectedPages = await detectPdfPageCount(file);
        newItems.push({
          id: "doc_" + Date.now() + "_" + Math.random().toString(36).substr(2, 6),
          file,
          name: file.name,
          size: file.size,
          copies: batchSettings.copies || 1,
          colorMode: batchSettings.colorMode || "B/W",
          sides: batchSettings.sides || "SINGLE",
          paperSize: batchSettings.paperSize || "A4",
          pageRange: "ALL",
          isCustomRange: false,
          pageCount: detectedPages || 1,
        });
      }
    }
    if (newItems.length === 0) {
      alert("Please select valid PDF documents (.pdf)");
      return;
    }
    setDocs((prev) => [...prev, ...newItems]);
  };

  const removeDoc = (id) => {
    setDocs((prev) => prev.filter((d) => d.id !== id));
  };

  const updateDoc = (id, key, value) => {
    setDocs((prev) =>
      prev.map((d) => {
        if (d.id !== id) return d;
        const updated = { ...d, [key]: value };
        return updated;
      })
    );
  };

  const applyToAllDocs = () => {
    setDocs((prev) =>
      prev.map((d) => ({
        ...d,
        copies: batchSettings.copies,
        colorMode: batchSettings.colorMode,
        sides: batchSettings.sides,
        paperSize: batchSettings.paperSize,
      }))
    );
  };

  const loadRazorpayScript = () => {
    return new Promise((resolve) => {
      if (window.Razorpay) {
        resolve(true);
        return;
      }
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (docs.length === 0) {
      alert("Please upload at least one PDF document");
      return;
    }

    // Check for any invalid custom page ranges
    for (const doc of docs) {
      const pr = parseClientPageRange(doc.pageRange, doc.pageCount);
      if (!pr.valid) {
        alert(`Document "${doc.name}" has an invalid page range: ${pr.error || "Please check page numbers"}`);
        return;
      }
    }

    setIsSubmitting(true);
    const formData = new FormData();

    // Append multiple files under 'documents' field
    docs.forEach((doc) => {
      formData.append("documents", doc.file);
    });

    // Provide single-file backward compatibility
    if (docs.length === 1) {
      formData.append("document", docs[0].file);
      formData.append("copies", docs[0].copies);
      formData.append("colorMode", docs[0].colorMode);
      formData.append("sides", docs[0].sides);
      formData.append("paperSize", docs[0].paperSize);
      formData.append("pageRange", docs[0].pageRange);
    }

    // Detailed per-document configuration array
    const documentConfigs = docs.map((doc) => ({
      copies: doc.copies,
      colorMode: doc.colorMode,
      sides: doc.sides,
      paperSize: doc.paperSize,
      pageRange: doc.pageRange,
      pageCount: doc.pageCount,
    }));
    formData.append("documentConfigs", JSON.stringify(documentConfigs));

    try {
      const cleanCode = shopCode ? shopCode.trim() : "";
      const response = await fetch(`${API_URL}/orders/shop/${encodeURIComponent(cleanCode)}`, {
        method: "POST",
        body: formData,
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Failed to create order");
      }

      setPendingPayment({
        order: data.order,
        payment: data.payment,
      });
    } catch (err) {
      alert(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyPayment = async (paymentData) => {
    try {
      setIsVerifying(true);
      const targetOrderId = pendingPayment.order.orderId;
      const response = await fetch(`${API_URL}/orders/${targetOrderId}/verify-payment`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(paymentData),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Payment verification failed");
      }

      setOrder(data.order);
      setPendingPayment(null);
    } catch (err) {
      alert("Verification Error: " + err.message);
    } finally {
      setIsVerifying(false);
    }
  };

  const handleRazorpayPayment = async () => {
    if (!pendingPayment || !pendingPayment.payment) return;

    const { payment, order: currentOrder } = pendingPayment;

    if (payment.isMock) {
      await handleVerifyPayment({
        isMock: true,
        razorpay_order_id: payment.razorpayOrderId,
        razorpay_payment_id: `mock_pay_${Date.now()}`,
      });
      return;
    }

    const scriptLoaded = await loadRazorpayScript();
    if (!scriptLoaded) {
      alert("Could not load payment gateway SDK. Please check your internet connection.");
      return;
    }

    const options = {
      key: payment.keyId,
      amount: payment.amountPaise,
      currency: payment.currency || "INR",
      name: shop?.shopName || "PrintSaaS",
      description: `Print Order ${currentOrder.orderId}`,
      order_id: payment.razorpayOrderId,
      handler: async function (response) {
        await handleVerifyPayment({
          razorpay_order_id: response.razorpay_order_id,
          razorpay_payment_id: response.razorpay_payment_id,
          razorpay_signature: response.razorpay_signature,
          isMock: false,
        });
      },
      prefill: {
        name: "Customer",
        email: "",
        contact: "",
      },
      theme: {
        color: "#4f46e5",
      },
    };

    try {
      const razorpayInstance = new window.Razorpay(options);
      razorpayInstance.on("payment.failed", function (response) {
        alert("Payment failed: " + (response.error?.description || "Unknown error"));
      });
      razorpayInstance.open();
    } catch (rzpErr) {
      console.error(rzpErr);
      alert("Failed to open payment gateway: " + rzpErr.message);
    }
  };

  const handleCopyOrderId = (id) => {
    navigator.clipboard.writeText(id);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  const formatFileSize = (bytes) => {
    if (!bytes) return "";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  // Compute live subtotal summary across all documents
  const estimatedSubtotal = docs.reduce((acc, d) => {
    const q = getDocQuote(d);
    return acc + (parseFloat(q.cost) || 0);
  }, 0);
  const serviceFee = (services?.serviceFeePaise || 0) / 100;
  const estimatedTotal = Math.max(
    (services?.minimumOrderPaise || 100) / 100,
    estimatedSubtotal + (docs.length > 0 ? serviceFee : 0)
  ).toFixed(2);

  if (loading) {
    return (
      <div className="app-container">
        <Navbar />
        <main className="main-content" style={{ display: "flex", justifyContent: "center", alignItems: "center" }}>
          <div className="saas-card" style={{ textAlign: "center", padding: "3rem", width: "100%", maxWidth: "420px" }}>
            <div className="upload-icon-circle" style={{ animation: "pulse 1.5s infinite" }}>
              <Store size={28} />
            </div>
            <h3 style={{ color: "var(--text-main)", marginBottom: "0.5rem" }}>Loading shop details...</h3>
            <p style={{ color: "var(--text-muted)", fontSize: "0.875rem" }}>Connecting to secure print server</p>
          </div>
        </main>
      </div>
    );
  }

  if (error) {
    return (
      <div className="app-container">
        <Navbar />
        <main className="main-content" style={{ display: "flex", justifyContent: "center", alignItems: "center" }}>
          <div className="saas-card" style={{ textAlign: "center", padding: "3rem", width: "100%", maxWidth: "450px" }}>
            <div className="empty-state-icon" style={{ backgroundColor: "var(--danger-bg)", color: "var(--danger-text)" }}>
              <AlertCircle size={32} />
            </div>
            <h2 className="empty-state-title" style={{ color: "var(--danger-text)" }}>Shop Not Found</h2>
            <p className="empty-state-subtitle" style={{ marginBottom: "1.5rem" }}>
              {error}
            </p>
            <p style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
              Please check the shop URL or scan the shop's QR code again.
            </p>
          </div>
        </main>
      </div>
    );
  }

  // State 1: Combined Payment Checkout Screen
  if (pendingPayment) {
    const { order: pendingOrder, payment } = pendingPayment;
    const docList = pendingOrder.documents && pendingOrder.documents.length > 0
      ? pendingOrder.documents
      : [{
          docId: "DOC-1",
          filename: pendingOrder.filename || pendingOrder.document?.filename || "document.pdf",
          copies: pendingOrder.copies,
          colorMode: pendingOrder.colorMode,
          sides: pendingOrder.sides,
          paperSize: pendingOrder.paperSize,
          pageRange: pendingOrder.pageRange || "ALL",
          pageCount: pendingOrder.pricing?.pages || 1,
          pricing: pendingOrder.pricing,
        }];

    const totalAmount = pendingOrder.pricing?.totalAmount || payment.amount;

    return (
      <div className="app-container">
        <Navbar />
        <main className="main-content">
          <div className="confirmation-container" style={{ maxWidth: "600px", margin: "0 auto", padding: "1.5rem 1rem" }}>
            <div className="saas-card" style={{ padding: "2.25rem 2rem" }}>
              <div style={{ display: "flex", justifyContent: "center", marginBottom: "1.25rem" }}>
                <div
                  style={{
                    width: "60px",
                    height: "60px",
                    borderRadius: "50%",
                    backgroundColor: "rgba(79, 70, 229, 0.1)",
                    color: "var(--primary)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <CreditCard size={32} />
                </div>
              </div>

              <h1 style={{ fontSize: "1.65rem", marginBottom: "0.35rem", textAlign: "center" }}>
                Complete Order Payment
              </h1>
              <p style={{ color: "var(--text-secondary)", fontSize: "0.925rem", textAlign: "center", marginBottom: "1.75rem" }}>
                One single payment for {docList.length} {docList.length === 1 ? "document" : "documents"} at <strong>{shop?.shopName}</strong>.
              </p>

              {/* Multi-Document Itemized Breakdown */}
              <div
                style={{
                  background: "var(--bg-secondary, #f8fafc)",
                  borderRadius: "var(--radius-md)",
                  padding: "1.25rem",
                  marginBottom: "1.75rem",
                  border: "1px solid var(--border-color)",
                }}
              >
                <div style={{ fontWeight: "700", fontSize: "0.95rem", marginBottom: "0.75rem", color: "var(--text-main)" }}>
                  Order Documents ({docList.length})
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", marginBottom: "1rem" }}>
                  {docList.map((doc, idx) => {
                    const docPrice = doc.pricing?.totalAmount !== undefined
                      ? doc.pricing.totalAmount
                      : (doc.pricing?.subtotalPaise ? (doc.pricing.subtotalPaise / 100).toFixed(2) : "0.00");
                    return (
                      <div
                        key={doc.docId || idx}
                        style={{
                          background: "#fff",
                          padding: "0.75rem 1rem",
                          borderRadius: "var(--radius-sm)",
                          border: "1px solid var(--border-color)",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                        }}
                      >
                        <div style={{ overflow: "hidden", paddingRight: "0.5rem" }}>
                          <div style={{ fontWeight: "600", fontSize: "0.875rem", textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap" }}>
                            {doc.filename}
                          </div>
                          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                            {doc.copies}x • {doc.colorMode} • {doc.sides} • {doc.paperSize}
                            {doc.pageRange && doc.pageRange !== "ALL" ? ` • Range: ${doc.pageRange}` : ` • ${doc.pageCount || 1} pgs`}
                          </div>
                        </div>
                        <div style={{ fontWeight: "700", fontSize: "0.95rem", color: "var(--text-main)", whiteSpace: "nowrap" }}>
                          ₹{docPrice}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {pendingOrder.pricing?.serviceFeePaise > 0 && (
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.5rem", fontSize: "0.85rem", color: "var(--text-secondary)" }}>
                    <span>Shop Handling / Service Fee:</span>
                    <span>₹{(pendingOrder.pricing.serviceFeePaise / 100).toFixed(2)}</span>
                  </div>
                )}

                <div
                  style={{
                    borderTop: "1px dashed var(--border-color)",
                    paddingTop: "0.75rem",
                    marginTop: "0.75rem",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <span style={{ fontWeight: "700", fontSize: "1.05rem", color: "var(--text-main)" }}>
                    Total Combined Amount:
                  </span>
                  <span style={{ fontWeight: "800", fontSize: "1.4rem", color: "var(--primary)" }}>
                    ₹{totalAmount}
                  </span>
                </div>
              </div>

              {/* Payment Buttons */}
              <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem", marginBottom: "1.25rem" }}>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={handleRazorpayPayment}
                  disabled={isVerifying}
                  style={{ width: "100%", justifyContent: "center", fontSize: "1.05rem", padding: "0.85rem" }}
                >
                  {isVerifying ? (
                    <>
                      <RefreshCw size={18} className="spin-icon" />
                      Verifying Payment...
                    </>
                  ) : (
                    <>
                      <ShieldCheck size={20} />
                      Pay ₹{totalAmount} & Start Printing
                    </>
                  )}
                </button>

                {payment.isMock && (
                  <div style={{ textAlign: "center", marginTop: "0.25rem" }}>
                    <span style={{ fontSize: "0.8rem", color: "var(--text-muted)", display: "block", marginBottom: "0.5rem" }}>
                      💡 Instant simulated payment available (Shop gateway in test mode):
                    </span>
                    <button
                      type="button"
                      onClick={() => handleVerifyPayment({ isMock: true, razorpay_order_id: payment.razorpayOrderId })}
                      className="btn-secondary"
                      disabled={isVerifying}
                      style={{ fontSize: "0.85rem", padding: "0.5rem 1rem", width: "100%", justifyContent: "center" }}
                    >
                      Instant Test Payment (Mock ₹{totalAmount})
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setPendingPayment(null)}
                  className="btn-secondary"
                  disabled={isVerifying}
                  style={{ width: "100%", justifyContent: "center", fontSize: "0.9rem" }}
                >
                  <ArrowLeft size={16} />
                  Change Document Options
                </button>
              </div>

              <div className="privacy-notice" style={{ textAlign: "left", marginTop: "1rem" }}>
                <Lock size={16} style={{ flexShrink: 0, marginTop: "2px" }} />
                <span>
                  <strong>Safe & Direct:</strong> Each document job will be authorized on the shop's printer after payment.
                </span>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // State 2: Order Placed & Payment Confirmed with Per-Document Live Tracking
  if (order) {
    const docList = order.documents && order.documents.length > 0
      ? order.documents
      : [{
          docId: "DOC-1",
          filename: order.filename || order.document?.filename || "document.pdf",
          copies: order.copies,
          colorMode: order.colorMode,
          status: order.status,
        }];

    const allCompleted = order.status === "COMPLETED";
    const hasFailed = order.status === "PRINT_FAILED";

    return (
      <div className="app-container">
        <Navbar />
        <main className="main-content">
          <div className="confirmation-container" style={{ maxWidth: "620px", margin: "0 auto", padding: "1.5rem 1rem" }}>
            <div className="saas-card" style={{ padding: "2.5rem 1.75rem", textAlign: "center" }}>
              <div
                className="success-badge-icon"
                style={{
                  background: allCompleted
                    ? "rgba(16, 185, 129, 0.15)"
                    : hasFailed
                      ? "rgba(239, 68, 68, 0.15)"
                      : "rgba(79, 70, 229, 0.15)",
                  color: allCompleted ? "#059669" : hasFailed ? "#dc2626" : "var(--primary)",
                  margin: "0 auto 1.25rem",
                  width: "64px",
                  height: "64px",
                  borderRadius: "50%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {allCompleted ? <CheckCircle2 size={40} /> : <Printer size={36} />}
              </div>

              <h1 style={{ fontSize: "1.875rem", marginBottom: "0.375rem" }}>
                {allCompleted ? "All Prints Completed!" : "Printing in Progress"}
              </h1>
              <p style={{ color: "var(--text-secondary)", fontSize: "0.975rem" }}>
                Payment verified (₹{order.pricing?.totalAmount || 0}). Your documents are processing at <strong>{shop?.shopName || "the print shop"}</strong>.
              </p>

              <div style={{ margin: "1.75rem 0" }}>
                <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em", fontWeight: "700" }}>
                  Your Counter Order ID
                </p>
                <div
                  className="order-id-highlight"
                  onClick={() => handleCopyOrderId(order.orderId)}
                  title="Click to copy Order ID"
                  style={{
                    cursor: "pointer",
                    fontFamily: "monospace",
                    fontSize: "1.6rem",
                    fontWeight: "800",
                    color: "var(--primary)",
                    margin: "0.5rem 0",
                  }}
                >
                  {order.orderId}
                </div>
                <div>
                  <button
                    type="button"
                    onClick={() => handleCopyOrderId(order.orderId)}
                    className="btn-secondary"
                    style={{ fontSize: "0.85rem", padding: "0.4rem 0.85rem", margin: "0 auto" }}
                  >
                    {copiedId ? <Check size={14} style={{ color: "#10b981" }} /> : <Copy size={14} />}
                    {copiedId ? "Copied to clipboard!" : "Copy Order ID"}
                  </button>
                </div>
              </div>

              {/* Document Progress List */}
              <div
                style={{
                  background: "var(--bg-secondary, #f8fafc)",
                  borderRadius: "var(--radius-md)",
                  padding: "1.25rem",
                  margin: "1.5rem 0",
                  textAlign: "left",
                  border: "1px solid var(--border-color)",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem" }}>
                  <span style={{ fontWeight: "700", fontSize: "0.9rem", color: "var(--text-main)" }}>
                    Document Status ({docList.length})
                  </span>
                  <span style={{ fontSize: "0.75rem", color: "var(--text-muted)", display: "flex", alignItems: "center", gap: "4px" }}>
                    <RefreshCw size={12} className="spin-icon" /> Live tracking
                  </span>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
                  {docList.map((doc, idx) => {
                    const st = doc.status || "PENDING";
                    const isDone = st === "COMPLETED";
                    const isPrint = st === "PRINTING";
                    const isFail = st === "PRINT_FAILED";

                    return (
                      <div
                        key={doc.docId || idx}
                        style={{
                          background: "#fff",
                          padding: "0.65rem 0.85rem",
                          borderRadius: "var(--radius-sm)",
                          border: "1px solid var(--border-color)",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                        }}
                      >
                        <div style={{ overflow: "hidden", paddingRight: "0.5rem" }}>
                          <div style={{ fontWeight: "600", fontSize: "0.85rem", textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap" }}>
                            {doc.filename}
                          </div>
                          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                            {doc.copies}x • {doc.colorMode}
                            {doc.pageRange && doc.pageRange !== "ALL" ? ` • Pages: ${doc.pageRange}` : ""}
                          </div>
                        </div>

                        <span
                          style={{
                            fontSize: "0.75rem",
                            fontWeight: "700",
                            padding: "0.25rem 0.6rem",
                            borderRadius: "var(--radius-full, 999px)",
                            background: isDone
                              ? "rgba(16, 185, 129, 0.12)"
                              : isPrint
                                ? "rgba(59, 130, 246, 0.12)"
                                : isFail
                                  ? "rgba(239, 68, 68, 0.12)"
                                  : "rgba(245, 158, 11, 0.12)",
                            color: isDone
                              ? "#059669"
                              : isPrint
                                ? "#2563eb"
                                : isFail
                                  ? "#dc2626"
                                  : "#d97706",
                            border: `1px solid ${
                              isDone
                                ? "rgba(16, 185, 129, 0.3)"
                                : isPrint
                                  ? "rgba(59, 130, 246, 0.3)"
                                  : isFail
                                    ? "rgba(239, 68, 68, 0.3)"
                                    : "rgba(245, 158, 11, 0.3)"
                            }`,
                            whiteSpace: "nowrap",
                          }}
                        >
                          {isDone ? "✓ Done" : isPrint ? "⏳ Printing..." : isFail ? "✕ Failed" : "Queued"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <p style={{ color: "var(--text-main)", fontWeight: "600", fontSize: "0.95rem", marginBottom: "1.5rem" }}>
                Show this Order ID at the counter to collect your prints.
              </p>

              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  setOrder(null);
                  setDocs([]);
                }}
                style={{ margin: "0 auto" }}
              >
                <Plus size={18} />
                Place Another Order
              </button>

              <div className="privacy-notice" style={{ marginTop: "1.75rem", textAlign: "left" }}>
                <Lock size={18} style={{ flexShrink: 0, marginTop: "2px" }} />
                <span>
                  <strong>Privacy Note:</strong> Each document is securely deleted immediately after its physical printing completes.
                </span>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // State 3: Multi-PDF Upload & Individual Document Configuration Form
  return (
    <div className="app-container">
      <Navbar />

      <main className="main-content">
        <div className="customer-page-container" style={{ maxWidth: "780px", margin: "0 auto", padding: "1.5rem 1rem" }}>
          {/* Shop Header Banner */}
          <div className="saas-card shop-header-card" style={{ marginBottom: "1.5rem" }}>
            <div className="shop-avatar-icon">
              <Store size={28} />
            </div>
            <div style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem", color: "var(--primary)", fontWeight: "700", fontSize: "0.8rem", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: "0.25rem" }}>
              <span>VERIFIED PRINT SHOP</span>
            </div>
            <h1 className="shop-header-title">{shop?.shopName}</h1>
            <p className="shop-header-subtitle">
              Upload multiple PDF documents with individual color, copies, and page range configurations.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="saas-card" style={{ padding: "2rem" }}>
            {/* Upload PDF Section (Multi-PDF Dropzone) */}
            <div style={{ marginBottom: "1.75rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem" }}>
                <h3 style={{ fontSize: "1.15rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <FileText size={20} style={{ color: "var(--primary)" }} />
                  Upload PDF Documents
                </h3>
                {docs.length > 0 && (
                  <span style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
                    {docs.length} {docs.length === 1 ? "file" : "files"} selected
                  </span>
                )}
              </div>

              <div
                className={`upload-dropzone ${docs.length > 0 ? "has-file" : ""}`}
                onClick={() => document.getElementById("pdf-files-input").click()}
                style={{ cursor: "pointer", padding: docs.length > 0 ? "1.5rem" : "2.5rem" }}
              >
                <input
                  id="pdf-files-input"
                  type="file"
                  accept=".pdf"
                  multiple
                  style={{ display: "none" }}
                  onChange={(e) => {
                    handleFilesAdded(e.target.files);
                    e.target.value = "";
                  }}
                />

                <div className="upload-icon-circle">
                  <Upload size={28} />
                </div>
                <div className="upload-title" style={{ fontSize: "1.1rem", fontWeight: "700" }}>
                  {docs.length > 0 ? "Add More PDF Files" : "Select or Drop PDF Files"}
                </div>
                <div className="upload-subtitle">
                  Supports multiple PDF files up to 25MB each
                </div>

                <button type="button" className="btn-upload-trigger" style={{ marginTop: "0.5rem" }}>
                  <FileCheck size={16} />
                  Browse Files
                </button>
              </div>
            </div>

            {/* "Apply to All" Batch Toolbar */}
            {docs.length > 1 && (
              <div
                style={{
                  background: "var(--primary-light, #eef2ff)",
                  border: "1px solid var(--primary-border, #c7d2fe)",
                  borderRadius: "var(--radius-md)",
                  padding: "1.25rem",
                  marginBottom: "1.75rem",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem" }}>
                  <div style={{ fontWeight: "700", fontSize: "0.95rem", color: "var(--primary)", display: "flex", alignItems: "center", gap: "0.4rem" }}>
                    <Sparkles size={16} />
                    Apply-to-All Quick Settings
                  </div>
                  <button
                    type="button"
                    onClick={applyToAllDocs}
                    className="btn-primary"
                    style={{ fontSize: "0.8rem", padding: "0.4rem 0.85rem" }}
                  >
                    Apply to All {docs.length} PDFs
                  </button>
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", gap: "1rem", alignItems: "center" }}>
                  {/* Batch Copies */}
                  <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
                    <span style={{ fontSize: "0.8rem", fontWeight: "600", color: "var(--text-secondary)" }}>Copies:</span>
                    <button
                      type="button"
                      className="btn-stepper"
                      style={{ width: "26px", height: "26px" }}
                      disabled={batchSettings.copies <= 1}
                      onClick={() => setBatchSettings((p) => ({ ...p, copies: Math.max(1, p.copies - 1) }))}
                    >
                      <Minus size={13} />
                    </button>
                    <span style={{ fontWeight: "700", fontSize: "0.85rem", minWidth: "18px", textAlign: "center" }}>
                      {batchSettings.copies}
                    </span>
                    <button
                      type="button"
                      className="btn-stepper"
                      style={{ width: "26px", height: "26px" }}
                      onClick={() => setBatchSettings((p) => ({ ...p, copies: p.copies + 1 }))}
                    >
                      <Plus size={13} />
                    </button>
                  </div>

                  {/* Batch Color */}
                  {services?.allowColor !== false && (
                    <div style={{ display: "flex", gap: "0.35rem" }}>
                      <button
                        type="button"
                        onClick={() => setBatchSettings((p) => ({ ...p, colorMode: "B/W" }))}
                        className={`pill-option ${batchSettings.colorMode === "B/W" ? "active" : ""}`}
                        style={{ padding: "0.3rem 0.65rem", fontSize: "0.8rem" }}
                      >
                        B/W
                      </button>
                      <button
                        type="button"
                        onClick={() => setBatchSettings((p) => ({ ...p, colorMode: "COLOR" }))}
                        className={`pill-option ${batchSettings.colorMode === "COLOR" ? "active" : ""}`}
                        style={{ padding: "0.3rem 0.65rem", fontSize: "0.8rem" }}
                      >
                        Color
                      </button>
                    </div>
                  )}

                  {/* Batch Sides */}
                  {services?.allowDuplex !== false && (
                    <div style={{ display: "flex", gap: "0.35rem" }}>
                      <button
                        type="button"
                        onClick={() => setBatchSettings((p) => ({ ...p, sides: "SINGLE" }))}
                        className={`pill-option ${batchSettings.sides === "SINGLE" ? "active" : ""}`}
                        style={{ padding: "0.3rem 0.65rem", fontSize: "0.8rem" }}
                      >
                        Single Sided
                      </button>
                      <button
                        type="button"
                        onClick={() => setBatchSettings((p) => ({ ...p, sides: "DOUBLE" }))}
                        className={`pill-option ${batchSettings.sides === "DOUBLE" ? "active" : ""}`}
                        style={{ padding: "0.3rem 0.65rem", fontSize: "0.8rem" }}
                      >
                        Double Sided
                      </button>
                    </div>
                  )}

                  {/* Batch Paper Size */}
                  {services?.allowA3 !== false && (
                    <div style={{ display: "flex", gap: "0.35rem" }}>
                      <button
                        type="button"
                        onClick={() => setBatchSettings((p) => ({ ...p, paperSize: "A4" }))}
                        className={`pill-option ${batchSettings.paperSize === "A4" ? "active" : ""}`}
                        style={{ padding: "0.3rem 0.65rem", fontSize: "0.8rem" }}
                      >
                        A4
                      </button>
                      <button
                        type="button"
                        onClick={() => setBatchSettings((p) => ({ ...p, paperSize: "A3" }))}
                        className={`pill-option ${batchSettings.paperSize === "A3" ? "active" : ""}`}
                        style={{ padding: "0.3rem 0.65rem", fontSize: "0.8rem" }}
                      >
                        A3
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Individual Document Cards */}
            {docs.length > 0 && (
              <div style={{ marginBottom: "1.75rem" }}>
                <h3 style={{ fontSize: "1.1rem", marginBottom: "1rem", color: "var(--text-main)" }}>
                  Configure Documents ({docs.length})
                </h3>

                <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
                  {docs.map((doc, index) => {
                    const q = getDocQuote(doc);
                    return (
                      <div
                        key={doc.id}
                        style={{
                          background: "#ffffff",
                          border: "1px solid var(--border-color)",
                          borderRadius: "var(--radius-md)",
                          padding: "1.25rem",
                          boxShadow: "var(--shadow-sm)",
                        }}
                      >
                        {/* Header: File info & Remove button */}
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "1rem" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", overflow: "hidden" }}>
                            <div
                              style={{
                                width: "36px",
                                height: "36px",
                                borderRadius: "var(--radius-sm)",
                                background: "rgba(79, 70, 229, 0.1)",
                                color: "var(--primary)",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                flexShrink: 0,
                              }}
                            >
                              <FileText size={20} />
                            </div>
                            <div style={{ overflow: "hidden" }}>
                              <div style={{ fontWeight: "700", fontSize: "0.95rem", textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap" }}>
                                {index + 1}. {doc.name}
                              </div>
                              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                                {formatFileSize(doc.size)} • {doc.pageCount} {doc.pageCount === 1 ? "page detected" : "pages detected"}
                              </div>
                            </div>
                          </div>

                          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                            <span
                              style={{
                                fontWeight: "800",
                                fontSize: "1rem",
                                color: "var(--primary)",
                                background: "var(--primary-light, #eef2ff)",
                                padding: "0.25rem 0.6rem",
                                borderRadius: "var(--radius-sm)",
                              }}
                            >
                              ₹{q.cost}
                            </span>
                            <button
                              type="button"
                              onClick={() => removeDoc(doc.id)}
                              title="Remove document"
                              style={{
                                background: "none",
                                border: "none",
                                color: "#ef4444",
                                cursor: "pointer",
                                padding: "0.25rem",
                                borderRadius: "4px",
                              }}
                            >
                              <Trash2 size={18} />
                            </button>
                          </div>
                        </div>

                        {/* Setting Toggles Grid */}
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: "0.75rem", marginBottom: "0.75rem" }}>
                          {/* Copies */}
                          <div>
                            <div style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--text-secondary)", marginBottom: "0.25rem" }}>
                              Copies
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: "0.3rem" }}>
                              <button
                                type="button"
                                className="btn-stepper"
                                style={{ width: "26px", height: "26px" }}
                                disabled={doc.copies <= 1}
                                onClick={() => updateDoc(doc.id, "copies", Math.max(1, doc.copies - 1))}
                              >
                                <Minus size={12} />
                              </button>
                              <input
                                type="number"
                                min="1"
                                max="100"
                                value={doc.copies}
                                onChange={(e) => updateDoc(doc.id, "copies", Math.max(1, parseInt(e.target.value, 10) || 1))}
                                style={{ width: "40px", textAlign: "center", padding: "0.2rem", border: "1px solid var(--border-color)", borderRadius: "4px" }}
                              />
                              <button
                                type="button"
                                className="btn-stepper"
                                style={{ width: "26px", height: "26px" }}
                                onClick={() => updateDoc(doc.id, "copies", doc.copies + 1)}
                              >
                                <Plus size={12} />
                              </button>
                            </div>
                          </div>

                          {/* Color Mode */}
                          <div>
                            <div style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--text-secondary)", marginBottom: "0.25rem" }}>
                              Color Mode
                            </div>
                            <select
                              value={doc.colorMode}
                              onChange={(e) => updateDoc(doc.id, "colorMode", e.target.value)}
                              style={{ width: "100%", padding: "0.35rem 0.5rem", borderRadius: "var(--radius-sm)", border: "1px solid var(--border-color)" }}
                            >
                              <option value="B/W">B/W (₹{getRateFor("B/W", doc.paperSize, doc.sides)}/p)</option>
                              {services?.allowColor !== false && (
                                <option value="COLOR">Color (₹{getRateFor("COLOR", doc.paperSize, doc.sides)}/p)</option>
                              )}
                            </select>
                          </div>

                          {/* Sides */}
                          <div>
                            <div style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--text-secondary)", marginBottom: "0.25rem" }}>
                              Sides
                            </div>
                            <select
                              value={doc.sides}
                              onChange={(e) => updateDoc(doc.id, "sides", e.target.value)}
                              style={{ width: "100%", padding: "0.35rem 0.5rem", borderRadius: "var(--radius-sm)", border: "1px solid var(--border-color)" }}
                            >
                              <option value="SINGLE">Single Sided</option>
                              {services?.allowDuplex !== false && (
                                <option value="DOUBLE">Double Sided (Duplex)</option>
                              )}
                            </select>
                          </div>

                          {/* Paper Size */}
                          <div>
                            <div style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--text-secondary)", marginBottom: "0.25rem" }}>
                              Paper Size
                            </div>
                            <select
                              value={doc.paperSize}
                              onChange={(e) => updateDoc(doc.id, "paperSize", e.target.value)}
                              style={{ width: "100%", padding: "0.35rem 0.5rem", borderRadius: "var(--radius-sm)", border: "1px solid var(--border-color)" }}
                            >
                              <option value="A4">A4</option>
                              {services?.allowA3 !== false && (
                                <option value="A3">A3</option>
                              )}
                            </select>
                          </div>
                        </div>

                        {/* Page Range Selection */}
                        <div style={{ borderTop: "1px dashed var(--border-color)", paddingTop: "0.75rem" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "1rem", flexWrap: "wrap", marginBottom: "0.4rem" }}>
                            <span style={{ fontSize: "0.75rem", fontWeight: "600", color: "var(--text-secondary)" }}>Pages:</span>
                            <label style={{ fontSize: "0.8rem", display: "inline-flex", alignItems: "center", gap: "4px", cursor: "pointer" }}>
                              <input
                                type="radio"
                                name={`pageRangeMode_${doc.id}`}
                                checked={!doc.isCustomRange}
                                onChange={() => {
                                  updateDoc(doc.id, "isCustomRange", false);
                                  updateDoc(doc.id, "pageRange", "ALL");
                                }}
                              />
                              All ({doc.pageCount} pages)
                            </label>

                            <label style={{ fontSize: "0.8rem", display: "inline-flex", alignItems: "center", gap: "4px", cursor: "pointer" }}>
                              <input
                                type="radio"
                                name={`pageRangeMode_${doc.id}`}
                                checked={doc.isCustomRange}
                                onChange={() => {
                                  updateDoc(doc.id, "isCustomRange", true);
                                  if (doc.pageRange === "ALL") updateDoc(doc.id, "pageRange", "1");
                                }}
                              />
                              Custom Range
                            </label>
                          </div>

                          {doc.isCustomRange && (
                            <div style={{ marginTop: "0.35rem" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                                <input
                                  type="text"
                                  value={doc.pageRange}
                                  placeholder="e.g. 1-5, 8, 11-13"
                                  onChange={(e) => updateDoc(doc.id, "pageRange", e.target.value)}
                                  style={{
                                    flex: 1,
                                    padding: "0.35rem 0.6rem",
                                    fontSize: "0.825rem",
                                    borderRadius: "var(--radius-sm)",
                                    border: `1px solid ${q.validRange ? "var(--border-color)" : "#ef4444"}`,
                                  }}
                                />
                                <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                                  ({q.pages} {q.pages === 1 ? "page" : "pages"} selected)
                                </span>
                              </div>
                              {!q.validRange && (
                                <div style={{ color: "#ef4444", fontSize: "0.75rem", marginTop: "0.25rem" }}>
                                  ⚠️ {q.rangeError || "Invalid page range"}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Combined Pricing Summary Box */}
            {docs.length > 0 && (
              <div
                style={{
                  background: "var(--bg-secondary, #f8fafc)",
                  borderRadius: "var(--radius-md)",
                  padding: "1.25rem",
                  marginBottom: "1.75rem",
                  border: "1px solid var(--border-color)",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.5rem", fontSize: "0.9rem" }}>
                  <span style={{ color: "var(--text-secondary)" }}>Total Documents:</span>
                  <span style={{ fontWeight: "600", color: "var(--text-main)" }}>{docs.length}</span>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.5rem", fontSize: "0.9rem" }}>
                  <span style={{ color: "var(--text-secondary)" }}>Documents Subtotal:</span>
                  <span style={{ fontWeight: "600", color: "var(--text-main)" }}>₹{estimatedSubtotal.toFixed(2)}</span>
                </div>

                {serviceFee > 0 && (
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.5rem", fontSize: "0.9rem" }}>
                    <span style={{ color: "var(--text-secondary)" }}>Shop Handling Fee:</span>
                    <span style={{ fontWeight: "600", color: "var(--text-main)" }}>₹{serviceFee.toFixed(2)}</span>
                  </div>
                )}

                <div
                  style={{
                    borderTop: "1px dashed var(--border-color)",
                    paddingTop: "0.75rem",
                    marginTop: "0.5rem",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <span style={{ fontWeight: "700", fontSize: "1.05rem", color: "var(--text-main)" }}>
                    Estimated Total:
                  </span>
                  <span style={{ fontWeight: "800", fontSize: "1.4rem", color: "var(--primary)" }}>
                    ₹{estimatedTotal}
                  </span>
                </div>
              </div>
            )}

            {/* Submit Action */}
            <button
              type="submit"
              className="btn-primary"
              disabled={isSubmitting || docs.length === 0}
              style={{ width: "100%", justifyContent: "center", fontSize: "1.05rem", padding: "0.85rem" }}
            >
              {isSubmitting ? (
                <>
                  <RefreshCw size={18} className="spin-icon" />
                  Calculating final quote & preparing payment...
                </>
              ) : (
                <>
                  <CreditCard size={20} />
                  {docs.length > 1
                    ? `Proceed to Payment (₹${estimatedTotal})`
                    : docs.length === 1
                      ? `Proceed to Payment (₹${estimatedTotal})`
                      : "Upload Documents to Continue"}
                </>
              )}
            </button>

            {/* Privacy Note */}
            <div className="privacy-notice" style={{ marginTop: "1.25rem" }}>
              <Lock size={18} style={{ flexShrink: 0, marginTop: "2px" }} />
              <div>
                <strong>Secure Printing:</strong> Documents are sent to the shop's printer only after verified payment and deleted immediately once printed.
              </div>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
};

export default CustomerShop;