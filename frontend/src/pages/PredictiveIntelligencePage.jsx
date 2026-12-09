import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { predictiveService } from "../services/predictiveService";
import "../styles/dashboard.css";
import "../styles/predictions.css";

function formatUtc(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
        ? "—"
        : d.toLocaleString([], {
            month: "short",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit"
        });
}

function formatDelay(minutes) {
    if (minutes === null || minutes === undefined) return "—";
    if (minutes <= 0) return "On Time";
    const hrs = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return hrs > 0 ? `+${hrs}h ${mins}m` : `+${mins}m`;
}

function riskBadgeClass(level) {
    const n = String(level || "").toLowerCase();
    if (n === "high") return "pi-badge pi-badge-high";
    if (n === "medium") return "pi-badge pi-badge-medium";
    if (n === "low") return "pi-badge pi-badge-low";
    return "pi-badge pi-badge-neutral";
}

function riskWeight(level) {
    if (level === "High") return 3;
    if (level === "Medium") return 2;
    if (level === "Low") return 1;
    return 0;
}

function defaultRecommendation(alertType) {
    if (alertType === "StagnantShipment") return "Check the latest tracking scan.";
    if (alertType === "RouteDelay") return "Review affected shipments and alternative operational arrangements.";
    return "Review shipment ETA and route.";
}

const PAGE_SIZE = 10;

export default function PredictiveIntelligencePage() {
    const navigate = useNavigate();

    const [section, setSection] = useState("overview");
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [evaluating, setEvaluating] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    // Shipment Risk Monitor state
    const [riskFilter, setRiskFilter] = useState("All");
    const [searchTracking, setSearchTracking] = useState("");
    const [originFilter, setOriginFilter] = useState("All");
    const [destFilter, setDestFilter] = useState("All");
    const [statusFilter, setStatusFilter] = useState("All");
    const [dateRange, setDateRange] = useState({ from: "", to: "" });
    const [sortBy, setSortBy] = useState("risk-desc");
    const [page, setPage] = useState(1);

    // Shipment Details / History Drawer
    const [selectedShipmentId, setSelectedShipmentId] = useState(null);
    const [details, setDetails] = useState(null);
    const [detailsLoading, setDetailsLoading] = useState(false);

    // Route Intelligence state
    const [routeSearch, setRouteSearch] = useState("");
    const [routeRiskOnly, setRouteRiskOnly] = useState(false);
    const [routeSort, setRouteSort] = useState("risk-desc");
    const [selectedRouteLane, setSelectedRouteLane] = useState(null);

    // Alerts state
    const [alertSeverity, setAlertSeverity] = useState("All");
    const [alertTypeFilter, setAlertTypeFilter] = useState("All");
    const [alertAckFilter, setAlertAckFilter] = useState("Unacknowledged");
    const [alertSearch, setAlertSearch] = useState("");

    const loadDashboard = useCallback(async () => {
        try {
            setError("");
            setLoading(true);
            const res = await predictiveService.getDashboard();
            setData(res);
        } catch (err) {
            setError(err.message || "Failed to load predictive intelligence data.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadDashboard();
    }, [loadDashboard]);

    async function handleEvaluateAll() {
        try {
            setEvaluating(true);
            setError("");
            setNotice("");
            const res = await predictiveService.evaluateAll();
            setNotice(`Evaluated ${res?.evaluatedCount ?? 0} active shipment(s).`);
            await loadDashboard();
        } catch (err) {
            setError(err.message || "Failed to evaluate active shipments.");
        } finally {
            setEvaluating(false);
        }
    }

    async function handleAcknowledgeAlert(alertId) {
        try {
            setError("");
            await predictiveService.acknowledgeAlert(alertId);
            setNotice("Alert acknowledged.");
            await loadDashboard();
        } catch (err) {
            setError(err.message || "Failed to acknowledge alert.");
        }
    }

    async function openShipmentDetails(shipmentId) {
        setSelectedShipmentId(shipmentId);
        setDetails(null);
        setDetailsLoading(true);
        try {
            const res = await predictiveService.getShipmentDetails(shipmentId);
            setDetails(res);
        } catch (err) {
            setError(err.message || "Failed to load shipment prediction history.");
        } finally {
            setDetailsLoading(false);
        }
    }

    async function handleRecalculateSingle(shipmentId) {
        try {
            setDetailsLoading(true);
            setError("");
            await predictiveService.predictShipment(shipmentId);
            const [updatedDetails] = await Promise.all([
                predictiveService.getShipmentDetails(shipmentId),
                loadDashboard()
            ]);
            setDetails(updatedDetails);
            setNotice("Prediction recalculated.");
        } catch (err) {
            setError(err.message || "Failed to recalculate shipment ETA.");
        } finally {
            setDetailsLoading(false);
        }
    }

    const kpis = data?.kpis || {};
    const forecast = data?.forecast7Days || [];
    const activeRoutes = data?.activeRouteIntelligence || [];
    const historicalRoutes = data?.routeRisks || [];
    const alerts = data?.alerts || [];
    const shipments = data?.shipments || [];

    // Deterministic Priority Action Queue ("Requires Attention")
    // Order: 1) High-risk predicted late -> 2) High predicted delay (>=60m) -> 3) Stagnant alerts -> 4) Medium-risk
    const attentionQueue = useMemo(() => {
        const stagnantIds = new Set(
            alerts.filter((a) => !a.isAcknowledged && a.alertType === "StagnantShipment").map((a) => a.shipmentId)
        );
        const items = [];
        for (const s of shipments) {
            const p = s.prediction;
            const delay = p?.predictedDelayMinutes ?? 0;
            const risk = p?.riskLevel || "Unscored";
            const isStagnant = stagnantIds.has(s.id);

            let tier = 99;
            let reason = "";
            let action = "";

            if (risk === "High" && delay > 0) {
                tier = 1;
                reason = `High risk & predicted +${delay}m late`;
                action = "Review shipment ETA and route.";
            } else if (delay >= 60) {
                tier = 2;
                reason = `Predicted delay of +${delay}m`;
                action = "Review operational schedule and corridor.";
            } else if (isStagnant) {
                tier = 3;
                reason = "Stagnant shipment alert open";
                action = "Check the latest tracking scan.";
            } else if (risk === "Medium") {
                tier = 4;
                reason = delay > 0 ? `Medium risk (+${delay}m)` : "Medium risk";
                action = "Monitor upcoming transit milestones.";
            }

            if (tier < 99) {
                items.push({
                    shipmentId: s.id,
                    trackingNumber: s.trackingNumber,
                    route: `${s.origin} → ${s.destination}`,
                    risk,
                    delayMinutes: delay,
                    tier,
                    reason,
                    action
                });
            }
        }
        return items.sort((a, b) => a.tier - b.tier || b.delayMinutes - a.delayMinutes);
    }, [shipments, alerts]);

    // Operational summary facts
    const highestRiskRoute = activeRoutes[0] || null;
    const mostCommonAlertType = useMemo(() => {
        const open = alerts.filter((a) => !a.isAcknowledged);
        if (!open.length) return null;
        const counts = {};
        open.forEach((a) => { counts[a.alertType] = (counts[a.alertType] || 0) + 1; });
        return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
    }, [alerts]);

    const forecastStats = useMemo(() => {
        if (!forecast.length || !kpis.hasForecastHistory) return null;
        const peak = [...forecast].sort((a, b) => b.expectedShipments - a.expectedShipments)[0];
        const low = [...forecast].sort((a, b) => a.expectedShipments - b.expectedShipments)[0];
        const firstHalf = forecast.slice(0, 3).reduce((s, x) => s + x.expectedShipments, 0);
        const secondHalf = forecast.slice(4, 7).reduce((s, x) => s + x.expectedShipments, 0);
        const trend = secondHalf > firstHalf ? "Increasing" : secondHalf < firstHalf ? "Softening" : "Steady";
        return { peak, low, trend };
    }, [forecast, kpis.hasForecastHistory]);

    // Filter options for Shipment Risk Monitor
    const origins = useMemo(() => [...new Set(shipments.map((s) => s.origin).filter(Boolean))].sort(), [shipments]);
    const destinations = useMemo(() => [...new Set(shipments.map((s) => s.destination).filter(Boolean))].sort(), [shipments]);
    const statuses = useMemo(() => [...new Set(shipments.map((s) => s.status).filter(Boolean))].sort(), [shipments]);

    const filteredShipments = useMemo(() => {
        const term = searchTracking.trim().toLowerCase();
        const list = shipments.filter((s) => {
            const risk = s.prediction?.riskLevel || "Unscored";
            const delay = s.prediction?.predictedDelayMinutes ?? 0;
            if (riskFilter === "Late" && delay <= 0) return false;
            if (riskFilter !== "All" && riskFilter !== "Late" && risk !== riskFilter) return false;
            if (term && !String(s.trackingNumber || "").toLowerCase().includes(term)) return false;
            if (originFilter !== "All" && s.origin !== originFilter) return false;
            if (destFilter !== "All" && s.destination !== destFilter) return false;
            if (statusFilter !== "All" && s.status !== statusFilter) return false;
            if (dateRange.from && s.expectedDeliveryUtc && s.expectedDeliveryUtc.slice(0, 10) < dateRange.from) return false;
            if (dateRange.to && s.expectedDeliveryUtc && s.expectedDeliveryUtc.slice(0, 10) > dateRange.to) return false;
            return true;
        });

        return [...list].sort((a, b) => {
            if (sortBy === "delay-desc") return (b.prediction?.predictedDelayMinutes ?? -1) - (a.prediction?.predictedDelayMinutes ?? -1);
            if (sortBy === "eta-asc") return new Date(a.expectedDeliveryUtc || 0) - new Date(b.expectedDeliveryUtc || 0);
            return riskWeight(b.prediction?.riskLevel) - riskWeight(a.prediction?.riskLevel);
        });
    }, [shipments, riskFilter, searchTracking, originFilter, destFilter, statusFilter, dateRange, sortBy]);

    const totalPages = Math.max(1, Math.ceil(filteredShipments.length / PAGE_SIZE));
    const pagedShipments = filteredShipments.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

    // Route Intelligence filtering
    const filteredRoutes = useMemo(() => {
        const term = routeSearch.trim().toLowerCase();
        const list = activeRoutes.filter((r) => {
            if (routeRiskOnly && r.routeRiskLevel !== "High") return false;
            if (term && !`${r.origin} ${r.destination}`.toLowerCase().includes(term)) return false;
            return true;
        });
        return [...list].sort((a, b) => {
            if (routeSort === "delay-desc") return b.avgPredictedDelayMinutes - a.avgPredictedDelayMinutes;
            return riskWeight(b.routeRiskLevel) - riskWeight(a.routeRiskLevel) || b.highRiskCount - a.highRiskCount;
        });
    }, [activeRoutes, routeSearch, routeRiskOnly, routeSort]);

    // Alerts filtering
    const filteredAlerts = useMemo(() => {
        const term = alertSearch.trim().toLowerCase();
        return alerts.filter((a) => {
            if (alertAckFilter === "Unacknowledged" && a.isAcknowledged) return false;
            if (alertAckFilter === "Acknowledged" && !a.isAcknowledged) return false;
            if (alertSeverity !== "All" && a.severity !== alertSeverity) return false;
            if (alertTypeFilter !== "All" && a.alertType !== alertTypeFilter) return false;
            if (term && !String(a.trackingNumber || "").toLowerCase().includes(term)) return false;
            return true;
        });
    }, [alerts, alertAckFilter, alertSeverity, alertTypeFilter, alertSearch]);

    const alertTypes = useMemo(() => [...new Set(alerts.map((a) => a.alertType).filter(Boolean))], [alerts]);

    function exportCsvReport() {
        const rows = [
            ["Section", "Tracking ID / Route / Date", "Risk / Severity / Forecast", "Delay (min) / Avg", "Status / Details"]
        ];
        rows.push(["KPI", "Active Shipments", kpis.totalActiveShipments ?? 0, "", ""]);
        rows.push(["KPI", "High / Medium / Low Risk", `${kpis.highRiskCount ?? 0} / ${kpis.mediumRiskCount ?? 0} / ${kpis.lowRiskCount ?? 0}`, "", ""]);
        shipments.forEach((s) => {
            rows.push([
                "Shipment",
                s.trackingNumber,
                s.prediction?.riskLevel || "Unscored",
                s.prediction?.predictedDelayMinutes ?? "",
                `${s.origin} -> ${s.destination} (${s.status})`
            ]);
        });
        activeRoutes.forEach((r) => {
            rows.push(["Route", r.lane, r.routeRiskLevel, r.avgPredictedDelayMinutes, `Active=${r.activeShipmentsCount}, High=${r.highRiskCount}`]);
        });
        forecast.forEach((f) => {
            rows.push(["Forecast", `${f.date} (${f.day})`, f.expectedShipments, f.historicalAverage, `ActualScheduled=${f.actualScheduledShipments}`]);
        });
        alerts.filter((a) => !a.isAcknowledged).forEach((a) => {
            rows.push(["Alert", a.trackingNumber, a.severity, a.alertType, a.title]);
        });
        const csv = rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `Qubriq-Predictive-Report-${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    }

    const maxForecast = Math.max(1, ...forecast.map((f) => Math.max(f.expectedShipments || 0, Math.ceil(f.historicalAverage || 0))));

    return (
        <div className="pi-page">
            <div className="pi-header">
                <div>
                    <h1>Predictive Intelligence</h1>
                    <p>Shipment risk monitoring, 28-day baseline demand outlook, route intelligence, and proactive alerts.</p>
                </div>
                <div className="pi-actions">
                    <button type="button" className="pi-btn" onClick={loadDashboard} disabled={loading || evaluating}>
                        Refresh
                    </button>
                    <button type="button" className="pi-btn" onClick={exportCsvReport} disabled={loading}>
                        Export CSV
                    </button>
                    <button
                        type="button"
                        className="pi-btn"
                        disabled={loading}
                        onClick={() => predictiveService.downloadReportPdf().catch((e) => setError(e.message))}
                    >
                        Export PDF
                    </button>
                    <button type="button" className="pi-btn pi-btn-primary" onClick={handleEvaluateAll} disabled={loading || evaluating}>
                        {evaluating ? "Evaluating…" : "Run Predictions"}
                    </button>
                </div>
            </div>

            <nav className="pi-nav-tabs" aria-label="Predictive Intelligence sections">
                {[
                    ["overview", "Overview"],
                    ["monitor", "Shipment Risk Monitor"],
                    ["forecast", "Demand Forecast"],
                    ["routes", "Route Intelligence"],
                    ["alerts", `Prediction Alerts (${kpis.activeAlertsCount ?? 0})`]
                ].map(([key, label]) => (
                    <button
                        key={key}
                        type="button"
                        className={section === key ? "active" : ""}
                        onClick={() => setSection(key)}
                    >
                        {label}
                    </button>
                ))}
            </nav>

            {error && <div className="pi-error">{error}</div>}
            {notice && <div className="pi-notice">{notice}</div>}

            {loading && !data ? (
                <div className="pi-card">Loading predictive intelligence data…</div>
            ) : (
                <>
                    {/* 1. OVERVIEW */}
                    {section === "overview" && (
                        <div className="pi-stack">
                            <div className="pi-kpi-grid">
                                <button type="button" className="pi-kpi-card" onClick={() => { setRiskFilter("All"); setSection("monitor"); }}>
                                    <span className="pi-kpi-label">Active Shipments</span>
                                    <span className="pi-kpi-value">{kpis.totalActiveShipments ?? 0}</span>
                                    <span className="pi-kpi-sub">View all in monitor →</span>
                                </button>
                                <button type="button" className="pi-kpi-card pi-kpi-danger" onClick={() => { setRiskFilter("High"); setPage(1); setSection("monitor"); }}>
                                    <span className="pi-kpi-label">High-Risk</span>
                                    <span className="pi-kpi-value">{kpis.highRiskCount ?? 0}</span>
                                    <span className="pi-kpi-sub">Filter High Risk →</span>
                                </button>
                                <button type="button" className="pi-kpi-card pi-kpi-warn" onClick={() => { setRiskFilter("Medium"); setPage(1); setSection("monitor"); }}>
                                    <span className="pi-kpi-label">Medium-Risk</span>
                                    <span className="pi-kpi-value">{kpis.mediumRiskCount ?? 0}</span>
                                    <span className="pi-kpi-sub">Filter Medium Risk →</span>
                                </button>
                                <button type="button" className="pi-kpi-card" onClick={() => { setRiskFilter("Low"); setPage(1); setSection("monitor"); }}>
                                    <span className="pi-kpi-label">Low-Risk</span>
                                    <span className="pi-kpi-value">{kpis.lowRiskCount ?? 0}</span>
                                    <span className="pi-kpi-sub">Filter Low Risk →</span>
                                </button>
                                <button type="button" className="pi-kpi-card pi-kpi-warn" onClick={() => { setRiskFilter("Late"); setPage(1); setSection("monitor"); }}>
                                    <span className="pi-kpi-label">Predicted Late</span>
                                    <span className="pi-kpi-value">{kpis.predictedLateCount ?? 0}</span>
                                    <span className="pi-kpi-sub">Avg delay: {kpis.avgPredictedDelayMinutes ?? 0} min</span>
                                </button>
                                <button type="button" className="pi-kpi-card" onClick={() => { setAlertAckFilter("Unacknowledged"); setSection("alerts"); }}>
                                    <span className="pi-kpi-label">Unacknowledged Alerts</span>
                                    <span className="pi-kpi-value">{kpis.activeAlertsCount ?? 0}</span>
                                    <span className="pi-kpi-sub">Open Alert Centre →</span>
                                </button>
                            </div>

                            {/* Operational Summary */}
                            <div className="pi-card">
                                <h2>Operational Summary</h2>
                                <div className="pi-summary-grid">
                                    <div>
                                        <small>Highest-Risk Route</small>
                                        <strong>{highestRiskRoute ? `${highestRiskRoute.lane} (${highestRiskRoute.routeRiskLevel})` : "No active route data"}</strong>
                                    </div>
                                    <div>
                                        <small>Requires Attention</small>
                                        <strong>{attentionQueue.length} shipment(s)</strong>
                                    </div>
                                    <div>
                                        <small>Most Common Alert Type</small>
                                        <strong>{mostCommonAlertType || "No open alerts"}</strong>
                                    </div>
                                    <div>
                                        <small>7-Day Forecast Trend</small>
                                        <strong>{forecastStats ? `${forecastStats.trend} (Peak: ${forecastStats.peak.day})` : "Insufficient history"}</strong>
                                    </div>
                                </div>
                            </div>

                            {/* Priority Action Queue ("Requires Attention") */}
                            <div className="pi-card">
                                <div className="pi-card-header">
                                    <div>
                                        <h2>Requires Attention</h2>
                                        <p className="pi-sub-note">
                                            Deterministic priority: 1) High-risk predicted late, 2) High delay (60m+), 3) Stagnant alerts, 4) Medium-risk.
                                        </p>
                                    </div>
                                    <span className="pi-badge pi-badge-neutral">{attentionQueue.length} queued</span>
                                </div>
                                {attentionQueue.length === 0 ? (
                                    <p className="pi-empty">No active shipments currently require immediate attention.</p>
                                ) : (
                                    <div className="pi-table-wrap">
                                        <table className="pi-table">
                                            <thead>
                                                <tr>
                                                    <th>Tracking ID</th>
                                                    <th>Route</th>
                                                    <th>Risk</th>
                                                    <th>Predicted Delay</th>
                                                    <th>Reason</th>
                                                    <th>Recommended Action</th>
                                                    <th></th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {attentionQueue.slice(0, 10).map((item) => (
                                                    <tr key={item.shipmentId}>
                                                        <td><strong>{item.trackingNumber}</strong></td>
                                                        <td>{item.route}</td>
                                                        <td><span className={riskBadgeClass(item.risk)}>{item.risk}</span></td>
                                                        <td>{formatDelay(item.delayMinutes)}</td>
                                                        <td>{item.reason}</td>
                                                        <td>{item.action}</td>
                                                        <td>
                                                            <button type="button" className="pi-btn pi-btn-sm" onClick={() => openShipmentDetails(item.shipmentId)}>
                                                                View Details
                                                            </button>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* 2. SHIPMENT RISK MONITOR */}
                    {section === "monitor" && (
                        <div className="pi-card">
                            <div className="pi-card-header">
                                <h2>Shipment Risk Monitor</h2>
                                <div className="pi-filter-tabs">
                                    {["All", "High", "Medium", "Low", "Unscored", "Late"].map((lvl) => (
                                        <button
                                            key={lvl}
                                            type="button"
                                            className={`pi-filter-btn ${riskFilter === lvl ? "active" : ""}`}
                                            onClick={() => { setRiskFilter(lvl); setPage(1); }}
                                        >
                                            {lvl === "Late" ? "Predicted Late" : lvl}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="pi-toolbar">
                                <input
                                    type="search"
                                    placeholder="Search Tracking ID…"
                                    value={searchTracking}
                                    onChange={(e) => { setSearchTracking(e.target.value); setPage(1); }}
                                />
                                <select value={originFilter} onChange={(e) => { setOriginFilter(e.target.value); setPage(1); }}>
                                    <option value="All">All Origins</option>
                                    {origins.map((o) => <option key={o} value={o}>{o}</option>)}
                                </select>
                                <select value={destFilter} onChange={(e) => { setDestFilter(e.target.value); setPage(1); }}>
                                    <option value="All">All Destinations</option>
                                    {destinations.map((d) => <option key={d} value={d}>{d}</option>)}
                                </select>
                                <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
                                    <option value="All">All Statuses</option>
                                    {statuses.map((st) => <option key={st} value={st}>{st}</option>)}
                                </select>
                                <input type="date" value={dateRange.from} onChange={(e) => { setDateRange({ ...dateRange, from: e.target.value }); setPage(1); }} />
                                <input type="date" value={dateRange.to} onChange={(e) => { setDateRange({ ...dateRange, to: e.target.value }); setPage(1); }} />
                                <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
                                    <option value="risk-desc">Sort: Risk Level</option>
                                    <option value="delay-desc">Sort: Predicted Delay</option>
                                    <option value="eta-asc">Sort: Expected Delivery</option>
                                </select>
                            </div>

                            {pagedShipments.length === 0 ? (
                                <p className="pi-empty">No active shipments match the selected filters.</p>
                            ) : (
                                <>
                                    <div className="pi-table-wrap">
                                        <table className="pi-table">
                                            <thead>
                                                <tr>
                                                    <th>Tracking ID</th>
                                                    <th>Origin</th>
                                                    <th>Destination</th>
                                                    <th>Status</th>
                                                    <th>Predicted ETA</th>
                                                    <th>Expected Delivery</th>
                                                    <th>Delay</th>
                                                    <th>Risk</th>
                                                    <th>Last Prediction</th>
                                                    <th>Actions</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {pagedShipments.map((s) => (
                                                    <tr key={s.id}>
                                                        <td><strong>{s.trackingNumber}</strong></td>
                                                        <td>{s.origin}</td>
                                                        <td>{s.destination}</td>
                                                        <td>{s.status}</td>
                                                        <td>{formatUtc(s.prediction?.predictedEtaUtc)}</td>
                                                        <td>{formatUtc(s.expectedDeliveryUtc)}</td>
                                                        <td>{formatDelay(s.prediction?.predictedDelayMinutes)}</td>
                                                        <td>
                                                            <span className={riskBadgeClass(s.prediction?.riskLevel || "Unscored")}>
                                                                {s.prediction?.riskLevel || "Unscored"}
                                                            </span>
                                                        </td>
                                                        <td>{formatUtc(s.prediction?.createdAtUtc)}</td>
                                                        <td className="pi-row-actions">
                                                            <button type="button" className="pi-btn pi-btn-sm" onClick={() => openShipmentDetails(s.id)}>
                                                                Details
                                                            </button>
                                                            <button type="button" className="pi-btn pi-btn-sm" onClick={() => handleRecalculateSingle(s.id)}>
                                                                Recalculate
                                                            </button>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                    <div className="pi-pagination">
                                        <span>Page {page} of {totalPages} ({filteredShipments.length} shipments)</span>
                                        <div style={{ display: "flex", gap: "6px" }}>
                                            <button type="button" className="pi-btn pi-btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</button>
                                            <button type="button" className="pi-btn pi-btn-sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</button>
                                        </div>
                                    </div>
                                </>
                            )}
                        </div>
                    )}

                    {/* 3. DEMAND FORECAST */}
                    {section === "forecast" && (
                        <div className="pi-card">
                            <div className="pi-card-header">
                                <div>
                                    <h2>7-Day Shipment Demand Forecast</h2>
                                    <p className="pi-sub-note">
                                        Calculated from trailing 28-day day-of-week shipment averages ({kpis.trailing28DayCount ?? 0} historical shipments in window). Not an ML-trained forecast.
                                    </p>
                                </div>
                                <span className="pi-badge pi-badge-neutral">28-Day Rolling Baseline</span>
                            </div>

                            {!kpis.hasForecastHistory ? (
                                <p className="pi-empty">
                                    Insufficient shipment history in the last 28 days for a reliable forecast.
                                </p>
                            ) : (
                                <>
                                    <div className="pi-summary-grid" style={{ marginBottom: "14px" }}>
                                        <div><small>Peak Demand Day</small><strong>{forecastStats?.peak?.day} ({forecastStats?.peak?.expectedShipments})</strong></div>
                                        <div><small>Lowest Demand Day</small><strong>{forecastStats?.low?.day} ({forecastStats?.low?.expectedShipments})</strong></div>
                                        <div><small>Overall Trend</small><strong>{forecastStats?.trend}</strong></div>
                                        <div><small>7-Day Total</small><strong>{kpis.next7DaysExpectedShipments ?? 0} expected</strong></div>
                                    </div>

                                    <div className="pi-forecast-bars">
                                        {forecast.map((item) => {
                                            const heightPct = Math.max(8, Math.round(((item.expectedShipments || 0) / maxForecast) * 100));
                                            return (
                                                <div key={item.date} className="pi-bar-col">
                                                    <span className="pi-bar-count">{item.expectedShipments}</span>
                                                    <div className="pi-bar-fill" style={{ height: `${heightPct}%` }} />
                                                    <span className="pi-bar-day">{item.day}</span>
                                                    <small className="pi-bar-hist">Avg {item.historicalAverage}</small>
                                                </div>
                                            );
                                        })}
                                    </div>

                                    <div className="pi-table-wrap" style={{ marginTop: "14px" }}>
                                        <table className="pi-table">
                                            <thead>
                                                <tr>
                                                    <th>Date</th>
                                                    <th>Day</th>
                                                    <th>Expected Volume</th>
                                                    <th>28-Day Historical Avg</th>
                                                    <th>Actual Scheduled Pickups</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {forecast.map((f) => (
                                                    <tr key={f.date}>
                                                        <td>{f.date}</td>
                                                        <td>{f.day}</td>
                                                        <td><strong>{f.expectedShipments}</strong></td>
                                                        <td>{f.historicalAverage}</td>
                                                        <td>{f.actualScheduledShipments ?? 0}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </>
                            )}
                        </div>
                    )}

                    {/* 4. ROUTE INTELLIGENCE */}
                    {section === "routes" && (
                        <div className="pi-stack">
                            <div className="pi-card">
                                <div className="pi-card-header">
                                    <h2>Active Route Risk Intelligence</h2>
                                    <div className="pi-toolbar" style={{ margin: 0 }}>
                                        <input
                                            type="search"
                                            placeholder="Search route…"
                                            value={routeSearch}
                                            onChange={(e) => setRouteSearch(e.target.value)}
                                        />
                                        <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "13px" }}>
                                            <input type="checkbox" checked={routeRiskOnly} onChange={(e) => setRouteRiskOnly(e.target.checked)} />
                                            High-Risk Corridors Only
                                        </label>
                                        <select value={routeSort} onChange={(e) => setRouteSort(e.target.value)}>
                                            <option value="risk-desc">Sort: Route Risk</option>
                                            <option value="delay-desc">Sort: Avg Delay</option>
                                        </select>
                                    </div>
                                </div>

                                {filteredRoutes.length === 0 ? (
                                    <p className="pi-empty">No active route risk information available.</p>
                                ) : (
                                    <div className="pi-table-wrap">
                                        <table className="pi-table">
                                            <thead>
                                                <tr>
                                                    <th>Origin</th>
                                                    <th>Destination</th>
                                                    <th>Active Shipments</th>
                                                    <th>High</th>
                                                    <th>Medium</th>
                                                    <th>Low</th>
                                                    <th>Avg Delay (min)</th>
                                                    <th>Route Risk</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {filteredRoutes.map((r) => (
                                                    <tr
                                                        key={r.lane}
                                                        className="pi-clickable-row"
                                                        onClick={() => setSelectedRouteLane(r)}
                                                    >
                                                        <td>{r.origin}</td>
                                                        <td>{r.destination}</td>
                                                        <td><strong>{r.activeShipmentsCount}</strong></td>
                                                        <td>{r.highRiskCount}</td>
                                                        <td>{r.mediumRiskCount}</td>
                                                        <td>{r.lowRiskCount}</td>
                                                        <td>{r.avgPredictedDelayMinutes}</td>
                                                        <td><span className={riskBadgeClass(r.routeRiskLevel)}>{r.routeRiskLevel}</span></td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>

                            {selectedRouteLane && (
                                <div className="pi-card">
                                    <div className="pi-card-header">
                                        <h2>Shipments on {selectedRouteLane.lane}</h2>
                                        <button type="button" className="pi-btn pi-btn-sm" onClick={() => setSelectedRouteLane(null)}>Close</button>
                                    </div>
                                    <div className="pi-table-wrap">
                                        <table className="pi-table">
                                            <thead><tr><th>Tracking ID</th><th>Status</th><th>Risk</th><th>Delay</th><th></th></tr></thead>
                                            <tbody>
                                                {shipments
                                                    .filter((s) => s.origin === selectedRouteLane.origin && s.destination === selectedRouteLane.destination)
                                                    .map((s) => (
                                                        <tr key={s.id}>
                                                            <td><strong>{s.trackingNumber}</strong></td>
                                                            <td>{s.status}</td>
                                                            <td><span className={riskBadgeClass(s.prediction?.riskLevel || "Unscored")}>{s.prediction?.riskLevel || "Unscored"}</span></td>
                                                            <td>{formatDelay(s.prediction?.predictedDelayMinutes)}</td>
                                                            <td><button type="button" className="pi-btn pi-btn-sm" onClick={() => openShipmentDetails(s.id)}>View</button></td>
                                                        </tr>
                                                    ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            )}

                            {historicalRoutes.length > 0 && (
                                <div className="pi-card">
                                    <h2>Historical Lane Delay Performance</h2>
                                    <div className="pi-table-wrap">
                                        <table className="pi-table">
                                            <thead><tr><th>Lane</th><th>Trips</th><th>Avg Transit</th><th>Late Rate</th><th>Risk</th></tr></thead>
                                            <tbody>
                                                {historicalRoutes.map((r) => (
                                                    <tr key={r.lane}>
                                                        <td><strong>{r.lane}</strong></td>
                                                        <td>{r.tripCount}</td>
                                                        <td>{r.avgTransitHours}h</td>
                                                        <td>{r.lateRatePercent}%</td>
                                                        <td><span className={riskBadgeClass(r.riskLevel)}>{r.riskLevel}</span></td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* 5. PREDICTION ALERTS */}
                    {section === "alerts" && (
                        <div className="pi-card">
                            <div className="pi-card-header">
                                <h2>Prediction Alert Centre</h2>
                                <div className="pi-toolbar" style={{ margin: 0 }}>
                                    <input
                                        type="search"
                                        placeholder="Search Tracking ID…"
                                        value={alertSearch}
                                        onChange={(e) => setAlertSearch(e.target.value)}
                                    />
                                    <select value={alertAckFilter} onChange={(e) => setAlertAckFilter(e.target.value)}>
                                        <option value="Unacknowledged">Unacknowledged</option>
                                        <option value="Acknowledged">Acknowledged</option>
                                        <option value="All">All Alerts</option>
                                    </select>
                                    <select value={alertSeverity} onChange={(e) => setAlertSeverity(e.target.value)}>
                                        <option value="All">All Severities</option>
                                        <option value="High">High</option>
                                        <option value="Medium">Medium</option>
                                        <option value="Low">Low</option>
                                    </select>
                                    <select value={alertTypeFilter} onChange={(e) => setAlertTypeFilter(e.target.value)}>
                                        <option value="All">All Types</option>
                                        {alertTypes.map((t) => <option key={t} value={t}>{t}</option>)}
                                    </select>
                                </div>
                            </div>

                            {filteredAlerts.length === 0 ? (
                                <p className="pi-empty">No prediction alerts currently require attention.</p>
                            ) : (
                                <div className="pi-table-wrap">
                                    <table className="pi-table">
                                        <thead>
                                            <tr>
                                                <th>Type</th>
                                                <th>Tracking ID</th>
                                                <th>Route</th>
                                                <th>Severity</th>
                                                <th>Reason &amp; Recommended Action</th>
                                                <th>Created</th>
                                                <th>Status</th>
                                                <th>Actions</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {filteredAlerts.map((a) => (
                                                <tr key={a.id}>
                                                    <td><strong>{a.alertType}</strong></td>
                                                    <td>{a.trackingNumber}</td>
                                                    <td>{a.origin} → {a.destination}</td>
                                                    <td><span className={riskBadgeClass(a.severity)}>{a.severity}</span></td>
                                                    <td>
                                                        <div>{a.title}</div>
                                                        <small className="pi-sub-note">Suggested: {a.recommendedAction || defaultRecommendation(a.alertType)}</small>
                                                    </td>
                                                    <td>{formatUtc(a.createdAtUtc)}</td>
                                                    <td>{a.isAcknowledged ? "Acknowledged" : "Open"}</td>
                                                    <td className="pi-row-actions">
                                                        {!a.isAcknowledged && (
                                                            <button type="button" className="pi-btn pi-btn-sm" onClick={() => handleAcknowledgeAlert(a.id)}>
                                                                Acknowledge
                                                            </button>
                                                        )}
                                                        <button type="button" className="pi-btn pi-btn-sm" onClick={() => openShipmentDetails(a.shipmentId)}>
                                                            View Shipment
                                                        </button>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    )}
                </>
            )}

            {/* SHIPMENT DETAILS, FACTORS & HISTORY COMPARISON MODAL */}
            {selectedShipmentId && (
                <div className="pi-modal-backdrop" role="dialog" aria-modal="true" onClick={() => setSelectedShipmentId(null)}>
                    <div className="pi-modal" onClick={(e) => e.stopPropagation()}>
                        <div className="pi-modal-head">
                            <div>
                                <h2>{details?.shipment?.trackingNumber || "Shipment Prediction Details"}</h2>
                                <small>{details?.shipment ? `${details.shipment.origin} → ${details.shipment.destination} · ${details.shipment.status}` : ""}</small>
                            </div>
                            <button type="button" className="pi-btn pi-btn-sm" onClick={() => setSelectedShipmentId(null)}>Close</button>
                        </div>

                        {detailsLoading && !details ? (
                            <p>Loading prediction history…</p>
                        ) : details ? (
                            <div className="pi-stack">
                                <div className="pi-summary-grid">
                                    <div><small>Expected Delivery</small><strong>{formatUtc(details.shipment.expectedDeliveryUtc)}</strong></div>
                                    <div><small>Latest Predicted ETA</small><strong>{formatUtc(details.history?.[0]?.predictedEtaUtc)}</strong></div>
                                    <div><small>Risk Classification</small><strong>{details.history?.[0]?.riskLevel || "Unscored"}</strong></div>
                                    <div><small>Last Prediction</small><strong>{formatUtc(details.history?.[0]?.createdAtUtc)}</strong></div>
                                </div>

                                {/* Contributing Risk Factors */}
                                <div>
                                    <h3>Contributing Risk Factors</h3>
                                    {details.history?.[0]?.factors?.length ? (
                                        <ul className="pi-factor-list">
                                            {details.history[0].factors.map((f, idx) => (
                                                <li key={idx}>
                                                    <strong>{f.factor || f.name || f.code}:</strong> {f.impact || f.description || f.detail}
                                                </li>
                                            ))}
                                        </ul>
                                    ) : (
                                        <p className="pi-empty">No contributing risk factors recorded for the latest prediction.</p>
                                    )}
                                </div>

                                {/* Prediction History & Comparison */}
                                <div>
                                    <h3>Prediction History &amp; Comparison</h3>
                                    {details.history?.length >= 2 && (
                                        <div className="pi-compare-box">
                                            <span>
                                                <strong>Previous:</strong> {details.history[1].riskLevel} ({formatDelay(details.history[1].predictedDelayMinutes)}) @ {formatUtc(details.history[1].createdAtUtc)}
                                            </span>
                                            <span>
                                                <strong>Latest:</strong> {details.history[0].riskLevel} ({formatDelay(details.history[0].predictedDelayMinutes)}) @ {formatUtc(details.history[0].createdAtUtc)}
                                            </span>
                                            <span>
                                                <strong>Delay Change:</strong> {details.history[0].predictedDelayMinutes - details.history[1].predictedDelayMinutes} min
                                            </span>
                                        </div>
                                    )}
                                    {details.history?.length ? (
                                        <div className="pi-table-wrap">
                                            <table className="pi-table">
                                                <thead><tr><th>Timestamp</th><th>Risk</th><th>Predicted ETA</th><th>Delay</th><th>Model</th></tr></thead>
                                                <tbody>
                                                    {details.history.map((h) => (
                                                        <tr key={h.id}>
                                                            <td>{formatUtc(h.createdAtUtc)}</td>
                                                            <td><span className={riskBadgeClass(h.riskLevel)}>{h.riskLevel}</span></td>
                                                            <td>{formatUtc(h.predictedEtaUtc)}</td>
                                                            <td>{formatDelay(h.predictedDelayMinutes)}</td>
                                                            <td>{h.modelVersion}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    ) : (
                                        <p className="pi-empty">Insufficient prediction history for this shipment.</p>
                                    )}
                                </div>

                                {/* Tracking Timeline */}
                                <div>
                                    <h3>Tracking Timeline</h3>
                                    {details.trackingEvents?.length ? (
                                        <div className="pi-table-wrap">
                                            <table className="pi-table">
                                                <thead><tr><th>Time</th><th>Status</th><th>Location</th><th>Details</th></tr></thead>
                                                <tbody>
                                                    {details.trackingEvents.map((ev) => (
                                                        <tr key={ev.id}>
                                                            <td>{formatUtc(ev.eventTimestampUtc)}</td>
                                                            <td><strong>{ev.status}</strong></td>
                                                            <td>{ev.location || "—"}</td>
                                                            <td>{ev.description || "—"}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    ) : (
                                        <p className="pi-empty">No tracking events recorded yet.</p>
                                    )}
                                </div>

                                <div className="pi-modal-actions">
                                    <button type="button" className="pi-btn" onClick={() => navigate(`/app/tracking?tracking=${encodeURIComponent(details.shipment.trackingNumber)}`)}>
                                        Open Tracking Page
                                    </button>
                                    <button type="button" className="pi-btn pi-btn-primary" disabled={detailsLoading} onClick={() => handleRecalculateSingle(selectedShipmentId)}>
                                        {detailsLoading ? "Recalculating…" : "Recalculate Prediction"}
                                    </button>
                                </div>
                            </div>
                        ) : null}
                    </div>
                </div>
            )}
        </div>
    );
}
