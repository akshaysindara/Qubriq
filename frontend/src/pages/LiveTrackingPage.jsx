import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { trackingService } from "../services/trackingService";
import "../styles/dashboard.css";
import "../styles/live-tracking.css";

function formatTime(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
        ? "—"
        : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function LiveCorridorMap({ plan, live }) {
    const coords = plan?.route?.coords || [];
    if (!coords.length) return null;

    const lats = coords.map((c) => c.lat);
    const lngs = coords.map((c) => c.lng);
    const minLat = Math.min(...lats) - 0.8;
    const maxLat = Math.max(...lats) + 0.8;
    const minLng = Math.min(...lngs) - 0.8;
    const maxLng = Math.max(...lngs) + 0.8;

    const width = 640;
    const height = 240;
    const pad = 44;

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

    const hubPoints = coords.map((c, idx) => ({
        ...c,
        ...project(c),
        completed:
            live.corridorStatus === "Completed" || idx <= live.currentLegIndex
    }));

    const fullLine = hubPoints.map((p) => `${p.x},${p.y}`).join(" ");
    const truckPos = live.currentCoord
        ? project(live.currentCoord)
        : hubPoints[0];

    return (
        <div className="lt-map-wrap">
            <svg
                viewBox={`0 0 ${width} ${height}`}
                className="lt-map-svg"
                role="img"
                aria-label="Live vehicle corridor position"
            >
                <defs>
                    <pattern
                        id="lt-grid"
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
                <rect width={width} height={height} fill="url(#lt-grid)" rx="8" />

                {/* Planned full route */}
                <polyline
                    fill="none"
                    stroke="#93c5fd"
                    strokeWidth="4"
                    strokeDasharray="6 5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={fullLine}
                />

                {/* Hub markers */}
                {hubPoints.map((p, idx) => {
                    const fill =
                        idx === hubPoints.length - 1
                            ? "#dc2626"
                            : p.completed
                            ? "#16a34a"
                            : "#2563eb";
                    return (
                        <g key={`${p.name}-${idx}`}>
                            <circle
                                cx={p.x}
                                cy={p.y}
                                r="6.5"
                                fill={fill}
                                stroke="#ffffff"
                                strokeWidth="2.5"
                            />
                            <text
                                x={p.x}
                                y={p.y - 12}
                                textAnchor="middle"
                                fontSize="11.5"
                                fontWeight="700"
                                fill="#0f172a"
                            >
                                {p.name}
                            </text>
                        </g>
                    );
                })}

                {/* Live Vehicle Marker */}
                <g transform={`translate(${truckPos.x}, ${truckPos.y})`}>
                    <circle
                        r="14"
                        fill={
                            live.corridorStatus === "Delayed"
                                ? "rgba(220, 38, 38, 0.2)"
                                : "rgba(37, 99, 235, 0.22)"
                        }
                    />
                    <circle
                        r="8"
                        fill={
                            live.corridorStatus === "Delayed"
                                ? "#dc2626"
                                : "#1d4ed8"
                        }
                        stroke="#ffffff"
                        strokeWidth="2.5"
                    />
                    <text
                        y="22"
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="800"
                        fill="#1e3a8a"
                    >
                        {plan.registrationNumber}
                    </text>
                </g>
            </svg>
        </div>
    );
}

export default function LiveTrackingPage() {
    const location = useLocation();
    const navigate = useNavigate();

    const [trips, setTrips] = useState([]);
    const [selectedRouteId, setSelectedRouteId] = useState("");
    const [loading, setLoading] = useState(true);
    const [message, setMessage] = useState("");

    async function loadTrips(preferredRouteId = "") {
        setLoading(true);
        const list = await trackingService.getActiveTrips();
        setTrips(list);

        const targetId =
            preferredRouteId ||
            location.state?.routeId ||
            selectedRouteId ||
            list[0]?.plan?.routeId ||
            "";
        setSelectedRouteId(targetId);
        setLoading(false);
    }

    useEffect(() => {
        loadTrips();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const activeTrip = useMemo(
        () => trips.find((t) => t.plan.routeId === selectedRouteId) || trips[0] || null,
        [trips, selectedRouteId]
    );

    async function handleAdvanceStep() {
        if (!activeTrip) return;
        try {
            await trackingService.advanceTelemetryStep(
                activeTrip.plan.routeId,
                activeTrip.plan,
                activeTrip.live
            );
            await loadTrips(activeTrip.plan.routeId);
            setMessage(`GPS telemetry & hub milestones synced to MySQL for ${activeTrip.plan.routeId}.`);
        } catch (err) {
            setMessage(err.message || "Unable to record telemetry step.");
        }
    }

    async function handleSimulateDelay() {
        if (!activeTrip) return;
        try {
            await trackingService.reportTrafficDelay(activeTrip.plan.routeId, 45);
            await loadTrips(activeTrip.plan.routeId);
            setMessage("Congestion delay logged to MySQL. Trigger rerouting in Route & Transportation if needed.");
        } catch (err) {
            setMessage(err.message || "Unable to report delay.");
        }
    }

    function handleSimulateDelay() {
        if (!activeTrip) return;
        const updatedLive = trackingService.reportTrafficDelay(
            activeTrip.plan.routeId,
            activeTrip.plan,
            45
        );
        setTrips((prev) =>
            prev.map((t) =>
                t.plan.routeId === activeTrip.plan.routeId
                    ? { ...t, live: updatedLive }
                    : t
            )
        );
        setMessage("Delay alert logged. You can trigger a reroute in Route & Transportation.");
    }

    function handleResetTrip() {
        if (!activeTrip) return;
        const fresh = trackingService.resetTripSimulation(
            activeTrip.plan.routeId,
            activeTrip.plan
        );
        setTrips((prev) =>
            prev.map((t) =>
                t.plan.routeId === activeTrip.plan.routeId
                    ? { ...t, live: fresh }
                    : t
            )
        );
        setMessage(`Reset telemetry simulation for ${activeTrip.plan.routeId}.`);
    }

    const totalVehicles = trips.length;
    const onScheduleCount = trips.filter(
        (t) => t.live.corridorStatus === "On Schedule"
    ).length;
    const delayedCount = trips.filter(
        (t) => t.live.corridorStatus === "Delayed"
    ).length;
    const deliveredBookingsCount = trips.reduce(
        (sum, t) =>
            sum +
            Object.values(t.live.bookingStatuses || {}).filter(
                (b) => b.status === "Delivered"
            ).length,
        0
    );

    return (
        <section className="module-page lt-page">
            <div className="page-heading-row">
                <div>
                    <h1>Live Tracking</h1>
                    <p>
                        Monitor dispatched fleet corridors, real-time GPS
                        progress, and stop-by-stop consignment deliveries.
                    </p>
                </div>

                <div className="page-actions">
                    <button
                        type="button"
                        className="button-secondary"
                        onClick={() => loadTrips(selectedRouteId)}
                        disabled={loading}
                    >
                        {loading ? "Refreshing..." : "Refresh"}
                    </button>
                    <button
                        type="button"
                        className="button-primary"
                        onClick={() => navigate("/app/routes")}
                    >
                        + Dispatch Route Plan
                    </button>
                </div>
            </div>

            {message && (
                <div className="bk-alert bk-alert-success" role="status">
                    <span>{message}</span>
                    <button
                        type="button"
                        className="bk-alert-dismiss"
                        onClick={() => setMessage("")}
                        aria-label="Dismiss"
                    >
                        ✕
                    </button>
                </div>
            )}

            {/* KPI Strip */}
            <div className="lt-kpi-strip">
                <div className="dashboard-card lt-kpi-card">
                    <span className="lt-kpi-label">Dispatched Vehicles</span>
                    <strong className="lt-kpi-value">{totalVehicles}</strong>
                    <span className="lt-kpi-sub">Active route plans</span>
                </div>
                <div className="dashboard-card lt-kpi-card">
                    <span className="lt-kpi-label">On Schedule</span>
                    <strong className="lt-kpi-value" style={{ color: "#16a34a" }}>
                        {onScheduleCount}
                    </strong>
                    <span className="lt-kpi-sub">Within SLA corridor</span>
                </div>
                <div className="dashboard-card lt-kpi-card">
                    <span className="lt-kpi-label">Delayed / At Risk</span>
                    <strong className="lt-kpi-value" style={{ color: "#dc2626" }}>
                        {delayedCount}
                    </strong>
                    <span className="lt-kpi-sub">Needs reroute review</span>
                </div>
                <div className="dashboard-card lt-kpi-card">
                    <span className="lt-kpi-label">Consignments Delivered</span>
                    <strong className="lt-kpi-value" style={{ color: "#2563eb" }}>
                        {deliveredBookingsCount}
                    </strong>
                    <span className="lt-kpi-sub">Unloaded at corridor stops</span>
                </div>
            </div>

            {!loading && trips.length === 0 ? (
                <div className="dashboard-card lt-card">
                    <div className="dashboard-empty">
                        <strong>No dispatched vehicles in Live Tracking yet</strong>
                        <span>
                            Approve and dispatch a load-verified route in Route
                            & Transportation to begin real-time tracking.
                        </span>
                        <button
                            type="button"
                            className="button-primary"
                            onClick={() => navigate("/app/routes")}
                        >
                            Go to Route & Transportation →
                        </button>
                    </div>
                </div>
            ) : (
                activeTrip && (
                    <div className="lt-layout">
                        {/* Left Column: Dispatched Vehicles */}
                        <div className="dashboard-card lt-card">
                            <div className="lt-card-header">
                                <div>
                                    <h2>Active Fleet Runs</h2>
                                    <p>Select a truck to inspect live telemetry</p>
                                </div>
                            </div>

                            <div className="lt-fleet-list">
                                {trips.map(({ plan, driverName, live }) => {
                                    const legsCount = plan.route?.legs?.length || 1;
                                    const overallPct =
                                        live.corridorStatus === "Completed"
                                            ? 100
                                            : Math.min(
                                                  99,
                                                  Math.round(
                                                      ((live.currentLegIndex +
                                                          live.legProgressPercent /
                                                              100) /
                                                          legsCount) *
                                                          100
                                                  )
                                              );

                                    const badgeClass =
                                        live.corridorStatus === "Completed"
                                            ? "lt-pill-green"
                                            : live.corridorStatus === "Delayed"
                                            ? "lt-pill-red"
                                            : "lt-pill-blue";

                                    return (
                                        <div
                                            key={plan.routeId}
                                            className={`lt-vehicle-item ${
                                                plan.routeId === activeTrip.plan.routeId
                                                    ? "active"
                                                    : ""
                                            }`}
                                            onClick={() =>
                                                setSelectedRouteId(plan.routeId)
                                            }
                                        >
                                            <div className="lt-vehicle-top">
                                                <span className="lt-vehicle-reg">
                                                    {plan.registrationNumber}
                                                </span>
                                                <span className={`lt-pill ${badgeClass}`}>
                                                    {live.corridorStatus}
                                                </span>
                                            </div>
                                            <div className="lt-vehicle-meta">
                                                Driver: <strong>{driverName}</strong> ·{" "}
                                                {plan.routeId}
                                            </div>
                                            <div className="lt-vehicle-meta">
                                                {plan.route?.orderedHubs?.join(" → ")}
                                            </div>
                                            <div className="lt-progress-bar">
                                                <span
                                                    style={{ width: `${overallPct}%` }}
                                                />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Right Column: Telemetry Map, Consignments & Event Feed */}
                        <div className="lt-main-stack">
                            <div className="dashboard-card lt-card">
                                <div className="lt-card-header">
                                    <div>
                                        <h2>
                                            {activeTrip.plan.registrationNumber} ·{" "}
                                            {activeTrip.plan.route?.label}
                                        </h2>
                                        <p>
                                            Driver: {activeTrip.driverName} · Load Run #
                                            {activeTrip.plan.loadRunId} (
                                            {Number(
                                                activeTrip.plan.loadedWeightKg || 0
                                            ).toLocaleString()}{" "}
                                            kg)
                                        </p>
                                    </div>
                                    <span className="rt-meta-chip">
                                        {activeTrip.live.speedKmh} km/h
                                    </span>
                                </div>

                                <div className="lt-telemetry-strip">
                                    <div>
                                        <span>Active Leg</span>
                                        <strong>
                                            {activeTrip.plan.route?.legs?.[
                                                activeTrip.live.currentLegIndex
                                            ]
                                                ? `${
                                                      activeTrip.plan.route.legs[
                                                          activeTrip.live
                                                              .currentLegIndex
                                                      ].fromHub
                                                  } → ${
                                                      activeTrip.plan.route.legs[
                                                          activeTrip.live
                                                              .currentLegIndex
                                                      ].toHub
                                                  }`
                                                : "Completed"}
                                        </strong>
                                    </div>
                                    <div>
                                        <span>GPS Coordinates</span>
                                        <strong>
                                            {activeTrip.live.currentCoord?.lat},{" "}
                                            {activeTrip.live.currentCoord?.lng}
                                        </strong>
                                    </div>
                                    <div>
                                        <span>Schedule Variance</span>
                                        <strong>
                                            {activeTrip.live.delayMinutes > 0
                                                ? `+${activeTrip.live.delayMinutes} mins late`
                                                : "0 mins (On Time)"}
                                        </strong>
                                    </div>
                                    <div>
                                        <span>Total Corridor</span>
                                        <strong>
                                            {activeTrip.plan.route?.totalDistanceKm} km
                                        </strong>
                                    </div>
                                </div>

                                <LiveCorridorMap
                                    plan={activeTrip.plan}
                                    live={activeTrip.live}
                                />

                                <div className="lt-action-bar">
                                    <button
                                        type="button"
                                        className="button-primary"
                                        onClick={handleAdvanceStep}
                                        disabled={
                                            activeTrip.live.corridorStatus ===
                                            "Completed"
                                        }
                                    >
                                        Simulate GPS Step / Next Hub →
                                    </button>
                                    <button
                                        type="button"
                                        className="button-secondary"
                                        onClick={handleSimulateDelay}
                                        disabled={
                                            activeTrip.live.corridorStatus ===
                                            "Completed"
                                        }
                                    >
                                        Simulate Traffic Delay
                                    </button>
                                    {activeTrip.live.corridorStatus ===
                                        "Delayed" && (
                                        <button
                                            type="button"
                                            className="button-secondary"
                                            onClick={() =>
                                                navigate("/app/routes", {
                                                    state: {
                                                        preselectAssignmentKey:
                                                            activeTrip.plan
                                                                .assignmentKey
                                                    }
                                                })
                                            }
                                        >
                                            Open Route Rerouting →
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        className="button-secondary"
                                        onClick={handleResetTrip}
                                    >
                                        Reset Trip
                                    </button>
                                </div>
                            </div>

                            <div className="lt-bottom-grid">
                                {/* On-Board Consignments */}
                                <div className="dashboard-card lt-card">
                                    <div className="lt-card-header">
                                        <div>
                                            <h2>On-Board Consignment Status</h2>
                                            <p>
                                                Stop-by-stop unloading & proof
                                                of delivery
                                            </p>
                                        </div>
                                    </div>

                                    <div className="activity-table-wrap">
                                        <table className="activity-table">
                                            <thead>
                                                <tr>
                                                    <th>Booking ID</th>
                                                    <th>Drop Hub</th>
                                                    <th>Weight</th>
                                                    <th>Live Status</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {Object.values(
                                                    activeTrip.live
                                                        .bookingStatuses || {}
                                                ).map((b) => (
                                                    <tr key={b.bookingId}>
                                                        <td>
                                                            <strong>
                                                                {b.bookingId}
                                                            </strong>
                                                        </td>
                                                        <td>{b.destination}</td>
                                                        <td>
                                                            {Number(
                                                                b.weightKg || 0
                                                            ).toLocaleString()}{" "}
                                                            kg
                                                        </td>
                                                        <td>
                                                            <span
                                                                className={`lt-pill ${
                                                                    b.status ===
                                                                    "Delivered"
                                                                        ? "lt-pill-green"
                                                                        : "lt-pill-blue"
                                                                }`}
                                                            >
                                                                {b.status}
                                                            </span>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>

                                {/* Live Event Feed */}
                                <div className="dashboard-card lt-card">
                                    <div className="lt-card-header">
                                        <div>
                                            <h2>Live Telemetry & Hub Log</h2>
                                            <p>Chronological transit milestones</p>
                                        </div>
                                    </div>

                                    <div className="lt-timeline">
                                        {(activeTrip.live.events || []).map(
                                            (ev) => (
                                                <div
                                                    key={ev.id}
                                                    className={`lt-event-item ${ev.type.toLowerCase()}`}
                                                >
                                                    <div className="lt-event-top">
                                                        <span>{ev.hub}</span>
                                                        <span>
                                                            {formatTime(
                                                                ev.timestampUtc
                                                            )}
                                                        </span>
                                                    </div>
                                                    <div className="lt-event-msg">
                                                        {ev.message}
                                                    </div>
                                                </div>
                                            )
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                )
            )}
        </section>
    );
}