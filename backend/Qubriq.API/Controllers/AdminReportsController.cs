using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;
using Qubriq.API.Data;

namespace Qubriq.API.Controllers;

[ApiController]
[Authorize(Roles = "Admin")]
[Route("api/admin/reports")]
public sealed class AdminReportsController : ControllerBase
{
    private readonly QubriqDbContext _db;

    public AdminReportsController(QubriqDbContext db)
    {
        _db = db;
    }

    [HttpGet("complete-pdf")]
    public async Task<IActionResult> ExportCompleteReport(CancellationToken ct)
    {
        var users = await _db.Users
            .AsNoTracking()
            .Include(u => u.UserRoles)
                .ThenInclude(ur => ur.Role)
            .OrderBy(u => u.Id)
            .ToListAsync(ct);

        var shipments = await _db.Shipments
            .AsNoTracking()
            .Include(s => s.Customer)
            .OrderByDescending(s => s.CreatedAtUtc)
            .ToListAsync(ct);

        var vehicles = await _db.Vehicles.AsNoTracking().OrderBy(v => v.RegistrationNumber).ToListAsync(ct);
        var drivers = await _db.Drivers.AsNoTracking().OrderBy(d => d.FullName).ToListAsync(ct);
        var hubs = await _db.LogisticsHubs.AsNoTracking().OrderBy(h => h.Name).ToListAsync(ct);
        var compliance = await _db.ComplianceRecords.AsNoTracking().OrderByDescending(c => c.CreatedAtUtc).ToListAsync(ct);
        var invoices = await _db.Invoices.AsNoTracking().Include(i => i.Payments).ToListAsync(ct);

        var generatedAt = DateTime.UtcNow.ToString("yyyy-MM-dd HH:mm:ss 'UTC'");
        var deliveredCount = shipments.Count(s => s.Status == "Delivered" || s.Status == "Completed");
        var inTransitCount = shipments.Count(s => s.Status == "InTransit" || s.Status == "Assigned" || s.Status == "PickedUp");
        var totalBilled = invoices.Sum(i => i.AmountInr);
        var totalCollected = invoices.SelectMany(i => i.Payments).Sum(p => p.AmountInr);

        var pdf = Document.Create(container =>
        {
            container.Page(page =>
            {
                page.Size(PageSizes.A4);
                page.Margin(28);
                page.DefaultTextStyle(x => x.FontSize(9));

                page.Header().Column(col =>
                {
                    col.Item().Text("QUBRIQ — COMPLETE PLATFORM & OPERATIONS REPORT").Bold().FontSize(14).FontColor(Colors.Blue.Darken3);
                    col.Item().Text($"Generated: {generatedAt}").FontSize(8).FontColor(Colors.Grey.Darken1);
                    col.Item().PaddingTop(4).LineHorizontal(1).LineColor(Colors.Grey.Lighten1);
                });

                page.Content().PaddingVertical(10).Column(col =>
                {
                    col.Spacing(10);

                    // 1. Platform Overview & 11. Analytics
                    col.Item().Text("1. Platform Overview & Analytics").Bold().FontSize(11);
                    col.Item().Text($"Users: {users.Count} ({users.Count(u => u.IsActive)} active) · Bookings/Shipments: {shipments.Count} · Delivered: {deliveredCount} · In-Transit: {inTransitCount} · Vehicles: {vehicles.Count} ({vehicles.Count(v => v.Status == "Available")} available) · Active Drivers: {drivers.Count(d => d.IsActive)}");

                    // 2. User & Role Summary
                    col.Item().Text("2. User & Role Summary").Bold().FontSize(11);
                    var roleGroups = users
                        .SelectMany(u => u.UserRoles.Select(ur => ur.Role.Name))
                        .GroupBy(r => r)
                        .Select(g => $"{g.Key}: {g.Count()}");
                    col.Item().Text(string.Join(" · ", roleGroups));

                    // 3. User Account Information (no secrets/passwords)
                    col.Item().Text("3. User Accounts").Bold().FontSize(11);
                    col.Item().Table(t =>
                    {
                        t.ColumnsDefinition(c => { c.RelativeColumn(2); c.RelativeColumn(3); c.RelativeColumn(2); c.RelativeColumn(1); });
                        t.Header(h => { h.Cell().Text("Name").Bold(); h.Cell().Text("Email").Bold(); h.Cell().Text("Roles").Bold(); h.Cell().Text("Active").Bold(); });
                        foreach (var u in users)
                        {
                            t.Cell().Text(u.FullName);
                            t.Cell().Text(u.Email);
                            t.Cell().Text(string.Join(", ", u.UserRoles.Select(ur => ur.Role.Name)));
                            t.Cell().Text(u.IsActive ? "Yes" : "No");
                        }
                    });

                    // 4 & 5 & 6. Booking, Shipment & Delivery Performance Summary
                    col.Item().Text("4–6. Bookings, Shipments & Delivery Performance").Bold().FontSize(11);
                    col.Item().Table(t =>
                    {
                        t.ColumnsDefinition(c => { c.RelativeColumn(2); c.RelativeColumn(2); c.RelativeColumn(2); c.RelativeColumn(1); });
                        t.Header(h => { h.Cell().Text("Tracking ID").Bold(); h.Cell().Text("Customer").Bold(); h.Cell().Text("Corridor").Bold(); h.Cell().Text("Status").Bold(); });
                        foreach (var s in shipments.Take(100))
                        {
                            t.Cell().Text(s.TrackingNumber);
                            t.Cell().Text(s.Customer?.CompanyName ?? "—");
                            t.Cell().Text($"{s.Origin} → {s.Destination}");
                            t.Cell().Text(s.Status);
                        }
                    });

                    // 7. Vehicle & Driver Information
                    col.Item().Text("7. Fleet & Driver Summary").Bold().FontSize(11);
                    col.Item().Text($"Vehicles ({vehicles.Count}): " + string.Join(", ", vehicles.Take(20).Select(v => $"{v.RegistrationNumber} ({v.VehicleType}, {v.Status})")));
                    col.Item().Text($"Drivers ({drivers.Count}): " + string.Join(", ", drivers.Take(20).Select(d => $"{d.FullName} ({d.LicenseType}, {d.Status})")));

                    // 8. Hub Network Summary
                    col.Item().Text("8. Hub Network Summary").Bold().FontSize(11);
                    col.Item().Text(hubs.Count == 0
                        ? "No logistics hubs recorded yet."
                        : string.Join(" · ", hubs.Select(h => $"{h.Name} [{h.Status}, {h.CurrentLoadUnits}/{h.CapacityUnits}]")));

                    // 9. Compliance & E-Way Bill Summary
                    col.Item().Text("9. Compliance & E-Way Bill Summary").Bold().FontSize(11);
                    col.Item().Text($"Total Compliance Records: {compliance.Count} · Registered E-Way Bills: {compliance.Count(c => c.IsEwayBillRegistered)} · Pending: {compliance.Count(c => !c.IsEwayBillRegistered)}");

                    // 10. Financial Summary
                    col.Item().Text("10. Financial Summary").Bold().FontSize(11);
                    col.Item().Text($"Invoices: {invoices.Count} · Total Billed: INR {totalBilled:N2} · Collected: INR {totalCollected:N2} · Pending: INR {Math.Max(0m, totalBilled - totalCollected):N2}");
                });

                page.Footer().Row(row =>
                {
                    row.RelativeItem().Text($"Qubriq Confidential Admin Report · {generatedAt}").FontSize(8).FontColor(Colors.Grey.Darken1);
                    row.RelativeItem().AlignRight().Text(x =>
                    {
                        x.Span("Page ").FontSize(8);
                        x.CurrentPageNumber().FontSize(8);
                        x.Span(" of ").FontSize(8);
                        x.TotalPages().FontSize(8);
                    });
                });
            });
        }).GeneratePdf();

        return File(pdf, "application/pdf", $"Qubriq-Complete-Report-{DateTime.UtcNow:yyyyMMdd}.pdf");
    }
}
