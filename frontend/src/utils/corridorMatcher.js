const HUB_COORDS = {
    bengaluru: { lat: 12.9716, lng: 77.5946 },
    bangalore: { lat: 12.9716, lng: 77.5946 },
    banglore: { lat: 12.9716, lng: 77.5946 },
    chennai: { lat: 13.0827, lng: 80.2707 },
    coimbatore: { lat: 11.0168, lng: 76.9558 },
    hyderabad: { lat: 17.385, lng: 78.4867 },
    kochi: { lat: 9.9312, lng: 76.2673 },
    madurai: { lat: 9.9252, lng: 78.1198 },
    mumbai: { lat: 19.076, lng: 72.8777 },
    trichy: { lat: 10.7905, lng: 78.7047 },
    tiruchirappalli: { lat: 10.7905, lng: 78.7047 },
    salem: { lat: 11.6643, lng: 78.146 },
    vellore: { lat: 12.9165, lng: 79.1325 },
    pune: { lat: 18.5204, lng: 73.8567 },
    hosur: { lat: 12.7409, lng: 77.8253 },
    dindigul: { lat: 10.3624, lng: 77.9695 }
};

const HUB_ALIASES = {
    bangalore: "Bengaluru",
    banglore: "Bengaluru",
    bengaluru: "Bengaluru",
    chennai: "Chennai",
    coimbatore: "Coimbatore",
    hyderabad: "Hyderabad",
    kochi: "Kochi",
    madurai: "Madurai",
    mumbai: "Mumbai",
    trichy: "Trichy",
    tiruchirappalli: "Trichy",
    salem: "Salem",
    vellore: "Vellore",
    pune: "Pune",
    hosur: "Hosur",
    dindigul: "Dindigul"
};

const CONSOLIDATED_STORAGE_KEY = "qubriq_consolidated_assignments";

export function normalizeHub(name) {
    const clean = String(name || "").trim();
    if (!clean) return "";
    const key = clean.toLowerCase();
    return HUB_ALIASES[key] || clean;
}

export function getHubCoord(name) {
    const clean = normalizeHub(name).toLowerCase();
    if (HUB_COORDS[clean]) return HUB_COORDS[clean];

    let hash = 0;
    for (let i = 0; i < clean.length; i++) {
        hash = (hash * 31 + clean.charCodeAt(i)) % 10000;
    }
    return {
        lat: 10 + (hash % 1200) / 100,
        lng: 74 + ((hash * 7) % 1000) / 100
    };
}

export function haversineKm(a, b) {
    const toRad = (deg) => (deg * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const s =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(a.lat)) *
            Math.cos(toRad(b.lat)) *
            Math.sin(dLng / 2) *
            Math.sin(dLng / 2);
    return Math.round(R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s)));
}

export function evaluateCorridorMatch(
    vehicleOrigin,
    vehicleDest,
    shipmentOrigin,
    shipmentDest
) {
    const vOrig = normalizeHub(vehicleOrigin);
    const vDest = normalizeHub(vehicleDest);
    const sOrig = normalizeHub(shipmentOrigin);
    const sDest = normalizeHub(shipmentDest);

    if (!vDest || !sDest) {
        return { matched: false, detourKm: Infinity, matchType: "No Match" };
    }

    const vOrigKey = vOrig.toLowerCase();
    const vDestKey = vDest.toLowerCase();
    const sOrigKey = sOrig.toLowerCase();
    const sDestKey = sDest.toLowerCase();

    if ((!sOrigKey || sOrigKey === vOrigKey) && sDestKey === vDestKey) {
        return { matched: true, detourKm: 0, matchType: "Exact Corridor" };
    }

    const coordVOrig = getHubCoord(vOrig);
    const coordVDest = getHubCoord(vDest);
    const coordSOrig = sOrig ? getHubCoord(sOrig) : coordVOrig;
    const coordSDest = getHubCoord(sDest);

    const directVehicleDist = Math.max(1, haversineKm(coordVOrig, coordVDest));

    if (sOrigKey && sOrigKey === vOrigKey) {
        const distViaShipmentDest =
            haversineKm(coordVOrig, coordSDest) +
            haversineKm(coordSDest, coordVDest);
        const detourA = Math.max(0, distViaShipmentDest - directVehicleDist);

        const distViaVehicleDest =
            haversineKm(coordVOrig, coordVDest) +
            haversineKm(coordVDest, coordSDest);
        const directShipmentDist = Math.max(1, haversineKm(coordVOrig, coordSDest));
        const detourB = Math.max(0, distViaVehicleDest - directShipmentDist);

        const bestSameOriginDetour = Math.min(detourA, detourB);
        const maxAllowedSameOrigin = Math.max(350, directVehicleDist * 0.45);

        if (bestSameOriginDetour <= maxAllowedSameOrigin) {
            return {
                matched: true,
                detourKm: bestSameOriginDetour,
                matchType: "Same-Origin Corridor"
            };
        }
    }

    const routeViaShipment =
        haversineKm(coordVOrig, coordSOrig) +
        haversineKm(coordSOrig, coordSDest) +
        haversineKm(coordSDest, coordVDest);

    const detourKm = Math.max(0, routeViaShipment - directVehicleDist);
    const maxDetour = Math.max(250, directVehicleDist * 0.35);

    if (detourKm <= maxDetour) {
        return {
            matched: true,
            detourKm,
            matchType: "En-Route Corridor"
        };
    }

    return { matched: false, detourKm, matchType: "Off Corridor" };
}

export function getOrderedCorridorStops(origin, destinations = [], primaryDest = "") {
    const start = normalizeHub(origin);
    const startCoord = getHubCoord(start);
    const uniqueStops = new Map();

    [...destinations, primaryDest].forEach((dest) => {
        const clean = normalizeHub(dest);
        if (clean && clean.toLowerCase() !== start.toLowerCase()) {
            uniqueStops.set(clean.toLowerCase(), clean);
        }
    });

    const sorted = Array.from(uniqueStops.values()).sort(
        (a, b) =>
            haversineKm(startCoord, getHubCoord(a)) -
            haversineKm(startCoord, getHubCoord(b))
    );

    return [start, ...sorted].filter(Boolean);
}

export function readConsolidatedAssignments() {
    try {
        const raw = window.localStorage.getItem(CONSOLIDATED_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
        return {};
    }
}

export function saveConsolidatedAssignment(bookingId, assignmentInfo) {
    if (!bookingId) return;
    try {
        const current = readConsolidatedAssignments();
        current[bookingId] = {
            ...assignmentInfo,
            bookingId,
            consolidatedAtUtc: new Date().toISOString()
        };
        window.localStorage.setItem(
            CONSOLIDATED_STORAGE_KEY,
            JSON.stringify(current)
        );
    } catch {
        // Ignore storage quota errors
    }
}

export function removeConsolidatedAssignment(bookingId) {
    if (!bookingId) return;
    try {
        const current = readConsolidatedAssignments();
        delete current[bookingId];
        window.localStorage.setItem(
            CONSOLIDATED_STORAGE_KEY,
            JSON.stringify(current)
        );
    } catch {
        // Ignore storage errors
    }
}