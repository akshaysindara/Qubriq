# Qubriq — Unified Logistics & Freight Management Platform

Qubriq is an end-to-end, AI-powered logistics, fleet, and freight management platform designed to streamline cargo operations, route planning, regulatory compliance, 3D load optimization, predictive intelligence, and multi-portal stakeholder workflows.

---

## Core Features

### 1. Multi-Portal Role-Based Access Control (Hybrid RBAC)
* **Admin & Command Center:** Centralized oversight of users, account approvals, registration policies, financial invoicing/payments, analytics, reports, and shipment assignments.
* **Dispatcher Portal:** Operational management for bookings, route planning, fleet assignment, and shipment consolidation.
* **Driver Portal:** Dedicated view for assigned trips, vehicle telemetry, route legs, and proof-of-delivery (POD) capture.
* **Customer Portal:** Self-service shipment booking, tracking, invoice viewing, and account management.
* **Recipient Portal:** Shipment visibility, delivery tracking, and automated recipient notifications.

### 2. Intelligent Logistics & Operations
* **3D Cargo Load Optimization:** Interactive Three.js visualization (`LoadScene3D`) backed by server-side optimization algorithms to maximize vehicle space utilization, generate package placement coordinates, and manage loading plan approvals.
* **Predictive Intelligence & Telemetry:** Background monitoring (`PredictionMonitorBackgroundService`) and predictive analytics for lane performance, vehicle telemetry logs, and operational risk forecasting.
* **Network Simulation & Disruption Management:** Logistics hub modeling, corridor matching, hub connection graphs, and automated disruption notification logging.
* **Route Planning & Consolidation:** Multi-leg route generation, shipment consolidation workflows, and live shipment tracking.

### 3. Compliance, Finance & Communications
* **Regulatory Compliance:** Automated tracking and management of freight compliance records and transit permits.
* **Finance & Billing:** Integrated invoice generation, payment tracking, and financial reporting.
* **WhatsApp Cloud Integration:** Automated webhook handling (`WhatsAppWebhookController`) and messaging service (`WhatsAppCloudService`) for real-time shipment and delivery updates.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React.js, Vite, Three.js (3D Visualization), Custom Modular CSS |
| **Backend** | C#, ASP.NET Core Web API, Entity Framework Core |
| **Database** | MySQL (with EF Core Migrations & SQL RBAC Seed Scripts) |
| **Integrations** | WhatsApp Cloud API, Background Worker Services |
| **Testing** | PowerShell Automated API & Integration Test Suites |

---

## Project Structure

```text
Qubriq/
├── backend/
│   └── Qubriq.API/
│       ├── Authorization/       # Custom permission handlers & requirements
│       ├── Controllers/         # REST API endpoints (Admin, Fleet, Bookings, LoadOpt, etc.)
│       ├── Data/                # QubriqDbContext & EF Core configurations
│       ├── DTOs/                # Request/Response data transfer objects
│       ├── Migrations/          # EF Core database migrations & RBAC seed SQL
│       ├── Models/              # Domain entities (Shipments, Vehicles, Hubs, Invoices, etc.)
│       ├── Services/            # Business logic, LoadOptimization, PredictiveIntelligence, WhatsApp
│       ├── appsettings.json     # Application & database configuration
│       └── Program.cs           # App startup, DI container, & middleware pipeline
├── frontend/
│   ├── public/                  # Static assets & hero graphics
│   ├── src/
│   │   ├── components/          # Reusable UI (3D LoadScene, VehicleSelectionCards)
│   │   ├── context/             # AuthContext for session & permission state
│   │   ├── layouts/             # DashboardLayout & portal shells
│   │   ├── pages/               # Portal views (CommandCenter, Fleet, LoadOpt, Tracking, etc.)
│   │   ├── routes/              # AppRoutes, ProtectedRoute, & role-based home routing
│   │   ├── services/            # Axios/Fetch API client wrappers
│   │   ├── styles/              # Feature-scoped stylesheets
│   │   └── utils/               # Helper utilities (e.g., corridorMatcher)
│   ├── .env.example             # Frontend environment variable template
│   ├── package.json             # NPM dependencies & scripts
│   └── vite.config.js           # Vite bundler configuration
├── docs/
│   ├── modules/                 # Stage-by-stage architecture & API documentation
│   ├── development/             # Version tracking
│   └── DEPLOYMENT.md            # Deployment guidelines
└── tests/
    ├── Run-Qubriq-Tests.ps1
    └── Run-Qubriq-Enhancements-Tests.ps1
