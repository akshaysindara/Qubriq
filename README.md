# Qubriq — Unified Logistics & Freight Management Platform

Qubriq is an end-to-end, AI-powered unified logistics and freight management platform built to streamline cargo operations, multi-leg route planning, 3D cargo load optimization, GST E-Way Bill and regulatory compliance, predictive intelligence, and role-based stakeholder workflows.

---

## Core Features

### 1. Multi-Portal Hybrid RBAC Architecture
Qubriq enforces fine-grained, permission-based access control (`PermissionAuthorizationHandler`) across five dedicated portals:
* **Admin & Command Center (`CommandCenterPage`, `AdminSettingsPage`):** Centralized governance over user accounts, self-registration policies, pending account approvals, financial invoicing and payment tracking, executive analytics, reports, and shipment assignments.
* **Dispatcher Portal (`DispatcherController`, `BookingsPage`, `RoutesPage`):** End-to-end operational management for freight bookings, multi-leg route planning, shipment consolidation, and vehicle/driver matching.
* **Driver Portal (`DriverPortalController`, `DeliveryOperationsPage`):** Mobile-friendly workflow for assigned trips, route leg execution, vehicle telemetry logging, and proof-of-delivery (POD) capture.
* **Customer Portal (`CustomerPortalPage`, `CustomersController`):** Self-service booking creation, real-time shipment tracking, invoice history, and account management.
* **Recipient Portal (`RecipientPortalPage`, `RecipientShipmentsController`):** Dedicated inbound shipment visibility, live delivery status, and automated recipient notifications.

### 2. 3D Cargo Load Optimization
* **Interactive 3D Bin Packing (`LoadScene3D.jsx`, `LoadOptimizationPage.jsx`):** Renders packed cargo layouts in 3D using Three.js, displaying exact package coordinates, orientation, and vehicle space/weight utilization.
* **Optimization Engine (`LoadOptimizationService.cs`):** Computes optimal package placement across vehicle categories, persists optimization runs (`OptimizationRun`, `PackagePlacement`), and supports loading plan sign-off workflows (`LoadingPlanApproval`).

### 3. Predictive Intelligence & Real-Time Telemetry
* **Proactive Risk & Lane Forecasting (`PredictiveIntelligenceService.cs`):** Evaluates historical lane records and active shipment telemetry to predict delays and operational bottlenecks.
* **Background Monitoring (`PredictionMonitorBackgroundService.cs`):** Continuously monitors active fleet telemetry (`VehicleTelemetryLog`) and triggers automated alerts.

### 4. Network Simulation & Disruption Management
* **Logistics Hub & Corridor Graph (`NetworkIntelligencePage.jsx`, `NetworkSimulationController.cs`):** Models logistics hubs (`LogisticsHub`), hub connections (`HubConnection`), and freight corridors (`corridorMatcher.js`) to simulate network disruptions and cascade impacts.
* **Automated Disruption Alerts:** Logs and dispatches disruption notifications (`DisruptionNotificationLog`) to affected stakeholders.

### 5. Compliance, Finance & Omnichannel Notifications
* **Regulatory & Transit Compliance (`ComplianceController.cs`, `CompliancePage.jsx`):** Tracks freight compliance records, GST E-Way Bills, and transit permits (`ComplianceRecord`).
* **Invoicing & Payments (`AdminFinanceController.cs`):** Manages freight billing, invoice generation (`Invoice`), and payment reconciliation (`Payment`).
* **WhatsApp Cloud & SMS Integration (`WhatsAppWebhookController.cs`, `WhatsAppCloudService.cs`):** Delivers automated shipment milestones and delivery updates via WhatsApp Cloud API and SMS with webhook delivery tracking and retry handling.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React.js, Vite, Three.js, Modular CSS |
| **Backend** | C#, ASP.NET Core Web API, Entity Framework Core |
| **Database** | MySQL (EF Core Migrations & SQL RBAC Seed Scripts) |
| **Background & Auth** | .NET `IHostedService`, Custom Policy-Based Hybrid RBAC |
| **Integrations** | WhatsApp Cloud API, SMS Gateway Webhooks |
| **Testing** | PowerShell End-to-End API & Enhancement Test Suites |

---

## Project Structure

```text
Qubriq/
├── backend/
│   └── Qubriq.API/
│       ├── Authorization/              # Policy-based permission handler & requirements
│       ├── Controllers/                # REST API controllers (29 controllers across portals & modules)
│       │   ├── AdminAccountApprovalsController.cs
│       │   ├── AdminAnalyticsController.cs
│       │   ├── AdminBootstrapController.cs
│       │   ├── AdminCustomersController.cs
│       │   ├── AdminFinanceController.cs
│       │   ├── AdminRecipientsController.cs
│       │   ├── AdminRegistrationSettingsController.cs
│       │   ├── AdminReportsController.cs
│       │   ├── AdminShipmentAssignmentsController.cs
│       │   ├── AdminUsersController.cs
│       │   ├── AuthController.cs
│       │   ├── BookingsController.cs
│       │   ├── ComplianceController.cs
│       │   ├── CustomersController.cs
│       │   ├── DeliveryOperationsController.cs
│       │   ├── DispatcherController.cs
│       │   ├── DriverPortalController.cs
│       │   ├── FleetController.cs
│       │   ├── HealthController.cs
│       │   ├── LoadOptimizationController.cs
│       │   ├── NetworkSimulationController.cs
│       │   ├── PredictiveIntelligenceController.cs
│       │   ├── RecipientShipmentsController.cs
│       │   ├── RegistrationController.cs
│       │   ├── RoutesController.cs
│       │   ├── ShipmentOperationsController.cs
│       │   ├── TrackingController.cs
│       │   └── WhatsAppWebhookController.cs
│       ├── DTOs/                       # Request/Response data transfer objects
│       ├── Data/                       # QubriqDbContext & entity configurations
│       ├── Migrations/                 # EF Core schema migrations & RBAC seed SQL scripts
│       ├── Models/                     # 30+ domain models (Shipments, Vehicles, Hubs, Invoices, etc.)
│       ├── Services/                   # Core business logic & background workers
│       │   ├── LoadOptimization/       # 3D bin-packing & load planning service
│       │   ├── PredictiveIntelligence/ # ML/heuristic forecasting, seeding & background monitor
│       │   ├── AuthService.cs
│       │   ├── RegistrationPolicyService.cs
│       │   └── WhatsAppCloudService.cs
│       ├── appsettings.json            # Database, JWT, & external API configuration
│       └── Program.cs                  # Service registration, middleware, & startup pipeline
├── frontend/
│   ├── public/images/                  # Static visual assets
│   ├── src/
│   │   ├── components/
│   │   │   ├── fleet/                  # VehicleSelectionCards.jsx
│   │   │   └── loadOptimization/       # LoadScene3D.jsx (Three.js 3D container renderer)
│   │   ├── context/                    # AuthContext.jsx
│   │   ├── layouts/                    # DashboardLayout.jsx
│   │   ├── pages/                      # 25+ portal & module pages
│   │   ├── routes/                     # AppRoutes.jsx, ProtectedRoute.jsx, roleHome.js
│   │   ├── services/                   # 17 domain-specific API service modules
│   │   ├── styles/                     # 13 modular CSS stylesheets
│   │   └── utils/                      # corridorMatcher.js
│   ├── .env.example                    # Frontend environment template
│   ├── package.json                    # Dependencies & npm scripts
│   └── vite.config.js                  # Vite build & dev server configuration
├── docs/
│   ├── modules/                        # Stage-by-stage architecture & API specs
│   ├── development/VERSIONS.txt        # Dependency & runtime version tracking
│   └── DEPLOYMENT.md                   # Production deployment guide
└── tests/
    ├── Run-Qubriq-Tests.ps1            # Core API & workflow integration tests
    └── Run-Qubriq-Enhancements-Tests.ps1 # Extended module & enhancement tests
```

---

## Getting Started

### Prerequisites
* **.NET SDK** (compatible with `Qubriq.API.csproj`)
* **Node.js** (v18 or later) & **npm**
* **MySQL Server** (v8.0+)

### 1. Backend Setup (`backend/Qubriq.API`)
1. Navigate to the API project directory:
   ```bash
   cd backend/Qubriq.API
   ```
2. Configure your MySQL connection string, JWT signing key, and WhatsApp Cloud API credentials in `appsettings.json` (or via `dotnet user-secrets` / environment variables).
3. Apply Entity Framework Core migrations to create the database schema:
   ```bash
   dotnet ef database update
   ```
4. Seed the RBAC roles and permissions if not already initialized:
   ```bash
   mysql -u <user> -p <database_name> < Migrations/Seed_Rbac_Roles_Permissions.sql
   mysql -u <user> -p <database_name> < Migrations/Add_Load_Optimization_Permission.sql
   ```
5. Start the backend API server:
   ```bash
   dotnet run
   ```
6. *(Optional)* Bootstrap the initial administrator account via `POST /api/admin/bootstrap` (`AdminBootstrapController`).

### 2. Frontend Setup (`frontend`)
1. Navigate to the frontend directory:
   ```bash
   cd frontend
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Create your local environment file from the example template and configure the backend API URL:
   ```bash
   cp .env.example .env
   ```
4. Start the Vite development server:
   ```bash
   npm run dev
   ```

---

## Running Automated Tests

Ensure the backend API is running, then execute the PowerShell test suites from the `tests/` directory:

```powershell
cd tests
.\Run-Qubriq-Tests.ps1
.\Run-Qubriq-Enhancements-Tests.ps1
```

---

## Documentation Index

* **`docs/DEPLOYMENT.md`** — Environment setup and deployment instructions
* **`docs/modules/STAGE-1-DATABASE-FOUNDATION.md`** — Database schema, relationships, and RBAC foundation
* **`docs/modules/STAGE-2-BOOKING-API.md`** — Shipment booking workflows and API contracts
* **`docs/modules/STAGE-2-CUSTOMER-MANAGEMENT.md`** — Customer onboarding and account lifecycle
* **`docs/development/VERSIONS.txt`** — Verified framework and package versions
````[cite: 1]
