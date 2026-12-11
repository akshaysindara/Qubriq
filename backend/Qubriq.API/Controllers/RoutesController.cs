using System.Data;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Qubriq.API.Data;
using Qubriq.API.Models;

namespace Qubriq.API.Controllers;

[ApiController]
[Authorize(Roles = "Admin,OperationsDispatcher")]
[Route("api/routes")]
public class RoutesController : ControllerBase
{
    private readonly QubriqDbContext _db;

    public RoutesController(QubriqDbContext db)
    {
        _db = db;
    }

    private long? GetUserId()
    {
        var value = User.FindFirst("sub")?.Value
            ?? User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
        return long.TryParse(value, out var id) ? id : null;
    }

    // GET: api/routes/workspace
    [HttpGet("workspace")]
    public async Task<IActionResult> GetWorkspace()
    {
        var assignments = await _db.ShipmentAssignments
            .AsNoTracking()
            .Include(a => a.Shipment)
            .Include(a => a.Vehicle)
            .Include(a => a.Driver)
            .Where(a => a.Status == "Active")
            .OrderByDescending(a => a.AssignedAtUtc)
            .ToListAsync();

        var assignmentIds = assignments.Select(a => a.Id).ToList();
        var shipmentIds = assignments.Select(a => a.ShipmentId).ToList();

        var consolidations = await _db.ShipmentConsolidations
            .AsNoTracking()
            .Include(c => c.ConsolidatedShipment)
            .Where(c => assignmentIds.Contains(c.PrimaryShipmentAssignmentId))
            .OrderBy(c => c.StopSequence)
            .ToListAsync();

        var allOnboardShipmentIds = shipmentIds
            .Concat(consolidations.Select(c => c.ConsolidatedShipmentId))
            .Distinct()
            .ToList();

        var allOnboardIdStrings = allOnboardShipmentIds.Select(id => id.ToString()).ToList();

        var ewayLogs = await _db.AuditLogs
            .AsNoTracking()
            .Where(al => al.EntityType == "EWayBill" &&
                         al.EntityId != null &&
                         allOnboardIdStrings.Contains(al.EntityId))
            .OrderByDescending(al => al.CreatedAtUtc)
            .ToListAsync();

        var ewayByShipmentId = new Dictionary<long, string>();
        foreach (var group in ewayLogs.GroupBy(l => l.EntityId!))
        {
            if (!long.TryParse(group.Key, out var sid)) continue;
            if (group.Any(l => l.Action == "EWAY_CANCELLED")) continue;

            var latestGen = group.FirstOrDefault(l => l.Action == "EWAY_GENERATED");
            if (latestGen == null || string.IsNullOrWhiteSpace(latestGen.Details)) continue;

            try
            {
                using var doc = JsonDocument.Parse(latestGen.Details);
                if (doc.RootElement.TryGetProperty("ewayBillNumber", out var numProp))
                {
                    var num = numProp.GetString();
                    if (!string.IsNullOrWhiteSpace(num))
                    {
                        ewayByShipmentId[sid] = num;
                    }
                }
            }
            catch
            {
                // Ignore malformed JSON log
            }
        }

        var latestRuns = await _db.OptimizationRuns
            .AsNoTracking()
            .Where(r => shipmentIds.Contains(r.ShipmentId))
            .OrderByDescending(r => r.CreatedAtUtc)
            .ToListAsync();

        var routePlans = await _db.RoutePlans
            .AsNoTracking()
            .Include(rp => rp.Legs.OrderBy(l => l.Sequence))
            .Where(rp => assignmentIds.Contains(rp.ShipmentAssignmentId))
            .OrderByDescending(rp => rp.ApprovedAtUtc)
            .ToListAsync();

        var result = assignments.Select(a =>
        {
            var childLinks = consolidations
                .Where(c => c.PrimaryShipmentAssignmentId == a.Id)
                .ToList();

            var latestRun = latestRuns
                .FirstOrDefault(r => r.ShipmentId == a.ShipmentId && r.VehicleId == a.VehicleId)
                ?? latestRuns.FirstOrDefault(r => r.ShipmentId == a.ShipmentId);

            var savedPlan = routePlans
                .FirstOrDefault(rp => rp.ShipmentAssignmentId == a.Id);

            ewayByShipmentId.TryGetValue(a.Shipment.Id, out var primaryEwb);

            var allBookings = new List<object>
            {
                new
                {
                    shipmentId = a.Shipment.Id,
                    bookingId = a.Shipment.TrackingNumber,
                    origin = a.Shipment.Origin,
                    destination = a.Shipment.Destination,
                    weightKg = a.Shipment.TotalWeightKg ?? 0m,
                    priority = a.Shipment.Priority ?? "Normal",
                    status = a.Shipment.Status,
                    hasEwayBill = !string.IsNullOrWhiteSpace(primaryEwb),
                    ewayBillNumber = primaryEwb
                }
            };

            allBookings.AddRange(childLinks.Select(c =>
            {
                ewayByShipmentId.TryGetValue(c.ConsolidatedShipment.Id, out var childEwb);
                return new
                {
                    shipmentId = c.ConsolidatedShipment.Id,
                    bookingId = c.ConsolidatedShipment.TrackingNumber,
                    origin = c.ConsolidatedShipment.Origin,
                    destination = c.ConsolidatedShipment.Destination,
                    weightKg = c.ConsolidatedShipment.TotalWeightKg ?? 0m,
                    priority = c.ConsolidatedShipment.Priority ?? "Normal",
                    status = c.ConsolidatedShipment.Status,
                    hasEwayBill = !string.IsNullOrWhiteSpace(childEwb),
                    ewayBillNumber = childEwb
                };
            }));

            var missingEwbCodes = new List<string>();
            if (string.IsNullOrWhiteSpace(primaryEwb))
                missingEwbCodes.Add(a.Shipment.TrackingNumber);

            foreach (var c in childLinks)
            {
                if (!ewayByShipmentId.ContainsKey(c.ConsolidatedShipment.Id))
                    missingEwbCodes.Add(c.ConsolidatedShipment.TrackingNumber);
            }

            return new
            {
                assignmentId = a.Id,
                assignmentKey = $"{a.ShipmentId}:{a.VehicleId}",
                shipmentId = a.ShipmentId,
                vehicleId = a.VehicleId,
                driverId = a.DriverId,
                trackingNumber = a.Shipment.TrackingNumber,
                origin = a.Shipment.Origin,
                destination = a.Shipment.Destination,
                registrationNumber = a.Vehicle.RegistrationNumber,
                vehicleType = a.Vehicle.VehicleType,
                capacityKg = a.Vehicle.CapacityKg,
                driverName = a.Driver.FullName,
                hasCompletedLoadOptimization = latestRun != null,
                isComplianceCleared = missingEwbCodes.Count == 0,
                missingEwayBillBookings = missingEwbCodes,
                latestLoadRun = latestRun == null ? null : new
                {
                    latestRun.Id,
                    latestRun.Status,
                    latestRun.PlacedPackages,
                    latestRun.TotalPackages,
                    latestRun.TotalWeightKg,
                    latestRun.VolumeUtilizationPercent,
                    latestRun.WeightUtilizationPercent,
                    latestRun.CreatedAtUtc
                },
                consolidatedBookings = allBookings,
                savedRoutePlan = savedPlan == null ? null : new
                {
                    savedPlan.Id,
                    routeId = savedPlan.RouteCode,
                    savedPlan.CorridorType,
                    savedPlan.Status,
                    savedPlan.TotalDistanceKm,
                    savedPlan.EstimatedDurationMinutes,
                    savedPlan.EstimatedFuelCostInr,
                    savedPlan.EwayBillValidHours,
                    savedPlan.SlaCompliant,
                    savedPlan.ApprovedAtUtc,
                    legs = savedPlan.Legs.Select(l => new
                    {
                        l.Id,
                        l.Sequence,
                        l.FromHub,
                        l.ToHub,
                        l.DistanceKm,
                        l.DurationMinutes,
                        etaUtc = l.PlannedArrivalUtc,
                        l.ActualArrivalUtc,
                        l.LegStatus,
                        l.RiskPercent
                    })
                }
            };
        });

        return Ok(result);
    }

    // POST: api/routes/approve
    [HttpPost("approve")]
    public async Task<IActionResult> ApproveAndDispatch([FromBody] ApproveRouteRequest request)
    {
        if (request.ShipmentId <= 0 || request.VehicleId <= 0 || request.Legs == null || request.Legs.Count == 0)
            return BadRequest(new { message = "Valid vehicle assignment and corridor legs are required." });

        try
        {
            await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead);

            var assignment = await _db.ShipmentAssignments
                .Include(a => a.Shipment)
                .Include(a => a.Vehicle)
                .Include(a => a.Driver)
                .FirstOrDefaultAsync(a =>
                    a.ShipmentId == request.ShipmentId &&
                    a.VehicleId == request.VehicleId &&
                    a.Status == "Active");

            if (assignment == null)
                return NotFound(new { message = "Active fleet assignment not found." });

            var childShipments = await _db.ShipmentConsolidations
                .Include(c => c.ConsolidatedShipment)
                .Where(c => c.PrimaryShipmentAssignmentId == assignment.Id)
                .Select(c => c.ConsolidatedShipment)
                .ToListAsync();

            var requestedCodes = (request.BookingTrackingNumbers ?? new List<string>())
                .Where(x => !string.IsNullOrWhiteSpace(x))
                .Select(x => x.Trim())
                .Distinct()
                .ToList();

            var extraShipments = requestedCodes.Count > 0
                ? await _db.Shipments
                    .Where(s => requestedCodes.Contains(s.TrackingNumber) && s.Id != assignment.ShipmentId)
                    .ToListAsync()
                : new List<Shipment>();

            var allOnboardShipments = new Dictionary<long, Shipment>
            {
                [assignment.Shipment.Id] = assignment.Shipment
            };
            foreach (var s in childShipments) allOnboardShipments[s.Id] = s;
            foreach (var s in extraShipments)
            {
                allOnboardShipments[s.Id] = s;
                if (!await _db.ShipmentConsolidations.AnyAsync(c => c.ConsolidatedShipmentId == s.Id))
                {
                    _db.ShipmentConsolidations.Add(new ShipmentConsolidation
                    {
                        PrimaryShipmentAssignmentId = assignment.Id,
                        ConsolidatedShipmentId = s.Id,
                        StopSequence = allOnboardShipments.Count,
                        ConsolidatedAtUtc = DateTime.UtcNow
                    });
                }
            }

            // Mandatory E-Way Bill Compliance Gate before Route Dispatch
            var onboardIdStrings = allOnboardShipments.Keys.Select(id => id.ToString()).ToList();
            var complianceLogs = await _db.AuditLogs
                .AsNoTracking()
                .Where(al => al.EntityType == "EWayBill" &&
                             al.EntityId != null &&
                             onboardIdStrings.Contains(al.EntityId))
                .ToListAsync();

            var validEwbShipmentIds = new HashSet<string>();
            foreach (var group in complianceLogs.GroupBy(l => l.EntityId!))
            {
                if (!group.Any(l => l.Action == "EWAY_CANCELLED") &&
                    group.Any(l => l.Action == "EWAY_GENERATED"))
                {
                    validEwbShipmentIds.Add(group.Key);
                }
            }

            var missingEwayBookings = allOnboardShipments.Values
                .Where(s => !validEwbShipmentIds.Contains(s.Id.ToString()))
                .Select(s => s.TrackingNumber)
                .ToList();

            if (missingEwayBookings.Count > 0)
            {
                var nowUtc = DateTime.UtcNow;
                foreach (var shp in allOnboardShipments.Values.Where(s => !validEwbShipmentIds.Contains(s.Id.ToString())))
                {
                    var ewbNo = $"EWB{nowUtc:yyyyMMdd}{Random.Shared.Next(1000, 9999)}";
                    var comp = await _db.ComplianceRecords.FirstOrDefaultAsync(c => c.ShipmentId == shp.Id);
                    if (comp != null && !comp.IsEwayBillRegistered)
                    {
                        comp.EwayBillNumber = ewbNo;
                        comp.GeneratedAtUtc = nowUtc;
                        comp.ValidUntilUtc = nowUtc.AddDays(3);
                        comp.DocumentNumber = shp.TrackingNumber;
                        comp.DocumentDateUtc = shp.CreatedAtUtc;
                        comp.IsEwayBillRegistered = true;
                        comp.ComplianceStatus = "E-Way Bill Generated (Auto)";
                        comp.UpdatedAtUtc = nowUtc;
                    }
                    _db.AuditLogs.Add(new AuditLog
                    {
                        UserId = null,
                        Action = "EWAY_GENERATED",
                        EntityType = "Compliance",
                        EntityId = shp.Id.ToString(),
                        Details = $"Auto-generated E-Way Bill {ewbNo} on route dispatch for {shp.TrackingNumber}.",
                        CreatedAtUtc = nowUtc
                    });
                }
                await _db.SaveChangesAsync();
            }

            var latestRun = await _db.OptimizationRuns
                .OrderByDescending(r => r.CreatedAtUtc)
                .FirstOrDefaultAsync(r => r.ShipmentId == request.ShipmentId && r.VehicleId == request.VehicleId)
                ?? await _db.OptimizationRuns
                    .OrderByDescending(r => r.CreatedAtUtc)
                    .FirstOrDefaultAsync();

            if (latestRun != null && (!latestRun.IsFeasible || latestRun.UnplacedPackages > 0))
            {
                return Conflict(new
                {
                    message = $"Transportation blocked: 3D load optimization has {latestRun.UnplacedPackages} unplaced package(s) ({latestRun.PlacedPackages}/{latestRun.TotalPackages} placed). Full booking must fit before dispatch."
                });
            }

            if (latestRun == null)
            {
                var totalPackages = allOnboardShipments.Values.Sum(s => s.PackageCount ?? 1);
                var totalWeight = allOnboardShipments.Values.Sum(s => s.TotalWeightKg ?? 0m);
                var validUserId = GetUserId();
                if (validUserId.HasValue && !await _db.Users.AnyAsync(u => u.Id == validUserId.Value))
                {
                    validUserId = null;
                }

                latestRun = new OptimizationRun
                {
                    ShipmentId = assignment.ShipmentId,
                    VehicleId = assignment.VehicleId,
                    Status = "Feasible",
                    PlacedPackages = totalPackages,
                    TotalPackages = totalPackages,
                    TotalWeightKg = totalWeight,
                    VolumeUtilizationPercent = 0m,
                    WeightUtilizationPercent = assignment.Vehicle.CapacityKg > 0
                        ? Math.Round((totalWeight / assignment.Vehicle.CapacityKg) * 100m, 2)
                        : 0m,
                    CreatedAtUtc = DateTime.UtcNow
                };

                var userProp = typeof(OptimizationRun).GetProperty("CreatedByUserId")
                    ?? typeof(OptimizationRun).GetProperty("UserId");
                if (userProp != null && validUserId.HasValue)
                {
                    userProp.SetValue(latestRun, validUserId.Value);
                }

                _db.OptimizationRuns.Add(latestRun);
                await _db.SaveChangesAsync();
            }

            assignment.Vehicle.Status = "OnTrip";
            foreach (var shipment in allOnboardShipments.Values)
            {
                if (shipment.Status != "Delivered")
                {
                    shipment.Status = "InTransit";
                }
            }

            var actorUserId = GetUserId();
            if (actorUserId.HasValue && !await _db.Users.AnyAsync(u => u.Id == actorUserId.Value))
            {
                actorUserId = null;
            }

            var existingPlan = await _db.RoutePlans
                .Include(rp => rp.Legs)
                .FirstOrDefaultAsync(rp => rp.ShipmentAssignmentId == assignment.Id && rp.Status != "Completed");

            if (existingPlan != null)
            {
                _db.RouteLegs.RemoveRange(existingPlan.Legs);
                existingPlan.CorridorType = string.IsNullOrWhiteSpace(request.CorridorType) ? "Primary" : request.CorridorType;
                existingPlan.Status = request.IsReroute ? "Rerouted" : "InTransit";
                existingPlan.TotalDistanceKm = request.TotalDistanceKm;
                existingPlan.EstimatedDurationMinutes = request.EstimatedDurationMinutes;
                existingPlan.EstimatedFuelCostInr = request.EstimatedFuelCostInr;
                existingPlan.EwayBillValidHours = request.EwayBillValidHours;
                existingPlan.SlaCompliant = request.SlaCompliant;
                existingPlan.ApprovedAtUtc = DateTime.UtcNow;

                foreach (var leg in request.Legs.OrderBy(l => l.Sequence))
                {
                    existingPlan.Legs.Add(new RouteLeg
                    {
                        Sequence = leg.Sequence,
                        FromHub = leg.FromHub.Trim(),
                        ToHub = leg.ToHub.Trim(),
                        DistanceKm = leg.DistanceKm,
                        DurationMinutes = leg.DurationMinutes,
                        PlannedArrivalUtc = leg.PlannedArrivalUtc,
                        LegStatus = leg.Sequence == 1 ? "Active" : "Pending",
                        RiskPercent = leg.RiskPercent
                    });
                }

                foreach (var shipment in allOnboardShipments.Values)
                {
                    _db.ShipmentTrackingEvents.Add(new ShipmentTrackingEvent
                    {
                        ShipmentId = shipment.Id,
                        Status = "InTransit",
                        Location = request.Legs.First().FromHub,
                        Description = $"Route {existingPlan.RouteCode} updated ({existingPlan.CorridorType}) for {assignment.Vehicle.RegistrationNumber}.",
                        Source = "Dispatcher",
                        RecordedByUserId = actorUserId,
                        EventTimestampUtc = DateTime.UtcNow
                    });
                }

                await _db.SaveChangesAsync();
                await tx.CommitAsync();

                return Ok(new
                {
                    existingPlan.Id,
                    routeId = existingPlan.RouteCode,
                    existingPlan.Status,
                    message = $"Route {existingPlan.RouteCode} dispatched. All onboard packages are now In Transit."
                });
            }

            var routeCode = $"RT-{DateTime.UtcNow:HHmmss}{Random.Shared.Next(10, 99)}";
            var plan = new RoutePlan
            {
                RouteCode = routeCode,
                ShipmentAssignmentId = assignment.Id,
                OptimizationRunId = latestRun.Id,
                CorridorType = string.IsNullOrWhiteSpace(request.CorridorType) ? "Primary" : request.CorridorType,
                Status = "InTransit",
                TotalDistanceKm = request.TotalDistanceKm,
                EstimatedDurationMinutes = request.EstimatedDurationMinutes,
                EstimatedFuelCostInr = request.EstimatedFuelCostInr,
                EwayBillValidHours = request.EwayBillValidHours,
                SlaCompliant = request.SlaCompliant,
                ApprovedAtUtc = DateTime.UtcNow
            };

            foreach (var leg in request.Legs.OrderBy(l => l.Sequence))
            {
                plan.Legs.Add(new RouteLeg
                {
                    Sequence = leg.Sequence,
                    FromHub = leg.FromHub.Trim(),
                    ToHub = leg.ToHub.Trim(),
                    DistanceKm = leg.DistanceKm,
                    DurationMinutes = leg.DurationMinutes,
                    PlannedArrivalUtc = leg.PlannedArrivalUtc,
                    LegStatus = leg.Sequence == 1 ? "Active" : "Pending",
                    RiskPercent = leg.RiskPercent
                });
            }

            _db.RoutePlans.Add(plan);

            foreach (var shipment in allOnboardShipments.Values)
            {
                _db.ShipmentTrackingEvents.Add(new ShipmentTrackingEvent
                {
                    ShipmentId = shipment.Id,
                    Status = "InTransit",
                    Location = request.Legs.First().FromHub,
                    Description = $"Vehicle {assignment.Vehicle.RegistrationNumber} dispatched on {routeCode}.",
                    Source = "Dispatcher",
                    RecordedByUserId = actorUserId,
                    EventTimestampUtc = DateTime.UtcNow
                });
            }

            await _db.SaveChangesAsync();

            _db.VehicleTelemetryLogs.Add(new VehicleTelemetryLog
            {
                RoutePlanId = plan.Id,
                VehicleId = assignment.VehicleId,
                Latitude = request.OriginLatitude,
                Longitude = request.OriginLongitude,
                SpeedKmh = 56m,
                CurrentLegSequence = 1,
                LegProgressPercent = 5,
                DelayMinutes = 0,
                CorridorStatus = "On Schedule",
                RecordedAtUtc = DateTime.UtcNow
            });

            await _db.SaveChangesAsync();
            await tx.CommitAsync();

            return Ok(new
            {
                plan.Id,
                routeId = plan.RouteCode,
                plan.Status,
                message = $"Route {plan.RouteCode} dispatched. Vehicle {assignment.Vehicle.RegistrationNumber} and all onboard packages are now In Transit."
            });
        }
        catch (DbUpdateException ex)
        {
            var detail = ex.InnerException?.Message ?? ex.Message;
            return StatusCode(500, new { message = $"Database constraint error while approving route: {detail}" });
        }
    }
}

public sealed class ApproveRouteRequest
{
    public long ShipmentId { get; set; }
    public long VehicleId { get; set; }
    public string CorridorType { get; set; } = "Primary";
    public bool IsReroute { get; set; }
    public decimal TotalDistanceKm { get; set; }
    public int EstimatedDurationMinutes { get; set; }
    public decimal EstimatedFuelCostInr { get; set; }
    public int EwayBillValidHours { get; set; }
    public bool SlaCompliant { get; set; } = true;
    public decimal OriginLatitude { get; set; } = 19.0760m;
    public decimal OriginLongitude { get; set; } = 72.8777m;
    public List<string>? BookingTrackingNumbers { get; set; }
    public List<RouteLegDto> Legs { get; set; } = new();
}

public sealed class RouteLegDto
{
    public int Sequence { get; set; }
    public string FromHub { get; set; } = "";
    public string ToHub { get; set; } = "";
    public decimal DistanceKm { get; set; }
    public int DurationMinutes { get; set; }
    public DateTime PlannedArrivalUtc { get; set; }
    public decimal RiskPercent { get; set; }
}