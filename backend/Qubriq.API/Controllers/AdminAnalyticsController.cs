using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Qubriq.API.Data;

namespace Qubriq.API.Controllers;

[ApiController]
[Authorize(Roles = "Admin")]
[Route("api/admin/analytics")]
public sealed class AdminAnalyticsController : ControllerBase
{
    private readonly QubriqDbContext _db;

    public AdminAnalyticsController(QubriqDbContext db)
    {
        _db = db;
    }

    [HttpGet]
    public async Task<IActionResult> GetAnalytics(
        [FromQuery] DateTime? fromUtc,
        [FromQuery] DateTime? toUtc,
        CancellationToken ct)
    {
        var shipmentsQuery = _db.Shipments.AsNoTracking().AsQueryable();
        if (fromUtc.HasValue) shipmentsQuery = shipmentsQuery.Where(s => s.CreatedAtUtc >= fromUtc.Value);
        if (toUtc.HasValue) shipmentsQuery = shipmentsQuery.Where(s => s.CreatedAtUtc <= toUtc.Value);

        var totalUsers = await _db.Users.CountAsync(ct);
        var activeUsers = await _db.Users.CountAsync(u => u.IsActive, ct);
        var inactiveUsers = totalUsers - activeUsers;

        var shipments = await shipmentsQuery
            .Select(s => new { s.Status, s.ExpectedDeliveryUtc, s.ActualDeliveredAtUtc })
            .ToListAsync(ct);

        var totalShipments = shipments.Count;
        var deliveredShipments = shipments.Count(s => s.Status == "Delivered" || s.Status == "Completed");
        var inTransitShipments = shipments.Count(s => s.Status == "InTransit" || s.Status == "Assigned" || s.Status == "PickedUp");
        var delayedShipments = shipments.Count(s =>
            s.Status == "Delayed" ||
            (s.ExpectedDeliveryUtc.HasValue &&
             ((s.ActualDeliveredAtUtc.HasValue && s.ActualDeliveredAtUtc.Value > s.ExpectedDeliveryUtc.Value) ||
              (!s.ActualDeliveredAtUtc.HasValue && s.Status != "Delivered" && s.Status != "Completed" && s.Status != "Cancelled" && DateTime.UtcNow > s.ExpectedDeliveryUtc.Value))));

        var totalVehicles = await _db.Vehicles.CountAsync(ct);
        var availableVehicles = await _db.Vehicles.CountAsync(v => v.Status == "Available", ct);
        var activeDrivers = await _db.Drivers.CountAsync(d => d.IsActive, ct);

        var hubs = await _db.LogisticsHubs.AsNoTracking().ToListAsync(ct);
        var totalHubCapacity = hubs.Sum(h => h.CapacityUnits);
        var totalHubLoad = hubs.Sum(h => h.CurrentLoadUnits);
        var hubUtilizationPercent = totalHubCapacity > 0
            ? Math.Round((decimal)totalHubLoad / totalHubCapacity * 100m, 1)
            : 0m;

        var onTimeDelivered = shipments.Count(s =>
            (s.Status == "Delivered" || s.Status == "Completed") &&
            (!s.ExpectedDeliveryUtc.HasValue || !s.ActualDeliveredAtUtc.HasValue || s.ActualDeliveredAtUtc.Value <= s.ExpectedDeliveryUtc.Value));

        var deliveryPerformancePercent = deliveredShipments > 0
            ? Math.Round((decimal)onTimeDelivered / deliveredShipments * 100m, 1)
            : 0m;

        return Ok(new
        {
            totalUsers,
            activeUsers,
            inactiveUsers,
            totalBookings = totalShipments,
            totalShipments,
            deliveredShipments,
            delayedShipments,
            inTransitShipments,
            totalVehicles,
            availableVehicles,
            activeDrivers,
            hubUtilizationPercent,
            deliveryPerformancePercent,
            statusBreakdown = shipments
                .GroupBy(s => s.Status)
                .Select(g => new { status = g.Key, count = g.Count() })
                .OrderByDescending(x => x.count)
                .ToList()
        });
    }
}
