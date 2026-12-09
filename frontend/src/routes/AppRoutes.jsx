import { Routes, Route, Navigate } from "react-router-dom";
import PredictiveIntelligencePage from "../pages/PredictiveIntelligencePage";
import RoutesPage from "../pages/RoutesPage";
import LiveTrackingPage from "../pages/LiveTrackingPage";
import CompliancePage from "../pages/CompliancePage";

import { useAuth } from "../context/AuthContext";
import { getRoleHome } from "./roleHome";
import ProtectedRoute from "./ProtectedRoute";

import NetworkIntelligencePage from "../pages/NetworkIntelligencePage";

import LandingPage from "../pages/LandingPage";
import LoginPage from "../pages/LoginPage";
import SignupPage from "../pages/SignupPage";
import DispatcherSignupPage from "../pages/DispatcherSignupPage";
import NotFoundPage from "../pages/NotFoundPage";
import UnauthorizedPage from "../pages/UnauthorizedPage";
import CustomerPortalPage from "../pages/CustomerPortalPage";
import RecipientPortalPage from "../pages/RecipientPortalPage";
import DriverSignupPage from "../pages/DriverSignupPage";
import DriverPortalPage from "../pages/DriverPortalPage";

import DashboardLayout from "../layouts/DashboardLayout";
import CustomerLayout from "../pages/CustomerLayout";
import CommandCenterPage from "../pages/CommandCenterPage";
import CustomersPage from "../pages/CustomersPage";
import BookingsPage from "../pages/BookingsPage";
import ShipmentsPage from "../pages/ShipmentsPage";
import ShipmentDetailsPage from "../pages/ShipmentDetailsPage";
import DeliveryOperationsPage from "../pages/DeliveryOperationsPage";
import FleetPage from "../pages/FleetPage";
import LoadOptimizationPage from "../pages/LoadOptimizationPage";
import ModulePage from "../pages/ModulePage";
import AdminSettingsPage from "../pages/AdminSettingsPage";

const internalRoles = ["Admin", "OperationsDispatcher"];

const modules = [
    { path: "fleet", title: "Fleet & Capacity Planning", description: "Manage vehicles, driver assignments and shipment allocation.", component: FleetPage },
    { path: "compliance", title: "Compliance & E-Way Bill Management", description: "Manage shipment documents, E-Way Bill validity and compliance checks.", component: CompliancePage },
    { path: "routes", title: "Route & Transportation Planning", description: "Plan trips, compare routes and check delivery feasibility and E-Way Bill validity.", component: RoutesPage },
    { path: "tracking", title: "Live Tracking", description: "Track active vehicles and shipments in real time.", component: LiveTrackingPage },
    { path: "predictions", title: "Predictive Intelligence", description: "AI-powered delay, breakdown, exception and demand predictions.", component: PredictiveIntelligencePage },
    { path: "network", title: "Network Disruption Intelligence", description: "Visualize logistics dependencies and plan disruption recovery actions.", component: NetworkIntelligencePage }
];

function HomeRedirect() {
    const { isAuthenticated, roles } = useAuth();

    if (!isAuthenticated) return <LandingPage />;

    return <Navigate to={getRoleHome(roles)} replace />;
}

function AppRoutes() {
    return (
        <Routes>
            <Route path="/" element={<HomeRedirect />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/signup/dispatcher" element={<DispatcherSignupPage />} />
            <Route path="/signup/driver" element={<DriverSignupPage />} />
            <Route path="/unauthorized" element={<UnauthorizedPage />} />

            <Route element={<ProtectedRoute allowedRoles={["BookingCustomer"]} />}>
                <Route path="/customer" element={<CustomerLayout />}>
                    <Route index element={<CustomerPortalPage />} />
                    <Route path="bookings" element={<BookingsPage />} />
                    <Route path="bookings/new" element={<BookingsPage />} />
                </Route>
            </Route>

            <Route element={<ProtectedRoute allowedRoles={["ShipmentRecipient"]} />}>
                <Route path="/recipient" element={<RecipientPortalPage />} />
                <Route path="/driver" element={<DriverPortalPage />} />
            </Route>

            <Route element={<ProtectedRoute allowedRoles={internalRoles} />}>
                <Route path="/app" element={<DashboardLayout />}>
                    <Route index element={<Navigate to="overview" replace />} />
                    <Route path="overview" element={<CommandCenterPage />} />
                    <Route path="bookings" element={<BookingsPage />} />
                    <Route path="bookings/new" element={<BookingsPage />} />
                    <Route path="shipments" element={<ShipmentsPage />} />
                    <Route path="deliveries" element={<DeliveryOperationsPage />} />
                    <Route path="load-optimization" element={<LoadOptimizationPage />} />
                    <Route path="shipments/:id" element={<ShipmentDetailsPage />} />

                    <Route element={<ProtectedRoute allowedRoles={["Admin"]} />}>
                        <Route path="customers" element={<CustomersPage />} />
                        <Route path="settings" element={<AdminSettingsPage />} />
                    </Route>

                    {modules.map(module => {
                        const PageComponent = module.component;

                        return (
                            <Route
                                key={module.path}
                                path={module.path}
                                element={
                                    PageComponent
                                        ? <PageComponent />
                                        : <ModulePage
                                            title={module.title}
                                            description={module.description}
                                        />
                                }
                            />
                        );
                    })}
                </Route>
            </Route>

            <Route path="/404" element={<NotFoundPage />} />
            <Route path="*" element={<Navigate to="/404" replace />} />
        </Routes>
    );
}

export default AppRoutes;