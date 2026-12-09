import { apiRequest, getAccessToken } from "./apiClient";

const BASE_URL = "/api/predictive-intelligence";

export const predictiveService = {
    getDashboard() {
        return apiRequest(`${BASE_URL}/dashboard`);
    },

    getShipmentDetails(shipmentId) {
        return apiRequest(`${BASE_URL}/shipments/${shipmentId}`);
    },

    predictShipment(shipmentId) {
        return apiRequest(`${BASE_URL}/shipments/${shipmentId}/predict`, {
            method: "POST"
        });
    },

    evaluateAll() {
        return apiRequest(`${BASE_URL}/evaluate-all`, {
            method: "POST"
        });
    },

    acknowledgeAlert(alertId) {
        return apiRequest(`${BASE_URL}/alerts/${alertId}/acknowledge`, {
            method: "POST"
        });
    },

    async downloadReportPdf() {
        const token = getAccessToken();
        const res = await fetch(`${BASE_URL}/export-pdf`, {
            headers: token ? { Authorization: `Bearer ${token}` } : {}
        });
        if (!res.ok) throw new Error("Unable to export Predictive Intelligence PDF.");
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `Qubriq-Predictive-Report-${new Date().toISOString().slice(0, 10)}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
    }
};
