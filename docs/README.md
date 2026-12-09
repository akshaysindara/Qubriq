# QUBRIQ - Project Documentation

Unified Logistics Operating System.

## Project

Qubriq is being developed as a modular logistics operating platform.
Development is organized into stages, with each stage documented and
verified before formal completion.

## Technology Stack

### Frontend
- React 19.3.1
- JavaScript
- Vite 8.3.8
- Three.js 0.187.0

### Backend
- ASP.NET Core Web API
- C# / .NET 10
- Entity Framework Core 10.0.12
- LINQ
- Oracle MySQL Connector/NET 26.10.0
- MySql.EntityFrameworkCore 10.0.12

### Database
- MySQL 8.0
- Database name: qubriq_dev

## Development Environment

- Project root: S:\Project_Qubriq
- Backend: backend\Qubriq.API
- Frontend: frontend
- Tests: tests
- Documentation: docs

## Stage Progress

| Stage | Description | Status |
|---|---|---|
| Stage 0 | Initial project foundation and API setup | Completed |
| Stage 1 | MySQL database foundation and EF Core schema | Completed; 8/8 cumulative tests passed |
| Stage 2 | Booking, Customer Management and Booking Frontend | Implemented; 16/16 cumulative automated tests passed |

## Module Documentation

- [Stage 1 - Database Foundation](modules/STAGE-1-DATABASE-FOUNDATION.md)
- [Stage 2 - Customer Management](modules/STAGE-2-CUSTOMER-MANAGEMENT.md)
- [Stage 2 - Booking Management API](modules/STAGE-2-BOOKING-API.md)

## Development and Testing

Run the cumulative test suite from the project root:

```powershell
powershell -ExecutionPolicy Bypass -File .\tests\Run-Qubriq-Tests.ps1
powershell -ExecutionPolicy Bypass -File .\tests\Run-Qubriq-Enhancements-Tests.ps1
```

## Implemented Feature Enhancements (Modules 1–6)

1. **Dispatcher Signup & Auto Recipient Provisioning**:
   - `/signup/dispatcher` (`POST /api/auth/register/dispatcher`) creates pending `OperationsDispatcher` accounts requiring Admin approval.
   - Customer bookings support manual and CSV receiver entry (`name,email,phone,package_count,tracking_id`), creating `ShipmentRecipient` accounts transactionally with `MustChangePassword = true`.
   - `POST /api/auth/change-password` and `GET /api/recipient/shipments/track/{trackingNumber}` enforce recipient isolation.
2. **Hub Dependency Failure Simulation**:
   - `LogisticsHubs`, `HubConnections`, and `DisruptionNotificationLogs` back `GET /api/network/hubs`, `POST /api/network/simulate-failure`, and `POST /api/network/hubs/{id}/status` without mutating live shipments during simulation.
3. **Simplified Fleet & Capacity Planning UI (3 Tabs) & Direct Vehicle-to-Driver Assignment**:
   - **Overview**: 4 summary metrics (Total Vehicles, Available Vehicles, Assigned Vehicles, Available Drivers), Vehicle Availability Summary by category, Recent Vehicle Assignments, and Vehicles Currently on Trips.
   - **Vehicles**: Search/Category/Availability filters, compact vehicle cards with View Details, Assign/Change Driver, and Edit actions, plus `+ Add Vehicle` modal populated from the 7 permanent categories.
   - **Drivers & Assignments**: 6-step shipment-to-vehicle assignment workflow (`VehicleSelectionCards.jsx` with 7 permanent compact category cards, selectable vehicles, primary-driver auto-matching, and manual override), compact Drivers table, and Assignments table with `Release`.
4. **Automatic Compliance & E-Way Bill PDF**:
   - `ComplianceRecords` are auto-created during booking confirmation, with external NIC portal link (`https://ewaybillgst.gov.in/`), E-Way Bill metadata updates, document upload, and `QuestPDF` export (`GET /api/compliance/records/{id}/pdf`).
5. **Admin Settings, Analytics, Finance & Complete PDF Report**:
   - `AdminUsersController` (list, filter, activate/deactivate with last-Admin guard, edit, password reset), `AdminAnalyticsController`, `AdminFinanceController` (`Invoices`, `Payments`), and `AdminReportsController` (`GET /api/admin/reports/complete-pdf`).
6. **Predictive Intelligence Dashboard (`/app/predictions`)**:
   - 5-section operational analytics UI (`Overview` with clickable KPIs & `Requires Attention` priority queue, `Shipment Risk Monitor` with search/filters/sorting/pagination & contributing-factors/history modal, `Demand Forecast` using 28-day trailing day-of-week baseline, `Route Intelligence`, and `Prediction Alerts` with acknowledgement & recommended actions), plus CSV & PDF report export (`GET /api/predictive-intelligence/export-pdf`).

### External Integration Configuration (User Secrets / Environment Variables)
- Database credentials and JWT signing keys are stored in `.NET User Secrets`.
- No external SMS gateway integrations are configured.

Default API test address: http://127.0.0.1:5080

The existing cumulative runner covers the previously completed
foundation stages. Stage 2 Customer Management automated tests
have not yet been added or executed.

## Security and Configuration

- Database credentials are stored in .NET User Secrets.
- Do not commit secrets or passwords to Git.
- JWT authentication is deferred to a later development stage.
- Local development is the current deployment target.
- AWS deployment is planned for a later stage.

## Version References

See development/VERSIONS.txt for the locked dependency versions.
