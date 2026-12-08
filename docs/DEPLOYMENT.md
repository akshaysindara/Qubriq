# Deployment Preparation

Deployment has not been run. This guide describes the required configuration and build steps.

## Architecture

The frontend is a Vite-built static site and the API is an ASP.NET Core .NET 10 application backed by MySQL. The frontend calls relative `/api/...` routes by default. In production, either route `/api/*` from the frontend origin to the API, or set `VITE_API_BASE_URL` at frontend build time to the API origin and configure API CORS for the frontend origin.

## Required production configuration

Provide settings through the hosting platform's secret/configuration manager, not committed files:

| Environment variable | Purpose |
| --- | --- |
| `ConnectionStrings__QubriqDatabase` | Production MySQL connection string |
| `Jwt__SigningKey` | Base64-encoded signing key with at least 32 decoded bytes |
| `Jwt__Issuer` | Expected JWT issuer |
| `Jwt__Audience` | Expected JWT audience |
| `Cors__AllowedOrigins__0` | Exact HTTPS origin of the deployed frontend |
| `WhatsApp__AccessToken` | Meta token; required only when sending WhatsApp messages |
| `WhatsApp__AppSecret` | Meta app secret; required for production webhook signature validation |
| `WhatsApp__VerifyToken` | Secret used for Meta webhook verification |

Configure `WhatsApp__ApiVersion` and `WhatsApp__PhoneNumberId` if enabling WhatsApp. Rotate any credentials that were previously committed before using replacement secrets. Production webhook requests are rejected if `WhatsApp__AppSecret` is missing.

The first-admin bootstrap endpoint is Development-only. Arrange a secure production admin provisioning process before launch.

## Build and migration

Run the existing cumulative test runner from the repository root against a configured development database:

```powershell
powershell -ExecutionPolicy Bypass -File .\tests\Run-Qubriq-Tests.ps1
```

Build and publish from the repository root:

```powershell
Set-Location .\frontend
npm ci
npm run build

Set-Location ..\backend\Qubriq.API
dotnet restore
dotnet publish -c Release -o .\publish
dotnet ef database update
```

Apply migrations as a controlled release step, after taking a database backup. Do not expose the database publicly; allow connections only from the API and migration runner.

Upload `frontend\dist` to the static host and deploy the API publish output to a .NET 10-compatible host. Configure SPA fallback routing to `index.html`, HTTPS, API health monitoring, centralized logs, and database backups. Verify `/api/health` and `/api/database/health` after deployment.
