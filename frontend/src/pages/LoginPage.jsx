import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { canAccessPath, getRoleHome } from "../routes/roleHome";
import "../styles/auth.css";

function LoginPage() {
    const { login } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);

    async function handleSubmit(event) {
        event.preventDefault();
        setError("");
        setLoading(true);

        try {
            const session = await login(email.trim(), password);
            const sessionRoles = session.user?.roles ?? session.roles ?? [];
            const from = location.state?.from;
            const fromPath = typeof from === "string" ? from : from?.pathname;
            const destination =
                from && canAccessPath(fromPath, sessionRoles)
                    ? from
                    : getRoleHome(sessionRoles);
            navigate(destination, { replace: true });
        } catch (err) {
            setError(err.message || "Unable to sign in.");
        } finally {
            setLoading(false);
        }
    }

    return (
        <main className="auth-page">
            <section className="auth-card">
                <Link to="/" className="auth-brand">
                    Qubriq
                </Link>
                <p className="auth-eyebrow">LOGISTICS OPERATING SYSTEM</p>
                <h1>Welcome back</h1>
                <p className="auth-description">
                    Sign in to access your Qubriq workspace.
                </p>

                <form className="auth-form" onSubmit={handleSubmit}>
                    <label>
                        Email address
                        <input
                            type="email"
                            value={email}
                            onChange={(event) => setEmail(event.target.value)}
                            autoComplete="email"
                            placeholder="name@company.com"
                            required
                        />
                    </label>

                    <label>
                        Password
                        <input
                            type="password"
                            value={password}
                            onChange={(event) => setPassword(event.target.value)}
                            autoComplete="current-password"
                            placeholder="Enter your password"
                            required
                        />
                    </label>

                    {error && (
                        <div className="auth-error" role="alert">
                            {error}
                        </div>
                    )}

                    <button type="submit" disabled={loading}>
                        {loading ? "Signing in..." : "Sign in"}
                    </button>
                </form>

                <p className="auth-footer">
                    Need an account? <Link to="/signup">Sign up</Link> · <Link to="/signup/dispatcher">Dispatcher</Link> · <Link to="/signup/driver">Driver</Link>
                </p>

                <Link to="/" className="auth-back-link">
                    Back to home
                </Link>
            </section>
        </main>
    );
}

export default LoginPage;