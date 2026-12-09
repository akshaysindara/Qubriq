export function getRoleHome(roles = []) {
    if (roles.includes("Admin")) return "/app/overview";
    if (roles.includes("OperationsDispatcher")) return "/app/overview";
    if (roles.includes("BookingCustomer")) return "/customer";
    if (roles.includes("ShipmentRecipient")) return "/recipient";

    return "/unauthorized";
}

export function canAccessPath(path, roles = []) {
    if (!path || typeof path !== "string") return false;
    if (path.startsWith("/app/customers") || path.startsWith("/app/settings")) {
        return roles.includes("Admin");
    }
    if (path.startsWith("/app")) {
        return roles.includes("Admin") || roles.includes("OperationsDispatcher");
    }
    if (path.startsWith("/customer")) {
        return roles.includes("BookingCustomer");
    }
    if (path.startsWith("/recipient")) {
        return roles.includes("ShipmentRecipient");
    }
    return false;
}
