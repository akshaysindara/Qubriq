import { apiRequest } from "./apiClient";

export const fleetService = {
    getVehicles() {
        return apiRequest("/api/fleet/vehicles");
    },

    createVehicle(payload) {
        return apiRequest("/api/fleet/vehicles", {
            method: "POST",
            body: JSON.stringify(payload)
        });
    },

    updateVehicle(id, payload) {
        return apiRequest(`/api/fleet/vehicles/${id}`, {
            method: "PUT",
            body: JSON.stringify(payload)
        });
    },

    updateVehicleStatus(id, status) {
        return apiRequest(`/api/fleet/vehicles/${id}/status`, {
            method: "PATCH",
            body: JSON.stringify({ status })
        });
    },

    getDrivers() {
        return apiRequest("/api/fleet/drivers");
    },

    createDriver(payload) {
        return apiRequest("/api/fleet/drivers", {
            method: "POST",
            body: JSON.stringify(payload)
        });
    },

    updateDriverStatus(id, status) {
        return apiRequest(`/api/fleet/drivers/${id}/status`, {
            method: "PATCH",
            body: JSON.stringify({ status })
        });
    },

    getShipments() {
        return apiRequest("/api/bookings?status=Confirmed");
    },

    getAssignments() {
        return apiRequest("/api/fleet/assignments");
    },

    createAssignment(payload) {
        return apiRequest("/api/fleet/assignments", {
            method: "POST",
            body: JSON.stringify(payload)
        });
    },

    consolidate(payload) {
        return apiRequest("/api/fleet/assignments/consolidate", {
            method: "POST",
            body: JSON.stringify(payload)
        });
    }
};