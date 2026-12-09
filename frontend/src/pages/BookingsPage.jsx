import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { bookingService } from "../services/bookingService";
import { dispatcherService } from "../services/dispatcherService";
import { fleetService } from "../services/fleetService";
import { loadOptimizationService } from "../services/loadOptimizationService";
import { useAuth } from "../context/AuthContext";
import { evaluateCorridorMatch } from "../utils/corridorMatcher";
import "../styles/dashboard.css";
import "../styles/bookings.css";

const STANDARD_HUBS = [
    "Bengaluru",
    "Chennai",
    "Coimbatore",
    "Hyderabad",
    "Kochi",
    "Madurai",
    "Mumbai",
    "Trichy"
];

const CUSTOM_HUBS_STORAGE_KEY = "qubriq_custom_hubs";

function readStoredHubs() {
    try {
        const raw = window.localStorage.getItem(CUSTOM_HUBS_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function saveCustomHubs(newHubs) {
    try {
        const existing = readStoredHubs();
        const normalizedExisting = new Set(existing.map((h) => h.toLowerCase()));
        const merged = [...existing];

        newHubs.forEach((hub) => {
            const clean = (hub || "").trim();
            if (clean && !normalizedExisting.has(clean.toLowerCase())) {
                normalizedExisting.add(clean.toLowerCase());
                merged.push(clean);
            }
        });

        window.localStorage.setItem(CUSTOM_HUBS_STORAGE_KEY, JSON.stringify(merged));
        return merged;
    } catch {
        return readStoredHubs();
    }
}

const emptyForm = {
    customerId: "",
    origin: "",
    customOrigin: "",
    destination: "",
    customDestination: "",
    cargoName: "",
    cargoCategory: "",
    packageCount: "1",
    totalWeightKg: "",
    lengthCm: "",
    widthCm: "",
    heightCm: "",
    isFragile: false,
    specialHandlingRequirements: "",
    priority: "Normal",
    pickupDate: "",
    expectedDeliveryDate: "",
    deliveryTimeWindow: "",
    additionalInstructions: "",
    status: "Confirmed"
};

function formatDate(value) {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleDateString([], {
        day: "2-digit",
        month: "short",
        year: "numeric"
    });
}

function statusBadgeClass(status) {
    const normalized = (status || "").toLowerCase();
    if (
        normalized === "confirmed" ||
        normalized === "assigned" ||
        normalized === "intransit" ||
        normalized === "in transit" ||
        normalized === "delivered"
    ) {
        return "bk-badge bk-badge-confirmed";
    }
    if (normalized === "draft") return "bk-badge bk-badge-draft";
    if (normalized === "cancelled" || normalized === "rejected") {
        return "bk-badge bk-badge-danger";
    }
    return "bk-badge bk-badge-neutral";
}

function formatBookingStatusLabel(status, assignedVehicle) {
    const raw = (status || "").trim();
    const normalized = raw.toLowerCase();

    let displayStatus = raw || "Unknown";
    if (normalized === "intransit" || normalized === "in transit") {
        displayStatus = "In Transit";
    }

    if (
        assignedVehicle &&
        (normalized === "assigned" ||
            normalized === "intransit" ||
            normalized === "in transit")
    ) {
        return `${displayStatus} (${assignedVehicle})`;
    }

    return displayStatus;
}

function priorityBadgeClass(priority) {
    const normalized = (priority || "").toLowerCase();
    if (normalized === "urgent") return "bk-priority bk-priority-urgent";
    if (normalized === "high") return "bk-priority bk-priority-high";
    if (normalized === "low") return "bk-priority bk-priority-low";
    return "bk-priority bk-priority-normal";
}

function BookingsPage() {
    const location = useLocation();
    const navigate = useNavigate();
    const { hasRole } = useAuth();

    const isBookingCustomer = hasRole("BookingCustomer");
    const canSelectCustomer =
        hasRole("Admin") || hasRole("OperationsDispatcher");
    const bookingBasePath = isBookingCustomer
        ? "/customer/bookings"
        : "/app/bookings";

    const [bookings, setBookings] = useState([]);
    const [activeAssignments, setActiveAssignments] = useState([]);
    const [storedHubs, setStoredHubs] = useState(() => readStoredHubs());
    const [customers, setCustomers] = useState([]);
    const [search, setSearch] = useState("");
    const [status, setStatus] = useState("All");
    const [loading, setLoading] = useState(true);
    const [customersLoading, setCustomersLoading] = useState(false);
    const [loadError, setLoadError] = useState("");
    const [actionError, setActionError] = useState("");
    const [customerError, setCustomerError] = useState("");
    const [showForm, setShowForm] = useState(
        location.pathname.endsWith("/new")
    );
    const [form, setForm] = useState(emptyForm);
    const [consolidateTarget, setConsolidateTarget] = useState("");
    const [receiverMode, setReceiverMode] = useState("manual");
    const [manualReceivers, setManualReceivers] = useState([
        { fullName: "", email: "", phoneNumber: "", packageCount: "1", trackingNumber: "" }
    ]);
    const [csvParse, setCsvParse] = useState({ valid: [], invalid: [], headerError: "" });
    const [allowPartialCsv, setAllowPartialCsv] = useState(false);
    const [saving, setSaving] = useState(false);
    const [formError, setFormError] = useState("");
    const [success, setSuccess] = useState("");
    const [reloadToken, setReloadToken] = useState(0);

    useEffect(() => {
        setShowForm(location.pathname.endsWith("/new"));
    }, [location.pathname]);

    useEffect(() => {
        let cancelled = false;

        async function loadData() {
            setLoading(true);
            setLoadError("");

            try {
                const [bookingResult, assignmentResult, fleetAssignmentResult] = await Promise.all([
                    bookingService.getAll(search, status),
                    canSelectCustomer
                        ? loadOptimizationService
                              .getAssignedShipments()
                              .catch(() => [])
                        : Promise.resolve([]),
                    canSelectCustomer
                        ? fleetService.getAssignments().catch(() => [])
                        : Promise.resolve([])
                ]);

                if (!cancelled) {
                    const bookingList = Array.isArray(bookingResult)
                        ? bookingResult
                        : [];
                    const assignmentList = Array.isArray(assignmentResult)
                        ? assignmentResult
                        : [];
                    const fleetList = Array.isArray(fleetAssignmentResult)
                        ? fleetAssignmentResult
                        : [];

                    const inTransitVehicles = new Set(
                        fleetList
                            .filter((fa) => fa.isInTransit && fa.vehicle)
                            .map((fa) => String(fa.vehicle).trim())
                    );

                    const preDispatchAssignments = assignmentList.filter((a) => {
                        const st = String(a.shipmentStatus || "").toLowerCase();
                        return (
                            st !== "intransit" &&
                            st !== "in transit" &&
                            st !== "delivered" &&
                            st !== "cancelled" &&
                            !inTransitVehicles.has(String(a.registrationNumber || "").trim())
                        );
                    });

                    setBookings(bookingList);
                    setActiveAssignments(preDispatchAssignments);

                    const discoveredHubs = [];
                    bookingList.forEach((b) => {
                        if (b.pickupLocation) discoveredHubs.push(b.pickupLocation);
                        if (b.deliveryLocation) discoveredHubs.push(b.deliveryLocation);
                    });
                    preDispatchAssignments.forEach((a) => {
                        if (a.origin) discoveredHubs.push(a.origin);
                        if (a.destination) discoveredHubs.push(a.destination);
                    });
                    if (discoveredHubs.length > 0) {
                        setStoredHubs(saveCustomHubs(discoveredHubs));
                    }
                }
            } catch (err) {
                if (!cancelled) {
                    setBookings([]);
                    setLoadError(err.message || "Unable to load bookings.");
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        }

        loadData();
        return () => {
            cancelled = true;
        };
    }, [search, status, reloadToken, canSelectCustomer]);

    useEffect(() => {
        if (!showForm || !canSelectCustomer) {
            setCustomers([]);
            setCustomerError("");
            setCustomersLoading(false);
            return;
        }

        let cancelled = false;

        async function loadCustomers() {
            setCustomersLoading(true);
            setCustomerError("");

            try {
                const result = await bookingService.getCustomers();
                if (!cancelled) {
                    setCustomers(Array.isArray(result) ? result : []);
                }
            } catch (err) {
                if (!cancelled) {
                    setCustomers([]);
                    setCustomerError(
                        err.message || "Unable to load active customers."
                    );
                }
            } finally {
                if (!cancelled) setCustomersLoading(false);
            }
        }

        loadCustomers();
        return () => {
            cancelled = true;
        };
    }, [showForm, canSelectCustomer]);

    const hubOptions = useMemo(() => {
        const seen = new Set();
        const list = [];

        [...STANDARD_HUBS, ...storedHubs].forEach((hub) => {
            const clean = (hub || "").trim();
            if (!clean) return;
            const key = clean.toLowerCase();
            if (!seen.has(key)) {
                seen.add(key);
                list.push(clean);
            }
        });

        return list.sort((a, b) => a.localeCompare(b));
    }, [storedHubs]);

    const resolvedOrigin =
        form.origin === "__OTHER__" ? form.customOrigin.trim() : form.origin.trim();
    const resolvedDestination =
        form.destination === "__OTHER__"
            ? form.customDestination.trim()
            : form.destination.trim();

    const matchingVehiclesForForm = useMemo(() => {
        if (!resolvedDestination) return [];
        return activeAssignments
            .map((a) => ({
                assignment: a,
                match: evaluateCorridorMatch(
                    a.origin,
                    a.destination,
                    resolvedOrigin,
                    resolvedDestination
                )
            }))
            .filter((x) => x.match.matched)
            .sort((x, y) => x.match.detourKm - y.match.detourKm);
    }, [activeAssignments, resolvedOrigin, resolvedDestination]);

    useEffect(() => {
        if (matchingVehiclesForForm.length === 0) {
            setConsolidateTarget("");
        } else if (
            consolidateTarget &&
            !matchingVehiclesForForm.some(
                (x) =>
                    `${x.assignment.shipmentId}:${x.assignment.vehicleId}` ===
                    consolidateTarget
            )
        ) {
            setConsolidateTarget("");
        }
    }, [matchingVehiclesForForm, consolidateTarget]);

    async function updateBookingStatus(booking, targetStatus) {
        const confirmed = window.confirm(
            `Change ${booking.bookingId} to ${targetStatus}?`
        );
        if (!confirmed) return;

        setActionError("");
        setSuccess("");

        try {
            await dispatcherService.updateBookingStatus(booking.id, targetStatus);
            setSuccess(`${booking.bookingId} updated to ${targetStatus}.`);
            setReloadToken((value) => value + 1);
        } catch (err) {
            setActionError(err.message || "Unable to update booking status.");
        }
    }

    async function sendToVehicleLoadPlan(assignment, booking) {
        setActionError("");
        try {
            await fleetService.consolidate({
                primaryShipmentId: Number(assignment.shipmentId),
                vehicleId: Number(assignment.vehicleId),
                consolidatedShipmentId: Number(booking.id)
            });

            navigate("/app/load-optimization", {
                state: {
                    preselectAssignmentKey: `${assignment.shipmentId}:${assignment.vehicleId}`,
                    consolidateBookingId: booking.bookingId
                }
            });
        } catch (err) {
            setActionError(
                err.message ||
                    `Unable to load ${booking.bookingId} onto ${assignment.registrationNumber}.`
            );
            setReloadToken((value) => value + 1);
        }
    }

    function openCreateForm() {
        setForm(emptyForm);
        setConsolidateTarget("");
        setFormError("");
        setActionError("");
        setSuccess("");
        navigate(`${bookingBasePath}/new`);
    }

    function closeCreateForm() {
        if (saving) return;
        setShowForm(false);
        setForm(emptyForm);
        setConsolidateTarget("");
        setFormError("");
        navigate(bookingBasePath);
    }

    function handleInputChange(event) {
        const { name, value, type, checked } = event.target;
        setForm((current) => ({
            ...current,
            [name]: type === "checkbox" ? checked : value
        }));
    }

    async function handleSubmit(event) {
        event.preventDefault();
        setFormError("");
        setSuccess("");

        if (canSelectCustomer && !form.customerId) {
            setFormError("Please select an active customer.");
            return;
        }

        if (!resolvedOrigin || !resolvedDestination) {
            setFormError("Please select or enter both Pickup and Delivery hubs.");
            return;
        }

        if (resolvedOrigin.toLowerCase() === resolvedDestination.toLowerCase()) {
            setFormError("Pickup and Delivery hubs cannot be the same.");
            return;
        }

        if (!form.pickupDate) {
            setFormError("Please select a pickup date.");
            return;
        }

        if (
            form.expectedDeliveryDate &&
            form.expectedDeliveryDate < form.pickupDate
        ) {
            setFormError(
                "Expected delivery date cannot be earlier than pickup date."
            );
            return;
        }

        const toUtc = (dateValue) => {
            if (!dateValue) return null;
            const date = new Date(`${dateValue}T00:00:00`);
            return Number.isNaN(date.getTime()) ? null : date.toISOString();
        };

        const payload = {
            ...(canSelectCustomer
                ? { customerId: Number(form.customerId) }
                : {}),
            origin: resolvedOrigin,
            destination: resolvedDestination,
            cargoName: form.cargoName.trim(),
            cargoCategory: form.cargoCategory.trim() || null,
            packageCount: Number(form.packageCount),
            totalWeightKg: Number(form.totalWeightKg),
            lengthCm: form.lengthCm ? Number(form.lengthCm) : null,
            widthCm: form.widthCm ? Number(form.widthCm) : null,
            heightCm: form.heightCm ? Number(form.heightCm) : null,
            isFragile: form.isFragile,
            specialHandlingRequirements:
                form.specialHandlingRequirements.trim() || null,
            priority: form.priority,
            pickupDateUtc: toUtc(form.pickupDate),
            expectedDeliveryUtc: toUtc(form.expectedDeliveryDate),
            deliveryTimeWindow: form.deliveryTimeWindow.trim() || null,
            additionalInstructions:
                form.additionalInstructions.trim() || null,
            status: form.status
        };

        if (
            !payload.cargoName ||
            !payload.packageCount ||
            !payload.totalWeightKg ||
            payload.packageCount < 1 ||
            payload.totalWeightKg <= 0
        ) {
            setFormError(
                "Complete all required fields with valid package and weight values."
            );
            return;
        }

        if (receiverMode === "manual") {
            const filled = manualReceivers.filter(
                (r) => r.fullName.trim() || r.email.trim() || r.phoneNumber.trim()
            );
            if (filled.length > 0) {
                const seenTn = new Set();
                const normalized = [];
                for (let i = 0; i < filled.length; i++) {
                    const r = filled[i];
                    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email.trim());
                    const digits = r.phoneNumber.replace(/\D/g, "");
                    const pkg = Number(r.packageCount);
                    if (!r.fullName.trim() || !emailOk || digits.length < 7 || digits.length > 15 || !Number.isInteger(pkg) || pkg < 1) {
                        setFormError(`Receiver #${i + 1}: enter valid name, email, phone (7-15 digits), and package count.`);
                        return;
                    }
                    const tn = r.trackingNumber.trim().toUpperCase();
                    if (tn) {
                        if (seenTn.has(tn)) {
                            setFormError(`Duplicate tracking ID "${tn}" in receiver list.`);
                            return;
                        }
                        seenTn.add(tn);
                    }
                    normalized.push({
                        fullName: r.fullName.trim(),
                        email: r.email.trim(),
                        phoneNumber: r.phoneNumber.trim(),
                        packageCount: pkg,
                        trackingNumber: tn || null
                    });
                }
                payload.receivers = normalized;
            }
        } else if (receiverMode === "csv") {
            if (csvParse.headerError) {
                setFormError(csvParse.headerError);
                return;
            }
            if (csvParse.valid.length === 0) {
                setFormError("Upload a valid receiver CSV with at least one valid row.");
                return;
            }
            if (csvParse.invalid.length > 0 && !allowPartialCsv) {
                setFormError("Fix invalid CSV rows or check 'Submit valid rows only' before confirming.");
                return;
            }
            payload.receivers = csvParse.valid.map((r) => ({
                fullName: r.name,
                email: r.email,
                phoneNumber: r.phone,
                packageCount: r.packageCount,
                trackingNumber: r.trackingId || null
            }));
        }

        setSaving(true);

        try {
            const result = await bookingService.create(payload);
            const newTracking = result?.trackingNumber || "";
            const newShipmentId = result?.id;

            setStoredHubs(saveCustomHubs([resolvedOrigin, resolvedDestination]));

            if (consolidateTarget && newShipmentId) {
                const targetPlan = activeAssignments.find(
                    (a) => `${a.shipmentId}:${a.vehicleId}` === consolidateTarget
                );
                if (targetPlan) {
                    await fleetService.consolidate({
                        primaryShipmentId: Number(targetPlan.shipmentId),
                        vehicleId: Number(targetPlan.vehicleId),
                        consolidatedShipmentId: Number(newShipmentId)
                    });
                }

                setForm(emptyForm);
                setShowForm(false);
                navigate("/app/load-optimization", {
                    state: {
                        preselectAssignmentKey: consolidateTarget,
                        consolidateBookingId: newTracking
                    }
                });
                return;
            }

            setSuccess(
                `Booking created successfully. Tracking number: ${
                    newTracking || "Created"
                }`
            );
            setForm(emptyForm);
            setShowForm(false);
            navigate(bookingBasePath);
            setReloadToken((value) => value + 1);
        } catch (err) {
            setFormError(err.message || "Unable to create the booking.");
        } finally {
            setSaving(false);
        }
    }

    const totalCount = bookings.length;
    const confirmedCount = bookings.filter(
        (b) => String(b.status || "").toLowerCase() === "confirmed"
    ).length;
    const draftCount = bookings.filter(
        (b) => String(b.status || "").toLowerCase() === "draft"
    ).length;
    const totalWeight = bookings.reduce(
        (sum, b) => sum + (Number(b.weight) || 0),
        0
    );

    return (
        <section className="module-page bk-page">
            <div className="page-heading-row">
                <div>
                    <h1>Booking Management</h1>
                    <p>
                        Create, schedule, and review customer freight requests.
                    </p>
                </div>

                <div className="page-actions">
                    <button
                        type="button"
                        className="button-secondary"
                        onClick={() => {
                            setActionError("");
                            setReloadToken((v) => v + 1);
                        }}
                        disabled={loading}
                    >
                        Refresh
                    </button>
                    <button
                        type="button"
                        className="button-primary"
                        onClick={openCreateForm}
                    >
                        + Create Booking
                    </button>
                </div>
            </div>

            {success && (
                <div className="bk-alert bk-alert-success" role="status">
                    <span>{success}</span>
                    <button
                        type="button"
                        className="bk-alert-dismiss"
                        onClick={() => setSuccess("")}
                        aria-label="Dismiss notification"
                    >
                        ✕
                    </button>
                </div>
            )}

            {actionError && (
                <div className="bk-alert bk-alert-error" role="alert">
                    <span>{actionError}</span>
                    <button
                        type="button"
                        className="bk-alert-dismiss"
                        onClick={() => setActionError("")}
                        aria-label="Dismiss error"
                    >
                        ✕
                    </button>
                </div>
            )}

            {/* Summary KPI Row */}
            <div className="bk-kpi-strip">
                <div className="dashboard-card bk-kpi-card">
                    <span className="bk-kpi-label">Visible Bookings</span>
                    <strong className="bk-kpi-value">{totalCount}</strong>
                    <span className="bk-kpi-sub">Current filter view</span>
                </div>
                <div className="dashboard-card bk-kpi-card">
                    <span className="bk-kpi-label">Confirmed</span>
                    <strong className="bk-kpi-value bk-text-blue">
                        {confirmedCount}
                    </strong>
                    <span className="bk-kpi-sub">Ready for dispatch</span>
                </div>
                <div className="dashboard-card bk-kpi-card">
                    <span className="bk-kpi-label">Drafts</span>
                    <strong className="bk-kpi-value bk-text-amber">
                        {draftCount}
                    </strong>
                    <span className="bk-kpi-sub">Awaiting confirmation</span>
                </div>
                <div className="dashboard-card bk-kpi-card">
                    <span className="bk-kpi-label">Total Cargo Load</span>
                    <strong className="bk-kpi-value">
                        {totalWeight.toLocaleString()} kg
                    </strong>
                    <span className="bk-kpi-sub">Combined shipment weight</span>
                </div>
            </div>

            {/* Main Table Card */}
            <div className="dashboard-card bk-card">
                <div className="bk-toolbar">
                    <div className="bk-search-box">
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
                            placeholder="Search by booking ID, customer, or route..."
                            aria-label="Search bookings"
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                        />
                    </div>

                    <div className="bk-filter-pills" role="tablist">
                        {["All", "Confirmed", "Assigned", "InTransit", "Delivered", "Draft"].map(
                            (tab) => (
                                <button
                                    key={tab}
                                    type="button"
                                    role="tab"
                                    aria-selected={status === tab}
                                    className={`bk-pill ${
                                        status === tab ? "active" : ""
                                    }`}
                                    onClick={() => setStatus(tab)}
                                >
                                    {tab === "All"
                                        ? "All Bookings"
                                        : tab === "InTransit"
                                        ? "In Transit"
                                        : tab}
                                </button>
                            )
                        )}
                    </div>
                </div>

                {loadError && (
                    <div className="bk-alert bk-alert-error" role="alert">
                        Unable to load bookings: {loadError}
                    </div>
                )}

                {loading && (
                    <div className="dashboard-empty bk-empty-state">
                        Loading bookings...
                    </div>
                )}

                {!loading && !loadError && bookings.length === 0 && (
                    <div className="dashboard-empty bk-empty-state">
                        <div className="bk-empty-icon" aria-hidden="true">
                            📦
                        </div>
                        <strong>No bookings found</strong>
                        <span>
                            {search || status !== "All"
                                ? "Try adjusting your search or status filter."
                                : "Create a booking to schedule your first customer shipment."}
                        </span>
                        <button
                            type="button"
                            className="button-primary"
                            onClick={openCreateForm}
                        >
                            + Create Booking
                        </button>
                    </div>
                )}

                {!loading && !loadError && bookings.length > 0 && (
                    <div className="activity-table-wrap">
                        <table className="activity-table bk-table">
                            <thead>
                                <tr>
                                    <th>Booking ID</th>
                                    <th>Customer</th>
                                    <th>Corridor</th>
                                    <th>Cargo</th>
                                    <th>Load</th>
                                    <th>Pickup Date</th>
                                    <th>Priority</th>
                                    <th>Status & Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {bookings.map((booking) => {
                                    const effectiveStatus =
                                        booking.status || "Unknown";
                                    const normalizedStatus =
                                        effectiveStatus.toLowerCase();
                                    const statusLabel = formatBookingStatusLabel(
                                        effectiveStatus,
                                        booking.assignedVehicle
                                    );

                                    const matchingAssignment =
                                        canSelectCustomer &&
                                        normalizedStatus === "confirmed"
                                            ? activeAssignments
                                                  .map((a) => ({
                                                      assignment: a,
                                                      match: evaluateCorridorMatch(
                                                          a.origin,
                                                          a.destination,
                                                          booking.pickupLocation,
                                                          booking.deliveryLocation
                                                      )
                                                  }))
                                                  .filter((x) => x.match.matched)
                                                  .sort(
                                                      (x, y) =>
                                                          x.match.detourKm -
                                                          y.match.detourKm
                                                  )[0] || null
                                            : null;

                                    const matchingVehicle =
                                        matchingAssignment?.assignment || null;

                                    return (
                                        <tr key={booking.id}>
                                            <td>
                                                <span className="bk-id-tag">
                                                    {booking.bookingId || "—"}
                                                </span>
                                            </td>
                                            <td className="bk-customer-cell">
                                                {booking.customer || "—"}
                                            </td>
                                            <td>
                                                <div className="bk-corridor">
                                                    <span className="bk-city">
                                                        {booking.pickupLocation ||
                                                            "—"}
                                                    </span>
                                                    <span
                                                        className="bk-arrow"
                                                        aria-hidden="true"
                                                    >
                                                        →
                                                    </span>
                                                    <span className="bk-city">
                                                        {booking.deliveryLocation ||
                                                            "—"}
                                                    </span>
                                                </div>
                                            </td>
                                            <td className="bk-cargo-cell">
                                                {booking.cargoName ||
                                                    booking.cargoType ||
                                                    "—"}
                                            </td>
                                            <td>
                                                {booking.weight != null
                                                    ? `${Number(
                                                          booking.weight
                                                      ).toLocaleString()} kg`
                                                    : "—"}
                                            </td>
                                            <td>
                                                {formatDate(booking.pickupDate)}
                                            </td>
                                            <td>
                                                <span
                                                    className={priorityBadgeClass(
                                                        booking.priority
                                                    )}
                                                >
                                                    {booking.priority ||
                                                        "Normal"}
                                                </span>
                                            </td>
                                            <td>
                                                <div className="bk-status-cell">
                                                    <span
                                                        className={statusBadgeClass(
                                                            effectiveStatus
                                                        )}
                                                    >
                                                        {statusLabel}
                                                    </span>

                                                    {matchingVehicle && (
                                                        <button
                                                            type="button"
                                                            className="bk-action-btn consolidate"
                                                            title={`${matchingAssignment.match.matchType}: ${booking.pickupLocation} → ${booking.deliveryLocation} fits along ${matchingVehicle.registrationNumber} (${matchingVehicle.origin} → ${matchingVehicle.destination})`}
                                                            onClick={() =>
                                                                sendToVehicleLoadPlan(
                                                                    matchingVehicle,
                                                                    booking
                                                                )
                                                            }
                                                        >
                                                            + Load on{" "}
                                                            {
                                                                matchingVehicle.registrationNumber
                                                            }
                                                        </button>
                                                    )}

                                                    {canSelectCustomer && (
                                                        <div className="bk-inline-actions">
                                                            {normalizedStatus ===
                                                                "draft" && (
                                                                <>
                                                                    <button
                                                                        type="button"
                                                                        className="bk-action-btn confirm"
                                                                        onClick={() =>
                                                                            updateBookingStatus(
                                                                                booking,
                                                                                "Confirmed"
                                                                            )
                                                                        }
                                                                    >
                                                                        Confirm
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        className="bk-action-btn danger"
                                                                        onClick={() =>
                                                                            updateBookingStatus(
                                                                                booking,
                                                                                "Rejected"
                                                                            )
                                                                        }
                                                                    >
                                                                        Reject
                                                                    </button>
                                                                </>
                                                            )}
                                                            {(normalizedStatus ===
                                                                "draft" ||
                                                                normalizedStatus ===
                                                                    "confirmed") && (
                                                                <button
                                                                    type="button"
                                                                    className="bk-action-btn muted"
                                                                    onClick={() =>
                                                                        updateBookingStatus(
                                                                            booking,
                                                                            "Cancelled"
                                                                        )
                                                                    }
                                                                >
                                                                    Cancel
                                                                </button>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}

                {!loading && !loadError && bookings.length > 0 && (
                    <div className="bk-footer">
                        Showing {bookings.length} booking
                        {bookings.length === 1 ? "" : "s"}
                    </div>
                )}
            </div>

            {/* Slide-Over Create Booking Drawer */}
            {showForm && (
                <div
                    className="bk-drawer-backdrop"
                    onClick={closeCreateForm}
                >
                    <section
                        className="bk-drawer"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="booking-form-title"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="bk-drawer-header">
                            <div>
                                <h2 id="booking-form-title">Create Booking</h2>
                                <p>
                                    Enter customer, cargo specifications, and
                                    pickup schedule.
                                </p>
                            </div>

                            <button
                                type="button"
                                className="bk-close-btn"
                                onClick={closeCreateForm}
                                disabled={saving}
                                aria-label="Close booking form"
                            >
                                ✕
                            </button>
                        </div>

                        <form className="bk-drawer-form" onSubmit={handleSubmit}>
                            <div className="bk-drawer-body">
                                <div className="bk-section">
                                    <h3>1. Customer & Route</h3>

                                    <div className="bk-grid-2">
                                        {canSelectCustomer && (
                                            <label className="bk-field bk-span-2">
                                                <span>
                                                    Customer <em>*</em>
                                                </span>
                                                <select
                                                    name="customerId"
                                                    value={form.customerId}
                                                    onChange={handleInputChange}
                                                    required
                                                    disabled={customersLoading}
                                                >
                                                    <option value="">
                                                        {customersLoading
                                                            ? "Loading customers..."
                                                            : "Select an active customer"}
                                                    </option>
                                                    {customers.map(
                                                        (customer) => (
                                                            <option
                                                                key={
                                                                    customer.id
                                                                }
                                                                value={
                                                                    customer.id
                                                                }
                                                            >
                                                                {
                                                                    customer.companyName
                                                                }
                                                            </option>
                                                        )
                                                    )}
                                                </select>
                                            </label>
                                        )}

                                        <label className="bk-field">
                                            <span>
                                                Pickup Hub <em>*</em>
                                            </span>
                                            <select
                                                name="origin"
                                                value={form.origin}
                                                onChange={handleInputChange}
                                                required
                                            >
                                                <option value="">
                                                    Select pickup hub
                                                </option>
                                                {hubOptions.map((hub) => (
                                                    <option
                                                        key={`origin-${hub}`}
                                                        value={hub}
                                                    >
                                                        {hub}
                                                    </option>
                                                ))}
                                                <option value="__OTHER__">
                                                    + Other custom hub...
                                                </option>
                                            </select>
                                        </label>

                                        <label className="bk-field">
                                            <span>
                                                Delivery Hub <em>*</em>
                                            </span>
                                            <select
                                                name="destination"
                                                value={form.destination}
                                                onChange={handleInputChange}
                                                required
                                            >
                                                <option value="">
                                                    Select delivery hub
                                                </option>
                                                {hubOptions.map((hub) => (
                                                    <option
                                                        key={`dest-${hub}`}
                                                        value={hub}
                                                    >
                                                        {hub}
                                                    </option>
                                                ))}
                                                <option value="__OTHER__">
                                                    + Other custom hub...
                                                </option>
                                            </select>
                                        </label>

                                        {form.origin === "__OTHER__" && (
                                            <label className="bk-field">
                                                <span>
                                                    New Pickup Hub <em>*</em>
                                                </span>
                                                <input
                                                    name="customOrigin"
                                                    value={form.customOrigin}
                                                    onChange={handleInputChange}
                                                    maxLength={250}
                                                    placeholder="Enter hub name (saved to list)"
                                                    required
                                                />
                                            </label>
                                        )}

                                        {form.destination === "__OTHER__" && (
                                            <label className="bk-field">
                                                <span>
                                                    New Delivery Hub <em>*</em>
                                                </span>
                                                <input
                                                    name="customDestination"
                                                    value={
                                                        form.customDestination
                                                    }
                                                    onChange={handleInputChange}
                                                    maxLength={250}
                                                    placeholder="Enter hub name (saved to list)"
                                                    required
                                                />
                                            </label>
                                        )}
                                    </div>

                                    {canSelectCustomer &&
                                        matchingVehiclesForForm.length > 0 && (
                                            <div className="bk-vehicle-match-box">
                                                <strong>
                                                    Corridor-Matched Vehicle
                                                    Available for{" "}
                                                    {resolvedDestination}
                                                </strong>
                                                <span>
                                                    An active vehicle is already
                                                    operating along a corridor
                                                    serving {resolvedDestination}
                                                    . Select it below to add
                                                    this cargo to its 3D load
                                                    plan right after saving:
                                                </span>
                                                <select
                                                    value={consolidateTarget}
                                                    onChange={(e) =>
                                                        setConsolidateTarget(
                                                            e.target.value
                                                        )
                                                    }
                                                >
                                                    <option value="">
                                                        Do not consolidate yet
                                                        (create standalone
                                                        booking)
                                                    </option>
                                                    {matchingVehiclesForForm.map(
                                                        ({
                                                            assignment: a,
                                                            match
                                                        }) => (
                                                            <option
                                                                key={`${a.shipmentId}:${a.vehicleId}`}
                                                                value={`${a.shipmentId}:${a.vehicleId}`}
                                                            >
                                                                Add to{" "}
                                                                {
                                                                    a.registrationNumber
                                                                }{" "}
                                                                ({a.origin} →{" "}
                                                                {a.destination}{" "}
                                                                ·{" "}
                                                                {
                                                                    match.matchType
                                                                }{" "}
                                                                · Max{" "}
                                                                {a.capacityKg}{" "}
                                                                kg)
                                                            </option>
                                                        )
                                                    )}
                                                </select>
                                            </div>
                                        )}
                                </div>

                                <div className="bk-section">
                                    <h3>2. Cargo & Dimensions</h3>

                                    <div className="bk-grid-2">
                                        <label className="bk-field">
                                            <span>
                                                Cargo Name <em>*</em>
                                            </span>
                                            <input
                                                name="cargoName"
                                                value={form.cargoName}
                                                onChange={handleInputChange}
                                                maxLength={200}
                                                placeholder="e.g. Automotive Parts"
                                                required
                                            />
                                        </label>

                                        <label className="bk-field">
                                            <span>Cargo Category</span>
                                            <input
                                                name="cargoCategory"
                                                value={form.cargoCategory}
                                                onChange={handleInputChange}
                                                maxLength={100}
                                                placeholder="e.g. Industrial"
                                            />
                                        </label>

                                        <label className="bk-field">
                                            <span>
                                                Package Count <em>*</em>
                                            </span>
                                            <input
                                                type="number"
                                                name="packageCount"
                                                value={form.packageCount}
                                                onChange={handleInputChange}
                                                min="1"
                                                step="1"
                                                required
                                            />
                                        </label>

                                        <label className="bk-field">
                                            <span>
                                                Total Weight (kg) <em>*</em>
                                            </span>
                                            <input
                                                type="number"
                                                name="totalWeightKg"
                                                value={form.totalWeightKg}
                                                onChange={handleInputChange}
                                                min="0.01"
                                                step="0.01"
                                                placeholder="0.00"
                                                required
                                            />
                                        </label>
                                    </div>

                                    <div className="bk-sub-label">
                                        Dimensions (cm) — optional
                                    </div>

                                    <div className="bk-grid-3">
                                        <label className="bk-field">
                                            <span>Length</span>
                                            <input
                                                type="number"
                                                name="lengthCm"
                                                value={form.lengthCm}
                                                onChange={handleInputChange}
                                                min="0.01"
                                                step="0.01"
                                                placeholder="cm"
                                            />
                                        </label>

                                        <label className="bk-field">
                                            <span>Width</span>
                                            <input
                                                type="number"
                                                name="widthCm"
                                                value={form.widthCm}
                                                onChange={handleInputChange}
                                                min="0.01"
                                                step="0.01"
                                                placeholder="cm"
                                            />
                                        </label>

                                        <label className="bk-field">
                                            <span>Height</span>
                                            <input
                                                type="number"
                                                name="heightCm"
                                                value={form.heightCm}
                                                onChange={handleInputChange}
                                                min="0.01"
                                                step="0.01"
                                                placeholder="cm"
                                            />
                                        </label>
                                    </div>

                                    <label className="bk-checkbox">
                                        <input
                                            type="checkbox"
                                            name="isFragile"
                                            checked={form.isFragile}
                                            onChange={handleInputChange}
                                        />
                                        <span>
                                            Fragile cargo — special care
                                            required
                                        </span>
                                    </label>

                                    <label className="bk-field bk-span-2">
                                        <span>
                                            Special Handling Requirements
                                        </span>
                                        <textarea
                                            name="specialHandlingRequirements"
                                            value={
                                                form.specialHandlingRequirements
                                            }
                                            onChange={handleInputChange}
                                            maxLength={500}
                                            rows={2}
                                            placeholder="Temperature, stacking limits, or handling instructions"
                                        />
                                    </label>
                                </div>

                                <div className="bk-section">
                                    <h3>3. Schedule & Priority</h3>

                                    <div className="bk-grid-2">
                                        <label className="bk-field">
                                            <span>
                                                Pickup Date <em>*</em>
                                            </span>
                                            <input
                                                type="date"
                                                name="pickupDate"
                                                value={form.pickupDate}
                                                onChange={handleInputChange}
                                                required
                                            />
                                        </label>

                                        <label className="bk-field">
                                            <span>Expected Delivery Date</span>
                                            <input
                                                type="date"
                                                name="expectedDeliveryDate"
                                                value={
                                                    form.expectedDeliveryDate
                                                }
                                                onChange={handleInputChange}
                                            />
                                        </label>

                                        <label className="bk-field">
                                            <span>Delivery Time Window</span>
                                            <input
                                                name="deliveryTimeWindow"
                                                value={form.deliveryTimeWindow}
                                                onChange={handleInputChange}
                                                maxLength={100}
                                                placeholder="e.g. 9:00 AM – 12:00 PM"
                                            />
                                        </label>

                                        <label className="bk-field">
                                            <span>
                                                Priority <em>*</em>
                                            </span>
                                            <select
                                                name="priority"
                                                value={form.priority}
                                                onChange={handleInputChange}
                                                required
                                            >
                                                <option value="Low">Low</option>
                                                <option value="Normal">
                                                    Normal
                                                </option>
                                                <option value="High">
                                                    High
                                                </option>
                                                <option value="Urgent">
                                                    Urgent
                                                </option>
                                            </select>
                                        </label>

                                        <label className="bk-field bk-span-2">
                                            <span>
                                                Initial Booking Status <em>*</em>
                                            </span>
                                            <select
                                                name="status"
                                                value={form.status}
                                                onChange={handleInputChange}
                                                required
                                            >
                                                <option value="Draft">
                                                    Draft (Save for review)
                                                </option>
                                                <option value="Confirmed">
                                                    Confirmed (Ready for
                                                    dispatch)
                                                </option>
                                            </select>
                                        </label>
                                    </div>

                                    <label className="bk-field bk-span-2">
                                        <span>Additional Instructions</span>
                                        <textarea
                                            name="additionalInstructions"
                                            value={form.additionalInstructions}
                                            onChange={handleInputChange}
                                            maxLength={1000}
                                            rows={3}
                                            placeholder="Dock gate codes, contact person notes, or routing preferences"
                                        />
                                    </label>
                                </div>

                                {canSelectCustomer && customerError && (
                                    <div
                                        className="bk-alert bk-alert-error"
                                        role="alert"
                                    >
                                        {customerError}
                                    </div>
                                )}

                                <div className="bk-section">
                                    <h3>4. Receiver Information (Optional / Multi-Receiver)</h3>
                                    <div style={{ display: "flex", gap: "8px", marginBottom: "10px", flexWrap: "wrap" }}>
                                        <button
                                            type="button"
                                            className={receiverMode === "manual" ? "button-primary" : "button-secondary"}
                                            onClick={() => setReceiverMode("manual")}
                                        >
                                            Manual Entry
                                        </button>
                                        <button
                                            type="button"
                                            className={receiverMode === "csv" ? "button-primary" : "button-secondary"}
                                            onClick={() => setReceiverMode("csv")}
                                        >
                                            CSV Upload
                                        </button>
                                        {receiverMode === "csv" && (
                                            <button
                                                type="button"
                                                className="button-secondary"
                                                onClick={() => {
                                                    const sample = "name,email,phone,package_count,tracking_id\nSam Recipient,sam@example.com,+919876543210,2,\nPriya Verma,priya@example.com,+919876501234,1,QBR-20261209-CUSTOM01\n";
                                                    const blob = new Blob([sample], { type: "text/csv;charset=utf-8;" });
                                                    const url = URL.createObjectURL(blob);
                                                    const a = document.createElement("a");
                                                    a.href = url;
                                                    a.download = "qubriq_receivers_template.csv";
                                                    a.click();
                                                    URL.revokeObjectURL(url);
                                                }}
                                            >
                                                Download CSV Template
                                            </button>
                                        )}
                                    </div>

                                    {receiverMode === "manual" && (
                                        <div style={{ display: "grid", gap: "10px" }}>
                                            {manualReceivers.map((rec, idx) => (
                                                <div key={idx} style={{ border: "1px solid #e2e8f0", borderRadius: "8px", padding: "10px", display: "grid", gap: "8px" }}>
                                                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                                        <strong>Receiver #{idx + 1}</strong>
                                                        {manualReceivers.length > 1 && (
                                                            <button
                                                                type="button"
                                                                className="button-secondary"
                                                                onClick={() => setManualReceivers((prev) => prev.filter((_, i) => i !== idx))}
                                                            >
                                                                Remove
                                                            </button>
                                                        )}
                                                    </div>
                                                    <div className="bk-grid-2">
                                                        <label className="bk-field">
                                                            <span>Receiver Name</span>
                                                            <input
                                                                value={rec.fullName}
                                                                onChange={(e) => setManualReceivers((prev) => prev.map((x, i) => i === idx ? { ...x, fullName: e.target.value } : x))}
                                                                placeholder="Full name"
                                                            />
                                                        </label>
                                                        <label className="bk-field">
                                                            <span>Receiver Email</span>
                                                            <input
                                                                type="email"
                                                                value={rec.email}
                                                                onChange={(e) => setManualReceivers((prev) => prev.map((x, i) => i === idx ? { ...x, email: e.target.value } : x))}
                                                                placeholder="receiver@example.com"
                                                            />
                                                        </label>
                                                        <label className="bk-field">
                                                            <span>Phone Number</span>
                                                            <input
                                                                type="tel"
                                                                value={rec.phoneNumber}
                                                                onChange={(e) => setManualReceivers((prev) => prev.map((x, i) => i === idx ? { ...x, phoneNumber: e.target.value } : x))}
                                                                placeholder="+91 9876543210"
                                                            />
                                                        </label>
                                                        <label className="bk-field">
                                                            <span>Package Count</span>
                                                            <input
                                                                type="number"
                                                                min="1"
                                                                value={rec.packageCount}
                                                                onChange={(e) => setManualReceivers((prev) => prev.map((x, i) => i === idx ? { ...x, packageCount: e.target.value } : x))}
                                                            />
                                                        </label>
                                                    </div>
                                                    <label className="bk-field">
                                                        <span>Tracking ID (leave blank to auto-generate)</span>
                                                        <input
                                                            value={rec.trackingNumber}
                                                            onChange={(e) => setManualReceivers((prev) => prev.map((x, i) => i === idx ? { ...x, trackingNumber: e.target.value } : x))}
                                                            placeholder="Optional custom tracking ID"
                                                        />
                                                    </label>
                                                </div>
                                            ))}
                                            <button
                                                type="button"
                                                className="button-secondary"
                                                onClick={() => setManualReceivers((prev) => [...prev, { fullName: "", email: "", phoneNumber: "", packageCount: "1", trackingNumber: "" }])}
                                            >
                                                + Add Another Receiver
                                            </button>
                                        </div>
                                    )}

                                    {receiverMode === "csv" && (
                                        <div style={{ display: "grid", gap: "10px" }}>
                                            <input
                                                type="file"
                                                accept=".csv,text/csv"
                                                onChange={async (e) => {
                                                    const file = e.target.files?.[0];
                                                    if (!file) return;
                                                    const text = await file.text();
                                                    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
                                                    if (lines.length < 2) {
                                                        setCsvParse({ valid: [], invalid: [], headerError: "CSV must include a header row and at least one receiver row." });
                                                        return;
                                                    }
                                                    const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
                                                    const expected = ["name", "email", "phone", "package_count", "tracking_id"];
                                                    if (expected.some((h, idx) => headers[idx] !== h)) {
                                                        setCsvParse({ valid: [], invalid: [], headerError: "Invalid CSV headers. Expected: name,email,phone,package_count,tracking_id" });
                                                        return;
                                                    }
                                                    const valid = [];
                                                    const invalid = [];
                                                    const seenTn = new Set();
                                                    for (let i = 1; i < lines.length; i++) {
                                                        const cols = lines[i].split(",").map((c) => c.trim());
                                                        const [name = "", email = "", phone = "", pkgRaw = "", tnRaw = ""] = cols;
                                                        const errs = [];
                                                        if (!name) errs.push("Missing name");
                                                        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs.push("Invalid email");
                                                        const digits = phone.replace(/\D/g, "");
                                                        if (digits.length < 7 || digits.length > 15) errs.push("Invalid phone");
                                                        const pkg = Number(pkgRaw);
                                                        if (!Number.isInteger(pkg) || pkg < 1) errs.push("Invalid package_count");
                                                        const tn = tnRaw.toUpperCase();
                                                        if (tn) {
                                                            if (seenTn.has(tn)) errs.push("Duplicate tracking_id");
                                                            seenTn.add(tn);
                                                        }
                                                        if (errs.length > 0) {
                                                            invalid.push({ row: i + 1, raw: lines[i], errors: errs.join("; ") });
                                                        } else {
                                                            valid.push({ row: i + 1, name, email, phone, packageCount: pkg, trackingId: tn });
                                                        }
                                                    }
                                                    setCsvParse({ valid, invalid, headerError: "" });
                                                    setAllowPartialCsv(false);
                                                }}
                                            />
                                            {csvParse.headerError && (
                                                <div className="bk-alert bk-alert-error">{csvParse.headerError}</div>
                                            )}
                                            {(csvParse.valid.length > 0 || csvParse.invalid.length > 0) && (
                                                <div style={{ fontSize: "13px", display: "grid", gap: "8px" }}>
                                                    <div>
                                                        <strong>Valid rows:</strong> {csvParse.valid.length} · <strong>Invalid rows:</strong> {csvParse.invalid.length}
                                                    </div>
                                                    {csvParse.valid.length > 0 && (
                                                        <div style={{ maxHeight: "140px", overflow: "auto", border: "1px solid #cbd5e1", borderRadius: "6px", padding: "6px" }}>
                                                            {csvParse.valid.map((r) => (
                                                                <div key={r.row}>Row {r.row}: {r.name} ({r.email}, {r.phone}) · {r.packageCount} pkg · {r.trackingId || "Auto Tracking ID"}</div>
                                                            ))}
                                                        </div>
                                                    )}
                                                    {csvParse.invalid.length > 0 && (
                                                        <div style={{ maxHeight: "140px", overflow: "auto", border: "1px solid #fecaca", background: "#fef2f2", borderRadius: "6px", padding: "6px", color: "#991b1b" }}>
                                                            {csvParse.invalid.map((r) => (
                                                                <div key={r.row}>Row {r.row}: {r.errors}</div>
                                                            ))}
                                                            <label style={{ display: "flex", alignItems: "center", gap: "6px", marginTop: "6px" }}>
                                                                <input type="checkbox" checked={allowPartialCsv} onChange={(e) => setAllowPartialCsv(e.target.checked)} />
                                                                Submit valid rows only ({csvParse.valid.length})
                                                            </label>
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>

                                {canSelectCustomer &&
                                    customers.length === 0 &&
                                    !customersLoading &&
                                    !customerError && (
                                        <div
                                            className="bk-alert bk-alert-error"
                                            role="alert"
                                        >
                                            No active customers are available.
                                            Add or activate a customer before
                                            creating a booking.
                                        </div>
                                    )}

                                {formError && (
                                    <div
                                        className="bk-alert bk-alert-error"
                                        role="alert"
                                    >
                                        {formError}
                                    </div>
                                )}
                            </div>

                            <div className="bk-drawer-footer">
                                <button
                                    type="button"
                                    className="button-secondary"
                                    onClick={closeCreateForm}
                                    disabled={saving}
                                >
                                    Cancel
                                </button>

                                <button
                                    type="submit"
                                    className="button-primary"
                                    disabled={
                                        saving ||
                                        (canSelectCustomer &&
                                            (customersLoading ||
                                                customers.length === 0 ||
                                                Boolean(customerError)))
                                    }
                                >
                                    {saving
                                        ? "Creating..."
                                        : consolidateTarget
                                        ? "Create & Add to Vehicle"
                                        : "Create Booking"}
                                </button>
                            </div>
                        </form>
                    </section>
                </div>
            )}
        </section>
    );
}

export default BookingsPage;