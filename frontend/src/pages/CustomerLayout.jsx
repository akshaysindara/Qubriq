import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import "../styles/auth.css";

export default function CustomerLayout() {
    const { user, logout } = useAuth();
    const navigate = useNavigate();

    const displayName = user?.fullName || "Customer";
    const initials = displayName
        .split(" ")
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0].toUpperCase())
        .join("") || "C";

    function handleLogout() {
        logout();
        navigate("/login", { replace: true });
    }

    const navLinkStyle = ({ isActive }) => ({
        padding: "7px 14px",
        borderRadius: "8px",
        fontSize: "14px",
        fontWeight: 600,
        textDecoration: "none",
        color: isActive ? "#1d4ed8" : "#475569",
        background: isActive ? "#eff6ff" : "transparent"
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
                    <NavLink
                        to="/customer"
                        style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "10px",
                            textDecoration: "none",
                            color: "#0f172a"
                        }}
                    >
                        <span
                            style={{
                                width: "30px",
                                height: "30px",
                                borderRadius: "8px",
                                background: "#2563eb",
                                color: "#ffffff",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontWeight: 700,
                                fontSize: "15px"
                            }}
                        >
                            Q
                        </span>
                        <strong style={{ fontSize: "17px", letterSpacing: "-0.01em" }}>Qubriq</strong>
                    </NavLink>

                    <nav aria-label="Customer navigation" style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <NavLink to="/customer" end style={navLinkStyle}>
                            Overview
                        </NavLink>
                        <NavLink to="/customer/bookings" end style={navLinkStyle}>
                            My Bookings
                        </NavLink>
                        <NavLink to="/customer/bookings/new" style={navLinkStyle}>
                            + Create Booking
                        </NavLink>
                    </nav>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                        <span
                            style={{
                                width: "32px",
                                height: "32px",
                                borderRadius: "999px",
                                background: "#dbeafe",
                                color: "#1e40af",
                                fontWeight: 700,
                                fontSize: "13px",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center"
                            }}
                        >
                            {initials}
                        </span>
                        <div style={{ lineHeight: 1.2 }}>
                            <div style={{ fontSize: "13px", fontWeight: 600, color: "#0f172a" }}>
                                {displayName}
                            </div>
                            <div style={{ fontSize: "11px", color: "#64748b" }}>Customer Portal</div>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={handleLogout}
                        style={{
                            padding: "7px 14px",
                            borderRadius: "8px",
                            border: "1px solid #cbd5e1",
                            background: "#ffffff",
                            color: "#334155",
                            fontSize: "13px",
                            fontWeight: 600,
                            cursor: "pointer"
                        }}
                    >
                        Sign out
                    </button>
                </div>
            </header>

            <main style={{ flex: 1, maxWidth: "1240px", width: "100%", margin: "0 auto", padding: "28px 32px" }}>
                <Outlet />
            </main>
        </div>
    );
}