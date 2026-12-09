import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { networkService } from "../services/networkService";
import "../styles/dashboard.css";
import "../styles/network.css";

function NetworkTopologyMap({
    nodes,
    edges,
    blockedHubId,
    blockedEdgeId,
    recoveryBypassHubs = []
}) {
    if (!nodes.length) return null;

    const lats = nodes.map((n) => n.lat);
    const lngs = nodes.map((n) => n.lng);
    const minLat = Math.min(...lats) - 0.9;
    const maxLat = Math.max(...lats) + 0.9;
    const minLng = Math.min(...lngs) - 1.1;
    const maxLng = Math.max(...lngs) + 1.1;

    const width = 620;
    const height = 320;
    const pad = 42;

    const project = (c) => ({
        x:
            pad +
            ((c.lng - minLng) / Math.max(0.5, maxLng - minLng)) *
                (width - pad * 2),
        y:
            height -
            pad -
            ((c.lat - minLat) / Math.max(0.5, maxLat - minLat)) *
                (height - pad * 2)
    });

    const nodePositions = {};
    nodes.forEach((n) => {
        nodePositions[n.id] = { ...n, ...project(n) };
    });

    const isBypassSegment = (from, to) => {
        if (recoveryBypassHubs.length < 2) return false;
        for (let i = 0; i < recoveryBypassHubs.length - 1; i++) {
            const a = recoveryBypassHubs[i];
            const b = recoveryBypassHubs[i + 1];
            if ((a === from && b === to) || (a === to && b === from)) return true;
        }
        return false;
    };

    return (
        <div className="nw-graph-box">
            <svg
                viewBox={`0 0 ${width} ${height}`}
                className="nw-graph-svg"
                role="img"
                aria-label="Qubriq Hub and Corridor Topology Graph"
            >
                <defs>
                    <pattern
                        id="nw-grid"
                        width="28"
                        height="28"
                        patternUnits="userSpaceOnUse"
                    >
                        <path
                            d="M 28 0 L 0 0 0 28"
                            fill="none"
                            stroke="#dbeafe"
                            strokeWidth="0.8"
                        />
                    </pattern>
                </defs>
                <rect width={width} height={height} fill="url(#nw-grid)" rx="8" />

                {/* Corridor Edges */}
                {edges.map((edge) => {
                    const p1 = nodePositions[edge.from];
                    const p2 = nodePositions[edge.to];
                    if (!p1 || !p2) return null;

                    const isBlocked =
                        edge.id === blockedEdgeId ||
                        edge.from === blockedHubId ||
                        edge.to === blockedHubId;
                    const isBypass = isBypassSegment(edge.from, edge.to);

                    const stroke = isBlocked
                        ? "#dc2626"
                        : isBypass
                        ? "#0d9488"
                        : edge.activeCount > 0
                        ? "#2563eb"
                        : edge.status === "Congested"
                        ? "#f59e0b"
                        : "#94a3b8";

                    return (
                        <g key={edge.id}>
                            <line
                                x1={p1.x}
                                y1={p1.y}
                                x2={p2.x}
                                y2={p2.y}
                                stroke={stroke}
                                strokeWidth={isBlocked || isBypass || edge.activeCount > 0 ? 3.5 : 2}
                                strokeDasharray={isBlocked ? "5 5" : "none"}
                            />
                        </g>
                    );
                })}

                {/* Hub Nodes */}
                {Object.values(nodePositions).map((n) => {
                    const isBlocked = n.id === blockedHubId;
                    const fill = isBlocked
                        ? "#dc2626"
                        : n.activeTripsCount > 0
                        ? "#2563eb"
                        : n.health === "Watch"
                        ? "#f59e0b"
                        : "#16a34a";

                    return (
                        <g key={n.id}>
                            <circle
                                cx={n.x}
                                cy={n.y}
                                r={n.activeTripsCount > 0 ? 8.5 : 7}
                                fill={fill}
                                stroke="#ffffff"
                                strokeWidth="2.5"
                            />
                            <text
                                x={n.x}
                                y={n.y - 12}
                                textAnchor="middle"
                                fontSize="11"
                                fontWeight="700"
                                fill="#0f172a"
                            >
                                {n.name}
                            </text>
                        </g>
                    );
                })}
            </svg>

            <div className="nw-legend">
                <span>
                    <i className="nw-dot" style={{ background: "#2563eb" }} /> Active Corridor / Hub
                </span>
                <span>
                    <i className="nw-dot" style={{ background: "#16a34a" }} /> Operational Hub
                </span>
                <span>
                    <i className="nw-dot" style={{ background: "#f59e0b" }} /> High Delay Risk
                </span>
                <span>
                    <i className="nw-dot" style={{ background: "#dc2626" }} /> Simulated Outage
                </span>
                <span>
                    <i className="nw-dot" style={{ background: "#0d9488" }} /> QuikGraph Bypass Path
                </span>
            </div>
        </div>
    );
}

export default function NetworkIntelligencePage() {
    const navigate = useNavigate();

    const [snapshot, setSnapshot] = useState({
        nodes: [],
        edges: [],
        activeTrips: [],
        assignments: []
    });
    const [loading, setLoading] = useState(true);
    const [blockedHubId, setBlockedHubId] = useState("");
    const [blockedEdgeId, setBlockedEdgeId] = useState("");
    const [dbHubs, setDbHubs] = useState([]);
    const [dbShipments, setDbShipments] = useState([]);
    const [selectedShipmentId, setSelectedShipmentId] = useState("");
    const [simForm, setSimForm] = useState({ hubId: "", durationHours: 6, reason: "", triggerNotifications: false });
    const [simResult, setSimResult] = useState(null);
    const [simBusy, setSimBusy] = useState(false);
    const [simError, setSimError] = useState("");

    async function loadNetwork() {
        setLoading(true);
        const [data, dbRes] = await Promise.all([
            networkService.getNetworkSnapshot(),
            networkService.getDbHubs().catch(() => ({ hubs: [] }))
        ]);
        setSnapshot(data);
        const hubs = Array.isArray(dbRes?.hubs) ? dbRes.hubs : [];
        const shipments = Array.isArray(dbRes?.activeShipments) ? dbRes.activeShipments : [];
        setDbHubs(hubs);
        setDbShipments(shipments);
        if (hubs.length > 0 && !simForm.hubId) {
            setSimForm((prev) => ({ ...prev, hubId: String(hubs[0].id) }));
        }
        setLoading(false);
    }

    useEffect(() => {
        loadNetwork();
    }, []);

    const simulation = useMemo(() => {
        if (!blockedHubId && !blockedEdgeId) return null;
        return networkService.simulateDisruption(snapshot, {
            blockedHubId,
            blockedEdgeId
        });
    }, [snapshot, blockedHubId, blockedEdgeId]);

    const firstBypassHubs =
        simulation?.recoveryPlans?.[0]?.bypass?.hubs || [];

    const healthyHubsCount = snapshot.nodes.filter(
        (n) => n.health === "Operational" && n.id !== blockedHubId
    ).length;
    const congestedCorridorsCount = snapshot.edges.filter(
        (e) => e.status === "Congested" || e.id === blockedEdgeId
    ).length;

    return (
        <section className="module-page nw-page">
            <div className="page-heading-row">
                <div>
                    <h1>Network Disruption Intelligence</h1>
                    <p>
                        Visualize hub-and-spoke dependencies, detect corridor
                        bottlenecks, and compute shortest-path bypass recovery.
                    </p>
                </div>

                <div className="page-actions">
                    <button
                        type="button"
                        className="button-secondary"
                        onClick={loadNetwork}
                        disabled={loading}
                    >
                        {loading ? "Refreshing..." : "Refresh"}
                    </button>
                    {(blockedHubId || blockedEdgeId) && (
                        <button
                            type="button"
                            className="button-primary"
                            onClick={() => {
                                setBlockedHubId("");
                                setBlockedEdgeId("");
                            }}
                        >
                            Clear Disruption Simulation
                        </button>
                    )}
                </div>
            </div>

            {/* KPI Strip */}
            <div className="nw-kpi-strip">
                <div className="dashboard-card nw-kpi-card">
                    <span className="nw-kpi-label">Active Freight Hubs</span>
                    <strong className="nw-kpi-value">
                        {healthyHubsCount} / {snapshot.nodes.length}
                    </strong>
                    <span className="nw-kpi-sub">Operational network nodes</span>
                </div>
                <div className="dashboard-card nw-kpi-card">
                    <span className="nw-kpi-label">Highway Corridors</span>
                    <strong className="nw-kpi-value">{snapshot.edges.length}</strong>
                    <span className="nw-kpi-sub">Monitored inter-hub links</span>
                </div>
                <div className="dashboard-card nw-kpi-card">
                    <span className="nw-kpi-label">Congested / Blocked</span>
                    <strong className="nw-kpi-value" style={{ color: "#d97706" }}>
                        {congestedCorridorsCount}
                    </strong>
                    <span className="nw-kpi-sub">Elevated delay risk</span>
                </div>
                <div className="dashboard-card nw-kpi-card">
                    <span className="nw-kpi-label">Dispatched Fleet</span>
                    <strong className="nw-kpi-value" style={{ color: "#2563eb" }}>
                        {snapshot.activeTrips.length}
                    </strong>
                    <span className="nw-kpi-sub">Trips monitored on graph</span>
                </div>
            </div>

            {/* Main Topology + Disruption Simulator */}
            <div className="nw-grid-main">
                <div className="dashboard-card nw-card">
                    <div className="nw-card-header">
                        <div>
                            <h2>Hub & Corridor Dependency Graph</h2>
                            <p>
                                Live overlay of active routes, historical delay
                                risk, and simulated outages
                            </p>
                        </div>
                    </div>

                    <NetworkTopologyMap
                        nodes={snapshot.nodes}
                        edges={snapshot.edges}
                        blockedHubId={blockedHubId}
                        blockedEdgeId={blockedEdgeId}
                        recoveryBypassHubs={firstBypassHubs}
                    />
                </div>

                <div className="dashboard-card nw-card">
                    <div className="nw-card-header">
                        <div>
                            <h2>Disruption & Bypass Simulator</h2>
                            <p>
                                Simulate a hub shutdown or highway closure to
                                evaluate active fleet impact
                            </p>
                        </div>
                    </div>

                    <div className="nw-sim-controls">
                        <label className="nw-field">
                            <span>Simulate Hub Outage (Node Closure)</span>
                            <select
                                value={blockedHubId}
                                onChange={(e) => {
                                    const val = e.target.value;
                                    setBlockedHubId(val);
                                    if (val) setBlockedEdgeId("");
                                    const matchedHub = dbHubs.find((h) => h.city.toLowerCase() === val.toLowerCase());
                                    if (matchedHub) {
                                        setSimForm((prev) => ({ ...prev, hubId: String(matchedHub.id) }));
                                    }
                                }}
                            >
                                <option value="">None (All Hubs Operational)</option>
                                {snapshot.nodes.map((n) => (
                                    <option key={n.id} value={n.id}>
                                        {n.name} ({n.region}) — {n.activeTripsCount} active trip{n.activeTripsCount === 1 ? "" : "s"}
                                    </option>
                                ))}
                            </select>
                        </label>

                        <label className="nw-field">
                            <span>Simulate Highway Closure (Edge Block)</span>
                            <select
                                value={blockedEdgeId}
                                onChange={(e) => {
                                    setBlockedEdgeId(e.target.value);
                                    if (e.target.value) setBlockedHubId("");
                                }}
                            >
                                <option value="">None (All Corridors Open)</option>
                                {snapshot.edges.map((e) => (
                                    <option key={e.id} value={e.id}>
                                        {e.from} ↔ {e.to} ({e.highway} · {e.distanceKm} km)
                                    </option>
                                ))}
                            </select>
                        </label>

                        <div style={{ display: "grid", gridTemplateColumns: "1fr 110px", gap: "10px" }}>
                            <label className="nw-field">
                                <span>Disruption Cause</span>
                                <select
                                    value={simForm.reason}
                                    onChange={(e) => setSimForm({ ...simForm, reason: e.target.value })}
                                >
                                    <option value="Heavy monsoon flooding">Heavy monsoon flooding</option>
                                    <option value="Grid power outage">Grid power outage</option>
                                    <option value="Highway blockade / accident">Highway blockade / accident</option>
                                    <option value="Hub congestion / labor strike">Hub congestion / labor strike</option>
                                    <option value="Sorting equipment failure">Sorting equipment failure</option>
                                </select>
                            </label>
                            <label className="nw-field">
                                <span>Hours</span>
                                <input
                                    type="number"
                                    min="1"
                                    max="168"
                                    value={simForm.durationHours}
                                    onChange={(e) => setSimForm({ ...simForm, durationHours: Number(e.target.value) || 6 })}
                                    style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid #cbd5e1" }}
                                />
                            </label>
                        </div>

                        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                            <button
                                type="button"
                                className="button-primary"
                                disabled={simBusy || !simForm.hubId}
                                onClick={async () => {
                                    setSimBusy(true);
                                    setSimError("");
                                    try {
                                        const res = await networkService.simulateDbHubFailure({
                                            hubId: Number(simForm.hubId),
                                            durationHours: simForm.durationHours,
                                            reason: simForm.reason || "Heavy monsoon flooding",
                                            isSimulation: true,
                                            triggerNotifications: false
                                        });
                                        setSimResult(res);
                                        if (res?.hub?.city) {
                                            setBlockedHubId(res.hub.city);
                                            setBlockedEdgeId("");
                                        }
                                    } catch (err) {
                                        setSimError(err.message || "Simulation failed.");
                                    } finally {
                                        setSimBusy(false);
                                    }
                                }}
                            >
                                {simBusy ? "Simulating..." : "Run Impact Simulation"}
                            </button>
                            {(blockedHubId || blockedEdgeId || simResult) && (
                                <button
                                    type="button"
                                    className="button-secondary"
                                    disabled={simBusy}
                                    onClick={() => {
                                        setBlockedHubId("");
                                        setBlockedEdgeId("");
                                        setSimResult(null);
                                        setSimError("");
                                    }}
                                >
                                    Reset
                                </button>
                            )}
                        </div>
                        {simError && <div className="bk-alert bk-alert-error">{simError}</div>}
                    </div>

                    {simulation && (
                        <div
                            className={`nw-impact-box ${
                                simulation.impactedCount === 0 ? "clear" : ""
                            }`}
                        >
                            <strong>
                                {simulation.impactedCount === 0
                                    ? "Zero Active Trips Impacted"
                                    : `${simulation.impactedCount} Active Dispatched Trip${
                                          simulation.impactedCount === 1 ? "" : "s"
                                      } Impacted`}
                            </strong>

                            {simulation.impactedCount === 0 ? (
                                <span style={{ fontSize: "12.5px", color: "#166534" }}>
                                    No currently dispatched vehicles pass through
                                    this blocked hub or highway segment.
                                </span>
                            ) : (
                                simulation.recoveryPlans.map((rec) => (
                                    <div
                                        key={rec.routeId}
                                        className="nw-recovery-card"
                                    >
                                        <div className="nw-recovery-top">
                                            <strong>
                                                {rec.registrationNumber} ({rec.routeId})
                                            </strong>
                                            <span
                                                className={`nw-pill ${
                                                    rec.canRecover
                                                        ? "nw-pill-amber"
                                                        : "nw-pill-red"
                                                }`}
                                            >
                                                {rec.canRecover
                                                    ? "Bypass Computed"
                                                    : "Manual Hold Required"}
                                            </span>
                                        </div>
                                        <span style={{ fontSize: "12px", color: "#475569" }}>
                                            Planned: {rec.originalCorridor}
                                        </span>
                                        {rec.bypass ? (
                                            <span style={{ fontSize: "12px", color: "#0f766e", fontWeight: 600 }}>
                                                Recommended Bypass:{" "}
                                                {rec.bypass.hubs.join(" → ")} (
                                                {rec.bypass.totalDistanceKm} km ·{" "}
                                                {rec.bypass.estTransitHours}h via{" "}
                                                {rec.bypass.highways.join(", ")})
                                            </span>
                                        ) : (
                                            <span style={{ fontSize: "12px", color: "#b91c1c" }}>
                                                Origin or final destination hub is
                                                closed; reschedule dispatch.
                                            </span>
                                        )}
                                        <div>
                                            <button
                                                type="button"
                                                className="button-secondary"
                                                style={{ marginTop: "4px" }}
                                                onClick={() =>
                                                    navigate("/app/routes", {
                                                        state: {
                                                            preselectAssignmentKey:
                                                                rec.assignmentKey
                                                        }
                                                    })
                                                }
                                            >
                                                Apply Reroute in Route Planning →
                                            </button>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* Bottom Table: Hub Dependency & Risk Matrix */}
            <div className="dashboard-card nw-card">
                    <div className="nw-card-header">
                        <div>
                            <h2>Hub Disruption & Automatic Re-Routing Simulator</h2>
                            <p>
                                Select a non-functioning hub and disruption cause to calculate automatic bypass routes and transit delays.
                            </p>
                        </div>
                    </div>

                <div style={{ display: "grid", gap: "12px", padding: "16px", background: "#f8fafc", borderRadius: "10px", border: "1px solid #e2e8f0", marginBottom: "16px" }}>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" }}>
                        <label style={{ display: "grid", gap: "4px", fontSize: "13px" }}>
                            <span style={{ fontWeight: 600, color: "#334155" }}>Non-Functioning Hub</span>
                            <select
                                value={simForm.hubId}
                                onChange={(e) => setSimForm({ ...simForm, hubId: e.target.value })}
                                style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid #cbd5e1", background: "#fff" }}
                            >
                                {dbHubs.map((h) => (
                                    <option key={h.id} value={h.id}>
                                        {h.name} ({h.city}) — {h.status} ({h.utilizationPercent}% util)
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label style={{ display: "grid", gap: "4px", fontSize: "13px" }}>
                            <span style={{ fontWeight: 600, color: "#334155" }}>Disruption Cause</span>
                            <select
                                value={simForm.reason}
                                onChange={(e) => setSimForm({ ...simForm, reason: e.target.value })}
                                style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid #cbd5e1", background: "#fff" }}
                            >
                                <option value="Heavy monsoon flooding">Heavy monsoon flooding</option>
                                <option value="Grid power outage">Grid power outage</option>
                                <option value="Highway blockade / accident">Highway blockade / accident</option>
                                <option value="Hub congestion / labor strike">Hub congestion / labor strike</option>
                                <option value="Sorting equipment failure">Sorting equipment failure</option>
                            </select>
                        </label>
                        <label style={{ display: "grid", gap: "4px", fontSize: "13px" }}>
                            <span style={{ fontWeight: 600, color: "#334155" }}>Outage Duration (Hours)</span>
                            <input
                                type="number"
                                min="1"
                                max="168"
                                value={simForm.durationHours}
                                onChange={(e) => setSimForm({ ...simForm, durationHours: Number(e.target.value) || 6 })}
                                style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid #cbd5e1", background: "#fff" }}
                            />
                        </label>
                    </div>
                    <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
                        <button
                        type="button"
                        className="button-primary"
                        disabled={simBusy || !simForm.hubId}
                        onClick={async () => {
                            setSimBusy(true);
                            setSimError("");
                            try {
                                const res = await networkService.simulateDbHubFailure({
                                    hubId: Number(simForm.hubId),
                                    durationHours: simForm.durationHours,
                                    reason: simForm.reason || undefined,
                                    isSimulation: true,
                                    triggerNotifications: simForm.triggerNotifications
                                });
                                setSimResult(res);
                            } catch (err) {
                                setSimError(err.message || "Simulation failed.");
                            } finally {
                                setSimBusy(false);
                            }
                        }}
                    >
                        {simBusy ? "Simulating..." : "Run Simulation"}
                    </button>
                    {simForm.hubId && (
                        <button
                            type="button"
                            className="button-secondary"
                            disabled={simBusy}
                            onClick={async () => {
                                setSimBusy(true);
                                setSimError("");
                                try {
                                    await networkService.updateDbHubStatus(Number(simForm.hubId), "Operational");
                                    const dbRes = await networkService.getDbHubs();
                                    setDbHubs(dbRes?.hubs || []);
                                    setSimResult(null);
                                } catch (err) {
                                    setSimError(err.message || "Unable to restore hub.");
                                } finally {
                                    setSimBusy(false);
                                }
                            }}
                        >
                            Restore Operational
                        </button>
                    )}
                    </div>
                </div>

                {simError && <div className="bk-alert bk-alert-error" style={{ marginBottom: "12px" }}>{simError}</div>}

                {simResult && (
                    <div style={{ display: "grid", gap: "12px", marginBottom: "16px", padding: "12px", borderRadius: "10px", background: "#f8fafc", border: "1px solid #e2e8f0" }}>
                        <div style={{ display: "flex", gap: "16px", flexWrap: "wrap", fontSize: "14px" }}>
                            <span><strong>Mode:</strong> {simResult.isSimulation ? "Simulation (Live DB Unchanged)" : "Live"}</span>
                            <span><strong>Affected Shipments:</strong> {simResult.affectedShipmentsCount}</span>
                            <span><strong>Affected Customers:</strong> {simResult.affectedCustomersCount}</span>
                            <span><strong>Added Transit:</strong> +{simResult.additionalTransitHours}h</span>
                            <span><strong>Alerts Logged:</strong> {simResult.notificationsQueued} (Duplicates Skipped: {simResult.duplicatesSkipped})</span>
                        </div>
                        {simResult.impactedShipments?.length > 0 ? (
                            <div className="activity-table-wrap">
                                <table className="activity-table">
                                    <thead>
                                        <tr>
                                            <th>Tracking ID</th>
                                            <th>Customer</th>
                                            <th>Original Route</th>
                                            <th>Alternative Route</th>
                                            <th>Original ETA</th>
                                            <th>Revised ETA</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {simResult.impactedShipments.map((row) => (
                                            <tr key={row.shipmentId}>
                                                <td><strong>{row.trackingNumber}</strong></td>
                                                <td>{row.customerName}</td>
                                                <td>{row.originalRoute}</td>
                                                <td>{row.alternativeRoute}</td>
                                                <td>{new Date(row.originalEtaUtc).toLocaleString()}</td>
                                                <td>{new Date(row.revisedEtaUtc).toLocaleString()}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <p>No active shipments currently transit {simResult.hub?.city}.</p>
                        )}
                    </div>
                )}
            </div>

            <div className="dashboard-card nw-card">
                <div className="nw-card-header">
                    <div>
                        <h2>Hub Vulnerability & Connectivity Matrix</h2>
                        <p>
                            Connected corridors, active fleet throughput, and
                            bottleneck risk per logistics hub
                        </p>
                    </div>
                </div>

                <div className="activity-table-wrap">
                    <table className="activity-table">
                        <thead>
                            <tr>
                                <th>Hub</th>
                                <th>Region</th>
                                <th>Connected Links</th>
                                <th>Active Trips</th>
                                <th>Congested Links</th>
                                <th>Network Status</th>
                            </tr>
                        </thead>
                        <tbody>
                            {snapshot.nodes.map((node) => {
                                const isSimulatedDown = node.id === blockedHubId;
                                return (
                                    <tr key={node.id}>
                                        <td>
                                            <strong>{node.name}</strong>
                                        </td>
                                        <td>{node.region}</td>
                                        <td>{node.degree} corridors</td>
                                        <td>{node.activeTripsCount}</td>
                                        <td>{node.congestedLinks}</td>
                                        <td>
                                            <span
                                                className={`nw-pill ${
                                                    isSimulatedDown
                                                        ? "nw-pill-red"
                                                        : node.health === "Watch"
                                                        ? "nw-pill-amber"
                                                        : "nw-pill-green"
                                                }`}
                                            >
                                                {isSimulatedDown
                                                    ? "Outage Simulated"
                                                    : node.health}
                                            </span>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </div>
        </section>
    );
}