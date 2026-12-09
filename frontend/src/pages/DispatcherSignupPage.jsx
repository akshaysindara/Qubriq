import { useState } from "react";
import { Link } from "react-router-dom";
import { registrationService } from "../services/registrationService";
import "../styles/auth.css";

export default function DispatcherSignupPage() {
    const [form, setForm] = useState({
        fullName: "",
        email: "",
        phoneNumber: "",
        password: "",
        confirmPassword: ""
    });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [message, setMessage] = useState("");

    async function handleSubmit(event) {
        event.preventDefault();
        setError("");
        setMessage("");

        if (form.password.length < 12 || form.password.length > 128) {
            setError("Password must be 12 to 128 characters.");
            return;
        }
        if (form.password !== form.confirmPassword) {
            setError("Passwords do not match.");
            return;
        }
        const digits = form.phoneNumber.replace(/\D/g, "");
        if (digits.length < 7 || digits.length > 15) {
            setError("Enter a valid phone number (7-15 digits).");
            return;
        }

        setBusy(true);
        try {
            const res = await registrationService.registerDispatcher({
                fullName: form.fullName.trim(),
                email: form.email.trim(),
                phoneNumber: form.phoneNumber.trim(),
                password: form.password
            });
            setMessage(res.message || "Registration submitted. Await Admin approval.");
            setForm({
                fullName: "",
                email: "",
                phoneNumber: "",
                password: "",
                confirmPassword: ""
            });
        } catch (err) {
            setError(err.message || "Dispatcher registration failed.");
        } finally {
            setBusy(false);
        }
    }

    return (
        <main className="auth-page">
            <section className="auth-card">
                <Link to="/" className="auth-brand">Qubriq</Link>
                <p className="auth-eyebrow">OPERATIONS & DISPATCH</p>
                <h1>Dispatcher Registration</h1>
                <p className="auth-description">
                    Request an Operations & Dispatcher account. Accounts remain pending until approved by an Administrator.
                </p>

                {message && (
                    <div className="auth-success" role="status" style={{ padding: "12px", borderRadius: "10px", background: "#ecfdf5", color: "#065f46", border: "1px solid #a7f3d0", marginBottom: "14px" }}>
                        {message}
                    </div>
                )}

                <form className="auth-form" onSubmit={handleSubmit}>
                    <label>
                        Full Name
                        <input
                            type="text"
                            value={form.fullName}
                            onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                            placeholder="Alex Dispatcher"
                            required
                            maxLength={150}
                        />
                    </label>

                    <label>
                        Work Email
                        <input
                            type="email"
                            value={form.email}
                            onChange={(e) => setForm({ ...form, email: e.target.value })}
                            placeholder="dispatcher@company.com"
                            required
                            maxLength={254}
                        />
                    </label>

                    <label>
                        Phone Number
                        <input
                            type="tel"
                            value={form.phoneNumber}
                            onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })}
                            placeholder="+91 9876543210"
                            required
                            maxLength={30}
                        />
                    </label>

                    <label>
                        Password (12+ chars)
                        <input
                            type="password"
                            value={form.password}
                            onChange={(e) => setForm({ ...form, password: e.target.value })}
                            placeholder="Minimum 12 characters"
                            required
                            minLength={12}
                        />
                    </label>

                    <label>
                        Confirm Password
                        <input
                            type="password"
                            value={form.confirmPassword}
                            onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
                            placeholder="Re-enter password"
                            required
                            minLength={12}
                        />
                    </label>

                    {error && (
                        <div className="auth-error" role="alert">{error}</div>
                    )}

                    <button type="submit" disabled={busy}>
                        {busy ? "Submitting..." : "Submit Dispatcher Request"}
                    </button>
                </form>

                <p className="auth-footer">
                    Already approved? <Link to="/login">Sign in</Link> · <Link to="/signup">Customer signup</Link>
                </p>
                <Link to="/" className="auth-back-link">Back to home</Link>
            </section>
        </main>
    );
}
