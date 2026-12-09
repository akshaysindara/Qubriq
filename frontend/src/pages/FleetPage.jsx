import { useCallback, useEffect, useMemo, useState } from "react";
import { fleetService } from "../services/fleetService";
import VehicleSelectionCards, { VehicleIllustration } from "../components/fleet/VehicleSelectionCards";
import "../styles/dashboard.css";
import "../styles/fleet-planning.css";

const EMPTY_VEHICLE = {
    registrationNumber: "",
    vehicleType: "",
    vehicleCategoryId: "",
    capacityKg: "",
    cargoLengthCm: "",
    cargoWidthCm: "",
    cargoHeightCm: ""
};

const EMPTY_DRIVER = { fullName: "", phone: "", licenseNumber: "", licenseType: "LMV-Cargo" };

const formatNumber = (value) =>
    Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 1 });

const vehicleVolume = (v) =>
    v.cargoLengthCm && v.cargoWidthCm && v.cargoHeightCm
        ? (Number(v.cargoLengthCm) * Number(v.cargoWidthCm) * Number(v.cargoHeightCm)) / 1_000_000
        : null;

const getItemId = (item) =>
    item?.id ?? item?.Id ?? item?.shipmentId ?? item?.bookingId ?? "";

function statusPillClass(status) {
    const s = String(status || "").toLowerCase();
    if (s === "available" || s === "released" || s === "completed") return "fp-pill-green";
    if (s === "inuse" || s === "assigned" || s === "ontrip" || s === "active") return "fp-pill-blue";
    if (s === "maintenance" || s === "under maintenance" || s === "onleave") return "fp-pill-amber";
    return "fp-pill-red";
}

function displayVehicleStatus(status) {
    if (status === "InUse" || status === "Assigned" || status === "OnTrip") return "Assigned";
    if (status === "Maintenance" || status === "Under Maintenance") return "Maintenance";
    if (status === "Inactive") return "Unavailable";
    return status || "Available";
}

export default function FleetPage() {
    const [tab, setTab] = useState("overview");
    const [vehicles, setVehicles] = useState([]);
    const [drivers, setDrivers] = useState([]);
    const [assignments, setAssignments] = useState([]);
    const [shipments, setShipments] = useState([]);
    const [categories, setCategories] = useState([]);
    const [categoriesLoading, setCategoriesLoading] = useState(false);

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [message, setMessage] = useState("");

    // Vehicle filters & modals
    const [vehicleSearch, setVehicleSearch] = useState("");
    const [vehicleCategoryFilter, setVehicleCategoryFilter] = useState("All");
    const [vehicleStatusFilter, setVehicleStatusFilter] = useState("All");
    const [showVehicleModal, setShowVehicleModal] = useState(false);
    const [editingVehicleId, setEditingVehicleId] = useState(null);
    const [vehicleForm, setVehicleForm] = useState(EMPTY_VEHICLE);
    const [detailVehicle, setDetailVehicle] = useState(null);
    const [driverAssignModalVehicle, setDriverAssignModalVehicle] = useState(null);
    const [selectedPrimaryDriverId, setSelectedPrimaryDriverId] = useState("");

    // Driver modals
    const [showDriverModal, setShowDriverModal] = useState(false);
    const [driverForm, setDriverForm] = useState(EMPTY_DRIVER);
    const [detailDriver, setDetailDriver] = useState(null);
    const [vehicleAssignModalDriver, setVehicleAssignModalDriver] = useState(null);
    const [selectedAssignVehicleId, setSelectedAssignVehicleId] = useState("");

    // Assignment workflow
    const [assignmentForm, setAssignmentForm] = useState({ shipmentId: "", vehicleId: "", driverId: "" });
    const [selectedCategoryId, setSelectedCategoryId] = useState("");
    const [selectableVehicles, setSelectableVehicles] = useState([]);
    const [vehiclesLoading, setVehiclesLoading] = useState(false);
    const [driverMatch, setDriverMatch] = useState(null);

    const loadCategories = useCallback(async (shipmentId) => {
        setCategoriesLoading(true);
        try {
            const list = await fleetService.getCategories(shipmentId);
            setCategories(Array.isArray(list) ? list : []);
        } catch {
            setCategories([]);
        } finally {
            setCategoriesLoading(false);
        }
    }, []);

    const load = useCallback(async () => {
        setLoading(true);
        setError("");
        const results = await Promise.allSettled([
            fleetService.getVehicles(),
            fleetService.getDrivers(),
            fleetService.getAssignments(),
            fleetService.getShipments()
        ]);

        if (results[0].status === "fulfilled") setVehicles(results[0].value || []);
        if (results[1].status === "fulfilled") setDrivers(results[1].value || []);
        if (results[2].status === "fulfilled") setAssignments(results[2].value || []);
        if (results[3].status === "fulfilled") setShipments(results[3].value || []);

        const failed = results.find((r) => r.status === "rejected");
        if (failed) setError(failed.reason?.message || "Some fleet data could not be loaded.");

        await loadCategories(assignmentForm.shipmentId);
        setLoading(false);
    }, [loadCategories, assignmentForm.shipmentId]);

    useEffect(() => {
        load();
    }, [load]);

    const availableVehiclesCount = useMemo(
        () => vehicles.filter((v) => v.status === "Available").length,
        [vehicles]
    );
    const assignedVehicles = useMemo(
        () => vehicles.filter((v) => v.status === "InUse" || v.status === "Assigned" || v.status === "OnTrip"),
        [vehicles]
    );
    const availableDriversCount = useMemo(
        () => drivers.filter((d) => d.status === "Available" && d.isActive !== false).length,
        [drivers]
    );

    const unallocatedShipments = useMemo(() => {
        const activeTracking = new Set(
            assignments.filter((a) => a.status === "Active").map((a) => String(a.trackingNumber || "").trim())
        );
        return shipments.filter((s) => {
            const code = String(s.trackingNumber || s.bookingId || "").trim();
            return String(s.status || "").toLowerCase() === "confirmed" && !activeTracking.has(code);
        });
    }, [shipments, assignments]);

    const selectedShipment = useMemo(
        () => unallocatedShipments.find((s) => String(getItemId(s)) === String(assignmentForm.shipmentId)) || null,
        [unallocatedShipments, assignmentForm.shipmentId]
    );

    const filteredVehicles = useMemo(() => {
        const term = vehicleSearch.trim().toLowerCase();
        return vehicles.filter((v) => {
            const matchSearch =
                !term ||
                `${v.registrationNumber} ${v.categoryName || ""} ${v.vehicleType}`.toLowerCase().includes(term);
            const matchCat =
                vehicleCategoryFilter === "All" ||
                String(v.vehicleCategoryId || "") === vehicleCategoryFilter;
            const matchStatus =
                vehicleStatusFilter === "All" ||
                v.status === vehicleStatusFilter ||
                (vehicleStatusFilter === "Assigned" && (v.status === "InUse" || v.status === "Assigned" || v.status === "OnTrip"));
            return matchSearch && matchCat && matchStatus;
        });
    }, [vehicles, vehicleSearch, vehicleCategoryFilter, vehicleStatusFilter]);

    async function submitVehicle(e) {
        e.preventDefault();
        setSaving(true);
        setError("");
        setMessage("");
        try {
            const payload = {
                registrationNumber: vehicleForm.registrationNumber.trim(),
                vehicleType: vehicleForm.vehicleType.trim(),
                vehicleCategoryId: vehicleForm.vehicleCategoryId ? Number(vehicleForm.vehicleCategoryId) : null,
                capacityKg: Number(vehicleForm.capacityKg),
                cargoLengthCm: Number(vehicleForm.cargoLengthCm),
                cargoWidthCm: Number(vehicleForm.cargoWidthCm),
                cargoHeightCm: Number(vehicleForm.cargoHeightCm)
            };
            if (editingVehicleId) {
                await fleetService.updateVehicle(editingVehicleId, payload);
                setMessage("Vehicle updated.");
            } else {
                await fleetService.createVehicle(payload);
                setMessage("Vehicle registered.");
            }
            setShowVehicleModal(false);
            setEditingVehicleId(null);
            setVehicleForm(EMPTY_VEHICLE);
            await load();
        } catch (err) {
            setError(err.message || "Unable to save vehicle.");
        } finally {
            setSaving(false);
        }
    }

    async function submitDriver(e) {
        e.preventDefault();
        setSaving(true);
        setError("");
        setMessage("");
        try {
            await fleetService.createDriver(driverForm);
            setDriverForm(EMPTY_DRIVER);
            setShowDriverModal(false);
            setMessage("Driver registered.");
            await load();
        } catch (err) {
            setError(err.message || "Unable to register driver.");
        } finally {
            setSaving(false);
        }
    }

    async function handlePrimaryDriverSave(vehicleId, driverId) {
        setSaving(true);
        setError("");
        setMessage("");
        try {
            const res = await fleetService.assignPrimaryDriver(vehicleId, driverId);
            setMessage(res.message || "Vehicle driver updated.");
            setDriverAssignModalVehicle(null);
            setVehicleAssignModalDriver(null);
            await load();
        } catch (err) {
            setError(err.message || "Unable to update vehicle driver.");
        } finally {
            setSaving(false);
        }
    }

    async function submitAssignment(e) {
        e.preventDefault();
        setSaving(true);
        setError("");
        setMessage("");
        try {
            await fleetService.autoAssign({
                shipmentId: Number(assignmentForm.shipmentId),
                vehicleId: Number(assignmentForm.vehicleId),
                driverId: assignmentForm.driverId ? Number(assignmentForm.driverId) : null
            });
            setAssignmentForm({ shipmentId: "", vehicleId: "", driverId: "" });
            setSelectedCategoryId("");
            setSelectableVehicles([]);
            setDriverMatch(null);
            setMessage("Shipment assigned successfully.");
            await load();
        } catch (err) {
            setError(err.message || "Unable to assign shipment.");
        } finally {
            setSaving(false);
        }
    }

    async function handleReleaseAssignment(assignmentId) {
        setSaving(true);
        setError("");
        setMessage("");
        try {
            await fleetService.releaseAssignment(assignmentId);
            setMessage("Assignment released. Vehicle and driver returned to Available.");
            await load();
        } catch (err) {
            setError(err.message || "Unable to release assignment.");
        } finally {
            setSaving(false);
        }
    }

    return (
        <section className="module-page fp-page">
            <header className="fp-header">
                <div>
                    <h1>Fleet &amp; Capacity Planning</h1>
                    <p>Monitor fleet availability, manage vehicles &amp; drivers, and assign shipments.</p>
                </div>
                <button type="button" className="button-secondary" onClick={load} disabled={loading}>
                    ↻ Refresh
                </button>
            </header>

            <nav className="fp-tabs" aria-label="Fleet sections">
                {[
                    ["overview", "Overview"],
                    ["vehicles", "Vehicles"],
                    ["drivers-assignments", "Drivers & Assignments"]
                ].map(([id, label]) => (
                    <button
                        key={id}
                        type="button"
                        className={tab === id ? "active" : ""}
                        onClick={() => setTab(id)}
                    >
                        {label}
                    </button>
                ))}
            </nav>

            {error && <div className="bk-alert bk-alert-error" role="alert">{error}</div>}
            {message && <div className="bk-alert bk-alert-success" role="status">{message}</div>}

            {loading ? (
                <div className="fp-panel">Loading fleet data…</div>
            ) : (
                <>
                    {tab === "overview" && (
                        <div className="fp-stack">
                            <div className="fp-metrics">
                                <div className="fp-metric"><span>Total Vehicles</span><strong>{vehicles.length}</strong></div>
                                <div className="fp-metric"><span>Available Vehicles</span><strong>{availableVehiclesCount}</strong></div>
                                <div className="fp-metric"><span>Assigned Vehicles</span><strong>{assignedVehicles.length}</strong></div>
                                <div className="fp-metric"><span>Available Drivers</span><strong>{availableDriversCount}</strong></div>
                            </div>

                            <section className="fp-panel">
                                <h2>Vehicle Availability Summary</h2>
                                <div className="fp-table-wrap">
                                    <table className="fp-table">
                                        <thead>
                                            <tr>
                                                <th>Category</th>
                                                <th>Total</th>
                                                <th>Available</th>
                                                <th>Assigned</th>
                                                <th>Maintenance</th>
                                                <th>Status</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {categories.map((c) => (
                                                <tr key={c.id}>
                                                    <td><strong>{c.name}</strong></td>
                                                    <td>{c.totalVehiclesCount}</td>
                                                    <td>{c.availableVehiclesCount}</td>
                                                    <td>{c.assignedVehiclesCount}</td>
                                                    <td>{c.maintenanceVehiclesCount}</td>
                                                    <td>
                                                        <span className={`fp-pill ${statusPillClass(c.statusLabel)}`}>
                                                            {c.statusLabel}
                                                        </span>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </section>

                            <div className="fp-two-col">
                                <section className="fp-panel">
                                    <h2>Recent Vehicle Assignments</h2>
                                    <div className="fp-table-wrap">
                                        <table className="fp-table">
                                            <thead>
                                                <tr>
                                                    <th>Tracking #</th>
                                                    <th>Vehicle</th>
                                                    <th>Driver</th>
                                                    <th>Status</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {assignments.slice(0, 6).map((a) => (
                                                    <tr key={a.id}>
                                                        <td><strong>{a.trackingNumber}</strong></td>
                                                        <td>{a.vehicle}</td>
                                                        <td>{a.driver}</td>
                                                        <td>
                                                            <span className={`fp-pill ${statusPillClass(a.status)}`}>{a.status}</span>
                                                        </td>
                                                    </tr>
                                                ))}
                                                {!assignments.length && (
                                                    <tr><td colSpan="4" className="fp-muted">No assignments recorded yet.</td></tr>
                                                )}
                                            </tbody>
                                        </table>
                                    </div>
                                </section>

                                <section className="fp-panel">
                                    <h2>Vehicles Currently on Trips</h2>
                                    <div className="fp-table-wrap">
                                        <table className="fp-table">
                                            <thead>
                                                <tr>
                                                    <th>Vehicle</th>
                                                    <th>Category</th>
                                                    <th>Driver</th>
                                                    <th>Shipment</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {assignedVehicles.map((v) => (
                                                    <tr key={v.id}>
                                                        <td><strong>{v.registrationNumber}</strong></td>
                                                        <td>{v.categoryName || v.vehicleType}</td>
                                                        <td>{v.activeAssignment?.driverName || v.primaryDriver?.fullName || "—"}</td>
                                                        <td>{v.activeAssignment?.trackingNumber || "—"}</td>
                                                    </tr>
                                                ))}
                                                {!assignedVehicles.length && (
                                                    <tr><td colSpan="4" className="fp-muted">No vehicles are currently on trips.</td></tr>
                                                )}
                                            </tbody>
                                        </table>
                                    </div>
                                </section>
                            </div>
                        </div>
                    )}

                    {tab === "vehicles" && (
                        <div className="fp-stack">
                            <div className="fp-toolbar">
                                <h2>Fleet Vehicles</h2>
                                <div className="fp-filters">
                                    <input
                                        aria-label="Search vehicles"
                                        placeholder="Search registration…"
                                        value={vehicleSearch}
                                        onChange={(e) => setVehicleSearch(e.target.value)}
                                    />
                                    <select
                                        aria-label="Category filter"
                                        value={vehicleCategoryFilter}
                                        onChange={(e) => setVehicleCategoryFilter(e.target.value)}
                                    >
                                        <option value="All">All Categories</option>
                                        {categories.map((c) => (
                                            <option key={c.id} value={String(c.id)}>{c.name}</option>
                                        ))}
                                    </select>
                                    <select
                                        aria-label="Availability filter"
                                        value={vehicleStatusFilter}
                                        onChange={(e) => setVehicleStatusFilter(e.target.value)}
                                    >
                                        <option value="All">All Statuses</option>
                                        <option value="Available">Available</option>
                                        <option value="Assigned">Assigned</option>
                                        <option value="Maintenance">Maintenance</option>
                                        <option value="Inactive">Unavailable</option>
                                    </select>
                                    <button
                                        type="button"
                                        className="button-primary"
                                        onClick={() => {
                                            setEditingVehicleId(null);
                                            setVehicleForm(EMPTY_VEHICLE);
                                            setShowVehicleModal(true);
                                        }}
                                    >
                                        + Add Vehicle
                                    </button>
                                </div>
                            </div>

                            {!filteredVehicles.length ? (
                                <div className="fp-panel fp-muted">No vehicles match the current filters.</div>
                            ) : (
                                <div className="fp-veh-grid">
                                    {filteredVehicles.map((v) => {
                                        const vol = v.availableVolumeM3 ?? vehicleVolume(v);
                                        const dims = v.cargoLengthCm && v.cargoWidthCm && v.cargoHeightCm
                                            ? `${v.cargoLengthCm} × ${v.cargoWidthCm} × ${v.cargoHeightCm} cm`
                                            : "—";
                                        return (
                                            <article key={v.id} className="fp-veh-card">
                                                <div className="fp-veh-card-top">
                                                    <div className="fp-veh-title-row">
                                                        <VehicleIllustration categoryName={v.categoryName || v.vehicleType} />
                                                        <div>
                                                            <strong>{v.registrationNumber}</strong>
                                                            <small>{v.categoryName || v.vehicleType}</small>
                                                        </div>
                                                    </div>
                                                    <span className={`fp-pill ${statusPillClass(v.status)}`}>
                                                        {displayVehicleStatus(v.status)}
                                                    </span>
                                                </div>

                                                <div className="fp-veh-specs">
                                                    <span>Payload: <strong>{formatNumber(v.capacityKg)} kg</strong></span>
                                                    <span>Volume: <strong>{vol != null ? `${formatNumber(vol)} m³` : "—"}</strong></span>
                                                    <span>Dimensions: <strong>{dims}</strong></span>
                                                    <span>Driver: <strong>{v.primaryDriver?.fullName || "Unassigned"}</strong></span>
                                                </div>

                                                <div className="fp-veh-actions">
                                                    <button type="button" className="button-secondary" onClick={() => setDetailVehicle(v)}>
                                                        View Details
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="button-secondary"
                                                        disabled={Boolean(v.activeAssignment)}
                                                        onClick={() => {
                                                            setDriverAssignModalVehicle(v);
                                                            setSelectedPrimaryDriverId(v.primaryDriverId ? String(v.primaryDriverId) : "");
                                                        }}
                                                    >
                                                        {v.primaryDriver ? "Change Driver" : "Assign Driver"}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="button-secondary"
                                                        onClick={() => {
                                                            setEditingVehicleId(v.id);
                                                            setVehicleForm({
                                                                registrationNumber: v.registrationNumber || "",
                                                                vehicleType: v.vehicleType || "",
                                                                vehicleCategoryId: v.vehicleCategoryId ? String(v.vehicleCategoryId) : "",
                                                                capacityKg: v.capacityKg ?? "",
                                                                cargoLengthCm: v.cargoLengthCm ?? "",
                                                                cargoWidthCm: v.cargoWidthCm ?? "",
                                                                cargoHeightCm: v.cargoHeightCm ?? ""
                                                            });
                                                            setShowVehicleModal(true);
                                                        }}
                                                    >
                                                        Edit
                                                    </button>
                                                </div>
                                            </article>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}

                    {tab === "drivers-assignments" && (
                        <div className="fp-stack">
                            <section className="fp-panel">
                                <h2>Assign Vehicle to Shipment</h2>
                                <form onSubmit={submitAssignment} className="fp-assign-form">
                                    <div className="fp-step-block">
                                        <div className="fp-step-head">
                                            <span>Step 1 · Select Confirmed Shipment</span>
                                        </div>
                                        <select
                                            required
                                            value={assignmentForm.shipmentId}
                                            onChange={async (e) => {
                                                const sid = e.target.value;
                                                setAssignmentForm({ shipmentId: sid, vehicleId: "", driverId: "" });
                                                setDriverMatch(null);
                                                await loadCategories(sid);
                                                if (selectedCategoryId) {
                                                    setVehiclesLoading(true);
                                                    try {
                                                        const list = await fleetService.getSelectableVehicles(sid, selectedCategoryId);
                                                        setSelectableVehicles(Array.isArray(list) ? list : []);
                                                    } catch {
                                                        setSelectableVehicles([]);
                                                    } finally {
                                                        setVehiclesLoading(false);
                                                    }
                                                }
                                            }}
                                        >
                                            <option value="">Select a confirmed shipment…</option>
                                            {unallocatedShipments.map((s) => {
                                                const sid = String(getItemId(s));
                                                return (
                                                    <option key={sid} value={sid}>
                                                        {s.trackingNumber || s.bookingId} — {s.origin} → {s.destination} ({formatNumber(s.totalWeightKg)} kg)
                                                    </option>
                                                );
                                            })}
                                        </select>
                                    </div>

                                    <VehicleSelectionCards
                                        categories={categories}
                                        categoriesLoading={categoriesLoading}
                                        selectedCategoryId={selectedCategoryId}
                                        onSelectCategory={async (cat) => {
                                            setSelectedCategoryId(String(cat.id));
                                            setAssignmentForm((prev) => ({ ...prev, vehicleId: "", driverId: "" }));
                                            setDriverMatch(null);
                                            setVehiclesLoading(true);
                                            try {
                                                const list = await fleetService.getSelectableVehicles(assignmentForm.shipmentId, cat.id);
                                                setSelectableVehicles(Array.isArray(list) ? list : []);
                                            } catch {
                                                setSelectableVehicles([]);
                                            } finally {
                                                setVehiclesLoading(false);
                                            }
                                        }}
                                        vehiclesInCategory={selectableVehicles}
                                        vehiclesLoading={vehiclesLoading}
                                        selectedVehicleId={assignmentForm.vehicleId}
                                        onSelectVehicle={async (veh) => {
                                            setAssignmentForm((prev) => ({ ...prev, vehicleId: String(veh.id), driverId: "" }));
                                            setError("");
                                            try {
                                                const match = await fleetService.matchDriver(veh.id);
                                                setDriverMatch(match);
                                                if (match?.matchedDriver?.id) {
                                                    setAssignmentForm((prev) => ({
                                                        ...prev,
                                                        vehicleId: String(veh.id),
                                                        driverId: String(match.matchedDriver.id)
                                                    }));
                                                }
                                            } catch (err) {
                                                setDriverMatch(null);
                                                setError(err.message || "Unable to match driver.");
                                            }
                                        }}
                                        driverMatch={driverMatch}
                                        selectedDriverId={assignmentForm.driverId}
                                        onSelectDriver={(driverId) => setAssignmentForm((prev) => ({ ...prev, driverId }))}
                                        selectedShipment={selectedShipment}
                                        saving={saving}
                                    />

                                    <div className="fp-form-end">
                                        <button
                                            type="submit"
                                            className="button-primary"
                                            disabled={saving || !assignmentForm.shipmentId || !assignmentForm.vehicleId || !assignmentForm.driverId}
                                        >
                                            {saving ? "Assigning…" : "Confirm Assignment"}
                                        </button>
                                    </div>
                                </form>
                            </section>

                            <section className="fp-panel">
                                <div className="fp-toolbar" style={{ marginBottom: "10px" }}>
                                    <h2>Drivers</h2>
                                    <button type="button" className="button-primary" onClick={() => setShowDriverModal(true)}>
                                        + Add Driver
                                    </button>
                                </div>
                                <div className="fp-table-wrap">
                                    <table className="fp-table">
                                        <thead>
                                            <tr>
                                                <th>Driver Name</th>
                                                <th>Phone</th>
                                                <th>Licence Type</th>
                                                <th>Assigned Vehicle</th>
                                                <th>Status</th>
                                                <th>Actions</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {drivers.map((d) => (
                                                <tr key={d.id}>
                                                    <td><strong>{d.fullName}</strong></td>
                                                    <td>{d.phone || "—"}</td>
                                                    <td>{d.licenseType || "LMV-Cargo"}</td>
                                                    <td>{d.assignedVehicle?.registrationNumber || d.activeAssignment?.vehicleRegistrationNumber || assignments.find((a) => a.status === "Active" && (a.driverId === d.id || a.driver === d.fullName))?.vehicle || "Unassigned"}</td>
                                                    <td>
                                                        <span className={`fp-pill ${statusPillClass(d.status)}`}>{d.status}</span>
                                                    </td>
                                                    <td className="fp-row-actions">
                                                        <button
                                                            type="button"
                                                            className="button-secondary"
                                                            disabled={d.status === "OnTrip" || Boolean(d.activeAssignment)}
                                                            onClick={() => {
                                                                setVehicleAssignModalDriver(d);
                                                                setSelectedAssignVehicleId(d.assignedVehicle ? String(d.assignedVehicle.id) : "");
                                                            }}
                                                        >
                                                            {d.assignedVehicle ? "Change Vehicle" : "Assign Vehicle"}
                                                        </button>
                                                        <button type="button" className="button-secondary" onClick={() => setDetailDriver(d)}>
                                                            View Details
                                                        </button>
                                                    </td>
                                                </tr>
                                            ))}
                                            {!drivers.length && (
                                                <tr><td colSpan="6" className="fp-muted">No drivers registered.</td></tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </section>

                            <section className="fp-panel">
                                <h2>Assignments</h2>
                                <div className="fp-table-wrap">
                                    <table className="fp-table">
                                        <thead>
                                            <tr>
                                                <th>Tracking #</th>
                                                <th>Vehicle</th>
                                                <th>Driver</th>
                                                <th>Date</th>
                                                <th>Status</th>
                                                <th>Action</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {assignments.map((a) => (
                                                <tr key={a.id}>
                                                    <td><strong>{a.trackingNumber}</strong></td>
                                                    <td>{a.vehicle}</td>
                                                    <td>{a.driver}</td>
                                                    <td>{a.assignedAtUtc ? new Date(a.assignedAtUtc).toLocaleString() : "—"}</td>
                                                    <td>
                                                        <span className={`fp-pill ${statusPillClass(a.status)}`}>{a.status}</span>
                                                    </td>
                                                    <td>
                                                        {a.status === "Active" && !a.isConsolidated && (
                                                            <button
                                                                type="button"
                                                                className="button-secondary"
                                                                disabled={saving}
                                                                onClick={() => handleReleaseAssignment(a.assignmentId)}
                                                            >
                                                                Release
                                                            </button>
                                                        )}
                                                    </td>
                                                </tr>
                                            ))}
                                            {!assignments.length && (
                                                <tr><td colSpan="6" className="fp-muted">No shipment assignments recorded.</td></tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </section>
                        </div>
                    )}
                </>
            )}

            {/* Add / Edit Vehicle Modal */}
            {showVehicleModal && (
                <div className="fp-modal-backdrop" role="dialog" aria-modal="true">
                    <div className="fp-modal">
                        <div className="fp-modal-head">
                            <h2>{editingVehicleId ? "Edit Vehicle" : "Add Vehicle"}</h2>
                            <button type="button" className="button-secondary" onClick={() => setShowVehicleModal(false)}>Close</button>
                        </div>
                        <form onSubmit={submitVehicle} className="fp-modal-form">
                            <div className="fp-form-grid">
                                <label>
                                    Category
                                    <select
                                        required
                                        value={vehicleForm.vehicleCategoryId}
                                        onChange={(e) => {
                                            const catId = e.target.value;
                                            const cat = categories.find((c) => String(c.id) === catId);
                                            if (cat) {
                                                const dims = String(cat.dimensions || "").match(/(\d+(?:\.\d+)?)\s*×\s*(\d+(?:\.\d+)?)\s*×\s*(\d+(?:\.\d+)?)/);
                                                setVehicleForm({
                                                    ...vehicleForm,
                                                    vehicleCategoryId: catId,
                                                    vehicleType: cat.name,
                                                    capacityKg: String(cat.defaultCapacityKg || ""),
                                                    cargoLengthCm: dims ? dims[1] : vehicleForm.cargoLengthCm,
                                                    cargoWidthCm: dims ? dims[2] : vehicleForm.cargoWidthCm,
                                                    cargoHeightCm: dims ? dims[3] : vehicleForm.cargoHeightCm
                                                });
                                            } else {
                                                setVehicleForm({ ...vehicleForm, vehicleCategoryId: "" });
                                            }
                                        }}
                                    >
                                        <option value="">Select category</option>
                                        {categories.map((c) => (
                                            <option key={c.id} value={c.id}>{c.name}</option>
                                        ))}
                                    </select>
                                </label>
                                <label>
                                    Registration Number
                                    <input
                                        required
                                        maxLength="30"
                                        placeholder="e.g. KA 01 AB 1234"
                                        value={vehicleForm.registrationNumber}
                                        onChange={(e) => setVehicleForm({ ...vehicleForm, registrationNumber: e.target.value })}
                                    />
                                </label>
                                <label>
                                    Vehicle Type
                                    <input
                                        required
                                        maxLength="80"
                                        value={vehicleForm.vehicleType}
                                        onChange={(e) => setVehicleForm({ ...vehicleForm, vehicleType: e.target.value })}
                                    />
                                </label>
                                <label>
                                    Payload Capacity (kg)
                                    <input
                                        required
                                        type="number"
                                        min="0.01"
                                        step="0.01"
                                        value={vehicleForm.capacityKg}
                                        onChange={(e) => setVehicleForm({ ...vehicleForm, capacityKg: e.target.value })}
                                    />
                                </label>
                                <label>
                                    Length (cm)
                                    <input
                                        required
                                        type="number"
                                        min="0.01"
                                        step="0.01"
                                        value={vehicleForm.cargoLengthCm}
                                        onChange={(e) => setVehicleForm({ ...vehicleForm, cargoLengthCm: e.target.value })}
                                    />
                                </label>
                                <label>
                                    Width (cm)
                                    <input
                                        required
                                        type="number"
                                        min="0.01"
                                        step="0.01"
                                        value={vehicleForm.cargoWidthCm}
                                        onChange={(e) => setVehicleForm({ ...vehicleForm, cargoWidthCm: e.target.value })}
                                    />
                                </label>
                                <label>
                                    Height (cm)
                                    <input
                                        required
                                        type="number"
                                        min="0.01"
                                        step="0.01"
                                        value={vehicleForm.cargoHeightCm}
                                        onChange={(e) => setVehicleForm({ ...vehicleForm, cargoHeightCm: e.target.value })}
                                    />
                                </label>
                                <label>
                                    Volume (m³)
                                    <input
                                        readOnly
                                        value={
                                            vehicleForm.cargoLengthCm && vehicleForm.cargoWidthCm && vehicleForm.cargoHeightCm
                                                ? ((Number(vehicleForm.cargoLengthCm) * Number(vehicleForm.cargoWidthCm) * Number(vehicleForm.cargoHeightCm)) / 1_000_000).toFixed(2)
                                                : "—"
                                        }
                                    />
                                </label>
                            </div>
                            <div className="fp-form-end">
                                <button type="button" className="button-secondary" onClick={() => setShowVehicleModal(false)}>Cancel</button>
                                <button type="submit" className="button-primary" disabled={saving}>
                                    {saving ? "Saving…" : editingVehicleId ? "Save Changes" : "Register Vehicle"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Vehicle Details Modal */}
            {detailVehicle && (
                <div className="fp-modal-backdrop" role="dialog" aria-modal="true">
                    <div className="fp-modal fp-modal-sm">
                        <div className="fp-modal-head">
                            <h2>{detailVehicle.registrationNumber}</h2>
                            <button type="button" className="button-secondary" onClick={() => setDetailVehicle(null)}>Close</button>
                        </div>
                        <div className="fp-detail-list">
                            <div><span>Category</span><strong>{detailVehicle.categoryName || detailVehicle.vehicleType}</strong></div>
                            <div><span>Status</span><strong>{displayVehicleStatus(detailVehicle.status)}</strong></div>
                            <div><span>Payload</span><strong>{formatNumber(detailVehicle.capacityKg)} kg</strong></div>
                            <div><span>Volume</span><strong>{detailVehicle.availableVolumeM3 ?? vehicleVolume(detailVehicle) ?? "—"} m³</strong></div>
                            <div><span>Primary Driver</span><strong>{detailVehicle.primaryDriver ? `${detailVehicle.primaryDriver.fullName} (${detailVehicle.primaryDriver.licenseType})` : "Unassigned"}</strong></div>
                            <div><span>Active Shipment</span><strong>{detailVehicle.activeAssignment?.trackingNumber || "None"}</strong></div>
                        </div>
                    </div>
                </div>
            )}

            {/* Assign / Change Primary Driver Modal (from Vehicles tab) */}
            {driverAssignModalVehicle && (
                <div className="fp-modal-backdrop" role="dialog" aria-modal="true">
                    <div className="fp-modal fp-modal-sm">
                        <div className="fp-modal-head">
                            <h2>Assign Driver — {driverAssignModalVehicle.registrationNumber}</h2>
                            <button type="button" className="button-secondary" onClick={() => setDriverAssignModalVehicle(null)}>Close</button>
                        </div>
                        <div className="fp-modal-form">
                            <label>
                                Primary Driver
                                <select
                                    value={selectedPrimaryDriverId}
                                    onChange={(e) => setSelectedPrimaryDriverId(e.target.value)}
                                >
                                    <option value="">Unassigned</option>
                                    {drivers
                                        .filter((d) => d.isActive !== false)
                                        .map((d) => (
                                            <option key={d.id} value={d.id}>
                                                {d.fullName} · {d.licenseType} ({d.status})
                                            </option>
                                        ))}
                                </select>
                            </label>
                            <div className="fp-form-end">
                                <button type="button" className="button-secondary" onClick={() => setDriverAssignModalVehicle(null)}>Cancel</button>
                                <button
                                    type="button"
                                    className="button-primary"
                                    disabled={saving}
                                    onClick={() => handlePrimaryDriverSave(driverAssignModalVehicle.id, selectedPrimaryDriverId)}
                                >
                                    {saving ? "Saving…" : "Save Driver"}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Add Driver Modal */}
            {showDriverModal && (
                <div className="fp-modal-backdrop" role="dialog" aria-modal="true">
                    <div className="fp-modal fp-modal-sm">
                        <div className="fp-modal-head">
                            <h2>Add Driver</h2>
                            <button type="button" className="button-secondary" onClick={() => setShowDriverModal(false)}>Close</button>
                        </div>
                        <form onSubmit={submitDriver} className="fp-modal-form">
                            <div className="fp-form-grid">
                                <label>
                                    Full Name
                                    <input required maxLength="150" value={driverForm.fullName} onChange={(e) => setDriverForm({ ...driverForm, fullName: e.target.value })} />
                                </label>
                                <label>
                                    Phone
                                    <input maxLength="30" value={driverForm.phone} onChange={(e) => setDriverForm({ ...driverForm, phone: e.target.value })} />
                                </label>
                                <label>
                                    Licence Number
                                    <input required maxLength="60" value={driverForm.licenseNumber} onChange={(e) => setDriverForm({ ...driverForm, licenseNumber: e.target.value })} />
                                </label>
                                <label>
                                    Licence Type
                                    <select value={driverForm.licenseType} onChange={(e) => setDriverForm({ ...driverForm, licenseType: e.target.value })}>
                                        <option value="LMV-Cargo">LMV-Cargo</option>
                                        <option value="MCV-Cargo">MCV-Cargo</option>
                                        <option value="HGV">HGV</option>
                                        <option value="Trailer-HGV">Trailer-HGV</option>
                                    </select>
                                </label>
                            </div>
                            <div className="fp-form-end">
                                <button type="button" className="button-secondary" onClick={() => setShowDriverModal(false)}>Cancel</button>
                                <button type="submit" className="button-primary" disabled={saving}>Add Driver</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Driver Details Modal */}
            {detailDriver && (
                <div className="fp-modal-backdrop" role="dialog" aria-modal="true">
                    <div className="fp-modal fp-modal-sm">
                        <div className="fp-modal-head">
                            <h2>{detailDriver.fullName}</h2>
                            <button type="button" className="button-secondary" onClick={() => setDetailDriver(null)}>Close</button>
                        </div>
                        <div className="fp-detail-list">
                            <div><span>Phone</span><strong>{detailDriver.phone || "—"}</strong></div>
                            <div><span>Licence</span><strong>{detailDriver.licenseNumber} ({detailDriver.licenseType})</strong></div>
                            <div><span>Status</span><strong>{detailDriver.status}</strong></div>
                            <div><span>Assigned Vehicle</span><strong>{detailDriver.assignedVehicle?.registrationNumber || "Unassigned"}</strong></div>
                            <div><span>Current Shipment</span><strong>{detailDriver.activeAssignment?.trackingNumber || "None"}</strong></div>
                        </div>
                    </div>
                </div>
            )}

            {/* Assign / Change Vehicle Modal (from Drivers tab) */}
            {vehicleAssignModalDriver && (
                <div className="fp-modal-backdrop" role="dialog" aria-modal="true">
                    <div className="fp-modal fp-modal-sm">
                        <div className="fp-modal-head">
                            <h2>Assign Vehicle — {vehicleAssignModalDriver.fullName}</h2>
                            <button type="button" className="button-secondary" onClick={() => setVehicleAssignModalDriver(null)}>Close</button>
                        </div>
                        <div className="fp-modal-form">
                            <label>
                                Vehicle
                                <select
                                    value={selectedAssignVehicleId}
                                    onChange={(e) => setSelectedAssignVehicleId(e.target.value)}
                                >
                                    <option value="">Unassigned</option>
                                    {vehicles.map((v) => (
                                        <option key={v.id} value={v.id}>
                                            {v.registrationNumber} ({v.categoryName || v.vehicleType})
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <div className="fp-form-end">
                                <button type="button" className="button-secondary" onClick={() => setVehicleAssignModalDriver(null)}>Cancel</button>
                                <button
                                    type="button"
                                    className="button-primary"
                                    disabled={saving}
                                    onClick={() => {
                                        if (!selectedAssignVehicleId && vehicleAssignModalDriver.assignedVehicle) {
                                            handlePrimaryDriverSave(vehicleAssignModalDriver.assignedVehicle.id, null);
                                        } else if (selectedAssignVehicleId) {
                                            handlePrimaryDriverSave(Number(selectedAssignVehicleId), vehicleAssignModalDriver.id);
                                        } else {
                                            setVehicleAssignModalDriver(null);
                                        }
                                    }}
                                >
                                    {saving ? "Saving…" : "Save Assignment"}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </section>
    );
}
