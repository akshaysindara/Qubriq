import { useCallback, useEffect, useMemo, useState } from "react";
import { complianceService } from "../services/complianceService";
import "../styles/dashboard.css";
import "../styles/dispatcher.css";

const formatCurrency = (val) => {
    if (val === null || val === undefined || val === "") return "—";
    return `₹${Number(val).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
};

const formatDateTime = (iso) => {
    if (!iso) return "—";
    return new Date(iso).toLocaleString([], {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    });
};

export default function CompliancePage() {
    const [records, setRecords] = useState([]);
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState("");
    const [message, setMessage] = useState("");
    const [filter, setFilter] = useState("All");
    const [search, setSearch] = useState("");

    const [selectedShipmentId, setSelectedShipmentId] = useState("");
    const [ewayBillNumber, setEwayBillNumber] = useState("");
    const [hsnCode, setHsnCode] = useState("");
    const [invoiceValueInr, setInvoiceValueInr] = useState("");
    const [remarks, setRemarks] = useState("");

    const load = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const data = await complianceService.getEwayBills();
            setRecords(Array.isArray(data) ? data : []);
        } catch (err) {
            setError(err.message || "Unable to load E-Way Bill compliance register.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        load();
    }, [load]);

    const eligibleForGeneration = useMemo(
        () =>
            records.filter(
                (r) =>
                    !r.isGenerated &&
                    (r.shipmentStatus === "Confirmed" ||
                        r.shipmentStatus === "Assigned")
            ),
        [records]
    );

    const dropdownOptions = useMemo(() => {
        const selectedRecord = records.find(
            (r) => String(r.shipmentId) === String(selectedShipmentId)
        );
        if (selectedRecord && selectedRecord.isGenerated) {
            return [selectedRecord, ...eligibleForGeneration];
        }
        return eligibleForGeneration;
    }, [records, eligibleForGeneration, selectedShipmentId]);

    const metrics = useMemo(() => {
        const active = records.filter((r) => r.complianceStatus === "Active & Compliant").length;
        const ungenerated = eligibleForGeneration.length;
        const expiring = records.filter(
            (r) => r.complianceStatus === "Expiring Soon" || r.complianceStatus === "Expired"
        ).length;
        const totalValue = records.reduce(
            (sum, r) => sum + (r.invoiceValueInr != null ? Number(r.invoiceValueInr) : 0),
            0
        );
        return { active, ungenerated, expiring, totalValue };
    }, [records, eligibleForGeneration]);

    const filteredRecords = useMemo(() => {
        const q = search.trim().toLowerCase();
        return records.filter((r) => {
            const matchesSearch =
                !q ||
                `${r.ewayBillNumber || ""} ${r.trackingNumber} ${r.origin} ${r.destination} ${r.vehicleNumber || ""} ${r.customerName || ""}`
                    .toLowerCase()
                    .includes(q);

            if (!matchesSearch) return false;
            if (filter === "All") return true;
            if (filter === "NotGenerated")
                return !r.isGenerated && (r.shipmentStatus === "Confirmed" || r.shipmentStatus === "Assigned");
            if (filter === "Active") return r.complianceStatus === "Active & Compliant";
            if (filter === "PendingPartB") return r.complianceStatus === "Pending Part-B Vehicle";
            if (filter === "Expiring")
                return r.complianceStatus === "Expiring Soon" || r.complianceStatus === "Expired";
            if (filter === "Delivered") return r.shipmentStatus === "Delivered";
            return true;
        });
    }, [records, filter, search]);

    function handleSelectShipment(idValue) {
        setSelectedShipmentId(idValue);
        const existing = records.find((r) => String(r.shipmentId) === String(idValue));
        if (existing?.isGenerated) {
            setEwayBillNumber(existing.ewayBillNumber || "");
            setHsnCode(existing.hsnCode || "");
            setInvoiceValueInr(
                existing.invoiceValueInr != null ? String(existing.invoiceValueInr) : ""
            );
            setRemarks(existing.remarks || "");
        } else {
            setEwayBillNumber("");
            setHsnCode("");
            setInvoiceValueInr("");
            setRemarks("");
        }
    }

    async function handleGenerate(event) {
        event.preventDefault();
        if (!selectedShipmentId) return;
        setSubmitting(true);
        setError("");
        setMessage("");
        try {
            const res = await complianceService.generateEwayBill({
                shipmentId: Number(selectedShipmentId),
                ewayBillNumber: ewayBillNumber.trim() || null,
                hsnCode: hsnCode.trim(),
                invoiceValueInr: Number(invoiceValueInr),
                remarks: remarks.trim() || null
            });
            setMessage(res.message || "E-Way Bill saved.");
            setSelectedShipmentId("");
            setEwayBillNumber("");
            setHsnCode("");
            setInvoiceValueInr("");
            setRemarks("");
            await load();
        } catch (err) {
            setError(err.message || "Unable to save E-Way Bill.");
        } finally {
            setSubmitting(false);
        }
    }

    async function handleExtend(record) {
        setSubmitting(true);
        setError("");
        setMessage("");
        try {
            const res = await complianceService.extendValidity(record.shipmentId, {
                reason: "Transit Corridor Delay",
                currentHub: record.origin
            });
            setMessage(res.message || "Validity extended by 24 hours.");
            await load();
        } catch (err) {
            setError(err.message || "Unable to extend E-Way Bill validity.");
        } finally {
            setSubmitting(false);
        }
    }

    const badgeStyle = (status) => {
        if (status === "Active & Compliant")
            return { background: "#dcfce7", color: "#166534", border: "1px solid #bbf7d0" };
        if (status === "Expiring Soon" || status === "Expired")
            return { background: "#fee2e2", color: "#991b1b", border: "1px solid #fecaca" };
        if (status === "Pending Part-B Vehicle")
            return { background: "#fef3c7", color: "#92400e", border: "1px solid #fde68a" };
        if (status === "Not Generated")
            return { background: "#f1f5f9", color: "#475569", border: "1px solid #cbd5e1" };
        return { background: "#e2e8f0", color: "#334155", border: "1px solid #cbd5e1" };
    };

    const isEditingExisting = Boolean(
        records.find((r) => String(r.shipmentId) === String(selectedShipmentId))?.isGenerated
    );

    return (
        <section className="module-page">
            <div className="page-heading-row">
                <div>
                    <h1>Compliance & E-Way Bill</h1>
                    <p>
                        Generate mandatory GST E-Way Bills (Part-A & Part-B) prior to route dispatch,
                        and monitor 200 km/day transit validity in MySQL.
                    </p>
                </div>
                <div className="page-actions">
                    <button
                        type="button"
                        className="button-secondary"
                        onClick={load}
                        disabled={loading}
                    >
                        {loading ? "Refreshing..." : "Refresh"}
                    </button>
                </div>
            </div>

            {error && (
                <div className="dispatcher-error" role="alert">
                    {error}
                </div>
            )}
            {message && (
                <div className="dispatcher-success" role="status">
                    {message}
                </div>
            )}

            <div
                style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
                    gap: "16px",
                    marginBottom: "20px"
                }}
            >
                <div className="dashboard-card" style={{ padding: "18px" }}>
                    <span style={{ fontSize: "12px", color: "#64748b", fontWeight: 600 }}>
                        ACTIVE & COMPLIANT
                    </span>
                    <div style={{ fontSize: "26px", fontWeight: 700, color: "#15803d", marginTop: "6px" }}>
                        {metrics.active}
                    </div>
                    <small style={{ color: "#64748b" }}>Cleared for route dispatch</small>
                </div>

                <div className="dashboard-card" style={{ padding: "18px" }}>
                    <span style={{ fontSize: "12px", color: "#64748b", fontWeight: 600 }}>
                        PENDING PRE-DISPATCH EWB
                    </span>
                    <div style={{ fontSize: "26px", fontWeight: 700, color: "#b45309", marginTop: "6px" }}>
                        {metrics.ungenerated}
                    </div>
                    <small style={{ color: "#64748b" }}>Confirmed / Assigned awaiting EWB</small>
                </div>

                <div className="dashboard-card" style={{ padding: "18px" }}>
                    <span style={{ fontSize: "12px", color: "#64748b", fontWeight: 600 }}>
                        EXPIRING / EXPIRED
                    </span>
                    <div style={{ fontSize: "26px", fontWeight: 700, color: "#b91c1c", marginTop: "6px" }}>
                        {metrics.expiring}
                    </div>
                    <small style={{ color: "#64748b" }}>Requires +24h validity extension</small>
                </div>

                <div className="dashboard-card" style={{ padding: "18px" }}>
                    <span style={{ fontSize: "12px", color: "#64748b", fontWeight: 600 }}>
                        DECLARED INVOICE VALUE
                    </span>
                    <div style={{ fontSize: "26px", fontWeight: 700, color: "#0f172a", marginTop: "6px" }}>
                        {formatCurrency(metrics.totalValue)}
                    </div>
                    <small style={{ color: "#64748b" }}>Recorded across generated EWBs</small>
                </div>
            </div>

            <div className="dashboard-card" style={{ padding: "20px", marginBottom: "20px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
                    <div>
                        <h2 style={{ margin: 0, fontSize: "16px" }}>
                            {isEditingExisting ? "Update Pre-Dispatch E-Way Bill" : "Generate Pre-Dispatch E-Way Bill"}
                        </h2>
                        <p style={{ margin: "4px 0 0", fontSize: "13px", color: "#64748b" }}>
                            Only pre-dispatch shipments without an active E-Way Bill are listed for new generation.
                        </p>
                    </div>
                    {isEditingExisting && (
                        <button
                            type="button"
                            className="button-secondary"
                            onClick={() => handleSelectShipment("")}
                        >
                            Cancel Update
                        </button>
                    )}
                </div>

                <form
                    onSubmit={handleGenerate}
                    style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                        gap: "12px",
                        alignItems: "end"
                    }}
                >
                    <label style={{ display: "flex", flexDirection: "column", gap: "6px", fontSize: "13px", fontWeight: 600 }}>
                        Pre-Dispatch Shipment
                        <select
                            required
                            value={selectedShipmentId}
                            onChange={(e) => handleSelectShipment(e.target.value)}
                            style={{ padding: "9px 12px", borderRadius: "8px", border: "1px solid #cbd5e1" }}
                        >
                            <option value="">
                                {dropdownOptions.length
                                    ? "Select Confirmed / Assigned shipment..."
                                    : "All pre-dispatch shipments have E-Way Bills"}
                            </option>
                            {dropdownOptions.map((r) => (
                                <option key={r.shipmentId} value={r.shipmentId}>
                                    {r.trackingNumber} [{r.shipmentStatus}] — {r.origin} → {r.destination}
                                    {r.vehicleNumber ? ` (${r.vehicleNumber})` : ""}
                                </option>
                            ))}
                        </select>
                    </label>

                    <label style={{ display: "flex", flexDirection: "column", gap: "6px", fontSize: "13px", fontWeight: 600 }}>
                        E-Way Bill # (Optional)
                        <input
                            maxLength="20"
                            value={ewayBillNumber}
                            onChange={(e) => setEwayBillNumber(e.target.value)}
                            placeholder="Auto-generate 12-digit if blank"
                            style={{ padding: "9px 12px", borderRadius: "8px", border: "1px solid #cbd5e1" }}
                        />
                    </label>

                    <label style={{ display: "flex", flexDirection: "column", gap: "6px", fontSize: "13px", fontWeight: 600 }}>
                        HSN Code
                        <input
                            required
                            maxLength="12"
                            value={hsnCode}
                            onChange={(e) => setHsnCode(e.target.value)}
                            placeholder="Enter HSN code"
                            style={{ padding: "9px 12px", borderRadius: "8px", border: "1px solid #cbd5e1" }}
                        />
                    </label>

                    <label style={{ display: "flex", flexDirection: "column", gap: "6px", fontSize: "13px", fontWeight: 600 }}>
                        Invoice Value (INR)
                        <input
                            required
                            type="number"
                            min="1"
                            step="0.01"
                            value={invoiceValueInr}
                            onChange={(e) => setInvoiceValueInr(e.target.value)}
                            placeholder="Enter invoice amount"
                            style={{ padding: "9px 12px", borderRadius: "8px", border: "1px solid #cbd5e1" }}
                        />
                    </label>

                    <label style={{ display: "flex", flexDirection: "column", gap: "6px", fontSize: "13px", fontWeight: 600 }}>
                        Remarks
                        <input
                            value={remarks}
                            onChange={(e) => setRemarks(e.target.value)}
                            placeholder="Optional note"
                            style={{ padding: "9px 12px", borderRadius: "8px", border: "1px solid #cbd5e1" }}
                        />
                    </label>

                    <button type="submit" className="button-primary" disabled={submitting || !selectedShipmentId}>
                        {submitting ? "Saving..." : isEditingExisting ? "Update E-Way Bill" : "Generate E-Way Bill"}
                    </button>
                </form>
            </div>

            <div className="dashboard-card" style={{ padding: "20px" }}>
                <div
                    style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: "12px",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginBottom: "16px"
                    }}
                >
                    <input
                        placeholder="Search E-Way Bill #, booking ID, vehicle, or hub..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        style={{
                            minWidth: "280px",
                            padding: "9px 14px",
                            borderRadius: "8px",
                            border: "1px solid #cbd5e1"
                        }}
                    />

                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                        {[
                            { id: "All", label: `All (${records.length})` },
                            { id: "NotGenerated", label: "Pending Pre-Dispatch" },
                            { id: "Active", label: "Active & Compliant" },
                            { id: "PendingPartB", label: "Pending Part-B" },
                            { id: "Expiring", label: "Expiring / Expired" },
                            { id: "Delivered", label: "Closed" }
                        ].map((tabItem) => (
                            <button
                                key={tabItem.id}
                                type="button"
                                onClick={() => setFilter(tabItem.id)}
                                className={filter === tabItem.id ? "button-primary" : "button-secondary"}
                            >
                                {tabItem.label}
                            </button>
                        ))}
                    </div>
                </div>

                {loading ? (
                    <div style={{ padding: "24px", textAlign: "center", color: "#64748b" }}>
                        Loading GST E-Way Bill register...
                    </div>
                ) : (
                    <div className="activity-table-wrap">
                        <table className="activity-table">
                            <thead>
                                <tr>
                                    <th>E-Way Bill #</th>
                                    <th>Booking & Corridor</th>
                                    <th>Part-B Vehicle</th>
                                    <th>HSN / Invoice Value</th>
                                    <th>Valid Until</th>
                                    <th>Compliance Status</th>
                                    <th>Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredRecords.map((r) => {
                                    const isPreDispatch =
                                        r.shipmentStatus === "Confirmed" ||
                                        r.shipmentStatus === "Assigned";
                                    return (
                                        <tr key={r.shipmentId}>
                                            <td>
                                                {r.isGenerated ? (
                                                    <>
                                                        <strong style={{ fontFamily: "monospace", fontSize: "13px" }}>
                                                            {r.ewayBillNumber}
                                                        </strong>
                                                        <div style={{ fontSize: "11px", color: "#64748b" }}>
                                                            {r.partBStatus}
                                                            {r.extensionCount > 0 ? ` · +${r.extensionCount * 24}h ext` : ""}
                                                        </div>
                                                    </>
                                                ) : (
                                                    <span style={{ color: "#64748b", fontSize: "12px" }}>—</span>
                                                )}
                                            </td>
                                            <td>
                                                <strong>{r.trackingNumber}</strong>
                                                <div style={{ fontSize: "12px", color: "#475569" }}>
                                                    {r.origin} → {r.destination} · <em>{r.shipmentStatus}</em>
                                                </div>
                                            </td>
                                            <td>
                                                {r.vehicleNumber ? (
                                                    <>
                                                        <strong>{r.vehicleNumber}</strong>
                                                        <div style={{ fontSize: "12px", color: "#64748b" }}>
                                                            {r.driverName}
                                                            {r.routeCode ? ` · ${r.routeCode}` : ""}
                                                        </div>
                                                    </>
                                                ) : (
                                                    <span style={{ color: "#64748b", fontSize: "12px" }}>
                                                        Unassigned
                                                    </span>
                                                )}
                                            </td>
                                            <td>
                                                {r.isGenerated ? (
                                                    <>
                                                        <strong>HSN {r.hsnCode}</strong>
                                                        <div style={{ fontSize: "12px", color: "#475569" }}>
                                                            {formatCurrency(r.invoiceValueInr)}
                                                        </div>
                                                    </>
                                                ) : (
                                                    <span style={{ color: "#64748b", fontSize: "12px" }}>—</span>
                                                )}
                                            </td>
                                            <td>
                                                {r.isGenerated ? (
                                                    <>
                                                        <div>{formatDateTime(r.validUntilUtc)}</div>
                                                        <small style={{ color: r.remainingHours <= 8 ? "#b91c1c" : "#64748b" }}>
                                                            {r.remainingHours > 0
                                                                ? `${r.remainingHours} hrs remaining (${r.totalValidHours}h)`
                                                                : "Expired"}
                                                        </small>
                                                    </>
                                                ) : (
                                                    <span style={{ color: "#64748b", fontSize: "12px" }}>—</span>
                                                )}
                                            </td>
                                            <td>
                                                <span
                                                    style={{
                                                        ...badgeStyle(r.complianceStatus),
                                                        padding: "4px 10px",
                                                        borderRadius: "999px",
                                                        fontSize: "12px",
                                                        fontWeight: 600,
                                                        display: "inline-block"
                                                    }}
                                                >
                                                    {r.complianceStatus}
                                                </span>
                                            </td>
                                            <td>
                                                {r.isGenerated && r.shipmentStatus === "InTransit" ? (
                                                    <button
                                                        type="button"
                                                        className="button-secondary"
                                                        disabled={submitting}
                                                        onClick={() => handleExtend(r)}
                                                    >
                                                        +24h Extend
                                                    </button>
                                                ) : isPreDispatch ? (
                                                    <button
                                                        type="button"
                                                        className="button-secondary"
                                                        onClick={() => handleSelectShipment(String(r.shipmentId))}
                                                    >
                                                        {r.isGenerated ? "Update" : "Generate"}
                                                    </button>
                                                ) : (
                                                    <span style={{ fontSize: "12px", color: "#94a3b8" }}>Locked</span>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                                {!filteredRecords.length && (
                                    <tr>
                                        <td colSpan="7" style={{ textAlign: "center", padding: "24px", color: "#64748b" }}>
                                            No E-Way Bill records match this filter.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </section>
    );
}