import { apiRequest } from "./apiClient";
import { predictiveService } from "./predictiveService";
import {
    getHubCoord,
    getOrderedCorridorStops,
    haversineKm,
    normalizeHub
} from "../utils/corridorMatcher";

function buildCorridorCandidates(assignment, routeRisks = [], options = {}) {
    const { avoidCongestedSegments = false } = options;
    const allDestinations = (assignment.consolidatedBookings || []).map(
        (b) => b.destination
    );
    const orderedHubs = getOrderedCorridorStops(
        assignment.origin,
        allDestinations,
        assignment.destination
    );

    const riskByLane = {};
    (routeRisks || []).forEach((r) => {
        if (r.lane) riskByLane[r.lane.trim().toLowerCase()] = r;
    });

    const buildRouteVariant = (id, label, tag, hubsList, recommended = false) => {
        const coords = hubsList.map((h) => ({ name: h, ...getHubCoord(h) }));
        const legs = [];
        let totalDistanceKm = 0;
        let totalDurationMinutes = 0;
        let cursorTime = Date.now();

        for (let i = 0; i < hubsList.length - 1; i++) {
            const fromHub = hubsList[i];
            const toHub = hubsList[i + 1];
            const distKm = haversineKm(getHubCoord(fromHub), getHubCoord(toHub));
            const durationMins = Math.round((distKm / 56) * 60) + 45;
            cursorTime += durationMins * 60 * 1000;

            const laneKey = `${fromHub} → ${toHub}`.toLowerCase();
            const riskInfo = riskByLane[laneKey];
            const riskPercent = riskInfo
                ? Number(riskInfo.lateRatePercent || 18)
                : 15;

            const dropOffBookings = (assignment.consolidatedBookings || [])
                .filter(
                    (b) =>
                        normalizeHub(b.destination).toLowerCase() ===
                        toHub.toLowerCase()
                )
                .map((b) => b.bookingId);

            legs.push({
                sequence: i + 1,
                fromHub,
                toHub,
                distanceKm: distKm,
                durationMinutes: durationMins,
                etaUtc: new Date(cursorTime).toISOString(),
                dropOffBookings,
                riskPercent,
                riskLevel:
                    riskPercent >= 35
                        ? "High"
                        : riskPercent >= 22
                        ? "Medium"
                        : "Low"
            });

            totalDistanceKm += distKm;
            totalDurationMinutes += durationMins;
        }

        const ewayValidHours = Math.max(24, Math.ceil(totalDistanceKm / 200) * 24);
        const estimatedFuelCostInr = Math.round(totalDistanceKm * 24.5);

        return {
            id,
            label,
            tag,
            recommended,
            orderedHubs: hubsList,
            coords,
            legs,
            totalDistanceKm,
            totalDurationMinutes,
            estimatedFuelCostInr,
            ewayValidHours,
            ewayCompliant: totalDurationMinutes / 60 <= ewayValidHours,
            slaCompliant: totalDurationMinutes / 60 <= 48,
            warnings:
                avoidCongestedSegments && id === "PRIMARY-NH"
                    ? [
                          "Primary highway segment flagged for congestion; alternate bypass recommended."
                      ]
                    : []
        };
    };

    const primary = buildRouteVariant(
        "PRIMARY-NH",
        "Primary Express Highway Corridor",
        avoidCongestedSegments ? "Congested" : "Recommended",
        orderedHubs,
        !avoidCongestedSegments
    );

    const altHubs =
        orderedHubs.length > 2
            ? [
                  orderedHubs[0],
                  "Hyderabad",
                  ...orderedHubs.slice(1).filter((h) => h !== "Hyderabad")
              ]
            : orderedHubs;

    const alternate = buildRouteVariant(
        "ALT-CORRIDOR",
        "Alternate Low-Risk Bypass Corridor",
        avoidCongestedSegments ? "Reroute Active" : "Low Congestion",
        altHubs,
        avoidCongestedSegments
    );

    return [primary, alternate];
}

export const routeService = {
    async getPlanningWorkspace() {
        const [assignments, predictiveDash] = await Promise.all([
            apiRequest("/api/routes/workspace"),
            predictiveService.getDashboard().catch(() => null)
        ]);

        const list = (Array.isArray(assignments) ? assignments : []).map((a) => {
            if (a.savedRoutePlan?.legs?.length) {
                const hubs = [
                    a.savedRoutePlan.legs[0].fromHub,
                    ...a.savedRoutePlan.legs.map((l) => l.toHub)
                ];
                return {
                    ...a,
                    savedRoutePlan: {
                        ...a.savedRoutePlan,
                        route: {
                            id:
                                a.savedRoutePlan.corridorType === "Alternate"
                                    ? "ALT-CORRIDOR"
                                    : "PRIMARY-NH",
                            label:
                                a.savedRoutePlan.corridorType === "Alternate"
                                    ? "Alternate Low-Risk Bypass Corridor"
                                    : "Primary Express Highway Corridor",
                            orderedHubs: hubs,
                            coords: hubs.map((h) => ({
                                name: h,
                                ...getHubCoord(h)
                            })),
                            legs: a.savedRoutePlan.legs,
                            totalDistanceKm: a.savedRoutePlan.totalDistanceKm,
                            totalDurationMinutes:
                                a.savedRoutePlan.estimatedDurationMinutes,
                            estimatedFuelCostInr:
                                a.savedRoutePlan.estimatedFuelCostInr,
                            ewayValidHours: a.savedRoutePlan.ewayBillValidHours,
                            ewayCompliant: true,
                            slaCompliant: a.savedRoutePlan.slaCompliant
                        }
                    }
                };
            }
            return a;
        });

        return {
            assignments: list,
            routeRisks: predictiveDash?.routeRisks || []
        };
    },

    async generateRouteOptions(assignment, routeRisks = [], options = {}) {
        return buildCorridorCandidates(assignment, routeRisks, options);
    },

    async approveRoutePlan(assignment, activeRoute, status = "Approved") {
        const originCoord =
            activeRoute.coords?.[0] || getHubCoord(assignment.origin);
        const payload = {
            shipmentId: assignment.shipmentId,
            vehicleId: assignment.vehicleId,
            corridorType:
                activeRoute.id === "ALT-CORRIDOR" ? "Alternate" : "Primary",
            isReroute: status.toLowerCase().includes("reroute"),
            totalDistanceKm: activeRoute.totalDistanceKm,
            estimatedDurationMinutes: activeRoute.totalDurationMinutes,
            estimatedFuelCostInr: activeRoute.estimatedFuelCostInr,
            ewayBillValidHours: activeRoute.ewayValidHours,
            slaCompliant: activeRoute.slaCompliant,
            originLatitude: originCoord.lat,
            originLongitude: originCoord.lng,
            bookingTrackingNumbers: (assignment.consolidatedBookings || []).map(
                (b) => b.bookingId
            ),
            legs: activeRoute.legs.map((l) => ({
                sequence: l.sequence,
                fromHub: l.fromHub,
                toHub: l.toHub,
                distanceKm: l.distanceKm,
                durationMinutes: l.durationMinutes,
                plannedArrivalUtc: l.etaUtc,
                riskPercent: l.riskPercent
            }))
        };

        const res = await apiRequest("/api/routes/approve", {
            method: "POST",
            body: JSON.stringify(payload)
        });
        return {
            ...res,
            route: activeRoute
        };
    }
};