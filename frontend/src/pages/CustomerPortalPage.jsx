import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { bookingService } from "../services/bookingService";
import "../styles/dashboard.css";
import "../styles/bookings.css";

function CustomerPortalPage() {
    const { user } = useAuth();
    const [bookings, setBookings] = useState([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let cancelled = false;
        bookingService
            .getAll("", "All")
            .then((data) => {
                if (!cancelled) setBookings(Array.isArray(data) ? data : []);
            })
            .catch(() => {
                if (!cancelled) setBookings([]);
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const stats = useMemo(() => {
        const total = bookings.length;
        const active = bookings.filter((b) =>
            ["confirmed", "assigned", "intransit", "in transit"].includes(
                String(b.status || "").toLowerCase()
            )
        ).length;
        const delivered = bookings.filter(
            (b) => String(b.status || "").toLowerCase() === "delivered"
        ).length;
        return { total, active, delivered };
    }, [bookings]);

    return (
        <section>
            <div
                style={{
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "16px",
                    marginBottom: "24px"
                }}
            >
                <div>
                    <p className="auth-eyebrow" style={{ marginBottom: "4px" }}>
                        CUSTOMER PORTAL
                    </p>
                    <h1 style={{ margin: 0, fontSize: "28px", color: "#0f172a" }}>
                        Welcome, {user?.fullName || "Customer"}
                    </h1>
                    <p style={{ margin: "6px 0 0", color: "#475569" }}>
                        Schedule new freight shipments and track active deliveries in real time.
                    </p>
                </div>

                <div style={{ display: "flex", gap: "10px" }}>
                    <Link className="button-secondary" to="/customer/bookings">
                        View All Bookings
                    </Link>
                    <Link className="button-primary" to="/customer/bookings/new">
                        + Create Booking
                    </Link>
                </div>
            </div>

            <div
                style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                    gap: "16px",
                    marginBottom: "24px"
                }}
            >
                <div className="dashboard-card" style={{ padding: "20px" }}>
                    <span style={{ fontSize: "12px", fontWeight: 600, color: "#64748b" }}>
                        TOTAL BOOKINGS
                    </span>
                    <div style={{ fontSize: "28px", fontWeight: 700, color: "#0f172a", marginTop: "6px" }}>
                        {loading ? "—" : stats.total}
                    </div>
                    <small style={{ color: "#64748b" }}>All freight requests</small>
                </div>

                <div className="dashboard-card" style={{ padding: "20px" }}>
                    <span style={{ fontSize: "12px", fontWeight: 600, color: "#64748b" }}>
                        ACTIVE & IN TRANSIT
                    </span>
                    <div style={{ fontSize: "28px", fontWeight: 700, color: "#2563eb", marginTop: "6px" }}>
                        {loading ? "—" : stats.active}
                    </div>
                    <small style={{ color: "#64748b" }}>Confirmed, assigned, or moving</small>
                </div>

                <div className="dashboard-card" style={{ padding: "20px" }}>
                    <span style={{ fontSize: "12px", fontWeight: 600, color: "#64748b" }}>
                        DELIVERED SHIPMENTS
                    </span>
                    <div style={{ fontSize: "28px", fontWeight: 700, color: "#15803d", marginTop: "6px" }}>
                        {loading ? "—" : stats.delivered}
                    </div>
                    <small style={{ color: "#64748b" }}>Completed deliveries</small>
                </div>
            </div>

            <div className="dashboard-card" style={{ padding: "24px" }}>
                <div
                    style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginBottom: "16px"
                    }}
                >
                    <div>
                        <h2 style={{ margin: 0, fontSize: "17px" }}>Recent Shipments</h2>
                        <p style={{ margin: "4px 0 0", fontSize: "13px", color: "#64748b" }}>
                            Latest bookings associated with your account.
                        </p>
                    </div>
                    <Link to="/customer/bookings" style={{ fontSize: "13px", fontWeight: 600, color: "#2563eb" }}>
                        Open Booking Management →
                    </Link>
                </div>

                {loading ? (
                    <div style={{ padding: "20px", textAlign: "center", color: "#64748b" }}>
                        Loading your bookings...
                    </div>
                ) : bookings.length === 0 ? (
                    <div style={{ padding: "32px 16px", textAlign: "center", color: "#64748b" }}>
                        <p style={{ margin: "0 0 14px" }}>No freight bookings created yet.</p>
                        <Link className="button-primary" to="/customer/bookings/new">
                            + Create Your First Booking
                        </Link>
                    </div>
                ) : (
                    <div className="activity-table-wrap">
                        <table className="activity-table bk-table">
                            <thead>
                                <tr>
                                    <th>Booking ID</th>
                                    <th>Corridor</th>
                                    <th>Cargo</th>
                                    <th>Weight</th>
                                    <th>Status</th>
                                </tr>
                            </thead>
                            <tbody>
                                {bookings.slice(0, 5).map((b) => (
                                    <tr key={b.id}>
                                        <td>
                                            <span className="bk-id-tag">{b.bookingId}</span>
                                        </td>
                                        <td>
                                            {b.pickupLocation} → {b.deliveryLocation}
                                        </td>
                                        <td>{b.cargoName || "—"}</td>
                                        <td>{b.weight ? `${Number(b.weight).toLocaleString()} kg` : "—"}</td>
                                        <td>
                                            <span className="bk-badge bk-badge-confirmed">{b.status}</span>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </section>
    );
}

export default CustomerPortalPage;