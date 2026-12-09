import { useEffect, useState } from "react";
import { customerService } from "../services/customerService";
import "../styles/dashboard.css";
import "../styles/customers.css";

const emptyForm = {
    companyName: "",
    contactName: "",
    email: "",
    phone: "",
    address: "",
    password: ""
};

function getInitials(name) {
    if (!name) return "C";
    return name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() || "")
        .join("");
}

function CustomersPage() {
    const [customers, setCustomers] = useState([]);
    const [search, setSearch] = useState("");
    const [status, setStatus] = useState("");
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [showForm, setShowForm] = useState(false);
    const [editingCustomer, setEditingCustomer] = useState(null);
    const [statusUpdatingId, setStatusUpdatingId] = useState(null);
    const [form, setForm] = useState(emptyForm);
    const [saving, setSaving] = useState(false);
    const [formError, setFormError] = useState("");
    const [success, setSuccess] = useState("");
    const [reloadToken, setReloadToken] = useState(0);

    useEffect(() => {
        let cancelled = false;

        async function loadCustomers() {
            setLoading(true);
            setError("");

            try {
                const result = await customerService.getAll(search, status);
                if (!cancelled) {
                    setCustomers(Array.isArray(result) ? result : []);
                }
            } catch (err) {
                if (!cancelled) {
                    setError(err.message);
                    setCustomers([]);
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        }

        loadCustomers();
        return () => {
            cancelled = true;
        };
    }, [search, status, reloadToken]);

    function openCreateDrawer() {
        setSuccess("");
        setFormError("");
        setEditingCustomer(null);
        setForm(emptyForm);
        setShowForm(true);
    }

    function handleEdit(customer) {
        setEditingCustomer(customer);
        setForm({
            companyName: customer.companyName || "",
            contactName: customer.contactName || "",
            email: customer.email || "",
            phone: customer.phone || "",
            address: customer.address || ""
        });
        setFormError("");
        setSuccess("");
        setShowForm(true);
    }

    async function handleStatusChange(customer) {
        const nextStatus = !customer.isActive;
        const action = nextStatus ? "activate" : "deactivate";

        if (
            !window.confirm(
                `Are you sure you want to ${action} ${customer.companyName}?`
            )
        ) {
            return;
        }

        setStatusUpdatingId(customer.id);
        setSuccess("");
        setError("");

        try {
            await customerService.updateStatus(customer.id, nextStatus);
            setSuccess(
                `${customer.companyName} ${
                    nextStatus ? "activated" : "deactivated"
                } successfully.`
            );
            setReloadToken((value) => value + 1);
        } catch (err) {
            setError(`Unable to update customer status: ${err.message}`);
        } finally {
            setStatusUpdatingId(null);
        }
    }

    function handleInputChange(event) {
        const { name, value } = event.target;
        setForm((current) => ({
            ...current,
            [name]: value
        }));
    }

    function closeForm() {
        if (saving) return;
        setShowForm(false);
        setForm(emptyForm);
        setEditingCustomer(null);
        setFormError("");
    }

    async function handleSubmit(event) {
        event.preventDefault();
        setFormError("");
        setSuccess("");

        const payload = {
            companyName: form.companyName.trim(),
            contactName: form.contactName.trim() || null,
            email: form.email.trim() || null,
            phone: form.phone.trim() || null,
            address: form.address.trim() || null
        };

        if (payload.companyName.length < 2) {
            setFormError("Company name must contain at least 2 characters.");
            return;
        }

        const pwd = (form.password || "").trim();
        if (!editingCustomer && pwd.length > 0) {
            if (!payload.email) {
                setFormError("Email address is required to create a login account.");
                return;
            }
            if (pwd.length < 12 || pwd.length > 128) {
                setFormError("Login password must contain between 12 and 128 characters.");
                return;
            }
        }

        setSaving(true);

        try {
            if (editingCustomer) {
                await customerService.update(editingCustomer.id, payload);
                setSuccess(`${payload.companyName} updated successfully.`);
            } else {
                const created = await customerService.create(payload);
                if (pwd.length > 0 && created?.id) {
                    await customerService.provisionAccount(created.id, {
                        fullName: payload.contactName || payload.companyName,
                        email: payload.email,
                        password: pwd
                    });
                    setSuccess(`${payload.companyName} and login account (${payload.email}) created successfully.`);
                } else {
                    setSuccess(`${payload.companyName} added successfully.`);
                }
            }

            setShowForm(false);
            setForm(emptyForm);
            setEditingCustomer(null);
            setReloadToken((value) => value + 1);
        } catch (err) {
            setFormError(err.message || "Unable to save customer.");
        } finally {
            setSaving(false);
        }
    }

    const totalCount = customers.length;
    const activeCount = customers.filter((c) => c.isActive).length;
    const inactiveCount = customers.filter((c) => !c.isActive).length;
    const withEmailCount = customers.filter((c) => Boolean(c.email)).length;

    return (
        <section className="module-page cm-page">
            <div className="page-heading-row">
                <div>
                    <h1>Customer Management</h1>
                    <p>
                        Manage shipper accounts, primary contacts, and billing
                        locations.
                    </p>
                </div>

                <div className="page-actions">
                    <button
                        type="button"
                        className="button-secondary"
                        onClick={() => setReloadToken((v) => v + 1)}
                        disabled={loading}
                    >
                        Refresh
                    </button>
                    <button
                        type="button"
                        className="button-primary"
                        onClick={openCreateDrawer}
                    >
                        + Add Customer
                    </button>
                </div>
            </div>

            {success && (
                <div className="cm-alert cm-alert-success" role="status">
                    <span>{success}</span>
                    <button
                        type="button"
                        className="cm-alert-dismiss"
                        onClick={() => setSuccess("")}
                        aria-label="Dismiss notification"
                    >
                        ✕
                    </button>
                </div>
            )}

            {/* KPI Summary Row */}
            <div className="cm-kpi-strip">
                <div className="dashboard-card cm-kpi-card">
                    <span className="cm-kpi-label">Total Accounts</span>
                    <strong className="cm-kpi-value">{totalCount}</strong>
                    <span className="cm-kpi-sub">Current filter view</span>
                </div>
                <div className="dashboard-card cm-kpi-card">
                    <span className="cm-kpi-label">Active Shippers</span>
                    <strong className="cm-kpi-value cm-text-green">
                        {activeCount}
                    </strong>
                    <span className="cm-kpi-sub">Eligible for bookings</span>
                </div>
                <div className="dashboard-card cm-kpi-card">
                    <span className="cm-kpi-label">Inactive Accounts</span>
                    <strong className="cm-kpi-value cm-text-muted">
                        {inactiveCount}
                    </strong>
                    <span className="cm-kpi-sub">Suspended or archived</span>
                </div>
                <div className="dashboard-card cm-kpi-card">
                    <span className="cm-kpi-label">Verified Email</span>
                    <strong className="cm-kpi-value cm-text-blue">
                        {withEmailCount}
                    </strong>
                    <span className="cm-kpi-sub">Direct contact available</span>
                </div>
            </div>

            {/* Directory Card */}
            <div className="dashboard-card cm-card">
                <div className="cm-toolbar">
                    <div className="cm-search-box">
                        <svg
                            width="15"
                            height="15"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                        >
                            <circle cx="11" cy="11" r="8" />
                            <line x1="21" y1="21" x2="16.65" y2="16.65" />
                        </svg>
                        <input
                            type="search"
                            placeholder="Search by company, contact person, or email..."
                            aria-label="Search customers"
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                        />
                    </div>

                    <div className="cm-filter-pills" role="tablist">
                        {[
                            { value: "", label: "All Customers" },
                            { value: "true", label: "Active" },
                            { value: "false", label: "Inactive" }
                        ].map((tab) => (
                            <button
                                key={tab.label}
                                type="button"
                                role="tab"
                                aria-selected={status === tab.value}
                                className={`cm-pill ${
                                    status === tab.value ? "active" : ""
                                }`}
                                onClick={() => setStatus(tab.value)}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>
                </div>

                {error && (
                    <div className="cm-alert cm-alert-error" role="alert">
                        Unable to load customers: {error}
                    </div>
                )}

                {loading && (
                    <div className="dashboard-empty cm-empty-state">
                        Loading customers...
                    </div>
                )}

                {!loading && !error && customers.length === 0 && (
                    <div className="dashboard-empty cm-empty-state">
                        <div className="cm-empty-icon" aria-hidden="true">
                            🏢
                        </div>
                        <strong>No customers found</strong>
                        <span>
                            {search || status !== ""
                                ? "Try clearing your search query or switching status filters."
                                : "Add your first shipper account to begin creating bookings."}
                        </span>
                        <button
                            type="button"
                            className="button-primary"
                            onClick={openCreateDrawer}
                        >
                            + Add Customer
                        </button>
                    </div>
                )}

                {!loading && !error && customers.length > 0 && (
                    <div className="activity-table-wrap">
                        <table className="activity-table cm-table">
                            <thead>
                                <tr>
                                    <th>Company</th>
                                    <th>Primary Contact</th>
                                    <th>Email & Phone</th>
                                    <th>Location</th>
                                    <th>Status</th>
                                    <th>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {customers.map((customer) => (
                                    <tr key={customer.id}>
                                        <td>
                                            <div className="cm-company-cell">
                                                <span className="cm-avatar">
                                                    {getInitials(
                                                        customer.companyName
                                                    )}
                                                </span>
                                                <div className="cm-company-meta">
                                                    <strong>
                                                        {customer.companyName}
                                                    </strong>
                                                    <small>
                                                        ID #{customer.id}
                                                    </small>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="cm-contact-cell">
                                            {customer.contactName || "—"}
                                        </td>
                                        <td>
                                            <div className="cm-contact-stack">
                                                <span>
                                                    {customer.email || "—"}
                                                </span>
                                                <small>
                                                    {customer.phone ||
                                                        "No phone"}
                                                </small>
                                            </div>
                                        </td>
                                        <td
                                            className="cm-address-cell"
                                            title={customer.address || ""}
                                        >
                                            {customer.address || "—"}
                                        </td>
                                        <td>
                                            <span
                                                className={
                                                    customer.isActive
                                                        ? "cm-badge cm-badge-active"
                                                        : "cm-badge cm-badge-inactive"
                                                }
                                            >
                                                {customer.isActive
                                                    ? "Active"
                                                    : "Inactive"}
                                            </span>
                                        </td>
                                        <td>
                                            <div className="cm-row-actions">
                                                <button
                                                    type="button"
                                                    className="cm-action-btn edit"
                                                    onClick={() =>
                                                        handleEdit(customer)
                                                    }
                                                >
                                                    Edit
                                                </button>
                                                <button
                                                    type="button"
                                                    className={`cm-action-btn ${
                                                        customer.isActive
                                                            ? "deactivate"
                                                            : "activate"
                                                    }`}
                                                    disabled={
                                                        statusUpdatingId ===
                                                        customer.id
                                                    }
                                                    onClick={() =>
                                                        handleStatusChange(
                                                            customer
                                                        )
                                                    }
                                                >
                                                    {statusUpdatingId ===
                                                    customer.id
                                                        ? "Updating..."
                                                        : customer.isActive
                                                        ? "Deactivate"
                                                        : "Activate"}
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                {!loading && !error && customers.length > 0 && (
                    <div className="cm-footer">
                        Showing {customers.length} customer account
                        {customers.length === 1 ? "" : "s"}
                    </div>
                )}
            </div>

            {/* Slide-Over Add / Edit Customer Drawer */}
            {showForm && (
                <div
                    className="cm-drawer-backdrop"
                    onMouseDown={(event) => {
                        if (event.target === event.currentTarget) closeForm();
                    }}
                >
                    <section
                        className="cm-drawer"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="customer-modal-title"
                    >
                        <div className="cm-drawer-header">
                            <div>
                                <h2 id="customer-modal-title">
                                    {editingCustomer
                                        ? "Edit Customer"
                                        : "Add Customer"}
                                </h2>
                                <p>
                                    {editingCustomer
                                        ? `Update account details for ${editingCustomer.companyName}.`
                                        : "Register a new shipper organization and primary contact."}
                                </p>
                            </div>

                            <button
                                type="button"
                                className="cm-close-btn"
                                onClick={closeForm}
                                disabled={saving}
                                aria-label="Close form"
                            >
                                ✕
                            </button>
                        </div>

                        <form className="cm-drawer-form" onSubmit={handleSubmit}>
                            <div className="cm-drawer-body">
                                <div className="cm-section">
                                    <h3>1. Organization Details</h3>

                                    <div className="cm-grid-2">
                                        <label className="cm-field cm-span-2">
                                            <span>
                                                Company Name <em>*</em>
                                            </span>
                                            <input
                                                name="companyName"
                                                value={form.companyName}
                                                onChange={handleInputChange}
                                                placeholder="e.g. Southern Auto Components Ltd"
                                                minLength={2}
                                                maxLength={200}
                                                required
                                                autoFocus
                                            />
                                        </label>

                                        <label className="cm-field cm-span-2">
                                            <span>Registered Address</span>
                                            <textarea
                                                name="address"
                                                value={form.address}
                                                onChange={handleInputChange}
                                                placeholder="Street address, industrial estate, city, state"
                                                maxLength={500}
                                                rows={3}
                                            />
                                        </label>
                                    </div>
                                </div>

                                <div className="cm-section">
                                    <h3>2. Primary Contact</h3>

                                    <div className="cm-grid-2">
                                        <label className="cm-field cm-span-2">
                                            <span>Contact Person</span>
                                            <input
                                                name="contactName"
                                                value={form.contactName}
                                                onChange={handleInputChange}
                                                placeholder="Full name of logistics coordinator"
                                                maxLength={150}
                                            />
                                        </label>

                                        <label className="cm-field">
                                            <span>Email Address</span>
                                            <input
                                                type="email"
                                                name="email"
                                                value={form.email}
                                                onChange={handleInputChange}
                                                placeholder="logistics@company.com"
                                                maxLength={254}
                                            />
                                        </label>

                                        <label className="cm-field">
                                            <span>Phone Number</span>
                                            <input
                                                type="tel"
                                                name="phone"
                                                value={form.phone}
                                                onChange={handleInputChange}
                                                placeholder="+91 98400 00000"
                                                maxLength={30}
                                            />
                                        </label>

                                        {!editingCustomer && (
                                            <label className="cm-field">
                                                <span>Login Password (Optional, 12+ chars)</span>
                                                <input
                                                    type="password"
                                                    name="password"
                                                    value={form.password || ""}
                                                    onChange={handleInputChange}
                                                    placeholder="Set password to enable portal login"
                                                    minLength={12}
                                                    maxLength={128}
                                                />
                                            </label>
                                        )}
                                    </div>
                                </div>

                                {formError && (
                                    <div
                                        className="cm-alert cm-alert-error"
                                        role="alert"
                                    >
                                        {formError}
                                    </div>
                                )}
                            </div>

                            <div className="cm-drawer-footer">
                                <button
                                    type="button"
                                    className="button-secondary"
                                    onClick={closeForm}
                                    disabled={saving}
                                >
                                    Cancel
                                </button>

                                <button
                                    type="submit"
                                    className="button-primary"
                                    disabled={saving}
                                >
                                    {saving
                                        ? "Saving..."
                                        : editingCustomer
                                        ? "Update Customer"
                                        : "Save Customer"}
                                </button>
                            </div>
                        </form>
                    </section>
                </div>
            )}
        </section>
    );
}

export default CustomersPage;