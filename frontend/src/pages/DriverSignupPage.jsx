import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { apiRequest } from "../services/apiClient";
import "../styles/auth.css";

const LICENSE_TYPES = ["LMV-Cargo", "MCV-Cargo", "HGV", "Trailer-HGV"];

export default function DriverSignupPage() {
    const navigate = useNavigate();
    const [form, setForm] = useState({
        fullName: "",
        email: "",
        phoneNumber: "",
        licenseNumber: "",
        licenseType: "LMV-Cargo",
        password: ""
    });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");

    async function handleSubmit(e) {
        e.preventDefault();
        setError("");
        setSuccess("");
        setBusy(true);
        try {
            const res = await apiRequest("/api/auth/register/driver", {
                method: "POST",
                body: JSON.stringify(form)
            });
            setSuccess(res.message || "Driver account created. Redirecting to login...");
            setTimeout(() => navigate("/login"), 1400);
        } catch (err) {
            setError(err.message || "Driver signup failed.");
        } finally {
            setBusy(false);
        }
    }

    const inputStyle = {
        width: "100%",
        padding: "9px 12px",
        borderRadius: "8px",
        border: "1px solid #cbd5e1",
        fontSize: "14px",
        boxSizing: "border-box"
    };

    return (
        <div
            style={{
                minHeight: "100vh",
                display: "grid",
                placeItems: "center",
                background: "linear-gradient(135deg, #0f2341 0%, #1e3a8a 100%)",
                padding: "24px"
            }}
        >
            <div
                style={{
                    width: "100%",
                    maxWidth: "460px",
                    background: "#ffffff",
                    borderRadius: "14px",
                    padding: "28px 30px",
                    boxShadow: "0 20px 50px rgba(15, 23, 42, 0.28)",
                    display: "grid",
                    gap: "16px"
                }}
            >
                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                    <span style={{ width: "38px", height: "38px", borderRadius: "10px", background: "#0f2341", color: "#38bdf8", display: "grid", placeItems: "center", fontWeight: 800, fontSize: "18px", flexShrink: 0 }}>Q</span>
                    <div>
                        <h1 style={{ margin: 0, fontSize: "20px", color: "#0f172a" }}>Driver Registration</h1>
                        <p style={{ margin: "2px 0 0", fontSize: "13px", color: "#64748b" }}>View assigned tasks, routes, and E-Way Bills</p>
                    </div>
                </div>

                {error && <div className="bk-alert bk-alert-error">{error}</div>}
                {success && <div className="bk-alert bk-alert-success">{success}</div>}

                <form onSubmit={handleSubmit} style={{ display: "grid", gap: "12px" }}>
                    <label style={{ display: "grid", gap: "4px", fontSize: "13px", fontWeight: 600, color: "#334155" }}>
                        <span>Full Name</span>
                        <input style={inputStyle} type="text" required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} placeholder="e.g. Arun Kumar" />
                    </label>
                    <label style={{ display: "grid", gap: "4px", fontSize: "13px", fontWeight: 600, color: "#334155" }}>
                        <span>Email</span>
                        <input style={inputStyle} type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="driver@example.com" />
                    </label>
                    <label style={{ display: "grid", gap: "4px", fontSize: "13px", fontWeight: 600, color: "#334155" }}>
                        <span>Phone Number</span>
                        <input style={inputStyle} type="tel" required value={form.phoneNumber} onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })} placeholder="+919840100001" />
                    </label>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                        <label style={{ display: "grid", gap: "4px", fontSize: "13px", fontWeight: 600, color: "#334155" }}>
                            <span>License Number</span>
                            <input style={inputStyle} type="text" required value={form.licenseNumber} onChange={(e) => setForm({ ...form, licenseNumber: e.target.value })} placeholder="TN01-LMV-2026-001" />
                        </label>
                        <label style={{ display: "grid", gap: "4px", fontSize: "13px", fontWeight: 600, color: "#334155" }}>
                            <span>License Type</span>
                            <select style={inputStyle} value={form.licenseType} onChange={(e) => setForm({ ...form, licenseType: e.target.value })}>
                                {LICENSE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                            </select>
                        </label>
                    </div>
                    <label style={{ display: "grid", gap: "4px", fontSize: "13px", fontWeight: 600, color: "#334155" }}>
                        <span>Password (12+ characters)</span>
                        <input style={inputStyle} type="password" required minLength={12} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="Create a strong password" />
                    </label>
                    <button type="submit" className="button-primary" disabled={busy} style={{ marginTop: "4px", padding: "10px" }}>
                        {busy ? "Creating Account..." : "Register as Driver"}
                    </button>
                </form>

                <div style={{ textAlign: "center", fontSize: "13px", color: "#64748b", borderTop: "1px solid #f1f5f9", paddingTop: "12px" }}>
                    Already registered? <Link to="/login" style={{ color: "#2563eb", fontWeight: 600 }}>Sign in</Link>
                </div>
            </div>
        </div>
    );
}
