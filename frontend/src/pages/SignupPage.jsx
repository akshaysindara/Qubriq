import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { registrationService } from "../services/registrationService";
import "../styles/auth.css";

const ROLE_META = {
    BookingCustomer: {
        title: "Booking Customer",
        subtitle: "Shipper / Enterprise freight bookings",
        badge: "Shipper"
    },
    ShipmentRecipient: {
        title: "Final Recipient",
        subtitle: "Track & confirm incoming deliveries",
        badge: "Recipient"
    }
};

const fieldControlStyle = {
    width: "100%",
    boxSizing: "border-box",
    padding: "11px 14px",
    borderRadius: "10px",
    border: "1px solid #cbd5e1",
    backgroundColor: "#f8fafc",
    color: "#0f172a",
    fontSize: "14px",
    fontFamily: "inherit",
    lineHeight: 1.45,
    outline: "none",
    transition: "border-color 0.15s ease, box-shadow 0.15s ease, background-color 0.15s ease"
};

export default function SignupPage() {
    const [types, setTypes] = useState([]);
    const [type, setType] = useState("");
    const [form, setForm] = useState({
        fullName: "",
        email: "",
        password: "",
        companyName: "",
        contactName: "",
        phone: "",
        address: ""
    });
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [message, setMessage] = useState("");

    useEffect(() => {
        registrationService
            .publicPolicy()
            .then((p) => {
                setTypes(p.accountTypes || []);
                setType(p.accountTypes?.[0] || "");
            })
            .catch((e) => setError(e.message))
            .finally(() => setLoading(false));
    }, []);

    const update = (key, value) => setForm((v) => ({ ...v, [key]: value }));

    const handleFocus = (e) => {
        e.target.style.borderColor = "#2563eb";
        e.target.style.backgroundColor = "#ffffff";
        e.target.style.boxShadow = "0 0 0 3px rgba(37, 99, 235, 0.14)";
    };

    const handleBlur = (e) => {
        e.target.style.borderColor = "#cbd5e1";
        e.target.style.backgroundColor = "#f8fafc";
        e.target.style.boxShadow = "none";
    };

    async function submit(e) {
        e.preventDefault();
        setError("");
        setMessage("");
        setBusy(true);
        try {
            const result = await registrationService.register({
                ...form,
                accountType: type
            });
            setMessage(result.message);
        } catch (err) {
            setError(err.message || "Registration failed.");
        } finally {
            setBusy(false);
        }
    }

    return (
        <main
            style={{
                minHeight: "100vh",
                display: "grid",
                gridTemplateColumns: "minmax(320px, 440px) 1fr",
                background: "#f8fafc"
            }}
        >
            <aside
                style={{
                    background: "linear-gradient(160deg, #0f172a 0%, #1e293b 60%, #1d4ed8 140%)",
                    color: "#f8fafc",
                    padding: "48px 40px",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between"
                }}
            >
                <div>
                    <Link
                        to="/"
                        style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "12px",
                            textDecoration: "none",
                            color: "#ffffff"
                        }}
                    >
                        <span
                            style={{
                                width: "36px",
                                height: "36px",
                                borderRadius: "10px",
                                background: "#2563eb",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontWeight: 800,
                                fontSize: "18px"
                            }}
                        >
                            Q
                        </span>
                        <div>
                            <div style={{ fontSize: "19px", fontWeight: 700, lineHeight: 1.1 }}>
                                Qubriq
                            </div>
                            <div style={{ fontSize: "12px", color: "#94a3b8" }}>
                                Logistics Operating System
                            </div>
                        </div>
                    </Link>

                    <div style={{ marginTop: "56px" }}>
                        <span
                            style={{
                                display: "inline-block",
                                fontSize: "11px",
                                fontWeight: 700,
                                letterSpacing: "0.08em",
                                color: "#60a5fa",
                                marginBottom: "12px"
                            }}
                        >
                            ENTERPRISE FREIGHT PORTAL
                        </span>
                        <h2 style={{ fontSize: "28px", lineHeight: 1.25, margin: "0 0 16px" }}>
                            Book, track, and verify every consignment from one workspace.
                        </h2>
                        <p style={{ color: "#cbd5e1", fontSize: "14px", lineHeight: 1.6, margin: 0 }}>
                            Connect directly to Chennai Hub dispatch operations with real-time
                            shipment milestones, GST E-Way Bill compliance, and corridor visibility.
                        </p>
                    </div>

                    <div style={{ marginTop: "36px", display: "grid", gap: "14px" }}>
                        {[
                            "Instant freight booking & corridor scheduling",
                            "Live hub-to-hub vehicle & ETA telemetry",
                            "Verified recipient delivery confirmation"
                        ].map((item) => (
                            <div
                                key={item}
                                style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: "10px",
                                    fontSize: "13px",
                                    color: "#e2e8f0"
                                }}
                            >
                                <span
                                    style={{
                                        width: "20px",
                                        height: "20px",
                                        borderRadius: "999px",
                                        background: "rgba(37, 99, 235, 0.35)",
                                        color: "#93c5fd",
                                        display: "inline-flex",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        fontSize: "12px",
                                        fontWeight: 700,
                                        flexShrink: 0
                                    }}
                                >
                                    ✓
                                </span>
                                <span>{item}</span>
                            </div>
                        ))}
                    </div>
                </div>

                <div style={{ fontSize: "12px", color: "#94a3b8" }}>
                    Qubriq Control v1.0 · Secure Role-Based Access
                </div>
            </aside>

            <section
                style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    padding: "36px 24px",
                    overflowY: "auto"
                }}
            >
                <div
                    className="auth-card"
                    style={{
                        maxWidth: "640px",
                        width: "100%",
                        margin: 0,
                        padding: "32px 36px",
                        borderRadius: "16px",
                        background: "#ffffff",
                        border: "1px solid #e2e8f0",
                        boxShadow: "0 10px 28px rgba(15, 23, 42, 0.06)"
                    }}
                >
                    <p className="auth-eyebrow" style={{ marginBottom: "4px" }}>
                        CREATE YOUR ACCOUNT
                    </p>
                    <h1 style={{ margin: "0 0 6px", fontSize: "26px" }}>Join Qubriq</h1>
                    <p className="auth-description" style={{ marginBottom: "22px" }}>
                        Select your portal role and complete your details below.
                    </p>

                    {loading && <p>Loading registration options...</p>}

                    {!loading && types.length === 0 && (
                        <div className="auth-information">
                            Public registration is unavailable. Contact your administrator.
                        </div>
                    )}

                    {!loading && types.length > 0 && !message && (
                        <form className="auth-form" onSubmit={submit}>
                            <div style={{ marginBottom: "16px" }}>
                                <span
                                    style={{
                                        display: "block",
                                        fontSize: "13px",
                                        fontWeight: 600,
                                        color: "#1e293b",
                                        marginBottom: "8px"
                                    }}
                                >
                                    Account type
                                </span>
                                <div
                                    style={{
                                        display: "grid",
                                        gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                                        gap: "10px"
                                    }}
                                >
                                    {types.map((t) => {
                                        const selected = type === t;
                                        const meta = ROLE_META[t] || {
                                            title: t,
                                            subtitle: "Portal account",
                                            badge: "Account"
                                        };
                                        return (
                                            <button
                                                key={t}
                                                type="button"
                                                onClick={() => setType(t)}
                                                style={{
                                                    textAlign: "left",
                                                    padding: "12px 14px",
                                                    borderRadius: "12px",
                                                    border: selected
                                                        ? "2px solid #2563eb"
                                                        : "1px solid #cbd5e1",
                                                    background: selected ? "#eff6ff" : "#f8fafc",
                                                    cursor: "pointer",
                                                    display: "flex",
                                                    flexDirection: "column",
                                                    gap: "4px",
                                                    transition: "all 0.15s ease"
                                                }}
                                            >
                                                <div
                                                    style={{
                                                        display: "flex",
                                                        justifyContent: "space-between",
                                                        alignItems: "center",
                                                        width: "100%"
                                                    }}
                                                >
                                                    <strong
                                                        style={{
                                                            fontSize: "14px",
                                                            color: selected ? "#1d4ed8" : "#0f172a"
                                                        }}
                                                    >
                                                        {meta.title}
                                                    </strong>
                                                    <span
                                                        style={{
                                                            fontSize: "11px",
                                                            fontWeight: 700,
                                                            padding: "2px 8px",
                                                            borderRadius: "999px",
                                                            background: selected
                                                                ? "#dbeafe"
                                                                : "#e2e8f0",
                                                            color: selected ? "#1e40af" : "#475569"
                                                        }}
                                                    >
                                                        {meta.badge}
                                                    </span>
                                                </div>
                                                <span style={{ fontSize: "12px", color: "#64748b" }}>
                                                    {meta.subtitle}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            <div
                                style={{
                                    display: "grid",
                                    gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
                                    gap: "14px"
                                }}
                            >
                                <label>
                                    Full name
                                    <input
                                        required
                                        maxLength={150}
                                        placeholder="e.g. Akshay Sindar"
                                        style={fieldControlStyle}
                                        onFocus={handleFocus}
                                        onBlur={handleBlur}
                                        value={form.fullName}
                                        onChange={(e) => update("fullName", e.target.value)}
                                    />
                                </label>

                                <label>
                                    Work email
                                    <input
                                        required
                                        type="email"
                                        maxLength={254}
                                        placeholder="name@company.com"
                                        style={fieldControlStyle}
                                        onFocus={handleFocus}
                                        onBlur={handleBlur}
                                        value={form.email}
                                        onChange={(e) => update("email", e.target.value)}
                                    />
                                </label>

                                <label
                                    style={{
                                        gridColumn: type === "BookingCustomer" ? "auto" : "1 / -1"
                                    }}
                                >
                                    Password (min 12 chars)
                                    <input
                                        required
                                        type="password"
                                        minLength={12}
                                        maxLength={128}
                                        placeholder="At least 12 characters"
                                        style={fieldControlStyle}
                                        onFocus={handleFocus}
                                        onBlur={handleBlur}
                                        value={form.password}
                                        onChange={(e) => update("password", e.target.value)}
                                    />
                                </label>

                                {type === "BookingCustomer" && (
                                    <>
                                        <label>
                                            Company name
                                            <input
                                                required
                                                maxLength={200}
                                                placeholder="Registered business name"
                                                style={fieldControlStyle}
                                                onFocus={handleFocus}
                                                onBlur={handleBlur}
                                                value={form.companyName}
                                                onChange={(e) =>
                                                    update("companyName", e.target.value)
                                                }
                                            />
                                        </label>

                                        <label>
                                            Primary contact person
                                            <input
                                                maxLength={150}
                                                placeholder="Operations contact"
                                                style={fieldControlStyle}
                                                onFocus={handleFocus}
                                                onBlur={handleBlur}
                                                value={form.contactName}
                                                onChange={(e) =>
                                                    update("contactName", e.target.value)
                                                }
                                            />
                                        </label>

                                        <label>
                                            Phone number
                                            <input
                                                maxLength={30}
                                                placeholder="+91 98765 43210"
                                                style={fieldControlStyle}
                                                onFocus={handleFocus}
                                                onBlur={handleBlur}
                                                value={form.phone}
                                                onChange={(e) => update("phone", e.target.value)}
                                            />
                                        </label>

                                        <label style={{ gridColumn: "1 / -1" }}>
                                            Billing / Dispatch address
                                            <textarea
                                                rows={2}
                                                maxLength={500}
                                                placeholder="Street address, city, state, PIN"
                                                style={{
                                                    ...fieldControlStyle,
                                                    resize: "vertical",
                                                    minHeight: "68px"
                                                }}
                                                onFocus={handleFocus}
                                                onBlur={handleBlur}
                                                value={form.address}
                                                onChange={(e) => update("address", e.target.value)}
                                            />
                                        </label>
                                    </>
                                )}
                            </div>

                            {error && (
                                <div className="auth-error" role="alert" style={{ marginTop: "12px" }}>
                                    {error}
                                </div>
                            )}

                            <button
                                disabled={busy}
                                style={{
                                    marginTop: "18px",
                                    width: "100%",
                                    padding: "12px 16px",
                                    borderRadius: "10px",
                                    fontSize: "15px",
                                    fontWeight: 600
                                }}
                            >
                                {busy ? "Creating account..." : "Create account"}
                            </button>
                        </form>
                    )}

                    {message && (
                        <div className="auth-information" role="status">
                            {message}
                        </div>
                    )}

                    <div
                        style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            marginTop: "20px",
                            paddingTop: "16px",
                            borderTop: "1px solid #e2e8f0",
                            fontSize: "14px"
                        }}
                    >
                        <p className="auth-footer" style={{ margin: 0 }}>
                            Already registered? <Link to="/login">Sign in</Link>
                        </p>
                        <Link to="/" className="auth-back-link" style={{ margin: 0 }}>
                            ← Back to home
                        </Link>
                    </div>
                </div>
            </section>
        </main>
    );
}