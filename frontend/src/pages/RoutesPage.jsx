import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { routeService } from "../services/routeService";
import "../styles/dashboard.css";
import "../styles/routes.css";

function formatDuration(totalMinutes) {
    const mins = Number(totalMinutes) || 0;
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return hrs > 0 ? `${hrs}h ${rem}m` : `${rem}m`;
}

function formatUtc(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
        ? "—"
        : d.toLocaleString([], {
              day: "2-digit",
              month: "short",
              hour: "2-digit",
              minute: "2-digit"
          });
}

function CorridorMapPreview({ route }) {
    if (!route || !route.coords?.length) return null;

    const coords = route.coords;
    const lats = coords.map((c) => c.lat);
    const lngs = coords.map((c) => c.lng);
    const minLat = Math.min(...lats) - 0.8;
    const maxLat = Math.max(...lats) + 0.8;
    const minLng = Math.min(...lngs) - 0.8;
    const maxLng = Math.max(...lngs) + 0.8;

    const width = 560;
    const height = 230;
    const pad = 42;

    const project = (c) => {
        const x =
            pad +
            ((c.lng - minLng) / Math.max(0.5, maxLng - minLng)) *
                (width - pad * 2);
        const y =
            height -
            pad -
            ((c.lat - minLat) / Math.max(0.5, maxLat - minLat)) *
                (height - pad * 2);
        return { x, y };
    };

    const points = coords.map((c, idx) => ({
        ...c,
        ...project(c),
        role:
            idx === 0
                ? "Origin"
                : idx === coords.length - 1
                ? "Destination"
                : `Stop #${idx}`
    }));

    const polylineStr = points.map((p) => `${p.x},${p.y}`).join(" ");

    return (
        <div className="rt-map-box">
            <svg
                viewBox={`0 0 ${width} ${height}`}
                className="rt-corridor-svg"
                role="img"
                aria-label={`Corridor route map for ${route.orderedHubs.join(" to ")}`}
            >
                <defs>
                    <pattern
                        id="rt-grid"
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
                <rect width={width} height={height} fill="url(#rt-grid)" rx="8" />

                <polyline
                    fill="none"
                    stroke={route.id === "ALT-CORRIDOR" ? "#0d9488" : "#2563eb"}
                    strokeWidth="4"
                    strokeDasharray={route.id === "ALT-CORRIDOR" ? "7 5" : "none"}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={polylineStr}
                />

                {points.map((p, idx) => {
                    const fill =
                        idx === 0
                            ? "#16a34a"
                            : idx === points.length - 1
                            ? "#dc2626"
                            : "#2563eb";
                    return (
                        <g key={`${p.name}-${idx}`}>
                            <circle
                                cx={p.x}
                                cy={p.y}
                                r="7"
                                fill={fill}
                                stroke="#ffffff"
                                strokeWidth="2.5"
                            />
                            <text
                                x={p.x}
                                y={p.y - 13}
                                textAnchor="middle"
                                fontSize="11.5"
                                fontWeight="700"
                                fill="#0f172a"
                            >
                                {p.name}
                            </text>
                            <text
                                x={p.x}
                                y={p.y + 19}
                                textAnchor="middle"
                                fontSize="9.5"
                                fontWeight="600"
                                fill="#475569"
                            >
                                {p.role}
                            </text>
                        </g>
                    );
                })}
            </svg>
        </div>
    );
}

export default function RoutesPage() {
    const location = useLocation();
    const navigate = useNavigate();

    const [assignments, setAssignments] = useState([]);
    const [routeRisks, setRouteRisks] = useState([]);
    const [selectedKey, setSelectedKey] = useState("");
    const [routeOptions, setRouteOptions] = useState([]);
    const [selectedRouteId, setSelectedRouteId] = useState("PRIMARY-NH");
    const [loading, setLoading] = useState(true);
    const [computing, setComputing] = useState(false);
    const [disruptionMode, setDisruptionMode] = useState(false);
    const [error, setError] = useState("");
    const [message, setMessage] = useState("");

    const selectedAssignment = useMemo(
        () => assignments.find((a) => a.assignmentKey === selectedKey) || null,
        [assignments, selectedKey]
    );

    const activeRoute = useMemo(
        () =>
            routeOptions.find((r) => r.id === selectedRouteId) ||
            routeOptions[0] ||
            null,
        [routeOptions, selectedRouteId]
    );

    async function loadWorkspace(preferredKey = "") {
        setLoading(true);
        setError("");
        try {
            const workspace = await routeService.getPlanningWorkspace();
            setAssignments(workspace.assignments);
            setRouteRisks(workspace.routeRisks);

            const targetKey =
                preferredKey ||
                location.state?.preselectAssignmentKey ||
                selectedKey ||
                workspace.assignments.find((a) => a.hasCompletedLoadOptimization)
                    ?.assignmentKey ||
                workspace.assignments[0]?.assignmentKey ||
                "";

            if (targetKey) {
                setSelectedKey(targetKey);
                const item = workspace.assignments.find(
                    (a) => a.assignmentKey === targetKey
                );
                if (item?.hasCompletedLoadOptimization) {
                    const options = await routeService.generateRouteOptions(
                        item,
                        workspace.routeRisks,
                        { avoidCongestedSegments: false }
                    );
                    setRouteOptions(options);
                    setSelectedRouteId(
                        item.savedRoutePlan?.route?.id || options[0]?.id || "PRIMARY-NH"
                    );
                } else {
                    setRouteOptions([]);
                }
            }
        } catch (err) {
            setError(err.message || "Unable to load Route & Transportation data.");
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        loadWorkspace();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    async function handleSelectAssignment(key) {
        setSelectedKey(key);
        setRouteOptions([]);
        setMessage("");
        setError("");
        setDisruptionMode(false);

        const item = assignments.find((a) => a.assignmentKey === key);
        if (!item || !item.hasCompletedLoadOptimization) return;

        setComputing(true);
        try {
            const options = await routeService.generateRouteOptions(
                item,
                routeRisks,
                { avoidCongestedSegments: false }
            );
            setRouteOptions(options);
            setSelectedRouteId(
                item.savedRoutePlan?.route?.id || options[0]?.id || "PRIMARY-NH"
            );
        } catch (err) {
            setError(err.message || "Unable to compute corridor routes.");
        } finally {
            setComputing(false);
        }
    }

    async function handleSimulateDisruptionReroute() {
        if (!selectedAssignment?.hasCompletedLoadOptimization) return;
        setComputing(true);
        setError("");
        try {
            const nextMode = !disruptionMode;
            setDisruptionMode(nextMode);
            const options = await routeService.generateRouteOptions(
                selectedAssignment,
                routeRisks,
                { avoidCongestedSegments: nextMode }
            );
            setRouteOptions(options);
            const preferred = nextMode ? "ALT-CORRIDOR" : "PRIMARY-NH";
            setSelectedRouteId(preferred);
            setMessage(
                nextMode
                    ? "Disruption reroute active: switched to Alternate Low-Risk Corridor to bypass congestion."
                    : "Restored Primary Express Highway Corridor."
            );
        } catch (err) {
            setError(err.message || "Unable to recalculate alternate route.");
        } finally {
            setComputing(false);
        }
    }

    async function handleApproveRoute() {
        if (!selectedAssignment || !activeRoute) return;
        setComputing(true);
        setError("");
        try {
            const status = disruptionMode ? "Rerouted & Approved" : "Approved";
            const saved = await routeService.approveRoutePlan(
                selectedAssignment,
                activeRoute,
                status
            );
            await loadWorkspace(selectedAssignment.assignmentKey);
            setMessage(
                saved.message ||
                    `Route Plan ${saved.routeId} locked in database for ${selectedAssignment.registrationNumber}.`
            );
        } catch (err) {
            setError(err.message || "Unable to approve and dispatch route.");
        } finally {
            setComputing(false);
        }
    }

    const loadRun = selectedAssignment?.latestLoadRun || null;

    return (
        <section className="module-page rt-page">
            <div className="page-heading-row">
                <div>
                    <h1>Route & Transportation</h1>
                    <p>
                        Sequence multi-stop corridors, compare primary vs.
                        alternate paths, and validate SLA & E-Way Bill
                        feasibility after 3D Load Optimization.
                    </p>
                </div>

                <div className="page-actions">
                    <button
                        type="button"
                        className="button-secondary"
                        onClick={() => loadWorkspace(selectedKey)}
                        disabled={loading || computing}
                    >
                        {loading ? "Refreshing..." : "Refresh"}
                    </button>
                    {selectedAssignment?.hasCompletedLoadOptimization && (
                        <>
                            <button
                                type="button"
                                className="button-secondary"
                                onClick={handleSimulateDisruptionReroute}
                                disabled={computing}
                            >
                                {disruptionMode
                                    ? "Restore Primary Route"
                                    : "Simulate Disruption Reroute"}
                            </button>
                            <button
                                type="button"
                                className="button-primary"
                                onClick={handleApproveRoute}
                                disabled={!activeRoute || computing}
                            >
                                Approve & Dispatch Route
                            </button>
                            {selectedAssignment?.savedRoutePlan && (
                                <button
                                    type="button"
                                    className="button-secondary"
                                    onClick={() =>
                                        navigate("/app/tracking", {
                                            state: {
                                                routeId:
                                                    selectedAssignment
                                                        .savedRoutePlan.routeId
                                            }
                                        })
                                    }
                                >
                                    Open Live Tracking →
                                </button>
                            )}
                        </>
                    )}
                </div>
            </div>

            {error && (
                <div className="rt-alert rt-alert-error" role="alert">
                    <span>{error}</span>
                </div>
            )}

            {message && (
                <div className="rt-alert rt-alert-success" role="status">
                    <span>{message}</span>
                </div>
            )}

            {/* Step 01: Load-Verified Fleet Selection */}
            <div className="dashboard-card rt-card">
                <div className="rt-card-header">
                    <div className="rt-title-group">
                        <span className="rt-step-badge">01</span>
                        <div>
                            <h2>Load-Verified Fleet Assignment</h2>
                            <p>
                                Only vehicles with a saved 3D Load Optimization
                                run can proceed to multi-stop route planning.
                            </p>
                        </div>
                    </div>
                    <span className="rt-meta-chip">
                        {
                            assignments.filter(
                                (a) => a.hasCompletedLoadOptimization
                            ).length
                        }{" "}
                        of {assignments.length} load-ready
                    </span>
                </div>

                <div className="rt-selector-row">
                    <label className="rt-field">
                        <span>Assigned Vehicle / Shipment</span>
                        <select
                            value={selectedKey}
                            onChange={(e) =>
                                handleSelectAssignment(e.target.value)
                            }
                            disabled={loading || !assignments.length}
                        >
                            <option value="">
                                {loading
                                    ? "Loading fleet assignments..."
                                    : "Select an assigned vehicle..."}
                            </option>
                            {assignments.map((a) => (
                                <option
                                    key={a.assignmentKey}
                                    value={a.assignmentKey}
                                >
                                    {a.registrationNumber} · {a.trackingNumber}{" "}
                                    ({a.origin} → {a.destination}) —{" "}
                                    {a.hasCompletedLoadOptimization
                                        ? `Load Run #${a.latestLoadRun.id} Ready`
                                        : "Load Plan Required"}
                                </option>
                            ))}
                        </select>
                    </label>
                </div>

                {selectedAssignment &&
                    !selectedAssignment.hasCompletedLoadOptimization && (
                        <div className="rt-gate-box">
                            <div className="rt-gate-info">
                                <strong>
                                    3D Load Optimization Required Before Route
                                    Planning
                                </strong>
                                <span>
                                    Vehicle{" "}
                                    {selectedAssignment.registrationNumber} (
                                    {selectedAssignment.trackingNumber}) does not
                                    have a saved 3D packing run yet. Finalize
                                    the cargo manifest and 3D bay layout first.
                                </span>
                            </div>
                            <button
                                type="button"
                                className="button-primary"
                                onClick={() =>
                                    navigate("/app/load-optimization", {
                                        state: {
                                            preselectAssignmentKey:
                                                selectedAssignment.assignmentKey
                                        }
                                    })
                                }
                            >
                                Go to 3D Load Optimization →
                            </button>
                        </div>
                    )}

                {selectedAssignment && loadRun && (
                    <div className="rt-load-summary-strip">
                        <div className="rt-spec-item">
                            <span>Saved 3D Load Run</span>
                            <strong>
                                #{loadRun.id} ({loadRun.status})
                            </strong>
                        </div>
                        <div className="rt-spec-item">
                            <span>Consolidated Bookings</span>
                            <strong>
                                {(loadRun.bookings || [])
                                    .map((b) => b.bookingId)
                                    .join(", ") ||
                                    selectedAssignment.trackingNumber}
                            </strong>
                        </div>
                        <div className="rt-spec-item">
                            <span>Total Loaded Payload</span>
                            <strong>
                                {Number(
                                    loadRun.totalWeightKg || 0
                                ).toLocaleString()}{" "}
                                kg ({Number(loadRun.volumeUtilizationPercent || 0).toFixed(1)}% vol)
                            </strong>
                        </div>
                        <div className="rt-spec-item">
                            <span>Route Plan Status</span>
                            <strong>
                                {selectedAssignment.savedRoutePlan
                                    ? `${selectedAssignment.savedRoutePlan.routeId} (${selectedAssignment.savedRoutePlan.status})`
                                    : "Pending Approval"}
                            </strong>
                        </div>
                    </div>
                )}
            </div>

            {/* Step 02: Primary vs. Alternate Corridor Comparison */}
            {selectedAssignment?.hasCompletedLoadOptimization &&
                routeOptions.length > 0 && (
                    <div className="dashboard-card rt-card">
                        <div className="rt-card-header">
                            <div className="rt-title-group">
                                <span className="rt-step-badge">02</span>
                                <div>
                                    <h2>Corridor Route Comparison</h2>
                                    <p>
                                        Compare distance, transit ETA, fuel
                                        estimate, and compliance across
                                        candidate paths.
                                    </p>
                                </div>
                            </div>
                            <span className="rt-meta-chip">
                                {activeRoute?.orderedHubs.join(" → ")}
                            </span>
                        </div>

                        <div className="rt-options-grid">
                            {routeOptions.map((opt) => {
                                const isSelected = opt.id === activeRoute?.id;
                                return (
                                    <div
                                        key={opt.id}
                                        className={`rt-option-card ${
                                            isSelected ? "selected" : ""
                                        }`}
                                        onClick={() =>
                                            setSelectedRouteId(opt.id)
                                        }
                                    >
                                        <div className="rt-option-top">
                                            <span className="rt-option-title">
                                                {opt.label}
                                            </span>
                                            <span
                                                className={`rt-pill ${
                                                    opt.recommended
                                                        ? "rt-pill-blue"
                                                        : "rt-pill-green"
                                                }`}
                                            >
                                                {opt.tag}
                                            </span>
                                        </div>

                                        <div className="rt-option-stats">
                                            <div>
                                                <span>Total Distance</span>
                                                <strong>
                                                    {opt.totalDistanceKm} km
                                                </strong>
                                            </div>
                                            <div>
                                                <span>Est. Transit</span>
                                                <strong>
                                                    {formatDuration(
                                                        opt.totalDurationMinutes
                                                    )}
                                                </strong>
                                            </div>
                                            <div>
                                                <span>Est. Fuel Cost</span>
                                                <strong>
                                                    ₹
                                                    {opt.estimatedFuelCostInr.toLocaleString()}
                                                </strong>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}

            {/* Step 03: Corridor Map, Feasibility & Multi-Stop Legs */}
            {activeRoute && (
                <div className="rt-two-col">
                    <div className="dashboard-card rt-card">
                        <div className="rt-card-header">
                            <div className="rt-title-group">
                                <span className="rt-step-badge">03</span>
                                <div>
                                    <h2>Corridor Map & Feasibility</h2>
                                    <p>
                                        Stop progression, SLA deadline check,
                                        and E-Way Bill validity slab.
                                    </p>
                                </div>
                            </div>
                        </div>

                        <CorridorMapPreview route={activeRoute} />

                        <div className="rt-compliance-row">
                            <span
                                className={`rt-pill ${
                                    activeRoute.slaCompliant
                                        ? "rt-pill-green"
                                        : "rt-pill-amber"
                                }`}
                            >
                                {activeRoute.slaCompliant
                                    ? "SLA Delivery Window: Feasible"
                                    : "SLA Delivery Window: Tight"}
                            </span>
                            <span
                                className={`rt-pill ${
                                    activeRoute.ewayCompliant
                                        ? "rt-pill-green"
                                        : "rt-pill-red"
                                }`}
                            >
                                E-Way Bill Validity: {activeRoute.ewayValidHours}
                                h Slab (
                                {activeRoute.ewayCompliant
                                    ? "Valid"
                                    : "Exceeds Slab"}
                                )
                            </span>
                        </div>

                        {activeRoute.warnings?.length > 0 && (
                            <ul className="rt-warning-list">
                                {activeRoute.warnings.map((w, idx) => (
                                    <li key={idx}>{w}</li>
                                ))}
                            </ul>
                        )}
                    </div>

                    <div className="dashboard-card rt-card">
                        <div className="rt-card-header">
                            <div className="rt-title-group">
                                <span className="rt-step-badge">04</span>
                                <div>
                                    <h2>Multi-Stop Leg Sequence</h2>
                                    <p>
                                        Ordered hub-to-hub legs, drop-off
                                        manifests, and corridor risk scores.
                                    </p>
                                </div>
                            </div>
                            <span className="rt-meta-chip">
                                {activeRoute.legs.length} leg
                                {activeRoute.legs.length === 1 ? "" : "s"}
                            </span>
                        </div>

                        <div className="activity-table-wrap">
                            <table className="activity-table">
                                <thead>
                                    <tr>
                                        <th>Leg</th>
                                        <th>Segment</th>
                                        <th>Distance</th>
                                        <th>Drive Time</th>
                                        <th>Est. Arrival</th>
                                        <th>Drop-Off Bookings</th>
                                        <th>Risk</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {activeRoute.legs.map((leg) => (
                                        <tr key={leg.sequence}>
                                            <td>
                                                <strong>#{leg.sequence}</strong>
                                            </td>
                                            <td>
                                                {leg.fromHub} → {leg.toHub}
                                            </td>
                                            <td>{leg.distanceKm} km</td>
                                            <td>
                                                {formatDuration(
                                                    leg.durationMinutes
                                                )}
                                            </td>
                                            <td>{formatUtc(leg.etaUtc)}</td>
                                            <td>
                                                {leg.dropOffBookings?.length
                                                    ? leg.dropOffBookings.join(
                                                          ", "
                                                      )
                                                    : "Transit Hub"}
                                            </td>
                                            <td>
                                                <span
                                                    className={`rt-pill ${
                                                        leg.riskLevel === "High"
                                                            ? "rt-pill-red"
                                                            : leg.riskLevel ===
                                                              "Medium"
                                                            ? "rt-pill-amber"
                                                            : "rt-pill-green"
                                                    }`}
                                                >
                                                    {leg.riskLevel} (
                                                    {leg.riskPercent}%)
                                                </span>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}
        </section>
    );
}