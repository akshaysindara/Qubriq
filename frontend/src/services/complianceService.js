import { apiRequest, getAccessToken } from "./apiClient";

const BASE = "/api/compliance";

export const complianceService = {
    getEwayBills: () => apiRequest(`${BASE}/eway-bills`),

    generateEwayBill: (payload) =>
        apiRequest(`${BASE}/eway-bills/generate`, {
            method: "POST",
            body: JSON.stringify(payload)
        }),

    extendValidity: (shipmentId, payload) =>
        apiRequest(`${BASE}/eway-bills/${shipmentId}/extend`, {
            method: "POST",
            body: JSON.stringify(payload)
        }),

    getComplianceRecords: () => apiRequest(`${BASE}/records`),

    updateComplianceEwayBill: (id, payload) =>
        apiRequest(`${BASE}/records/${id}/ewaybill`, {
            method: "PUT",
            body: JSON.stringify(payload)
        }),

    uploadDocument: async (id, file) => {
        const formData = new FormData();
        formData.append("file", file);
        const token = getAccessToken();
        const res = await fetch(`${BASE}/records/${id}/document`, {
            method: "POST",
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            body: formData
        });
        if (!res.ok) throw new Error("Document upload failed.");
        return res.json();
    },

    downloadPdf: async (id, trackingNumber) => {
        const token = getAccessToken();
        const res = await fetch(`${BASE}/records/${id}/pdf`, {
            headers: token ? { Authorization: `Bearer ${token}` } : {}
        });
        if (!res.ok) throw new Error("Unable to export PDF.");
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `Qubriq-EWayBill-${trackingNumber || id}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
    }
};