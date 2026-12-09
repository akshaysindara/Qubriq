import { useCallback, useEffect, useState } from "react";
import { adminService } from "../services/adminService";
import { registrationService } from "../services/registrationService";
import { bookingService } from "../services/bookingService";
import "../styles/dashboard.css";
import "../styles/admin-settings.css";

const POLICY_DEFAULTS = {
    publicRegistrationEnabled: true,
    bookingCustomerSignupEnabled: true,
    finalRecipientSignupEnabled: false,
    requireAdminApproval: false,
    activatePublicAccountsImmediately: true,
    adminAccountCreationEnabled: true
};

const POLICY_FIELDS = [
    ["publicRegistrationEnabled", "Allow public registration"],
    ["bookingCustomerSignupEnabled", "Booking Customer signup"],
    ["finalRecipientSignupEnabled", "Final Recipient signup"],
    ["requireAdminApproval", "Require Admin approval"],
    ["activatePublicAccountsImmediately", "Activate public accounts immediately"],
    ["adminAccountCreationEnabled", "Allow Admin account creation"]
];

const ROLE_FILTERS = ["All", "Admin", "OperationsDispatcher", "BookingCustomer", "ShipmentRecipient"];

export default function AdminSettingsPage() {
    const [tab, setTab] = useState("users");
    const [error, setError] = useState("");
    const [message, setMessage] = useState("");
    const [busy, setBusy] = useState(false);

    // Users
    const [users, setUsers] = useState([]);
    const [roleFilter, setRoleFilter] = useState("All");
    const [userSearch, setUserSearch] = useState("");
    const [editingUser, setEditingUser] = useState(null);
    const [userActivity, setUserActivity] = useState(null);

    // Analytics
    const [analytics, setAnalytics] = useState(null);
    const [dateRange, setDateRange] = useState({ from: "", to: "" });

    // Finance
    const [finance, setFinance] = useState(null);
    const [shipments, setShipments] = useState([]);
    const [invoiceForm, setInvoiceForm] = useState({ shipmentId: "", amountInr: "" });

    // Registration & Approvals
    const [policy, setPolicy] = useState(POLICY_DEFAULTS);
    const [pending, setPending] = useState([]);

    const loadTab = useCallback(async () => {
        setError("");
        try {
            if (tab === "users") {
                const list = await adminService.getUsers(roleFilter, userSearch);
                setUsers(Array.isArray(list) ? list : []);
            } else if (tab === "analytics") {
                const data = await adminService.getAnalytics(
                    dateRange.from ? new Date(dateRange.from).toISOString() : "",
                    dateRange.to ? new Date(dateRange.to).toISOString() : ""
                );
                setAnalytics(data);
            } else if (tab === "finance") {
                const [fin, bk] = await Promise.all([
                    adminService.getFinance(),
                    bookingService.getAll("", "All").catch(() => [])
                ]);
                setFinance(fin);
                setShipments(Array.isArray(bk) ? bk : []);
            } else if (tab === "registration") {
                const [p, u] = await Promise.all([
                    registrationService.adminPolicy(),
                    registrationService.pending()
                ]);
                setPolicy(Object.fromEntries(POLICY_FIELDS.map(([k]) => [k, Boolean(p[k])])));
                setPending(u || []);
            }
        } catch (err) {
            setError(err.message || "Unable to load administration data.");
        }
    }, [tab, roleFilter, userSearch, dateRange]);

    useEffect(() => {
        loadTab();
    }, [loadTab]);

    return (
        <section className="module-page as-page">
            <div className="page-heading-row" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
                <div>
                    <h1>Admin Control & Settings</h1>
                    <p>Manage platform users, real-time analytics, finance, registration policies, and PDF documentation.</p>
                </div>
                <button
                    type="button"
                    className="button-primary"
                    disabled={busy}
                    onClick={async () => {
                        setBusy(true);
                        setError("");
                        try {
                            await adminService.downloadCompleteReportPdf();
                            setMessage("Complete Qubriq Report PDF exported.");
                        } catch (err) {
                            setError(err.message);
                        } finally {
                            setBusy(false);
                        }
                    }}
                >
                    Export Complete Qubriq Report (PDF)
                </button>
            </div>

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "16px" }}>
                {[
                    ["users", "User Management"],
                    ["analytics", "Analytics"],
                    ["finance", "Finance"],
                    ["registration", "Approvals & Policy"]
                ].map(([key, label]) => (
                    <button
                        key={key}
                        type="button"
                        className={tab === key ? "button-primary" : "button-secondary"}
                        onClick={() => setTab(key)}
                    >
                        {label}
                    </button>
                ))}
            </div>

            {message && <div className="bk-alert bk-alert-success" style={{ marginBottom: "12px" }} role="status">{message}</div>}
            {error && <div className="bk-alert bk-alert-error" style={{ marginBottom: "12px" }} role="alert">{error}</div>}

            {tab === "users" && (
                <div className="dashboard-card" style={{ padding: "18px" }}>
                    <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginBottom: "14px", alignItems: "center" }}>
                        <input
                            type="search"
                            placeholder="Search name, email, or phone..."
                            value={userSearch}
                            onChange={(e) => setUserSearch(e.target.value)}
                            style={{ flex: 1, minWidth: "200px", padding: "8px 12px", borderRadius: "8px", border: "1px solid #cbd5e1" }}
                        />
                        {ROLE_FILTERS.map((r) => (
                            <button
                                key={r}
                                type="button"
                                className={roleFilter === r ? "button-primary" : "button-secondary"}
                                onClick={() => setRoleFilter(r)}
                            >
                                {r}
                            </button>
                        ))}
                    </div>

                    <div className="activity-table-wrap">
                        <table className="activity-table">
                            <thead>
                                <tr>
                                    <th>Name</th>
                                    <th>Email</th>
                                    <th>Phone</th>
                                    <th>Role</th>
                                    <th>Organization</th>
                                    <th>Status</th>
                                    <th>Last Login</th>
                                    <th>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {users.map((u) => (
                                    <tr key={u.id}>
                                        <td><strong>{u.fullName}</strong></td>
                                        <td>{u.email}</td>
                                        <td>{u.phoneNumber || "—"}</td>
                                        <td>{(u.roles || []).join(", ")}</td>
                                        <td>{u.organization || "—"}</td>
                                        <td>
                                            <span className={`as-badge ${u.isActive ? "as-badge-green" : u.requiresAdminApproval ? "as-badge-amber" : "as-badge-red"}`}>
                                                {u.isActive ? "Active" : u.requiresAdminApproval ? "Pending Approval" : "Inactive"}
                                            </span>
                                        </td>
                                        <td>{u.lastLoginAtUtc ? new Date(u.lastLoginAtUtc).toLocaleString() : "Never"}</td>
                                        <td className="as-actions-cell">
                                            <button
                                                type="button"
                                                className="button-secondary as-btn-sm"
                                                onClick={async () => {
                                                    setError("");
                                                    try {
                                                        await adminService.updateUserStatus(u.id, !u.isActive);
                                                        setMessage(`Account ${!u.isActive ? "activated" : "deactivated"}.`);
                                                        await loadTab();
                                                    } catch (err) {
                                                        setError(err.message);
                                                    }
                                                }}
                                            >
                                                {u.isActive ? "Deactivate" : "Activate"}
                                            </button>
                                            <button
                                                type="button"
                                                className="button-secondary"
                                                onClick={() => setEditingUser({ id: u.id, fullName: u.fullName, phoneNumber: u.phoneNumber || "" })}
                                            >
                                                Edit
                                            </button>
                                            <button
                                                type="button"
                                                className="button-secondary"
                                                onClick={async () => {
                                                    const np = window.prompt(`Enter new temporary password for ${u.email} (min 12 chars):`);
                                                    if (!np) return;
                                                    try {
                                                        const res = await adminService.resetUserPassword(u.id, np);
                                                        setMessage(res.message);
                                                    } catch (err) {
                                                        setError(err.message);
                                                    }
                                                }}
                                            >
                                                Reset Password
                                            </button>
                                            <button
                                                type="button"
                                                className="button-secondary"
                                                onClick={async () => {
                                                    try {
                                                        const act = await adminService.getUserActivity(u.id);
                                                        setUserActivity({ user: u, ...act });
                                                    } catch (err) {
                                                        setError(err.message);
                                                    }
                                                }}
                                            >
                                                Shipments
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {editingUser && (
                        <form
                            style={{ marginTop: "14px", padding: "12px", background: "#f8fafc", borderRadius: "8px", display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "flex-end" }}
                            onSubmit={async (e) => {
                                e.preventDefault();
                                try {
                                    await adminService.updateUser(editingUser.id, {
                                        fullName: editingUser.fullName,
                                        phoneNumber: editingUser.phoneNumber
                                    });
                                    setMessage("User profile updated.");
                                    setEditingUser(null);
                                    await loadTab();
                                } catch (err) {
                                    setError(err.message);
                                }
                            }}
                        >
                            <label>Full Name <input value={editingUser.fullName} onChange={(e) => setEditingUser({ ...editingUser, fullName: e.target.value })} required /></label>
                            <label>Phone <input value={editingUser.phoneNumber} onChange={(e) => setEditingUser({ ...editingUser, phoneNumber: e.target.value })} /></label>
                            <button type="submit" className="button-primary">Save</button>
                            <button type="button" className="button-secondary" onClick={() => setEditingUser(null)}>Cancel</button>
                        </form>
                    )}

                    {userActivity && (
                        <div style={{ marginTop: "14px", padding: "12px", background: "#f8fafc", borderRadius: "8px" }}>
                            <div style={{ display: "flex", justifyContent: "space-between" }}>
                                <strong>Shipments for {userActivity.user.fullName}</strong>
                                <button type="button" className="button-secondary" onClick={() => setUserActivity(null)}>Close</button>
                            </div>
                            <p style={{ fontSize: "13px" }}>
                                Customer Shipments: {userActivity.customerShipments.length} · Recipient Shipments: {userActivity.recipientShipments.length}
                            </p>
                        </div>
                    )}
                </div>
            )}

            {tab === "analytics" && analytics && (
                <div className="dashboard-card" style={{ padding: "18px" }}>
                    <div style={{ display: "flex", gap: "10px", marginBottom: "16px", flexWrap: "wrap", alignItems: "flex-end" }}>
                        <label>From <input type="date" value={dateRange.from} onChange={(e) => setDateRange({ ...dateRange, from: e.target.value })} /></label>
                        <label>To <input type="date" value={dateRange.to} onChange={(e) => setDateRange({ ...dateRange, to: e.target.value })} /></label>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "12px", marginBottom: "18px" }}>
                        {[
                            ["Total Users", `${analytics.totalUsers} (${analytics.activeUsers} active / ${analytics.inactiveUsers} inactive)`],
                            ["Total Shipments", analytics.totalShipments],
                            ["Delivered", analytics.deliveredShipments],
                            ["In-Transit", analytics.inTransitShipments],
                            ["Delayed", analytics.delayedShipments],
                            ["Vehicles", `${analytics.availableVehicles} / ${analytics.totalVehicles} available`],
                            ["Active Drivers", analytics.activeDrivers],
                            ["Hub Utilization", `${analytics.hubUtilizationPercent}%`],
                            ["On-Time Performance", `${analytics.deliveryPerformancePercent}%`]
                        ].map(([label, val]) => (
                            <div key={label} style={{ padding: "12px", border: "1px solid #e2e8f0", borderRadius: "10px", background: "#f8fafc" }}>
                                <div style={{ fontSize: "12px", color: "#64748b" }}>{label}</div>
                                <strong style={{ fontSize: "18px" }}>{val}</strong>
                            </div>
                        ))}
                    </div>
                    <h3>Shipment Status Distribution</h3>
                    <div style={{ display: "grid", gap: "8px" }}>
                        {(analytics.statusBreakdown || []).map((s) => (
                            <div key={s.status} style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                                <span style={{ width: "120px", fontSize: "13px" }}>{s.status}</span>
                                <div style={{ flex: 1, background: "#e2e8f0", borderRadius: "6px", height: "12px", overflow: "hidden" }}>
                                    <div style={{ width: `${Math.min(100, analytics.totalShipments ? (s.count / analytics.totalShipments) * 100 : 0)}%`, background: "#0284c7", height: "100%" }} />
                                </div>
                                <strong>{s.count}</strong>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {tab === "finance" && finance && (
                <div className="dashboard-card" style={{ padding: "18px", display: "grid", gap: "16px" }}>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "12px" }}>
                        <div style={{ padding: "12px", border: "1px solid #e2e8f0", borderRadius: "10px" }}><div style={{ fontSize: "12px" }}>Total Revenue</div><strong>₹{Number(finance.totalShipmentRevenueInr || 0).toLocaleString("en-IN")}</strong></div>
                        <div style={{ padding: "12px", border: "1px solid #e2e8f0", borderRadius: "10px" }}><div style={{ fontSize: "12px" }}>Completed Payments</div><strong>₹{Number(finance.completedPaymentsInr || 0).toLocaleString("en-IN")}</strong></div>
                        <div style={{ padding: "12px", border: "1px solid #e2e8f0", borderRadius: "10px" }}><div style={{ fontSize: "12px" }}>Pending Payments</div><strong>₹{Number(finance.pendingPaymentsInr || 0).toLocaleString("en-IN")}</strong></div>
                        <div style={{ padding: "12px", border: "1px solid #e2e8f0", borderRadius: "10px" }}><div style={{ fontSize: "12px" }}>Outstanding Invoices</div><strong>{finance.outstandingInvoicesCount}</strong></div>
                    </div>

                    <form
                        style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "flex-end", padding: "12px", background: "#f8fafc", borderRadius: "8px" }}
                        onSubmit={async (e) => {
                            e.preventDefault();
                            try {
                                await adminService.createInvoice({ shipmentId: Number(invoiceForm.shipmentId), amountInr: Number(invoiceForm.amountInr) });
                                setMessage("Invoice created.");
                                setInvoiceForm({ shipmentId: "", amountInr: "" });
                                await loadTab();
                            } catch (err) {
                                setError(err.message);
                            }
                        }}
                    >
                        <label>
                            Shipment
                            <select value={invoiceForm.shipmentId} onChange={(e) => setInvoiceForm({ ...invoiceForm, shipmentId: e.target.value })} required>
                                <option value="">Select shipment</option>
                                {shipments.map((s) => <option key={s.id} value={s.id}>{s.trackingNumber} — {s.customerName}</option>)}
                            </select>
                        </label>
                        <label>
                            Amount (INR)
                            <input type="number" step="0.01" min="1" value={invoiceForm.amountInr} onChange={(e) => setInvoiceForm({ ...invoiceForm, amountInr: e.target.value })} required />
                        </label>
                        <button type="submit" className="button-primary">Issue Invoice</button>
                    </form>

                    <h3>Invoices & Shipment Charges</h3>
                    <div className="activity-table-wrap">
                        <table className="activity-table">
                            <thead><tr><th>Invoice #</th><th>Tracking ID</th><th>Customer</th><th>Billed</th><th>Paid</th><th>Status</th><th>Action</th></tr></thead>
                            <tbody>
                                {(finance.shipmentCharges || []).map((inv) => (
                                    <tr key={inv.id}>
                                        <td><strong>{inv.invoiceNumber}</strong></td>
                                        <td>{inv.trackingNumber}</td>
                                        <td>{inv.customerName}</td>
                                        <td>₹{Number(inv.amountInr).toLocaleString("en-IN")}</td>
                                        <td>₹{Number(inv.paidInr).toLocaleString("en-IN")}</td>
                                        <td>{inv.status}</td>
                                        <td>
                                            {inv.status !== "Paid" && (
                                                <button
                                                    type="button"
                                                    className="button-secondary"
                                                    onClick={async () => {
                                                        const ref = window.prompt("Enter payment transaction reference:");
                                                        if (!ref) return;
                                                        try {
                                                            await adminService.recordPayment(inv.id, {
                                                                amountInr: inv.amountInr - inv.paidInr,
                                                                paymentMethod: "BankTransfer",
                                                                transactionReference: ref
                                                            });
                                                            setMessage("Payment recorded.");
                                                            await loadTab();
                                                        } catch (err) {
                                                            setError(err.message);
                                                        }
                                                    }}
                                                >
                                                    Mark Paid
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                                {!(finance.shipmentCharges || []).length && (
                                    <tr><td colSpan="7" style={{ textAlign: "center", padding: "14px" }}>No invoices recorded in the database yet.</td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {tab === "registration" && (
                <div style={{ display: "grid", gap: "18px" }}>
                    <form
                        className="dashboard-card"
                        style={{ padding: "18px" }}
                        onSubmit={async (e) => {
                            e.preventDefault();
                            setBusy(true);
                            try {
                                await registrationService.savePolicy(policy);
                                setMessage("Registration policy saved.");
                                await loadTab();
                            } catch (err) {
                                setError(err.message);
                            } finally {
                                setBusy(false);
                            }
                        }}
                    >
                        <h2>Registration Policy</h2>
                        <div style={{ display: "grid", gap: "12px", margin: "16px 0" }}>
                            {POLICY_FIELDS.map(([key, label]) => (
                                <label key={key} style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                                    <input type="checkbox" checked={policy[key]} onChange={(e) => setPolicy((p) => ({ ...p, [key]: e.target.checked }))} />
                                    <strong>{label}</strong>
                                </label>
                            ))}
                        </div>
                        <button className="button-primary" disabled={busy}>{busy ? "Saving..." : "Save settings"}</button>
                    </form>

                    <div className="dashboard-card" style={{ padding: "18px" }}>
                        <h2>Pending Account Approvals (Dispatchers & Customers)</h2>
                        {pending.length === 0 ? (
                            <p>No inactive accounts awaiting approval.</p>
                        ) : (
                            <div className="activity-table-wrap">
                                <table className="activity-table">
                                    <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Created</th><th></th></tr></thead>
                                    <tbody>
                                        {pending.map((u) => (
                                            <tr key={u.id}>
                                                <td>{u.fullName}</td>
                                                <td>{u.email}</td>
                                                <td>{(u.roles || []).join(", ")}</td>
                                                <td>{new Date(u.createdAtUtc).toLocaleString()}</td>
                                                <td>
                                                    <button
                                                        type="button"
                                                        className="button-primary"
                                                        onClick={async () => {
                                                            try {
                                                                await registrationService.approve(u.id);
                                                                setMessage("Account approved.");
                                                                await loadTab();
                                                            } catch (err) {
                                                                setError(err.message);
                                                            }
                                                        }}
                                                    >
                                                        Approve
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </section>
    );
}
