import { apiRequest } from "./apiClient";
import { routeService } from "./routeService";
import { trackingService } from "./trackingService";
import { predictiveService } from "./predictiveService";
import { haversineKm, getHubCoord } from "../utils/corridorMatcher";

const NETWORK_HUBS = [
    { id: "Mumbai", name: "Mumbai", region: "West Gateway", lat: 19.076, lng: 72.8777 },
    { id: "Pune", name: "Pune", region: "West Transit", lat: 18.5204, lng: 73.8567 },
    { id: "Hyderabad", name: "Hyderabad", region: "Central Deccan", lat: 17.385, lng: 78.4867 },
    { id: "Bengaluru", name: "Bengaluru", region: "South Tech Hub", lat: 12.9716, lng: 77.5946 },
    { id: "Chennai", name: "Chennai", region: "East Port Hub", lat: 13.0827, lng: 80.2707 },
    { id: "Coimbatore", name: "Coimbatore", region: "West TN Hub", lat: 11.0168, lng: 76.9558 },
    { id: "Trichy", name: "Trichy", region: "Central TN Hub", lat: 10.7905, lng: 78.7047 },
    { id: "Madurai", name: "Madurai", region: "South Terminal", lat: 9.9252, lng: 78.1198 }
];

const CORRIDOR_EDGES = [
    { id: "E-MUM-PUN", from: "Mumbai", to: "Pune", highway: "NH-48" },
    { id: "E-PUN-HYD", from: "Pune", to: "Hyderabad", highway: "NH-65" },
    { id: "E-PUN-BLR", from: "Pune", to: "Bengaluru", highway: "NH-48" },
    { id: "E-HYD-BLR", from: "Hyderabad", to: "Bengaluru", highway: "NH-44" },
    { id: "E-HYD-CHE", from: "Hyderabad", to: "Chennai", highway: "NH-16" },
    { id: "E-BLR-CHE", from: "Bengaluru", to: "Chennai", highway: "NH-48" },
    { id: "E-BLR-CBE", from: "Bengaluru", to: "Coimbatore", highway: "NH-44" },
    { id: "E-BLR-MDU", from: "Bengaluru", to: "Madurai", highway: "NH-44" },
    { id: "E-CHE-TRY", from: "Chennai", to: "Trichy", highway: "NH-38" },
    { id: "E-TRY-MDU", from: "Trichy", to: "Madurai", highway: "NH-38" },
    { id: "E-CBE-MDU", from: "Coimbatore", to: "Madurai", highway: "NH-83" }
];

function buildAdjacency(blockedHubs = new Set(), blockedEdges = new Set()) {
    const adj = {};
    NETWORK_HUBS.forEach((h) => {
        if (!blockedHubs.has(h.id)) adj[h.id] = [];
    });

    CORRIDOR_EDGES.forEach((edge) => {
        if (blockedEdges.has(edge.id)) return;
        if (blockedHubs.has(edge.from) || blockedHubs.has(edge.to)) return;

        const dist = haversineKm(getHubCoord(edge.from), getHubCoord(edge.to));
        adj[edge.from].push({ to: edge.to, edgeId: edge.id, highway: edge.highway, distKm: dist });
        adj[edge.to].push({ to: edge.from, edgeId: edge.id, highway: edge.highway, distKm: dist });
    });

    return adj;
}

function findShortestBypassPath(startHub, endHub, blockedHubs, blockedEdges) {
    if (blockedHubs.has(startHub) || blockedHubs.has(endHub)) return null;
    const adj = buildAdjacency(blockedHubs, blockedEdges);
    if (!adj[startHub] || !adj[endHub]) return null;

    const distances = {};
    const previous = {};
    const unvisited = new Set(Object.keys(adj));

    Object.keys(adj).forEach((node) => {
        distances[node] = node === startHub ? 0 : Infinity;
    });

    while (unvisited.size > 0) {
        let current = null;
        let bestDist = Infinity;
        unvisited.forEach((node) => {
            if (distances[node] < bestDist) {
                bestDist = distances[node];
                current = node;
            }
        });

        if (!current || current === endHub) break;
        unvisited.delete(current);

        (adj[current] || []).forEach((neighbor) => {
            if (!unvisited.has(neighbor.to)) return;
            const candidate = bestDist + neighbor.distKm;
            if (candidate < distances[neighbor.to]) {
                distances[neighbor.to] = candidate;
                previous[neighbor.to] = { hub: current, highway: neighbor.highway };
            }
        });
    }

    if (distances[endHub] === Infinity) return null;

    const path = [endHub];
    const highways = [];
    let cursor = endHub;
    while (previous[cursor]) {
        highways.unshift(previous[cursor].highway);
        cursor = previous[cursor].hub;
        path.unshift(cursor);
    }

    return {
        hubs: path,
        highways: Array.from(new Set(highways)),
        totalDistanceKm: distances[endHub],
        estTransitHours: Number((distances[endHub] / 56).toFixed(1))
    };
}

export const networkService = {
    async getNetworkSnapshot() {
        const [workspace, activeTrips, predictiveDash] = await Promise.all([
            routeService.getPlanningWorkspace().catch(() => ({ assignments: [], routeRisks: [] })),
            trackingService.getActiveTrips().catch(() => []),
            predictiveService.getDashboard().catch(() => null)
        ]);

        const routeRisks = predictiveDash?.routeRisks || workspace.routeRisks || [];
        const riskByLane = {};
        routeRisks.forEach((r) => {
            riskByLane[(r.lane || "").toLowerCase()] = Number(r.lateRatePercent || 18);
        });

        const edges = CORRIDOR_EDGES.map((edge) => {
            const forwardKey = `${edge.from} → ${edge.to}`.toLowerCase();
            const reverseKey = `${edge.to} → ${edge.from}`.toLowerCase();
            const riskPercent = riskByLane[forwardKey] ?? riskByLane[reverseKey] ?? 16;
            const distanceKm = haversineKm(getHubCoord(edge.from), getHubCoord(edge.to));

            const activeVehiclesOnEdge = activeTrips.filter((t) => {
                const hubs = t.plan?.route?.orderedHubs || [];
                for (let i = 0; i < hubs.length - 1; i++) {
                    const a = hubs[i].toLowerCase();
                    const b = hubs[i + 1].toLowerCase();
                    if (
                        (a === edge.from.toLowerCase() && b === edge.to.toLowerCase()) ||
                        (a === edge.to.toLowerCase() && b === edge.from.toLowerCase())
                    ) {
                        return true;
                    }
                }
                return false;
            });

            const hasLiveDelay = activeVehiclesOnEdge.some(
                (t) => t.live?.corridorStatus === "Delayed"
            );

            return {
                ...edge,
                distanceKm,
                riskPercent,
                activeCount: activeVehiclesOnEdge.length,
                status: hasLiveDelay || riskPercent >= 35 ? "Congested" : "Healthy"
            };
        });

        const nodes = NETWORK_HUBS.map((hub) => {
            const connectedEdges = edges.filter(
                (e) => e.from === hub.id || e.to === hub.id
            );
            const activeTripsThroughHub = activeTrips.filter((t) =>
                (t.plan?.route?.orderedHubs || []).some(
                    (h) => h.toLowerCase() === hub.id.toLowerCase()
                )
            );
            const congestedLinks = connectedEdges.filter(
                (e) => e.status === "Congested"
            ).length;

            return {
                ...hub,
                degree: connectedEdges.length,
                activeTripsCount: activeTripsThroughHub.length,
                congestedLinks,
                health: congestedLinks > 0 ? "Watch" : "Operational"
            };
        });

        return {
            nodes,
            edges,
            activeTrips,
            assignments: workspace.assignments || []
        };
    },

    simulateDisruption(snapshot, { blockedHubId = "", blockedEdgeId = "" }) {
        const blockedHubs = new Set(blockedHubId ? [blockedHubId] : []);
        const blockedEdges = new Set(blockedEdgeId ? [blockedEdgeId] : []);

        const impactedTrips = (snapshot.activeTrips || []).filter(({ plan }) => {
            const hubs = plan.route?.orderedHubs || [];
            if (blockedHubId && hubs.some((h) => h.toLowerCase() === blockedHubId.toLowerCase())) {
                return true;
            }
            if (blockedEdgeId) {
                const edge = CORRIDOR_EDGES.find((e) => e.id === blockedEdgeId);
                if (!edge) return false;
                for (let i = 0; i < hubs.length - 1; i++) {
                    const a = hubs[i].toLowerCase();
                    const b = hubs[i + 1].toLowerCase();
                    if (
                        (a === edge.from.toLowerCase() && b === edge.to.toLowerCase()) ||
                        (a === edge.to.toLowerCase() && b === edge.from.toLowerCase())
                    ) {
                        return true;
                    }
                }
            }
            return false;
        });

        const recoveryPlans = impactedTrips.map(({ plan, driverName, live }) => {
            const hubs = plan.route?.orderedHubs || [];
            const origin = hubs[0] || "Mumbai";
            const finalDest = hubs[hubs.length - 1] || "Madurai";

            const bypass = findShortestBypassPath(
                origin,
                finalDest,
                blockedHubs,
                blockedEdges
            );

            return {
                routeId: plan.routeId,
                assignmentKey: plan.assignmentKey,
                registrationNumber: plan.registrationNumber,
                driverName,
                originalCorridor: hubs.join(" → "),
                originalDistanceKm: plan.route?.totalDistanceKm || 0,
                currentStatus: live?.corridorStatus || "On Schedule",
                bypass,
                canRecover: Boolean(bypass)
            };
        });

        return {
            blockedHubId,
            blockedEdgeId,
            impactedCount: impactedTrips.length,
            recoveryPlans
        };
    },

    getDbHubs() {
        return apiRequest("/api/network/hubs");
    },

    simulateDbHubFailure(payload) {
        return apiRequest("/api/network/simulate-failure", {
            method: "POST",
            body: JSON.stringify(payload)
        });
    },

    updateDbHubStatus(hubId, status) {
        return apiRequest(`/api/network/hubs/${hubId}/status`, {
            method: "POST",
            body: JSON.stringify({ status })
        });
    }
};