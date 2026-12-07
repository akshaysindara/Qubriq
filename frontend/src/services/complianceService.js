import { apiRequest } from "./apiClient";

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
        })
};