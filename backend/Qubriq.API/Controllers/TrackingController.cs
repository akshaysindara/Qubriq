using System.Data;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Qubriq.API.Data;
using Qubriq.API.Models;

namespace Qubriq.API.Controllers;

[ApiController]
[Authorize(Roles = "Admin,OperationsDispatcher")]
[Route("api/tracking")]
public class TrackingController : ControllerBase
{
    private readonly QubriqDbContext _db;

    public TrackingController(QubriqDbContext db)
    {
        _db = db;
    }

    private long? GetUserId()
    {
        var value = User.FindFirst("sub")?.Value
            ?? User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
        return long.TryParse(value, out var id) ? id : null;
    }

    // GET: api/tracking/active
    // Loads all dispatched RoutePlans, latest GPS telemetry, onboard bookings, and milestone logs from MySQL.
    [HttpGet("active")]
    public async Task<IActionResult> GetActiveTrips()
    {
        var plans = await _db.RoutePlans
            .AsNoTracking()
            .Include(rp => rp.ShipmentAssignment)
                .ThenInclude(a => a.Shipment)
            .Include(rp => rp.ShipmentAssignment)
                .ThenInclude(a => a.Vehicle)
            .Include(rp => rp.ShipmentAssignment)
                .ThenInclude(a => a.Driver)
            .Include(rp => rp.Legs.OrderBy(l => l.Sequence))
            .OrderByDescending(rp => rp.ApprovedAtUtc)
            .ToListAsync();

        var planIds = plans.Select(p => p.Id).ToList();
        var assignmentIds = plans.Select(p => p.ShipmentAssignmentId).ToList();

        var consolidations = await _db.ShipmentConsolidations
            .AsNoTracking()
            .Include(c => c.ConsolidatedShipment)
            .Where(c => assignmentIds.Contains(c.PrimaryShipmentAssignmentId))
            .ToListAsync();

        var latestTelemetries = await _db.VehicleTelemetryLogs
            .AsNoTracking()
            .Where(t => planIds.Contains(t.RoutePlanId))
            .GroupBy(t => t.RoutePlanId)
            .Select(g => g.OrderByDescending(t => t.RecordedAtUtc).First())
            .ToListAsync();

        var allShipmentIds = plans.Select(p => p.ShipmentAssignment.ShipmentId)
            .Concat(consolidations.Select(c => c.ConsolidatedShipmentId))
            .Distinct()
            .ToList();

        var events = await _db.ShipmentTrackingEvents
            .AsNoTracking()
            .Where(e => allShipmentIds.Contains(e.ShipmentId))
            .OrderByDescending(e => e.EventTimestampUtc)
            .Take(100)
            .ToListAsync();

        var response = plans.Select(p =>
        {
            var a = p.ShipmentAssignment;
            var telemetry = latestTelemetries.FirstOrDefault(t => t.RoutePlanId == p.Id);
            var childBookings = consolidations
                .Where(c => c.PrimaryShipmentAssignmentId == a.Id)
                .Select(c => c.ConsolidatedShipment)
                .ToList();

            var onboardShipments = new List<Shipment> { a.Shipment };
            onboardShipments.AddRange(childBookings);

            var tripShipmentIds = onboardShipments.Select(s => s.Id).ToHashSet();
            var tripEvents = events
                .Where(e => tripShipmentIds.Contains(e.ShipmentId))
                .Take(25)
                .Select(e => new
                {
                    e.Id,
                    type = e.Status,
                    hub = e.Location ?? "Corridor",
                    message = e.Description ?? e.Status,
                    timestampUtc = e.EventTimestampUtc
                });

            return new
            {
                id = p.Id,
                routeId = p.RouteCode,
                assignmentId = a.Id,
                assignmentKey = $"{a.ShipmentId}:{a.VehicleId}",
                registrationNumber = a.Vehicle.RegistrationNumber,
                driverName = a.Driver.FullName,
                trackingNumber = a.Shipment.TrackingNumber,
                corridorType = p.CorridorType,
                totalDistanceKm = p.TotalDistanceKm,
                legs = p.Legs.Select(l => new
                {
                    l.Id,
                    l.Sequence,
                    l.FromHub,
                    l.ToHub,
                    l.DistanceKm,
                    l.DurationMinutes,
                    l.LegStatus,
                    l.ActualArrivalUtc
                }),
                telemetry = new
                {
                    latitude = telemetry?.Latitude ?? 19.0760m,
                    longitude = telemetry?.Longitude ?? 72.8777m,
                    speedKmh = telemetry?.SpeedKmh ?? 0m,
                    currentLegSequence = telemetry?.CurrentLegSequence ?? 1,
                    legProgressPercent = telemetry?.LegProgressPercent ?? 0,
                    delayMinutes = telemetry?.DelayMinutes ?? 0,
                    corridorStatus = p.Status == "Completed"
                        ? "Completed"
                        : (telemetry?.CorridorStatus ?? "On Schedule")
                },
                bookings = onboardShipments.Select(s => new
                {
                    shipmentId = s.Id,
                    bookingId = s.TrackingNumber,
                    destination = s.Destination,
                    weightKg = s.TotalWeightKg ?? 0m,
                    status = s.Status
                }),
                events = tripEvents
            };
        });

        return Ok(response);
    }

    // POST: api/tracking/{routeCode}/step
    // Advances telemetry along the active leg; upon reaching a hub, completes the leg and marks matching hub consignments Delivered.
    [HttpPost("{routeCode}/step")]
    public async Task<IActionResult> AdvanceTelemetryStep(
        string routeCode,
        [FromBody] TelemetryStepRequest request)
    {
        await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead);

        var plan = await _db.RoutePlans
            .Include(rp => rp.ShipmentAssignment)
                .ThenInclude(a => a.Shipment)
            .Include(rp => rp.ShipmentAssignment)
                .ThenInclude(a => a.Vehicle)
            .Include(rp => rp.Legs.OrderBy(l => l.Sequence))
            .FirstOrDefaultAsync(rp => rp.RouteCode == routeCode);

        if (plan == null) return NotFound(new { message = "Route plan not found." });
        if (plan.Status == "Completed")
            return Ok(new { message = "Trip is already completed." });

        var orderedLegs = plan.Legs.OrderBy(l => l.Sequence).ToList();
        var activeLeg = orderedLegs.FirstOrDefault(l => l.LegStatus != "Completed") ?? orderedLegs.Last();

        var lastPing = await _db.VehicleTelemetryLogs
            .Where(t => t.RoutePlanId == plan.Id)
            .OrderByDescending(t => t.RecordedAtUtc)
            .FirstOrDefaultAsync();

        var nextProgress = (lastPing?.CurrentLegSequence == activeLeg.Sequence
            ? lastPing.LegProgressPercent
            : 0) + 35;

        var childShipments = await _db.ShipmentConsolidations
            .Include(c => c.ConsolidatedShipment)
            .Where(c => c.PrimaryShipmentAssignmentId == plan.ShipmentAssignmentId)
            .Select(c => c.ConsolidatedShipment)
            .ToListAsync();

        var allShipments = new List<Shipment> { plan.ShipmentAssignment.Shipment };
        allShipments.AddRange(childShipments);

        var currentSeq = activeLeg.Sequence;
        var speed = request.SpeedKmh > 0 ? request.SpeedKmh : 58m;
        var corridorStatus = (lastPing?.DelayMinutes ?? 0) > 0 ? "Delayed" : "On Schedule";

        if (nextProgress >= 100)
        {
            activeLeg.LegStatus = "Completed";
            activeLeg.ActualArrivalUtc = DateTime.UtcNow;

            _db.ShipmentTrackingEvents.Add(new ShipmentTrackingEvent
            {
                ShipmentId = plan.ShipmentAssignment.ShipmentId,
                Status = "ArrivedAtHub",
                Location = activeLeg.ToHub,
                Description = $"Arrived at {activeLeg.ToHub} Hub (Leg #{activeLeg.Sequence} completed).",
                Source = "Telemetry",
                RecordedByUserId = GetUserId(),
                EventTimestampUtc = DateTime.UtcNow
            });

            // Deliver any onboard shipments destined for this hub
            foreach (var ship in allShipments.Where(s =>
                s.Status != "Delivered" &&
                s.Destination.Trim().Equals(activeLeg.ToHub.Trim(), StringComparison.OrdinalIgnoreCase)))
            {
                ship.Status = "Delivered";
                _db.ShipmentTrackingEvents.Add(new ShipmentTrackingEvent
                {
                    ShipmentId = ship.Id,
                    Status = "Delivered",
                    Location = activeLeg.ToHub,
                    Description = $"Consignment {ship.TrackingNumber} unloaded and delivered at {activeLeg.ToHub}.",
                    Source = "Telemetry",
                    RecordedByUserId = GetUserId(),
                    EventTimestampUtc = DateTime.UtcNow
                });
            }

            var nextLeg = orderedLegs.FirstOrDefault(l => l.Sequence > activeLeg.Sequence);
            if (nextLeg != null)
            {
                nextLeg.LegStatus = "Active";
                currentSeq = nextLeg.Sequence;
                nextProgress = 10;
            }
            else
            {
                // Final destination reached: complete route and release vehicle/assignment
                nextProgress = 100;
                speed = 0m;
                corridorStatus = "Completed";
                plan.Status = "Completed";
                plan.ShipmentAssignment.Status = "Completed";
                plan.ShipmentAssignment.ReleasedAtUtc = DateTime.UtcNow;
                plan.ShipmentAssignment.Vehicle.Status = "Available";

                foreach (var remaining in allShipments.Where(s => s.Status != "Delivered"))
                {
                    remaining.Status = "Delivered";
                }

                _db.ShipmentTrackingEvents.Add(new ShipmentTrackingEvent
                {
                    ShipmentId = plan.ShipmentAssignment.ShipmentId,
                    Status = "Delivered",
                    Location = activeLeg.ToHub,
                    Description = $"Trip {plan.RouteCode} completed at {activeLeg.ToHub}. Vehicle {plan.ShipmentAssignment.Vehicle.RegistrationNumber} is now Available.",
                    Source = "Telemetry",
                    RecordedByUserId = GetUserId(),
                    EventTimestampUtc = DateTime.UtcNow
                });
            }
        }
        else
        {
            _db.ShipmentTrackingEvents.Add(new ShipmentTrackingEvent
            {
                ShipmentId = plan.ShipmentAssignment.ShipmentId,
                Status = "InTransit",
                Location = $"{activeLeg.FromHub} → {activeLeg.ToHub}",
                Latitude = request.Latitude,
                Longitude = request.Longitude,
                Description = $"GPS ping: {nextProgress}% along {activeLeg.FromHub} → {activeLeg.ToHub} at {speed} km/h.",
                Source = "Telemetry",
                RecordedByUserId = GetUserId(),
                EventTimestampUtc = DateTime.UtcNow
            });
        }

        _db.VehicleTelemetryLogs.Add(new VehicleTelemetryLog
        {
            RoutePlanId = plan.Id,
            VehicleId = plan.ShipmentAssignment.VehicleId,
            Latitude = request.Latitude,
            Longitude = request.Longitude,
            SpeedKmh = speed,
            CurrentLegSequence = currentSeq,
            LegProgressPercent = nextProgress,
            DelayMinutes = lastPing?.DelayMinutes ?? 0,
            CorridorStatus = corridorStatus,
            RecordedAtUtc = DateTime.UtcNow
        });

        await _db.SaveChangesAsync();
        await tx.CommitAsync();

        return Ok(new { routeCode = plan.RouteCode, status = plan.Status, currentLegSequence = currentSeq, legProgressPercent = nextProgress });
    }

    // POST: api/tracking/{routeCode}/delay
    [HttpPost("{routeCode}/delay")]
    public async Task<IActionResult> LogDelay(string routeCode, [FromBody] DelayReportRequest request)
    {
        var plan = await _db.RoutePlans
            .Include(rp => rp.ShipmentAssignment)
            .Include(rp => rp.Legs.OrderBy(l => l.Sequence))
            .FirstOrDefaultAsync(rp => rp.RouteCode == routeCode);

        if (plan == null) return NotFound();

        var lastPing = await _db.VehicleTelemetryLogs
            .Where(t => t.RoutePlanId == plan.Id)
            .OrderByDescending(t => t.RecordedAtUtc)
            .FirstOrDefaultAsync();

        var addedMinutes = request.DelayMinutes > 0 ? request.DelayMinutes : 45;
        var activeLeg = plan.Legs.FirstOrDefault(l => l.LegStatus != "Completed") ?? plan.Legs.Last();

        _db.VehicleTelemetryLogs.Add(new VehicleTelemetryLog
        {
            RoutePlanId = plan.Id,
            VehicleId = plan.ShipmentAssignment.VehicleId,
            Latitude = lastPing?.Latitude ?? 19.0760m,
            Longitude = lastPing?.Longitude ?? 72.8777m,
            SpeedKmh = 24m,
            CurrentLegSequence = activeLeg.Sequence,
            LegProgressPercent = lastPing?.LegProgressPercent ?? 15,
            DelayMinutes = (lastPing?.DelayMinutes ?? 0) + addedMinutes,
            CorridorStatus = "Delayed",
            RecordedAtUtc = DateTime.UtcNow
        });

        _db.ShipmentTrackingEvents.Add(new ShipmentTrackingEvent
        {
            ShipmentId = plan.ShipmentAssignment.ShipmentId,
            Status = "Delayed",
            Location = $"{activeLeg.FromHub} → {activeLeg.ToHub}",
            Description = $"Corridor congestion delay (+{addedMinutes} mins variance) logged.",
            Source = "Telemetry",
            RecordedByUserId = GetUserId(),
            EventTimestampUtc = DateTime.UtcNow
        });

        await _db.SaveChangesAsync();
        return Ok(new { routeCode, delayMinutes = (lastPing?.DelayMinutes ?? 0) + addedMinutes });
    }
}

public sealed class TelemetryStepRequest
{
    public decimal Latitude { get; set; }
    public decimal Longitude { get; set; }
    public decimal SpeedKmh { get; set; } = 58m;
}

public sealed class DelayReportRequest
{
    public int DelayMinutes { get; set; } = 45;
}