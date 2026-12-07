import { apiRequest } from "./apiClient";
import { getHubCoord } from "../utils/corridorMatcher";

function interpolateCoord(start, end, ratio) {
    const t = Math.max(0, Math.min(1, ratio));
    return {
        lat: Number((start.lat + (end.lat - start.lat) * t).toFixed(5)),
        lng: Number((start.lng + (end.lng - start.lng) * t).toFixed(5))
    };
}

function mapApiTripToViewModel(item) {
    const orderedHubs = item.legs?.length
        ? [item.legs[0].fromHub, ...item.legs.map((l) => l.toHub)]
        : [];
    const coords = orderedHubs.map((h) => ({ name: h, ...getHubCoord(h) }));

    const currentLegIdx = Math.max(
        0,
        Math.min(
            (item.telemetry?.currentLegSequence || 1) - 1,
            Math.max(0, coords.length - 2)
        )
    );
    const legPct = item.telemetry?.legProgressPercent ?? 0;

    const computedCoord =
        coords.length >= 2
            ? interpolateCoord(
                  coords[currentLegIdx],
                  coords[currentLegIdx + 1],
                  legPct / 100
              )
            : {
                  lat: Number(item.telemetry?.latitude || 19.076),
                  lng: Number(item.telemetry?.longitude || 72.8777)
              };

    const bookingStatuses = {};
    (item.bookings || []).forEach((b) => {
        bookingStatuses[b.bookingId] = b;
    });

    return {
        plan: {
            id: item.id,
            routeId: item.routeId,
            assignmentKey: item.assignmentKey,
            registrationNumber: item.registrationNumber,
            trackingNumber: item.trackingNumber,
            route: {
                label:
                    item.corridorType === "Alternate"
                        ? "Alternate Bypass Corridor"
                        : "Primary Express Corridor",
                orderedHubs,
                coords,
                legs: item.legs || [],
                totalDistanceKm: item.totalDistanceKm
            }
        },
        driverName: item.driverName,
        live: {
            routeId: item.routeId,
            currentLegIndex: currentLegIdx,
            legProgressPercent: legPct,
            speedKmh: Number(item.telemetry?.speedKmh || 0),
            corridorStatus: item.telemetry?.corridorStatus || "On Schedule",
            delayMinutes: item.telemetry?.delayMinutes || 0,
            currentCoord: computedCoord,
            bookingStatuses,
            events: item.events || []
        }
    };
}

export const trackingService = {
    async getActiveTrips() {
        const list = await apiRequest("/api/tracking/active");
        return (Array.isArray(list) ? list : []).map(mapApiTripToViewModel);
    },

    async advanceTelemetryStep(routeId, plan, currentLive) {
        const coords = plan.route?.coords || [];
        const idx = currentLive?.currentLegIndex ?? 0;
        const nextPct = Math.min(100, (currentLive?.legProgressPercent ?? 0) + 35);
        const pos =
            coords.length >= 2
                ? interpolateCoord(
                      coords[idx],
                      coords[Math.min(idx + 1, coords.length - 1)],
                      nextPct / 100
                  )
                : { lat: 19.076, lng: 72.8777 };

        return apiRequest(`/api/tracking/${routeId}/step`, {
            method: "POST",
            body: JSON.stringify({
                latitude: pos.lat,
                longitude: pos.lng,
                speedKmh: 58
            })
        });
    },

    async reportTrafficDelay(routeId, extraMinutes = 45) {
        return apiRequest(`/api/tracking/${routeId}/delay`, {
            method: "POST",
            body: JSON.stringify({
                delayMinutes: extraMinutes
            })
        });
    }
};