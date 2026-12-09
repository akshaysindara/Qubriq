import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiRequest } from "../services/apiClient";
import { useAuth } from "../context/AuthContext";
import "../styles/dashboard.css";

export default function DriverPortalPage() {
    const navigate = useNavigate();
    const { user, logout } = useAuth();
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [activeTab, setActiveTab] = useState("tasks");

    async function loadPortal() {
        setLoading(true);
        setError("");
        try {
            const res = await apiRequest("/api/driver/portal");
            setData(res);
        } catch (err) {
            setError(err.message || "Unable to load driver portal.");
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        loadPortal();
    }, []);

    const displayName = data?.driver?.fullName || user?.fullName || "Driver";
    const initials = displayName.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join("") || "D";
    const tasks = data?.tasks || [];
    const routes = data?.routes || [];
    const ewayBills = data?.ewayBills || [];

    const tabStyle = (key) => ({
        padding: "7px 14px",
        borderRadius: "8px",
        fontSize: "14px",
        fontWeight: 600,
        border: "none",
        cursor: "pointer",
        color: activeTab === key ? "#1d4ed8" : "#475569",
        background: activeTab === key ? "#eff6ff" : "transparent"
    });

    return (
        <div style={{ minHeight: "100vh", background: "#f8fafc", display: "flex", flexDirection: "column" }}>
            <header
                style={{
                    background: "#ffffff",
                    borderBottom: "1px solid #e2e8f0",
                    padding: "12px 32px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "16px",
                    position: "sticky",
                    top: 0,
                    zIndex: 30
                }}
            >
                <div style={{ display: "flex", alignItems: "center", gap: "24px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", color: "#0f172a" }}>
                        <span style={{ width: "32px", height: "32px", borderRadius: "8px", background: "#0f2341", color: "#38bdf8", display: "grid", placeItems: "center", fontWeight: 800 }}>Q</span>
                        <div>
                            <div style={{ fontWeight: 800, fontSize: "15px", lineHeight: 1.1 }}>Qubriq</div>
                            <div style={{ fontSize: "11px", color: "#64748b" }}>Driver Portal</div>
                        </div>
                    </div>
                    <nav style={{ display: "flex", gap: "6px" }}>
                        <button type="button" style={tabStyle("tasks")} onClick={() => setActiveTab("tasks")}>My Tasks</button>
                        <button type="button" style={tabStyle("routes")} onClick={() => setActiveTab("routes")}>Routes</button>
                        <button type="button" style={tabStyle("eway")} onClick={() => setActiveTab("eway")}>E-Way Bills</button>
                    </nav>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                    <button type="button" className="button-secondary" onClick={loadPortal} style={{ padding: "6px 12px", fontSize: "13px" }}>Refresh</button>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ width: "32px", height: "32px", borderRadius: "999px", background: "#dbeafe", color: "#1d4ed8", display: "grid", placeItems: "center", fontWeight: 700, fontSize: "13px" }}>{initials}</span>
                        <span style={{ fontSize: "13.5px", fontWeight: 600, color: "#0f172a" }}>{displayName}</span>
                    </div>
                    <button type="button" className="button-secondary" onClick={() => { logout(); navigate("/login", { replace: true }); }} style={{ padding: "6px 12px", fontSize: "13px" }}>
                        Sign out
                    </button>
                </div>
            </header>

            <main style={{ width: "100%", maxWidth: "1200px", margin: "0 auto", padding: "28px 24px", display: "grid", gap: "20px" }}>
                <div>
                    <h1 style={{ margin: "0 0 4px", fontSize: "24px", color: "#0f172a" }}>Welcome, {displayName}</h1>
                    <p style={{ margin: 0, color: "#64748b", fontSize: "14px" }}>
                        License: <strong>{data?.driver?.licenseNumber || "—"}</strong> ({data?.driver?.licenseType || "LMV-Cargo"})
                    </p>
                </div>

                {error && <div className="bk-alert bk-alert-error">{error}</div>}

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "14px" }}>
                    <div className="dashboard-card" style={{ padding: "16px 18px" }}>
                        <div style={{ fontSize: "12px", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>Assigned Tasks</div>
                        <div style={{ fontSize: "24px", fontWeight: 800, color: "#0f172a", marginTop: "4px" }}>{tasks.length}</div>
                    </div>
                    <div className="dashboard-card" style={{ padding: "16px 18px" }}>
                        <div style={{ fontSize: "12px", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>Active Routes</div>
                        <div style={{ fontSize: "24px", fontWeight: 800, color: "#2563eb", marginTop: "4px" }}>{routes.length}</div>
                    </div>
                    <div className="dashboard-card" style={{ padding: "16px 18px" }}>
                        <div style={{ fontSize: "12px", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>E-Way Bills</div>
                        <div style={{ fontSize: "24px", fontWeight: 800, color: "#16a34a", marginTop: "4px" }}>{ewayBills.length}</div>
                    </div>
                    <div className="dashboard-card" style={{ padding: "16px 18px" }}>
                        <div style={{ fontSize: "12px", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>Driver Status</div>
                        <div style={{ fontSize: "20px", fontWeight: 800, color: "#0f172a", marginTop: "6px" }}>{data?.driver?.status || "Available"}</div>
                    </div>
                </div>

                {loading ? (
                    <div className="dashboard-card" style={{ padding: "24px" }}>Loading driver tasks, routes, and E-Way Bills...</div>
                ) : (
                    <>
                        {activeTab === "tasks" && (
                            <div className="dashboard-card" style={{ padding: "20px" }}>
                                <h2 style={{ marginTop: 0, fontSize: "16px" }}>My Assigned Tasks & Shipments</h2>
                                <div className="activity-table-wrap">
                                    <table className="activity-table">
                                        <thead>
                                            <tr><th>Tracking #</th><th>Vehicle</th><th>Origin → Destination</th><th>Cargo</th><th>Weight</th><th>Status</th></tr>
                                        </thead>
                                        <tbody>
                                            {tasks.map((t) => (
                                                <tr key={t.assignmentId}>
                                                    <td><strong>{t.trackingNumber}</strong></td>
                                                    <td>{t.vehicleRegistration}</td>
                                                    <td>{t.origin} → {t.destination}</td>
                                                    <td>{t.cargoName}</td>
                                                    <td>{Number(t.weightKg || 0).toLocaleString()} kg</td>
                                                    <td>{t.shipmentStatus} ({t.assignmentStatus})</td>
                                                </tr>
                                            ))}
                                            {!tasks.length && <tr><td colSpan="6" style={{ textAlign: "center", color: "#64748b" }}>No active tasks assigned yet.</td></tr>}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}

                        {activeTab === "routes" && (
                            <div className="dashboard-card" style={{ padding: "20px" }}>
                                <h2 style={{ marginTop: 0, fontSize: "16px" }}>Assigned Routes</h2>
                                <div className="activity-table-wrap">
                                    <table className="activity-table">
                                        <thead>
                                            <tr><th>Route Code</th><th>Corridor</th><th>Stops</th><th>Distance</th><th>Status</th></tr>
                                        </thead>
                                        <tbody>
                                            {routes.map((r) => (
                                                <tr key={r.id}>
                                                    <td><strong>{r.routeCode}</strong></td>
                                                    <td>{r.corridorType}</td>
                                                    <td>{(r.legs || []).map((l) => `${l.fromHub} → ${l.toHub}`).join(" | ") || "Direct"}</td>
                                                    <td>{r.totalDistanceKm} km</td>
                                                    <td>{r.status}</td>
                                                </tr>
                                            ))}
                                            {!routes.length && <tr><td colSpan="5" style={{ textAlign: "center", color: "#64748b" }}>No routes dispatched yet.</td></tr>}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}

                        {activeTab === "eway" && (
                            <div className="dashboard-card" style={{ padding: "20px" }}>
                                <h2 style={{ marginTop: 0, fontSize: "16px" }}>E-Way Bills</h2>
                                <div className="activity-table-wrap">
                                    <table className="activity-table">
                                        <thead>
                                            <tr><th>Tracking #</th><th>E-Way Bill #</th><th>Route</th><th>Vehicle</th><th>Status</th><th>Valid Until</th></tr>
                                        </thead>
                                        <tbody>
                                            {ewayBills.map((e) => (
                                                <tr key={e.id}>
                                                    <td><strong>{e.trackingNumber}</strong></td>
                                                    <td>{e.ewayBillNumber || "Pending"}</td>
                                                    <td>{e.origin} → {e.destination}</td>
                                                    <td>{e.vehicleNumber || "—"}</td>
                                                    <td>{e.complianceStatus}</td>
                                                    <td>{e.validUntilUtc ? new Date(e.validUntilUtc).toLocaleDateString() : "—"}</td>
                                                </tr>
                                            ))}
                                            {!ewayBills.length && <tr><td colSpan="6" style={{ textAlign: "center", color: "#64748b" }}>No E-Way Bills available yet.</td></tr>}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}
                    </>
                )}
            </main>
        </div>
    );
}
