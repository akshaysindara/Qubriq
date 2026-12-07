import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { loadOptimizationService } from "../services/loadOptimizationService";
import { bookingService } from "../services/bookingService";
import { fleetService } from "../services/fleetService";
import LoadScene3D from "../components/loadOptimization/LoadScene3D";
import {
    evaluateCorridorMatch,
    getOrderedCorridorStops,
    normalizeHub
} from "../utils/corridorMatcher";
import "../styles/dashboard.css";
import "../styles/load-optimization.css";

const SPECS_STORAGE_KEY = "qubriq_booking_specs";

const number = (value, digits = 1) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed.toFixed(digits) : "—";
};

const PRIORITY_RANK = {
    Urgent: 1,
    High: 2,
    Normal: 3,
    Low: 4
};

function persistInlineSpecs(trackingNumber, pkg) {
    if (!trackingNumber) return;
    try {
        const raw = window.localStorage.getItem(SPECS_STORAGE_KEY);
        const cache = raw ? JSON.parse(raw) : {};
        cache[trackingNumber] = {
            ...(cache[trackingNumber] || {}),
            lengthCm: Number(pkg.lengthCm) > 0 ? Number(pkg.lengthCm) : null,
            widthCm: Number(pkg.widthCm) > 0 ? Number(pkg.widthCm) : null,
            heightCm: Number(pkg.heightCm) > 0 ? Number(pkg.heightCm) : null,
            packageCount: Number(pkg.quantity) > 0 ? Number(pkg.quantity) : null,
            totalWeightKg:
                Number(pkg.weightKg) > 0 && Number(pkg.quantity) > 0
                    ? Number((Number(pkg.weightKg) * Number(pkg.quantity)).toFixed(2))
                    : null,
            isFragile: Boolean(pkg.isFragile)
        };
        window.localStorage.setItem(SPECS_STORAGE_KEY, JSON.stringify(cache));
    } catch {
        // Ignore storage errors
    }
}

const createPackageFromBooking = (index = 1, assignment = {}, booking = null) => {
    const rawQty = Number(booking?.packageCount);
    const qty = rawQty > 0 ? rawQty : 1;
    const totalWt = Number(booking?.totalWeightKg ?? booking?.weight ?? 0);
    const unitWt =
        totalWt > 0 && qty > 0
            ? Number((totalWt / qty).toFixed(2))
            : totalWt > 0
            ? totalWt
            : 0;

    const priority = booking?.priority || "Normal";
    const deliveryDate = booking?.expectedDeliveryDate || booking?.pickupDate || "";
    const tracking =
        booking?.bookingId || booking?.trackingNumber || assignment.trackingNumber || "";
    const destination =
        booking?.deliveryLocation || booking?.destination || assignment.destination || "";
    const origin =
        booking?.pickupLocation || booking?.origin || assignment.origin || "";
    const baseName =
        booking?.cargoName ||
        booking?.cargoType ||
        (tracking ? `Cargo (${tracking})` : `Cargo #${index}`);

    const len = booking?.lengthCm ?? booking?.cargoLengthCm ?? booking?.length;
    const wid = booking?.widthCm ?? booking?.cargoWidthCm ?? booking?.width;
    const hgt = booking?.heightCm ?? booking?.cargoHeightCm ?? booking?.height;
    const hasRecordedDims = Number(len) > 0 && Number(wid) > 0 && Number(hgt) > 0;

    return {
        id: `booking-pkg-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
        shipmentId: booking?.id ?? booking?.shipmentId ?? assignment.shipmentId,
        packageCode: tracking || `PKG-${String(index).padStart(2, "0")}`,
        description: baseName,
        origin,
        destination,
        priority,
        deliveryDate,
        quantity: qty,
        lengthCm: Number(len) > 0 ? Number(len) : "",
        widthCm: Number(wid) > 0 ? Number(wid) : "",
        heightCm: Number(hgt) > 0 ? Number(hgt) : "",
        hasRecordedDims,
        weightKg: unitWt,
        isFragile: Boolean(booking?.isFragile)
    };
};

function sortPackagesForTransit(packages, trunkOrigin = "", trunkDest = "") {
    const orderedStops =
        trunkOrigin && trunkDest
            ? getOrderedCorridorStops(
                  trunkOrigin,
                  packages.map((p) => p.destination),
                  trunkDest
              )
            : [];

    return [...packages].sort((a, b) => {
        if (orderedStops.length > 0) {
            const stopIdxA = orderedStops.findIndex(
                (s) => s.toLowerCase() === normalizeHub(a.destination).toLowerCase()
            );
            const stopIdxB = orderedStops.findIndex(
                (s) => s.toLowerCase() === normalizeHub(b.destination).toLowerCase()
            );
            if (stopIdxA !== -1 && stopIdxB !== -1 && stopIdxA !== stopIdxB) {
                return stopIdxB - stopIdxA;
            }
        }

        const pA = PRIORITY_RANK[a.priority] ?? 3;
        const pB = PRIORITY_RANK[b.priority] ?? 3;
        if (pA !== pB) return pB - pA;

        const dA = a.deliveryDate ? new Date(a.deliveryDate).getTime() : Number.MAX_SAFE_INTEGER;
        const dB = b.deliveryDate ? new Date(b.deliveryDate).getTime() : Number.MAX_SAFE_INTEGER;
        return dB - dA;
    });
}

function Metric({ label, value, suffix = "", sub = "", tone = "" }) {
    return (
        <div className="dashboard-card lo-metric-card">
            <span className="lo-metric-label">{label}</span>
            <strong className={`lo-metric-value ${tone}`}>
                {value}
                {suffix}
            </strong>
            {sub && <span className="lo-metric-sub">{sub}</span>}
        </div>
    );
}

function normalizeResult(payload) {
    const result = payload?.result ?? payload;
    return result
        ? { ...result, vehicleSpace: result.vehicleSpace ?? result.vehicle }
        : null;
}

export default function LoadOptimizationPage() {
    const location = useLocation();
    const navigate = useNavigate();
    const [assignments, setAssignments] = useState([]);
    const [fleetAssignments, setFleetAssignments] = useState([]);
    const [allBookings, setAllBookings] = useState([]);
    const [bookingsMap, setBookingsMap] = useState({});
    const [selectedKey, setSelectedKey] = useState("");
    const [extraBookingId, setExtraBookingId] = useState("");
    const [bookingPackages, setBookingPackages] = useState([]);
    const [runs, setRuns] = useState([]);
    const [fleetRuns, setFleetRuns] = useState([]);
    const [response, setResponse] = useState(null);
    const [runId, setRunId] = useState(null);
    const [loading, setLoading] = useState(true);
    const [historyLoading, setHistoryLoading] = useState(false);
    const [running, setRunning] = useState(false);
    const [openingRunId, setOpeningRunId] = useState(null);
    const [error, setError] = useState("");
    const [message, setMessage] = useState("");

    const selected = useMemo(
        () =>
            assignments.find(
                (x) => `${x.shipmentId}:${x.vehicleId}` === selectedKey
            ) || null,
        [assignments, selectedKey]
    );

    const hasSavedPackages = (selected?.packages?.length || 0) > 0;
    const isConsolidated = !hasSavedPackages && bookingPackages.length > 1;
    const activePackages = hasSavedPackages ? selected.packages : bookingPackages;

    const totalUnits = activePackages.reduce(
        (sum, item) => sum + Number(item.quantity || 0),
        0
    );

    const totalCargoWeight = activePackages.reduce(
        (sum, item) =>
            sum + Number(item.weightKg || 0) * Number(item.quantity || 0),
        0
    );

    const packagesReady =
        activePackages.length > 0 &&
        activePackages.every(
            (p) =>
                Number(p.quantity) >= 1 &&
                Number(p.lengthCm) > 0 &&
                Number(p.widthCm) > 0 &&
                Number(p.heightCm) > 0 &&
                Number(p.weightKg) > 0
        );

    const missingDimensions =
        !hasSavedPackages &&
        bookingPackages.some(
            (p) =>
                !(Number(p.lengthCm) > 0) ||
                !(Number(p.widthCm) > 0) ||
                !(Number(p.heightCm) > 0)
        );

    const { sameDestinationBookings, otherBookings } = useMemo(() => {
        if (!selected) return { sameDestinationBookings: [], otherBookings: [] };

        const loadedCodes = new Set(bookingPackages.map((p) => p.packageCode));

        const candidates = allBookings.filter(
            (b) =>
                b.bookingId &&
                b.bookingId !== selected.trackingNumber &&
                !loadedCodes.has(b.bookingId) &&
                String(b.status || "").toLowerCase() === "confirmed"
        );

        const corridorMatches = [];
        const others = [];

        candidates.forEach((b) => {
            const match = evaluateCorridorMatch(
                selected.origin,
                selected.destination,
                b.pickupLocation,
                b.deliveryLocation
            );
            if (match.matched) {
                corridorMatches.push({
                    ...b,
                    corridorMatchType: match.matchType
                });
            } else {
                others.push(b);
            }
        });

        return { sameDestinationBookings: corridorMatches, otherBookings: others };
    }, [allBookings, selected, bookingPackages]);

    function buildManifestFromMySql(target, map, fAssignments) {
        const basePkg = createPackageFromBooking(
            1,
            target,
            map[target.trackingNumber] || null
        );

        const consolidatedCodes = (Array.isArray(fAssignments) ? fAssignments : [])
            .filter(
                (fa) =>
                    fa.isConsolidated &&
                    fa.trackingNumber &&
                    fa.trackingNumber !== target.trackingNumber &&
                    `${fa.vehicleId}` === `${target.vehicleId}` &&
                    fa.status?.includes(target.trackingNumber)
            )
            .map((fa) => fa.trackingNumber);

        if (consolidatedCodes.length === 0) {
            return [basePkg];
        }

        const extraPkgs = consolidatedCodes
            .map((code, idx) =>
                map[code] ? createPackageFromBooking(idx + 2, target, map[code]) : null
            )
            .filter(Boolean);

        return sortPackagesForTransit(
            [basePkg, ...extraPkgs],
            target.origin,
            target.destination
        );
    }

    async function loadHistoryForShipment(shipmentId, autoPreviewLatest = false) {
        setHistoryLoading(true);
        try {
            const apiHistory = await loadOptimizationService
                .getShipmentRuns(shipmentId)
                .catch(() => []);
            const backendRuns = Array.isArray(apiHistory) ? apiHistory : [];
            setRuns(backendRuns);

            if (autoPreviewLatest && backendRuns.length > 0 && backendRuns[0].id) {
                const payload = await loadOptimizationService
                    .getRun(backendRuns[0].id)
                    .catch(() => null);
                const result = normalizeResult(payload);
                if (result) {
                    setResponse(result);
                    setRunId(backendRuns[0].id);
                }
            }
        } catch (err) {
            setRuns([]);
            setError(err.message || "Unable to load saved optimization runs.");
        } finally {
            setHistoryLoading(false);
        }
    }

    async function refreshAssignments() {
        setLoading(true);
        setError("");
        try {
            const [data, fetchedBookings, confirmedShipments, fAssignList, allDbRuns] =
                await Promise.all([
                    loadOptimizationService.getAssignedShipments(),
                    bookingService.getAll().catch(() => []),
                    fleetService.getShipments().catch(() => []),
                    fleetService.getAssignments().catch(() => []),
                    loadOptimizationService.getAllRuns().catch(() => [])
                ]);

            const cachedSpecs = bookingService.getCachedSpecs();
            const shipmentMap = {};
            (Array.isArray(confirmedShipments) ? confirmedShipments : []).forEach((s) => {
                if (s.trackingNumber) shipmentMap[s.trackingNumber] = s;
            });

            const rawBookings = Array.isArray(fetchedBookings) ? fetchedBookings : [];
            const detailedBookings = rawBookings.map((b) => {
                const ship = shipmentMap[b.bookingId] || shipmentMap[b.trackingNumber] || {};
                const cached = cachedSpecs[b.bookingId] || cachedSpecs[b.trackingNumber] || {};
                return {
                    ...b,
                    lengthCm: b.lengthCm || ship.lengthCm || cached.lengthCm,
                    widthCm: b.widthCm || ship.widthCm || cached.widthCm,
                    heightCm: b.heightCm || ship.heightCm || cached.heightCm,
                    packageCount: b.packageCount || ship.packageCount || cached.packageCount,
                    totalWeightKg:
                        b.totalWeightKg ?? b.weight ?? ship.weightKg ?? cached.totalWeightKg,
                    isFragile: b.isFragile ?? cached.isFragile
                };
            });

            setAllBookings(detailedBookings);

            const map = {};
            detailedBookings.forEach((b) => {
                if (b.bookingId) map[b.bookingId] = b;
                if (b.trackingNumber) map[b.trackingNumber] = b;
            });
            setBookingsMap(map);

            const fList = Array.isArray(fAssignList) ? fAssignList : [];
            setFleetAssignments(fList);

            const dbRunsList = Array.isArray(allDbRuns) ? allDbRuns : [];
            setFleetRuns(dbRunsList);

            const list = Array.isArray(data) ? data : [];
            setAssignments(list);

            const navState = location.state;
            if (navState?.preselectAssignmentKey && !selectedKey) {
                const target = list.find(
                    (x) =>
                        `${x.shipmentId}:${x.vehicleId}` ===
                        navState.preselectAssignmentKey
                );
                if (target) {
                    setSelectedKey(navState.preselectAssignmentKey);
                    if (!target.packages?.length) {
                        setBookingPackages(
                            buildManifestFromMySql(target, map, fList)
                        );
                    } else {
                        setBookingPackages([]);
                    }
                    await loadHistoryForShipment(target.shipmentId, true);
                    return;
                }
            }

            if (selectedKey) {
                const currentItem = list.find(
                    (x) => `${x.shipmentId}:${x.vehicleId}` === selectedKey
                );
                if (!currentItem) {
                    setSelectedKey("");
                    setBookingPackages([]);
                    setRuns([]);
                    setResponse(null);
                    setRunId(null);
                } else if (!currentItem.packages?.length) {
                    setBookingPackages(
                        buildManifestFromMySql(currentItem, map, fList)
                    );
                }
            } else if (list.length > 0) {
                const shipmentIdsWithRuns = new Set(
                    dbRunsList.map((r) => String(r.shipmentId))
                );
                const defaultTarget =
                    list.find((x) => shipmentIdsWithRuns.has(String(x.shipmentId))) ||
                    list[0];

                const defaultKey = `${defaultTarget.shipmentId}:${defaultTarget.vehicleId}`;
                setSelectedKey(defaultKey);
                if (!defaultTarget.packages?.length) {
                    setBookingPackages(
                        buildManifestFromMySql(defaultTarget, map, fList)
                    );
                } else {
                    setBookingPackages([]);
                }
                await loadHistoryForShipment(defaultTarget.shipmentId, true);
            }
        } catch (err) {
            setError(err.message || "Unable to load active Fleet assignments.");
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        refreshAssignments();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    async function chooseAssignment(key) {
        setSelectedKey(key);
        setExtraBookingId("");
        setRuns([]);
        setResponse(null);
        setRunId(null);
        setMessage("");
        setError("");
        if (!key) {
            setBookingPackages([]);
            return;
        }

        const item = assignments.find(
            (x) => `${x.shipmentId}:${x.vehicleId}` === key
        );
        if (!item) return;

        if (!item.packages?.length) {
            setBookingPackages(
                buildManifestFromMySql(item, bookingsMap, fleetAssignments)
            );
        } else {
            setBookingPackages([]);
        }

        await loadHistoryForShipment(item.shipmentId, true);
    }

    async function openFleetRun(runRecord) {
        const key = `${runRecord.shipmentId}:${runRecord.vehicleId}`;
        setSelectedKey(key);
        const item = assignments.find(
            (x) => `${x.shipmentId}:${x.vehicleId}` === key
        );
        if (item && !item.packages?.length) {
            setBookingPackages(
                buildManifestFromMySql(item, bookingsMap, fleetAssignments)
            );
        }
        await loadHistoryForShipment(runRecord.shipmentId, false);
        await openRun(runRecord.id);
    }

    async function addBookingToVehicle(booking) {
        if (!booking || !selected) return;
        setError("");
        try {
            await fleetService.consolidate({
                primaryShipmentId: Number(selected.shipmentId),
                vehicleId: Number(selected.vehicleId),
                consolidatedShipmentId: Number(booking.id),
                consolidatedTrackingNumber: booking.bookingId
            });

            setBookingPackages((prev) =>
                sortPackagesForTransit(
                    [
                        ...prev,
                        createPackageFromBooking(prev.length + 1, selected, booking)
                    ],
                    selected.origin,
                    selected.destination
                )
            );
            setMessage(
                `${booking.bookingId} consolidated onto ${selected.registrationNumber} in MySQL.`
            );
            await refreshAssignments();
        } catch (err) {
            setError(
                err.message ||
                    `Unable to consolidate ${booking.bookingId} onto ${selected.registrationNumber}.`
            );
        }
    }

    async function mergeBookingIntoLoad() {
        if (!extraBookingId) return;
        const booking = bookingsMap[extraBookingId];
        if (!booking) return;

        await addBookingToVehicle(booking);
        setExtraBookingId("");
    }

    function updatePackageDimension(id, field, value) {
        setBookingPackages((prev) =>
            prev.map((pkg) => {
                if (pkg.id !== id) return pkg;
                const updated = { ...pkg, [field]: value };
                persistInlineSpecs(updated.packageCode, updated);
                return updated;
            })
        );
    }

    function removeBookingPackage(id) {
        setBookingPackages((prev) => {
            if (prev.length <= 1) return prev;
            return prev.filter((pkg) => pkg.id !== id);
        });
    }

    async function runOptimization() {
        if (!selected) return;
        setRunning(true);
        setError("");
        setMessage("");
        setResponse(null);
        setRunId(null);

        try {
            if (hasSavedPackages && !isConsolidated) {
                const payload = await loadOptimizationService.optimizeShipment(
                    selected.shipmentId,
                    selected.vehicleId
                );
                const result = normalizeResult(payload);
                if (!result)
                    throw new Error("The optimization API returned an empty result.");

                setResponse(result);
                setRunId(payload.optimizationRunId ?? null);
                setMessage(
                    result.isFeasible
                        ? "3D loading plan generated and saved to MySQL. Vehicle is now unlocked for Route & Transportation."
                        : "Partial loading plan saved to MySQL. Review unplaced cargo."
                );

                await loadHistoryForShipment(selected.shipmentId, false);
            } else {
                const orderedPackages = sortPackagesForTransit(
                    bookingPackages,
                    selected.origin,
                    selected.destination
                );
                orderedPackages.forEach((p) => persistInlineSpecs(p.packageCode, p));

                const manualRequest = {
                    shipmentId: Number(selected.shipmentId),
                    vehicleId: Number(selected.vehicleId),
                    vehicleLengthCm: Number(selected.lengthCm),
                    vehicleWidthCm: Number(selected.widthCm),
                    vehicleHeightCm: Number(selected.heightCm),
                    maxPayloadKg: Number(selected.capacityKg),
                    packages: orderedPackages.map((p, idx) => ({
                        packageId: p.packageCode?.trim() || `PKG-${idx + 1}`,
                        description: `${p.description?.trim() || `Cargo ${idx + 1}`} [${p.packageCode} → ${normalizeHub(p.destination || selected.destination)}]`,
                        quantity: Number(p.quantity),
                        lengthCm: Number(p.lengthCm),
                        widthCm: Number(p.widthCm),
                        heightCm: Number(p.heightCm),
                        weightKg: Number(p.weightKg),
                        isFragile: Boolean(p.isFragile)
                    }))
                };

                const payload = await loadOptimizationService.optimize(manualRequest);
                const result = normalizeResult(payload);
                if (!result)
                    throw new Error("The optimization API returned an empty result.");

                let savedId = payload.optimizationRunId ?? null;
                if (!savedId) {
                    const persisted = await loadOptimizationService
                        .saveShipmentRun(selected.shipmentId, selected.vehicleId, {
                            status: result.isFeasible ? "Feasible" : "Partial",
                            placedPackages: result.placedPackages ?? 0,
                            totalPackages: result.totalPackages ?? 0,
                            totalWeightKg: totalCargoWeight,
                            volumeUtilizationPercent: result.volumeUtilizationPercent ?? 0,
                            weightUtilizationPercent:
                                result.weightUtilizationPercent ??
                                result.payloadUtilizationPercent ??
                                0,
                            resultSnapshotJson: JSON.stringify(result)
                        })
                        .catch(() => null);
                    savedId = persisted?.id ?? null;
                }

                setResponse(result);
                setRunId(savedId);
                setMessage(
                    result.isFeasible
                        ? "3D multi-stop loading plan generated and saved to MySQL in LIFO unloading order. Vehicle is ready for Route & Transportation."
                        : "Partial 3D loading plan saved to MySQL. Review unplaced cargo."
                );

                await loadHistoryForShipment(selected.shipmentId, false);
                const updatedAllRuns = await loadOptimizationService.getAllRuns().catch(() => []);
                if (Array.isArray(updatedAllRuns)) setFleetRuns(updatedAllRuns);
            }
        } catch (err) {
            if (err.status === 401)
                setError("Your session has expired. Please sign in again.");
            else if (err.status === 403)
                setError(
                    "You do not have permission to run cargo optimization."
                );
            else setError(err.message || "Unable to optimize this shipment.");
        } finally {
            setRunning(false);
        }
    }

    async function openRun(id) {
        setOpeningRunId(id);
        setError("");
        setMessage("");
        try {
            const payload = await loadOptimizationService.getRun(id);
            const result = normalizeResult(payload);
            if (!result) throw new Error("The saved optimization run is empty.");
            setResponse(result);
            setRunId(id);
            setMessage(`Loaded saved optimization run #${id} from MySQL.`);
        } catch (err) {
            setError(err.message || "Unable to open saved run.");
        } finally {
            setOpeningRunId(null);
        }
    }

    const dimensions = selected
        ? `${selected.lengthCm ?? "—"} × ${selected.widthCm ?? "—"} × ${
              selected.heightCm ?? "—"
          } cm`
        : "—";

    const vehicleReady =
        selected &&
        Number(selected.lengthCm) > 0 &&
        Number(selected.widthCm) > 0 &&
        Number(selected.heightCm) > 0 &&
        Number(selected.capacityKg) > 0;

    return (
        <section className="module-page lo-page">
            <div className="page-heading-row">
                <div>
                    <h1>3D Load Optimization</h1>
                    <p>
                        Simulate multi-cargo spatial packing ordered in LIFO
                        unloading sequence across corridor stops.
                    </p>
                </div>

                <div className="page-actions">
                    <span className="lo-engine-pill">
                        <span className="lo-engine-dot" />
                        Extreme Point 3D Solver
                    </span>
                    <button
                        type="button"
                        className="button-secondary"
                        onClick={refreshAssignments}
                        disabled={loading || running}
                    >
                        {loading ? "Refreshing..." : "Refresh"}
                    </button>
                    {selected && runs.length > 0 && (
                        <button
                            type="button"
                            className="button-secondary"
                            onClick={() =>
                                navigate("/app/routes", {
                                    state: {
                                        preselectAssignmentKey: `${selected.shipmentId}:${selected.vehicleId}`
                                    }
                                })
                            }
                        >
                            Proceed to Route Planning →
                        </button>
                    )}
                    {selected && (
                        <button
                            type="button"
                            className="button-primary"
                            onClick={runOptimization}
                            disabled={running || !vehicleReady || !packagesReady}
                        >
                            {running
                                ? "Calculating 3D Load..."
                                : "Run 3D Optimization"}
                        </button>
                    )}
                </div>
            </div>

            {error && (
                <div className="lo-alert lo-alert-error" role="alert">
                    <span>{error}</span>
                    <button
                        type="button"
                        className="lo-alert-dismiss"
                        onClick={() => setError("")}
                        aria-label="Dismiss error"
                    >
                        ✕
                    </button>
                </div>
            )}

            {message && (
                <div className="lo-alert lo-alert-success" role="status">
                    <span>{message}</span>
                    <button
                        type="button"
                        className="lo-alert-dismiss"
                        onClick={() => setMessage("")}
                        aria-label="Dismiss message"
                    >
                        ✕
                    </button>
                </div>
            )}

            {/* Step 01: Fleet Assignment Selector */}
            <div className="dashboard-card lo-card">
                <div className="lo-card-header">
                    <div className="lo-title-group">
                        <span className="lo-step-badge">01</span>
                        <div>
                            <h2>Fleet Assignment Selection</h2>
                            <p>
                                Select an active vehicle assignment as the
                                primary carrier for this route.
                            </p>
                        </div>
                    </div>
                    <span className="lo-meta-chip">
                        {assignments.length} active assignment
                        {assignments.length === 1 ? "" : "s"} ·{" "}
                        {fleetRuns.length} saved run
                        {fleetRuns.length === 1 ? "" : "s"}
                    </span>
                </div>

                <div className="lo-selector-row">
                    <label className="lo-field">
                        <span>Primary Shipment / Assigned Vehicle</span>
                        <select
                            value={selectedKey}
                            onChange={(e) => chooseAssignment(e.target.value)}
                            disabled={loading || !assignments.length}
                        >
                            <option value="">
                                {loading
                                    ? "Loading assignments..."
                                    : "View all fleet saved runs..."}
                            </option>
                            {assignments.map((x) => {
                                const runCount = fleetRuns.filter(
                                    (r) => String(r.shipmentId) === String(x.shipmentId)
                                ).length;
                                return (
                                    <option
                                        key={`${x.shipmentId}:${x.vehicleId}`}
                                        value={`${x.shipmentId}:${x.vehicleId}`}
                                    >
                                        {x.trackingNumber} · {x.origin} →{" "}
                                        {x.destination} · {x.registrationNumber}
                                        {runCount > 0
                                            ? ` (${runCount} saved run${runCount === 1 ? "" : "s"})`
                                            : ""}
                                    </option>
                                );
                            })}
                        </select>
                    </label>
                </div>

                {!loading && assignments.length === 0 && (
                    <div className="dashboard-empty lo-empty-box">
                        <div className="empty-symbol" aria-hidden="true">
                            ⬡
                        </div>
                        <strong>No active Fleet assignments</strong>
                        <span>
                            Assign a confirmed shipment, driver, and vehicle in
                            Fleet & Capacity Planning first.
                        </span>
                    </div>
                )}

                {selected && (
                    <>
                        <div className="lo-spec-strip">
                            <div className="lo-spec-item">
                                <span>Assigned Vehicle</span>
                                <strong>{selected.registrationNumber}</strong>
                            </div>
                            <div className="lo-spec-item">
                                <span>Vehicle Type</span>
                                <strong>{selected.vehicleType || "—"}</strong>
                            </div>
                            <div className="lo-spec-item">
                                <span>Cargo Bay (L × W × H)</span>
                                <strong>{dimensions}</strong>
                            </div>
                            <div className="lo-spec-item">
                                <span>Max Payload Capacity</span>
                                <strong>
                                    {number(selected.capacityKg, 2)} kg
                                </strong>
                            </div>
                        </div>

                        {!vehicleReady && (
                            <div
                                className="lo-alert lo-alert-error"
                                role="alert"
                            >
                                Vehicle loading dimensions or payload capacity
                                are missing. Update this vehicle in Fleet
                                Management before running optimization.
                            </div>
                        )}
                    </>
                )}
            </div>

            {/* Fleet-wide Saved Runs Overview when no single vehicle is selected */}
            {!selected && (
                <div className="dashboard-card lo-card">
                    <div className="lo-card-header">
                        <div className="lo-title-group">
                            <span className="lo-step-badge">02</span>
                            <div>
                                <h2>All Fleet Saved 3D Optimization Runs</h2>
                                <p>
                                    Inspect any previously saved multi-stop 3D
                                    load plan across your fleet.
                                </p>
                            </div>
                        </div>
                        <span className="lo-meta-chip">
                            {fleetRuns.length} total saved
                        </span>
                    </div>

                    {fleetRuns.length ? (
                        <div className="activity-table-wrap">
                            <table className="activity-table lo-table">
                                <thead>
                                    <tr>
                                        <th>Run ID</th>
                                        <th>Vehicle</th>
                                        <th>Corridor</th>
                                        <th>Placed</th>
                                        <th>Vol.</th>
                                        <th>Status</th>
                                        <th>Action</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {fleetRuns.map((r) => (
                                        <tr key={r.id}>
                                            <td>
                                                <span className="lo-id-tag">
                                                    #{r.id}
                                                </span>
                                            </td>
                                            <td>
                                                <strong>
                                                    {r.registrationNumber || "—"}
                                                </strong>
                                            </td>
                                            <td>
                                                {r.origin && r.destination
                                                    ? `${r.origin} → ${r.destination}`
                                                    : r.trackingNumber || "—"}
                                            </td>
                                            <td>
                                                {r.placedPackages} /{" "}
                                                {r.totalPackages}
                                            </td>
                                            <td>
                                                {number(
                                                    r.volumeUtilizationPercent
                                                )}
                                                %
                                            </td>
                                            <td>
                                                <span
                                                    className={`lo-badge ${
                                                        r.status === "Feasible"
                                                            ? "lo-badge-feasible"
                                                            : "lo-badge-partial"
                                                    }`}
                                                >
                                                    {r.status}
                                                </span>
                                            </td>
                                            <td>
                                                <button
                                                    type="button"
                                                    className="lo-action-btn"
                                                    onClick={() =>
                                                        openFleetRun(r)
                                                    }
                                                >
                                                    Open & Inspect
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    ) : (
                        <div className="dashboard-empty lo-empty-box">
                            <span>
                                Select an assignment above and click Run 3D
                                Cargo Optimization to create your first saved
                                run.
                            </span>
                        </div>
                    )}
                </div>
            )}

            {/* Step 02 & 03: Packages & Saved Runs */}
            {selected && (
                <div className="lo-two-col">
                    <div className="dashboard-card lo-card">
                        <div className="lo-card-header">
                            <div className="lo-title-group">
                                <span className="lo-step-badge">02</span>
                                <div>
                                    <h2>Consolidated Cargo Manifest</h2>
                                    <p>
                                        Booked shipments queued in LIFO loading
                                        order (final stop deepest in bay).
                                    </p>
                                </div>
                            </div>
                            <span className="lo-meta-chip">
                                {activePackages.length} booking
                                {activePackages.length === 1 ? "" : "s"} ·{" "}
                                {totalUnits} units ({number(totalCargoWeight, 1)}{" "}
                                kg)
                            </span>
                        </div>

                        {!hasSavedPackages && sameDestinationBookings.length > 0 && (
                            <div className="lo-match-banner">
                                <div className="lo-match-info">
                                    <strong>
                                        En-Route Corridor Cargo Available (
                                        {selected.origin} →{" "}
                                        {selected.destination})
                                    </strong>
                                    <span>
                                        {sameDestinationBookings.length}{" "}
                                        additional booking
                                        {sameDestinationBookings.length === 1
                                            ? ""
                                            : "s"}{" "}
                                        along this corridor can be consolidated
                                        onto {selected.registrationNumber}:
                                    </span>
                                </div>
                                <div className="lo-match-chips">
                                    {sameDestinationBookings.map((b) => {
                                        const fitsWeight =
                                            totalCargoWeight +
                                                Number(b.weight || 0) <=
                                            Number(selected.capacityKg || 0);
                                        return (
                                            <button
                                                key={b.bookingId}
                                                type="button"
                                                className="lo-match-chip-btn"
                                                onClick={() =>
                                                    addBookingToVehicle(b)
                                                }
                                            >
                                                + Add {b.bookingId} (
                                                {b.cargoName} →{" "}
                                                {b.deliveryLocation} ·{" "}
                                                {b.weight} kg)
                                                {!fitsWeight
                                                    ? " [Exceeds Payload]"
                                                    : ""}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {!hasSavedPackages &&
                            (sameDestinationBookings.length > 0 ||
                                otherBookings.length > 0) && (
                                <div className="lo-consolidate-bar">
                                    <select
                                        value={extraBookingId}
                                        onChange={(e) =>
                                            setExtraBookingId(e.target.value)
                                        }
                                        aria-label="Add another booking to this vehicle"
                                    >
                                        <option value="">
                                            + Consolidate another booking onto{" "}
                                            {selected.registrationNumber}...
                                        </option>
                                        {sameDestinationBookings.length > 0 && (
                                            <optgroup
                                                label={`Corridor Matches (${selected.origin} → ${selected.destination})`}
                                            >
                                                {sameDestinationBookings.map(
                                                    (b) => (
                                                        <option
                                                            key={b.bookingId}
                                                            value={b.bookingId}
                                                        >
                                                            {b.bookingId} ·{" "}
                                                            {b.cargoName} (
                                                            {b.pickupLocation} →{" "}
                                                            {b.deliveryLocation}{" "}
                                                            · {b.weight} kg ·{" "}
                                                            {b.corridorMatchType}
                                                            )
                                                        </option>
                                                    )
                                                )}
                                            </optgroup>
                                        )}
                                        {otherBookings.length > 0 && (
                                            <optgroup label="Other Confirmed Bookings">
                                                {otherBookings.map((b) => (
                                                    <option
                                                        key={b.bookingId}
                                                        value={b.bookingId}
                                                    >
                                                        {b.bookingId} ·{" "}
                                                        {b.cargoName} (
                                                        {b.weight} kg ·{" "}
                                                        {b.pickupLocation} →{" "}
                                                        {b.deliveryLocation})
                                                    </option>
                                                ))}
                                            </optgroup>
                                        )}
                                    </select>
                                    <button
                                        type="button"
                                        className="button-secondary"
                                        disabled={!extraBookingId}
                                        onClick={mergeBookingIntoLoad}
                                    >
                                        Add to Vehicle
                                    </button>
                                </div>
                            )}

                        {hasSavedPackages ? (
                            <div className="activity-table-wrap">
                                <table className="activity-table lo-table">
                                    <thead>
                                        <tr>
                                            <th>Package</th>
                                            <th>Category</th>
                                            <th>Qty</th>
                                            <th>Dimensions (L×W×H)</th>
                                            <th>Unit Wt.</th>
                                            <th>Handling</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {selected.packages.map((p) => (
                                            <tr key={p.id}>
                                                <td>
                                                    <div className="lo-pkg-cell">
                                                        <strong>
                                                            {p.packageCode ||
                                                                `PKG-${p.id}`}
                                                        </strong>
                                                        {p.description && (
                                                            <small>
                                                                {p.description}
                                                            </small>
                                                        )}
                                                    </div>
                                                </td>
                                                <td>{p.category || "—"}</td>
                                                <td>
                                                    <strong>
                                                        {p.quantity}
                                                    </strong>
                                                </td>
                                                <td>
                                                    {p.lengthCm} × {p.widthCm} ×{" "}
                                                    {p.heightCm} cm
                                                </td>
                                                <td>{p.weightKg} kg</td>
                                                <td>
                                                    <span
                                                        className={`lo-badge ${
                                                            p.isFragile
                                                                ? "lo-badge-fragile"
                                                                : "lo-badge-neutral"
                                                        }`}
                                                    >
                                                        {p.isFragile
                                                            ? "Fragile"
                                                            : "Standard"}
                                                    </span>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <>
                                {missingDimensions && (
                                    <div
                                        className="lo-alert lo-alert-error"
                                        role="alert"
                                    >
                                        A booked shipment was created without
                                        box dimensions. Fill in its L × W × H
                                        (cm) directly in the table row below to
                                        unlock 3D optimization.
                                    </div>
                                )}

                                <div className="activity-table-wrap">
                                    <table className="activity-table lo-table">
                                        <thead>
                                            <tr>
                                                <th>Load Seq</th>
                                                <th>Booking / Stop</th>
                                                <th>Priority</th>
                                                <th>Qty</th>
                                                <th>Dimensions (L×W×H)</th>
                                                <th>Unit Wt.</th>
                                                <th></th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {bookingPackages.map((pkg, idx) => (
                                                <tr key={pkg.id}>
                                                    <td>
                                                        <span className="lo-seq-pill">
                                                            #{idx + 1}
                                                        </span>
                                                    </td>
                                                    <td>
                                                        <div className="lo-pkg-cell">
                                                            <strong>
                                                                {pkg.packageCode}
                                                            </strong>
                                                            <small>
                                                                {pkg.description}{" "}
                                                                · Drop:{" "}
                                                                {normalizeHub(
                                                                    pkg.destination ||
                                                                        selected.destination
                                                                )}
                                                            </small>
                                                        </div>
                                                    </td>
                                                    <td>{pkg.priority}</td>
                                                    <td>
                                                        <strong>
                                                            {pkg.quantity || "—"}
                                                        </strong>
                                                    </td>
                                                    <td>
                                                        {pkg.hasRecordedDims ? (
                                                            `${pkg.lengthCm} × ${pkg.widthCm} × ${pkg.heightCm} cm`
                                                        ) : (
                                                            <div className="lo-inline-dims">
                                                                <input
                                                                    type="number"
                                                                    min="1"
                                                                    step="0.01"
                                                                    placeholder="L"
                                                                    aria-label="Length cm"
                                                                    value={pkg.lengthCm}
                                                                    onChange={(e) =>
                                                                        updatePackageDimension(
                                                                            pkg.id,
                                                                            "lengthCm",
                                                                            e.target.value
                                                                        )
                                                                    }
                                                                />
                                                                <span>×</span>
                                                                <input
                                                                    type="number"
                                                                    min="1"
                                                                    step="0.01"
                                                                    placeholder="W"
                                                                    aria-label="Width cm"
                                                                    value={pkg.widthCm}
                                                                    onChange={(e) =>
                                                                        updatePackageDimension(
                                                                            pkg.id,
                                                                            "widthCm",
                                                                            e.target.value
                                                                        )
                                                                    }
                                                                />
                                                                <span>×</span>
                                                                <input
                                                                    type="number"
                                                                    min="1"
                                                                    step="0.01"
                                                                    placeholder="H"
                                                                    aria-label="Height cm"
                                                                    value={pkg.heightCm}
                                                                    onChange={(e) =>
                                                                        updatePackageDimension(
                                                                            pkg.id,
                                                                            "heightCm",
                                                                            e.target.value
                                                                        )
                                                                    }
                                                                />
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td>
                                                        {pkg.weightKg > 0
                                                            ? `${pkg.weightKg} kg`
                                                            : "—"}
                                                    </td>
                                                    <td>
                                                        {bookingPackages.length >
                                                            1 && (
                                                            <button
                                                                type="button"
                                                                className="lo-remove-btn"
                                                                onClick={() =>
                                                                    removeBookingPackage(
                                                                        pkg.id
                                                                    )
                                                                }
                                                            >
                                                                Remove
                                                            </button>
                                                        )}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </>
                        )}

                        <div className="lo-card-footer">
                            <button
                                type="button"
                                className="button-primary"
                                onClick={runOptimization}
                                disabled={
                                    running || !vehicleReady || !packagesReady
                                }
                            >
                                {running
                                    ? "Calculating 3D Load..."
                                    : "Run 3D Cargo Optimization"}
                            </button>
                        </div>
                    </div>

                    <div className="dashboard-card lo-card">
                        <div className="lo-card-header">
                            <div className="lo-title-group">
                                <span className="lo-step-badge">03</span>
                                <div>
                                    <h2>Saved Optimization Runs</h2>
                                    <p>
                                        Previously computed packing layouts for
                                        this shipment in MySQL.
                                    </p>
                                </div>
                            </div>
                            <span className="lo-meta-chip">
                                {historyLoading
                                    ? "Loading..."
                                    : `${runs.length} saved`}
                            </span>
                        </div>

                        {runs.length ? (
                            <div className="activity-table-wrap">
                                <table className="activity-table lo-table">
                                    <thead>
                                        <tr>
                                            <th>Run</th>
                                            <th>Created</th>
                                            <th>Status</th>
                                            <th>Placed</th>
                                            <th>Vol.</th>
                                            <th>Payload</th>
                                            <th>Action</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {runs.map((r) => (
                                            <tr
                                                key={r.id}
                                                className={
                                                    String(runId) === String(r.id)
                                                        ? "lo-row-active"
                                                        : ""
                                                }
                                            >
                                                <td>
                                                    <span className="lo-id-tag">
                                                        #{r.id}
                                                    </span>
                                                </td>
                                                <td>
                                                    {r.createdAtUtc
                                                        ? new Date(
                                                              r.createdAtUtc
                                                          ).toLocaleDateString(
                                                              [],
                                                              {
                                                                  day: "2-digit",
                                                                  month: "short",
                                                                  hour: "2-digit",
                                                                  minute: "2-digit"
                                                              }
                                                          )
                                                        : "—"}
                                                </td>
                                                <td>
                                                    <span
                                                        className={`lo-badge ${
                                                            r.status ===
                                                            "Feasible"
                                                                ? "lo-badge-feasible"
                                                                : "lo-badge-partial"
                                                        }`}
                                                    >
                                                        {r.status}
                                                    </span>
                                                </td>
                                                <td>
                                                    {r.placedPackages} /{" "}
                                                    {r.totalPackages}
                                                </td>
                                                <td>
                                                    {number(
                                                        r.volumeUtilizationPercent
                                                    )}
                                                    %
                                                </td>
                                                <td>
                                                    {number(
                                                        r.weightUtilizationPercent ??
                                                            r.payloadUtilizationPercent
                                                    )}
                                                    %
                                                </td>
                                                <td>
                                                    <button
                                                        type="button"
                                                        className="lo-action-btn"
                                                        disabled={
                                                            openingRunId !==
                                                            null
                                                        }
                                                        onClick={() =>
                                                            openRun(r.id)
                                                        }
                                                    >
                                                        {openingRunId === r.id
                                                            ? "Opening..."
                                                            : "Inspect"}
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <div className="dashboard-empty lo-empty-box">
                                <span>
                                    {historyLoading
                                        ? "Retrieving saved optimization runs..."
                                        : "No saved optimization runs yet. Click Run 3D Cargo Optimization to generate one."}
                                </span>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Step 04: 3D Packing Visualization & Placement Output */}
            {response && (
                <div className="lo-results">
                    <div className="lo-results-banner">
                        <div className="lo-title-group">
                            <span className="lo-step-badge">04</span>
                            <div>
                                <h2>
                                    Optimization Result
                                    {runId ? ` · Run #${runId}` : ""}
                                </h2>
                                <p>
                                    3D coordinate placement plan and container
                                    utilization metrics.
                                </p>
                            </div>
                        </div>

                        <div className="page-actions">
                            <span
                                className={`lo-badge lo-badge-lg ${
                                    response.isFeasible
                                        ? "lo-badge-feasible"
                                        : "lo-badge-partial"
                                }`}
                            >
                                {response.status ||
                                    (response.isFeasible
                                        ? "Feasible Load"
                                        : "Partial Load")}
                            </span>
                            <button
                                type="button"
                                className="button-primary"
                                onClick={() =>
                                    navigate("/app/routes", {
                                        state: {
                                            preselectAssignmentKey: `${selected.shipmentId}:${selected.vehicleId}`
                                        }
                                    })
                                }
                            >
                                Proceed to Route Planning →
                            </button>
                        </div>
                    </div>

                    <div className="lo-metrics-grid">
                        <Metric
                            label="Packages Placed"
                            value={`${response.placedPackages ?? 0} / ${
                                response.totalPackages ?? 0
                            }`}
                            sub="Units packed into bay"
                        />
                        <Metric
                            label="Volume Utilization"
                            value={number(response.volumeUtilizationPercent)}
                            suffix="%"
                            tone="lo-text-blue"
                            sub="Cubic space efficiency"
                        />
                        <Metric
                            label="Payload Utilization"
                            value={number(
                                response.payloadUtilizationPercent ??
                                    response.weightUtilizationPercent
                            )}
                            suffix="%"
                            sub="Weight capacity used"
                        />
                        <Metric
                            label="Remaining Payload"
                            value={number(response.remainingPayloadKg)}
                            suffix=" kg"
                            tone="lo-text-green"
                            sub="Available weight margin"
                        />
                    </div>

                    <div className="dashboard-card lo-visual-card">
                        <div className="lo-visual-header">
                            <div>
                                <h3>Interactive 3D Loading Arrangement</h3>
                                <p>
                                    Drag to orbit · Scroll to zoom · Right-drag
                                    to pan
                                </p>
                            </div>
                            <span className="lo-meta-chip">
                                {response.placements?.length || 0} placed
                                units
                            </span>
                        </div>
                        <LoadScene3D response={response} />
                    </div>

                    <div className="lo-detail-grid">
                        <div className="dashboard-card lo-card">
                            <div className="lo-card-header">
                                <h3>Unplaced Cargo Units</h3>
                                <span className="lo-meta-chip">
                                    {response.unplacedItems?.length || 0} items
                                </span>
                            </div>
                            {response.unplacedItems?.length ? (
                                <div className="lo-unplaced-list">
                                    {response.unplacedItems.map((x, i) => (
                                        <div
                                            className="lo-unplaced-item"
                                            key={`${x.packageId}-${x.unitNumber}-${i}`}
                                        >
                                            <strong>
                                                {x.description || x.packageId} ·
                                                Unit {x.unitNumber}
                                            </strong>
                                            <span>{x.reason}</span>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <p className="lo-muted-note">
                                    All registered package units fit within the
                                    assigned vehicle space.
                                </p>
                            )}
                        </div>

                        <div className="dashboard-card lo-card">
                            <div className="lo-card-header">
                                <h3>Solver Warnings & Constraints</h3>
                                <span className="lo-meta-chip">
                                    {response.warnings?.length || 0} notices
                                </span>
                            </div>
                            {response.warnings?.length ? (
                                <ul className="lo-warning-list">
                                    {response.warnings.map((w, i) => (
                                        <li key={i}>{w}</li>
                                    ))}
                                </ul>
                            ) : (
                                <p className="lo-muted-note">
                                    No weight, fragility, or orientation
                                    warnings reported.
                                </p>
                            )}
                        </div>
                    </div>

                    <div className="dashboard-card lo-card">
                        <div className="lo-card-header">
                            <h3>Package Placement Coordinates (X / Y / Z)</h3>
                            <span className="lo-meta-chip">
                                Loading sequence
                            </span>
                        </div>

                        <div className="activity-table-wrap">
                            <table className="activity-table lo-table">
                                <thead>
                                    <tr>
                                        <th>Package</th>
                                        <th>Unit</th>
                                        <th>Position (X / Y / Z)</th>
                                        <th>Oriented Dimensions (L × W × H)</th>
                                        <th>Weight</th>
                                        <th>Orientation</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {(response.placements || []).map((x, i) => (
                                        <tr
                                            key={`${x.packageId}-${x.unitNumber}-${i}`}
                                        >
                                            <td>
                                                <strong>
                                                    {x.description ||
                                                        x.packageId}
                                                </strong>
                                            </td>
                                            <td>#{x.unitNumber}</td>
                                            <td>
                                                <span className="lo-id-tag">
                                                    {x.x} / {x.y} / {x.z} cm
                                                </span>
                                            </td>
                                            <td>
                                                {x.lengthCm} × {x.widthCm} ×{" "}
                                                {x.heightCm} cm
                                            </td>
                                            <td>{x.weightKg} kg</td>
                                            <td>{x.orientation}</td>
                                        </tr>
                                    ))}
                                    {!response.placements?.length && (
                                        <tr>
                                            <td
                                                colSpan="6"
                                                className="lo-table-empty"
                                            >
                                                No packages were placed.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}
        </section>
    );
}