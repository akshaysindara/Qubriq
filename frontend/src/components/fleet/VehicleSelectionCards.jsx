import React from "react";

export function VehicleIllustration({ categoryName }) {
    const name = String(categoryName || "").toLowerCase();

    if (name.includes("container")) {
        return (
            <svg viewBox="0 0 64 32" className="fp-veh-svg" aria-hidden="true">
                <rect x="3" y="6" width="38" height="17" rx="2" fill="#1e3a8a" />
                <path d="M41 10 H54 L60 16 V23 H41 Z" fill="#2563eb" />
                <rect x="44" y="12" width="9" height="6" rx="1" fill="#dbeafe" />
                <circle cx="12" cy="25" r="3.5" fill="#0f172a" />
                <circle cx="32" cy="25" r="3.5" fill="#0f172a" />
                <circle cx="51" cy="25" r="3.5" fill="#0f172a" />
            </svg>
        );
    }

    if (name.includes("heavy")) {
        return (
            <svg viewBox="0 0 64 32" className="fp-veh-svg" aria-hidden="true">
                <rect x="4" y="7" width="35" height="16" rx="2" fill="#0f766e" />
                <path d="M39 10 H53 L59 16 V23 H39 Z" fill="#14b8a6" />
                <rect x="42" y="12" width="9" height="6" rx="1" fill="#ccfbf1" />
                <circle cx="13" cy="25" r="3.5" fill="#0f172a" />
                <circle cx="31" cy="25" r="3.5" fill="#0f172a" />
                <circle cx="50" cy="25" r="3.5" fill="#0f172a" />
            </svg>
        );
    }

    if (name.includes("medium") || name.includes("light")) {
        return (
            <svg viewBox="0 0 64 32" className="fp-veh-svg" aria-hidden="true">
                <rect x="7" y="8" width="31" height="15" rx="2" fill="#0369a1" />
                <path d="M38 11 H50 L56 17 V23 H38 Z" fill="#38bdf8" />
                <rect x="41" y="13" width="8" height="5" rx="1" fill="#e0f2fe" />
                <circle cx="16" cy="25" r="3.5" fill="#0f172a" />
                <circle cx="48" cy="25" r="3.5" fill="#0f172a" />
            </svg>
        );
    }

    if (name.includes("pickup")) {
        return (
            <svg viewBox="0 0 64 32" className="fp-veh-svg" aria-hidden="true">
                <rect x="8" y="15" width="24" height="8" rx="1.5" fill="#4f46e5" />
                <path d="M32 10 H47 L55 16 V23 H32 Z" fill="#6366f1" />
                <rect x="35" y="12" width="9" height="5" rx="1" fill="#e0e7ff" />
                <circle cx="17" cy="25" r="3.5" fill="#0f172a" />
                <circle cx="46" cy="25" r="3.5" fill="#0f172a" />
            </svg>
        );
    }

    return (
        <svg viewBox="0 0 64 32" className="fp-veh-svg" aria-hidden="true">
            <rect x="10" y="11" width="24" height="12" rx="2" fill="#0284c7" />
            <path d="M34 11 H48 L54 17 V23 H34 Z" fill="#0ea5e9" />
            <rect x="37" y="13" width="8" height="5" rx="1" fill="#e0f2fe" />
            <circle cx="18" cy="25" r="3.5" fill="#0f172a" />
            <circle cx="45" cy="25" r="3.5" fill="#0f172a" />
        </svg>
    );
}

function badgeClass(label) {
    if (label === "Optimal Fit" || label === "Available") return "fp-pill-green";
    if (label === "Suitable" || label === "Partially Available") return "fp-pill-blue";
    if (label === "No Compatible Driver" || label === "Under Maintenance" || label === "Fully Assigned") return "fp-pill-amber";
    return "fp-pill-red";
}

export default function VehicleSelectionCards({
    categories,
    categoriesLoading,
    selectedCategoryId,
    onSelectCategory,
    vehiclesInCategory,
    vehiclesLoading,
    selectedVehicleId,
    onSelectVehicle,
    driverMatch,
    selectedDriverId,
    onSelectDriver,
    selectedShipment,
    saving
}) {
    const selectedCategory = categories.find((c) => String(c.id) === String(selectedCategoryId));
    const selectedVehicle = vehiclesInCategory.find((v) => String(v.id) === String(selectedVehicleId));
    const compatibleDrivers = driverMatch?.compatibleDrivers || [];
    const activeDriver =
        compatibleDrivers.find((d) => String(d.id) === String(selectedDriverId)) ||
        driverMatch?.matchedDriver ||
        null;

    return (
        <div className="fp-assign-steps">
            <div className="fp-step-block">
                <div className="fp-step-head">
                    <span>Step 2 · Select Vehicle Category</span>
                    <small>{categories.length} permanent categories</small>
                </div>

                {categoriesLoading ? (
                    <p className="fp-muted">Loading categories…</p>
                ) : (
                    <div className="fp-cat-grid">
                        {categories.map((cat) => {
                            const isSelected = String(cat.id) === String(selectedCategoryId);
                            const isEmpty = (cat.totalVehiclesCount ?? 0) === 0;
                            const statusText = selectedShipment ? cat.suitability : (cat.statusLabel || cat.suitability);

                            return (
                                <button
                                    key={cat.id}
                                    type="button"
                                    className={`fp-cat-card ${isSelected ? "is-selected" : ""} ${isEmpty ? "is-empty" : ""}`}
                                    onClick={() => onSelectCategory(cat)}
                                >
                                    <div className="fp-cat-top">
                                        <VehicleIllustration categoryName={cat.name} />
                                        <span className={`fp-pill ${badgeClass(statusText)}`}>{statusText}</span>
                                    </div>
                                    <strong className="fp-cat-name">{cat.name}</strong>
                                    <div className="fp-cat-meta">
                                        <span>{Number(cat.defaultCapacityKg || 0).toLocaleString()} kg · {cat.defaultVolumeM3} m³</span>
                                        <span>
                                            {isEmpty
                                                ? "0 registered"
                                                : `${cat.availableVehiclesCount}/${cat.totalVehiclesCount} free`}
                                        </span>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>

            {selectedCategory && (
                <div className="fp-step-block">
                    <div className="fp-step-head">
                        <span>Step 3 · Select Vehicle ({selectedCategory.name})</span>
                        <small>{vehiclesInCategory.length} unit(s)</small>
                    </div>

                    {vehiclesLoading ? (
                        <p className="fp-muted">Loading vehicles…</p>
                    ) : vehiclesInCategory.length === 0 ? (
                        <p className="fp-muted">No vehicles registered in {selectedCategory.name} yet.</p>
                    ) : (
                        <div className="fp-veh-select-grid">
                            {vehiclesInCategory.map((veh) => {
                                const isSelected = String(veh.id) === String(selectedVehicleId);
                                const isBlocked =
                                    veh.suitability === "Unavailable" ||
                                    veh.suitability === "Exceeds Capacity";
                                return (
                                    <button
                                        key={veh.id}
                                        type="button"
                                        disabled={isBlocked || saving}
                                        className={`fp-veh-select-card ${isSelected ? "is-selected" : ""} ${isBlocked ? "is-blocked" : ""}`}
                                        onClick={() => onSelectVehicle(veh)}
                                    >
                                        <div className="fp-cat-top">
                                            <strong>{veh.registrationNumber}</strong>
                                            <span className={`fp-pill ${badgeClass(veh.suitability)}`}>{veh.suitability}</span>
                                        </div>
                                        <div className="fp-cat-meta">
                                            <span>{Number(veh.capacityKg || 0).toLocaleString()} kg · {veh.availableVolumeM3 ?? "—"} m³</span>
                                            <span>{veh.dimensions}</span>
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {selectedVehicle && (
                <div className="fp-summary-strip">
                    <div>
                        <small>Vehicle</small>
                        <strong>{selectedVehicle.registrationNumber}</strong>
                        <span>{selectedVehicle.categoryName} · {Number(selectedVehicle.capacityKg || 0).toLocaleString()} kg</span>
                    </div>
                    <div>
                        <small>Driver ({driverMatch?.matchedReason || "Auto-Matched"})</small>
                        {activeDriver ? (
                            <>
                                <strong>{activeDriver.fullName}</strong>
                                <span>{activeDriver.phone || "No phone"} · {activeDriver.licenseType}</span>
                            </>
                        ) : (
                            <span className="fp-error-text">
                                No compatible free driver ({driverMatch?.requiredLicenseType || selectedVehicle.requiredLicenseType}).
                            </span>
                        )}
                    </div>
                    {compatibleDrivers.length > 1 && (
                        <div>
                            <small>Driver Override</small>
                            <select
                                value={selectedDriverId}
                                onChange={(e) => onSelectDriver(e.target.value)}
                            >
                                {compatibleDrivers.map((d) => (
                                    <option key={d.id} value={d.id}>
                                        {d.fullName} ({d.licenseType})
                                    </option>
                                ))}
                            </select>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
