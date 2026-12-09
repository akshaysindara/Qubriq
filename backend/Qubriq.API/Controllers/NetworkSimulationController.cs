using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Qubriq.API.Data;
using Qubriq.API.Models;
using Qubriq.API.Services.Sms;

namespace Qubriq.API.Controllers;

[ApiController]
[Authorize(Roles = "Admin,OperationsDispatcher")]
[Route("api/network")]
public class NetworkSimulationController : ControllerBase
{
    private static readonly string[] ValidHubStatuses =
    [
        "Operational",
        "Delayed",
        "Overloaded",
        "Non-operational"
    ];

    private readonly QubriqDbContext _db;
    private readonly SmsOutboxDispatcher _smsOutbox;

    public NetworkSimulationController(
        QubriqDbContext db,
        SmsOutboxDispatcher smsOutbox)
    {
        _db = db;
        _smsOutbox = smsOutbox;
    }

    public sealed class SimulateHubFailureRequest
    {
        public long HubId { get; set; }
        public int DurationHours { get; set; } = 6;
        public string? Reason { get; set; }
        public bool IsSimulation { get; set; } = true;
        public bool TriggerNotifications { get; set; } = false;
    }

    public sealed class UpdateHubStatusRequest
    {
        public string Status { get; set; } = "Operational";
    }

    [HttpGet("hubs")]
    public async Task<IActionResult> GetHubNetwork(CancellationToken ct)
    {
        await EnsureDefaultHubsSeededAsync(ct);

        var hubs = await _db.LogisticsHubs.AsNoTracking().OrderBy(h => h.Name).ToListAsync(ct);
        var connections = await _db.HubConnections
            .AsNoTracking()
            .Include(c => c.FromHub)
            .Include(c => c.ToHub)
            .ToListAsync(ct);

        var activeShipments = await _db.Shipments
            .AsNoTracking()
            .Where(s => s.Status != "Delivered" && s.Status != "Completed" && s.Status != "Cancelled")
            .Select(s => new { s.Id, s.Origin, s.Destination, s.Status })
            .ToListAsync(ct);

        var hubDtos = hubs.Select(h =>
        {
            var outgoing = activeShipments.Count(s => s.Origin.Contains(h.City, StringComparison.OrdinalIgnoreCase));
            var incoming = activeShipments.Count(s => s.Destination.Contains(h.City, StringComparison.OrdinalIgnoreCase));
            var load = Math.Max(h.CurrentLoadUnits, outgoing + incoming);
            var utilizationPct = h.CapacityUnits > 0
                ? Math.Min(100, Math.Round((decimal)load / h.CapacityUnits * 100m, 1))
                : 0m;

            return new
            {
                h.Id,
                h.Code,
                h.Name,
                h.City,
                h.Region,
                h.Latitude,
                h.Longitude,
                h.CapacityUnits,
                currentLoadUnits = load,
                utilizationPercent = utilizationPct,
                h.Status,
                incomingShipments = incoming,
                outgoingShipments = outgoing
            };
        });

        var connectionDtos = connections.Select(c => new
        {
            c.Id,
            c.EdgeCode,
            fromHubId = c.FromHubId,
            fromCity = c.FromHub.City,
            toHubId = c.ToHubId,
            toCity = c.ToHub.City,
            c.Highway,
            c.DistanceKm,
            c.TransitHours
        });

        return Ok(new { hubs = hubDtos, connections = connectionDtos });
    }

    [HttpPost("hubs/{id:long}/status")]
    public async Task<IActionResult> UpdateHubStatus(
        long id,
        [FromBody] UpdateHubStatusRequest request,
        CancellationToken ct)
    {
        if (!ValidHubStatuses.Contains(request.Status))
            return BadRequest(new { message = "Status must be Operational, Delayed, Overloaded, or Non-operational." });

        var hub = await _db.LogisticsHubs.FirstOrDefaultAsync(h => h.Id == id, ct);
        if (hub == null) return NotFound(new { message = "Hub not found." });

        hub.Status = request.Status;
        hub.UpdatedAtUtc = DateTime.UtcNow;
        await _db.SaveChangesAsync(ct);

        return Ok(new { hub.Id, hub.Name, hub.City, hub.Status, hub.UpdatedAtUtc });
    }

    [HttpPost("simulate-failure")]
    public async Task<IActionResult> SimulateFailure(
        [FromBody] SimulateHubFailureRequest request,
        CancellationToken ct)
    {
        await EnsureDefaultHubsSeededAsync(ct);

        var hub = await _db.LogisticsHubs.AsNoTracking().FirstOrDefaultAsync(h => h.Id == request.HubId, ct);
        if (hub == null) return NotFound(new { message = "Selected hub was not found." });

        var durationHours = Math.Clamp(request.DurationHours, 1, 168);
        var reason = string.IsNullOrWhiteSpace(request.Reason)
            ? $"{hub.Name} temporary disruption ({durationHours}h)"
            : request.Reason.Trim();

        var allHubs = await _db.LogisticsHubs.AsNoTracking().ToListAsync(ct);
        var connections = await _db.HubConnections.AsNoTracking()
            .Include(c => c.FromHub)
            .Include(c => c.ToHub)
            .ToListAsync(ct);

        var alternativeHubs = allHubs
            .Where(h => h.Id != hub.Id && h.Status == "Operational")
            .OrderBy(h => h.CurrentLoadUnits)
            .Take(3)
            .Select(h => new { h.Id, h.Code, h.Name, h.City, h.Status })
            .ToList();

        var activeShipments = await _db.Shipments
            .AsNoTracking()
            .Include(s => s.Customer)
            .Where(s => s.Status != "Delivered" && s.Status != "Completed" && s.Status != "Cancelled")
            .ToListAsync(ct);

        var routeLegs = await _db.RouteLegs
            .AsNoTracking()
            .Include(l => l.RoutePlan)
                .ThenInclude(rp => rp.ShipmentAssignment)
            .Where(l => l.FromHub.Contains(hub.City) || l.ToHub.Contains(hub.City))
            .ToListAsync(ct);

        var legAffectedShipmentIds = routeLegs
            .Select(l => l.RoutePlan.ShipmentAssignment.ShipmentId)
            .ToHashSet();

        var affected = activeShipments
            .Where(s =>
                s.Origin.Contains(hub.City, StringComparison.OrdinalIgnoreCase) ||
                s.Destination.Contains(hub.City, StringComparison.OrdinalIgnoreCase) ||
                legAffectedShipmentIds.Contains(s.Id))
            .ToList();

        var bypassHubCity = alternativeHubs.FirstOrDefault()?.City ?? "Alternate Regional Hub";
        var extraTransitHours = durationHours + 3;
        var disruptionKey = $"{hub.Code}-{DateTime.UtcNow:yyyyMMdd}-{(request.IsSimulation ? "SIM" : "LIVE")}";

        var impactedRows = new List<object>();
        var notificationsQueued = 0;
        var duplicatesSkipped = 0;

        foreach (var s in affected)
        {
            var originalEta = s.ExpectedDeliveryUtc ?? s.CreatedAtUtc.AddDays(2);
            var revisedEta = originalEta.AddHours(extraTransitHours);
            var originalRoute = $"{s.Origin} -> {hub.City} -> {s.Destination}";
            var alternativeRoute = s.Origin.Equals(hub.City, StringComparison.OrdinalIgnoreCase)
                ? $"{bypassHubCity} (Staging) -> {s.Destination}"
                : s.Destination.Equals(hub.City, StringComparison.OrdinalIgnoreCase)
                    ? $"{s.Origin} -> {bypassHubCity} (Bypass) -> {s.Destination}"
                    : $"{s.Origin} -> {bypassHubCity} (Bypass) -> {s.Destination}";

            impactedRows.Add(new
            {
                shipmentId = s.Id,
                trackingNumber = s.TrackingNumber,
                customerName = s.Customer?.CompanyName ?? "Unknown",
                origin = s.Origin,
                destination = s.Destination,
                originalRoute,
                alternativeRoute,
                originalEtaUtc = originalEta,
                revisedEtaUtc = revisedEta,
                additionalTransitHours = extraTransitHours
            });

            if (request.TriggerNotifications)
            {
                var alreadyNotified = await _db.DisruptionNotificationLogs
                    .AnyAsync(n => n.ShipmentId == s.Id && n.HubId == hub.Id && n.DisruptionKey == disruptionKey, ct);

                if (alreadyNotified)
                {
                    duplicatesSkipped++;
                    continue;
                }

                var recipient = await _db.ShipmentRecipients
                    .AsNoTracking()
                    .FirstOrDefaultAsync(r => r.ShipmentId == s.Id && r.RecipientPhone != null, ct);

                if (recipient?.RecipientPhone != null)
                {
                    var prefix = request.IsSimulation ? "[SIMULATION TEST] " : "";
                    var msg = $"{prefix}Qubriq Delay Notice: Shipment {s.TrackingNumber} delayed by ~{extraTransitHours}h due to {reason}. Revised ETA: {revisedEta:yyyy-MM-dd HH:mm} UTC.";

                    _db.SmsOutboxMessages.Add(new SmsOutboxMessage
                    {
                        RecipientPhone = recipient.RecipientPhone,
                        MessageBody = msg,
                        Purpose = "DelayNotification",
                        RelatedEntityType = "Shipment",
                        RelatedEntityId = s.Id.ToString(),
                        Status = "Pending",
                        IsSimulated = request.IsSimulation,
                        CreatedAtUtc = DateTime.UtcNow
                    });

                    _db.DisruptionNotificationLogs.Add(new DisruptionNotificationLog
                    {
                        ShipmentId = s.Id,
                        HubId = hub.Id,
                        DisruptionKey = disruptionKey,
                        IsSimulated = request.IsSimulation,
                        SentAtUtc = DateTime.UtcNow
                    });

                    notificationsQueued++;
                }
            }
        }

        if (notificationsQueued > 0)
        {
            await _db.SaveChangesAsync(ct);
            await _smsOutbox.DispatchPendingAsync(ct);
        }

        var affectedCustomers = affected.Select(s => s.CustomerId).Distinct().Count();

        return Ok(new
        {
            isSimulation = request.IsSimulation,
            disruptionKey,
            hub = new { hub.Id, hub.Code, hub.Name, hub.City, hub.Status },
            durationHours,
            additionalTransitHours = extraTransitHours,
            affectedShipmentsCount = affected.Count,
            affectedCustomersCount = affectedCustomers,
            alternativeHubs,
            impactedShipments = impactedRows,
            notificationsQueued,
            duplicatesSkipped
        });
    }

    private async Task EnsureDefaultHubsSeededAsync(CancellationToken ct)
    {
        if (await _db.LogisticsHubs.AnyAsync(ct)) return;

        var hubs = new List<LogisticsHub>
        {
            new() { Code = "MUM", Name = "Mumbai Gateway Hub", City = "Mumbai", Region = "West Gateway", Latitude = 19.0760m, Longitude = 72.8777m, CapacityUnits = 150, CurrentLoadUnits = 68, Status = "Operational" },
            new() { Code = "PUN", Name = "Pune Transit Hub", City = "Pune", Region = "West Transit", Latitude = 18.5204m, Longitude = 73.8567m, CapacityUnits = 100, CurrentLoadUnits = 42, Status = "Operational" },
            new() { Code = "HYD", Name = "Hyderabad Deccan Hub", City = "Hyderabad", Region = "Central Deccan", Latitude = 17.3850m, Longitude = 78.4867m, CapacityUnits = 120, CurrentLoadUnits = 55, Status = "Operational" },
            new() { Code = "BLR", Name = "Bengaluru Tech Hub", City = "Bengaluru", Region = "South Tech Hub", Latitude = 12.9716m, Longitude = 77.5946m, CapacityUnits = 140, CurrentLoadUnits = 92, Status = "Operational" },
            new() { Code = "CHE", Name = "Chennai Port Hub", City = "Chennai", Region = "East Port Hub", Latitude = 13.0827m, Longitude = 80.2707m, CapacityUnits = 130, CurrentLoadUnits = 74, Status = "Operational" },
            new() { Code = "CBE", Name = "Coimbatore Hub", City = "Coimbatore", Region = "West TN Hub", Latitude = 11.0168m, Longitude = 76.9558m, CapacityUnits = 80, CurrentLoadUnits = 31, Status = "Operational" },
            new() { Code = "TRY", Name = "Trichy Central Hub", City = "Trichy", Region = "Central TN Hub", Latitude = 10.7905m, Longitude = 78.7047m, CapacityUnits = 75, CurrentLoadUnits = 24, Status = "Operational" },
            new() { Code = "MDU", Name = "Madurai Terminal", City = "Madurai", Region = "South Terminal", Latitude = 9.9252m, Longitude = 78.1198m, CapacityUnits = 70, CurrentLoadUnits = 28, Status = "Operational" }
        };

        _db.LogisticsHubs.AddRange(hubs);
        await _db.SaveChangesAsync(ct);

        var byCode = hubs.ToDictionary(h => h.Code, h => h.Id);
        _db.HubConnections.AddRange(
            new HubConnection { EdgeCode = "E-MUM-PUN", FromHubId = byCode["MUM"], ToHubId = byCode["PUN"], Highway = "NH-48", DistanceKm = 150, TransitHours = 3.5m },
            new HubConnection { EdgeCode = "E-PUN-HYD", FromHubId = byCode["PUN"], ToHubId = byCode["HYD"], Highway = "NH-65", DistanceKm = 560, TransitHours = 10.0m },
            new HubConnection { EdgeCode = "E-PUN-BLR", FromHubId = byCode["PUN"], ToHubId = byCode["BLR"], Highway = "NH-48", DistanceKm = 840, TransitHours = 14.0m },
            new HubConnection { EdgeCode = "E-HYD-BLR", FromHubId = byCode["HYD"], ToHubId = byCode["BLR"], Highway = "NH-44", DistanceKm = 570, TransitHours = 9.5m },
            new HubConnection { EdgeCode = "E-HYD-CHE", FromHubId = byCode["HYD"], ToHubId = byCode["CHE"], Highway = "NH-16", DistanceKm = 630, TransitHours = 11.0m },
            new HubConnection { EdgeCode = "E-BLR-CHE", FromHubId = byCode["BLR"], ToHubId = byCode["CHE"], Highway = "NH-48", DistanceKm = 345, TransitHours = 6.5m },
            new HubConnection { EdgeCode = "E-BLR-CBE", FromHubId = byCode["BLR"], ToHubId = byCode["CBE"], Highway = "NH-44", DistanceKm = 365, TransitHours = 7.0m },
            new HubConnection { EdgeCode = "E-BLR-MDU", FromHubId = byCode["BLR"], ToHubId = byCode["MDU"], Highway = "NH-44", DistanceKm = 435, TransitHours = 8.0m },
            new HubConnection { EdgeCode = "E-CHE-TRY", FromHubId = byCode["CHE"], ToHubId = byCode["TRY"], Highway = "NH-38", DistanceKm = 330, TransitHours = 6.0m },
            new HubConnection { EdgeCode = "E-TRY-MDU", FromHubId = byCode["TRY"], ToHubId = byCode["MDU"], Highway = "NH-38", DistanceKm = 135, TransitHours = 2.5m },
            new HubConnection { EdgeCode = "E-CBE-MDU", FromHubId = byCode["CBE"], ToHubId = byCode["MDU"], Highway = "NH-83", DistanceKm = 210, TransitHours = 4.5m }
        );
        await _db.SaveChangesAsync(ct);
    }
}
