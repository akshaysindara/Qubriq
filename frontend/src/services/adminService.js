import { apiRequest, getAccessToken } from "./apiClient";

export const adminService = {
    getUsers(role = "All", search = "") {
        const params = new URLSearchParams();
        if (role && role !== "All") params.set("role", role);
        if (search.trim()) params.set("search", search.trim());
        const qs = params.toString();
        return apiRequest(`/api/admin/users${qs ? `?${qs}` : ""}`);
    },

    updateUserStatus(id, isActive) {
        return apiRequest(`/api/admin/users/${id}/status`, {
            method: "PATCH",
            body: JSON.stringify({ isActive })
        });
    },

    updateUser(id, payload) {
        return apiRequest(`/api/admin/users/${id}`, {
            method: "PUT",
            body: JSON.stringify(payload)
        });
    },

    resetUserPassword(id, newPassword) {
        return apiRequest(`/api/admin/users/${id}/reset-password`, {
            method: "POST",
            body: JSON.stringify({ newPassword })
        });
    },

    getUserActivity(id) {
        return apiRequest(`/api/admin/users/${id}/activity`);
    },

    getAnalytics(fromUtc, toUtc) {
        const params = new URLSearchParams();
        if (fromUtc) params.set("fromUtc", fromUtc);
        if (toUtc) params.set("toUtc", toUtc);
        const qs = params.toString();
        return apiRequest(`/api/admin/analytics${qs ? `?${qs}` : ""}`);
    },

    getFinance() {
        return apiRequest("/api/admin/finance");
    },

    createInvoice(payload) {
        return apiRequest("/api/admin/finance/invoices", {
            method: "POST",
            body: JSON.stringify(payload)
        });
    },

    recordPayment(invoiceId, payload) {
        return apiRequest(`/api/admin/finance/invoices/${invoiceId}/pay`, {
            method: "POST",
            body: JSON.stringify(payload)
        });
    },

    async downloadCompleteReportPdf() {
        const token = getAccessToken();
        const res = await fetch("/api/admin/reports/complete-pdf", {
            headers: token ? { Authorization: `Bearer ${token}` } : {}
        });
        if (!res.ok) throw new Error("Unable to export Complete Qubriq Report PDF.");
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `Qubriq-Complete-Report-${new Date().toISOString().slice(0, 10)}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
    }
};
