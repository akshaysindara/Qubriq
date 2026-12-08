using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Qubriq.API.Data;
using Qubriq.API.Models;

namespace Qubriq.API.Controllers;

[ApiController]
[Authorize(Roles = "Admin,OperationsDispatcher")]
[Route("api/compliance")]
public sealed class ComplianceController : ControllerBase
{
    private readonly QubriqDbContext _db;

    public ComplianceController(QubriqDbContext db)
    {
        _db = db;
    }

    private long? GetUserId()
    {
        var value = User.FindFirst("sub")?.Value
            ?? User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
        return long.TryParse(value, out var id) ? id : null;
    }

    private static string Generate12DigitEwayBillNumber()
    {
        var yearPrefix = DateTime.UtcNow.ToString("yy");
        var randomTenDigits = RandomNumberGenerator.GetInt32(100000000, 999999999);
        var checkDigit = RandomNumberGenerator.GetInt32(0, 10);
        return $"{yearPrefix}{randomTenDigits}{checkDigit}";
    }

    private static int CalculateValidityHours(decimal distanceKm)
    {
        if (distanceKm <= 0) return 24;
        var days = (int)Math.Ceiling(distanceKm / 200m);
        return Math.Max(24, days * 24);
    }

    [HttpGet("eway-bills")]
    public async Task<IActionResult> GetEwayBills()
    {
        var shipments = await _db.Shipments
            .AsNoTracking()
            .Include(s => s.Customer)
            .Where(s => s.Status != "Draft" && s.Status != "Cancelled")
            .OrderByDescending(s => s.CreatedAtUtc)
            .ToListAsync();

        var shipmentIds = shipments.Select(s => s.Id).ToList();

        var primaryAssignments = await _db.ShipmentAssignments
            .AsNoTracking()
            .Include(a => a.Vehicle)
            .Include(a => a.Driver)
            .Where(a => shipmentIds.Contains(a.ShipmentId) && a.Status == "Active")
            .ToListAsync();

        var consolidations = await _db.ShipmentConsolidations
            .AsNoTracking()
            .Include(c => c.PrimaryShipmentAssignment)
                .ThenInclude(a => a.Vehicle)
            .Include(c => c.PrimaryShipmentAssignment)
                .ThenInclude(a => a.Driver)
            .Where(c => shipmentIds.Contains(c.ConsolidatedShipmentId))
            .ToListAsync();

        var allAssignmentIds = primaryAssignments.Select(a => a.Id)
            .Concat(consolidations.Select(c => c.PrimaryShipmentAssignmentId))
            .Distinct()
            .ToList();

        var routePlans = await _db.RoutePlans
            .AsNoTracking()
            .Include(rp => rp.Legs.OrderBy(l => l.Sequence))
            .Where(rp => allAssignmentIds.Contains(rp.ShipmentAssignmentId))
            .OrderByDescending(rp => rp.ApprovedAtUtc)
            .ToListAsync();

        var shipmentIdStrings = shipmentIds.Select(id => id.ToString()).ToList();
        var auditLogs = await _db.AuditLogs
            .AsNoTracking()
            .Where(al => al.EntityType == "EWayBill" && al.EntityId != null && shipmentIdStrings.Contains(al.EntityId))
            .OrderByDescending(al => al.CreatedAtUtc)
            .ToListAsync();

        var primaryByShipment = primaryAssignments.ToDictionary(a => a.ShipmentId);
        var consByShipment = consolidations.ToDictionary(c => c.ConsolidatedShipmentId);
        var planByAssignment = routePlans
            .GroupBy(rp => rp.ShipmentAssignmentId)
            .ToDictionary(g => g.Key, g => g.First());

        var logsByShipment = auditLogs
            .GroupBy(al => al.EntityId!)
            .ToDictionary(g => g.Key, g => g.ToList());

        var now = DateTime.UtcNow;

        var records = shipments.Select(s =>
        {
            ShipmentAssignment? assignment = null;
            bool isConsolidated = false;

            if (primaryByShipment.TryGetValue(s.Id, out var pa))
            {
                assignment = pa;
            }
            else if (consByShipment.TryGetValue(s.Id, out var ca))
            {
                assignment = ca.PrimaryShipmentAssignment;
                isConsolidated = true;
            }

            RoutePlan? plan = assignment != null && planByAssignment.TryGetValue(assignment.Id, out var rp)
                ? rp
                : null;

            logsByShipment.TryGetValue(s.Id.ToString(), out var shipmentLogs);
            var latestGenLog = shipmentLogs?.FirstOrDefault(l => l.Action == "EWAY_GENERATED");
            var extensionLogs = shipmentLogs?.Where(l => l.Action == "EWAY_EXTENDED").ToList() ?? new List<AuditLog>();
            var cancelLog = shipmentLogs?.FirstOrDefault(l => l.Action == "EWAY_CANCELLED");

            string? ewayBillNumber = null;
            string? hsnCode = null;
            decimal? invoiceValueInr = null;
            string? remarks = null;
            DateTime? generatedAtUtc = null;
            DateTime? validUntilUtc = null;
            int? totalValidHours = null;
            double? remainingHours = null;

            decimal distanceKm = plan?.TotalDistanceKm ?? 0m;

            if (latestGenLog != null && !string.IsNullOrWhiteSpace(latestGenLog.Details))
            {
                try
                {
                    using var doc = JsonDocument.Parse(latestGenLog.Details);
                    if (doc.RootElement.TryGetProperty("ewayBillNumber", out var numProp))
                        ewayBillNumber = numProp.GetString();
                    if (doc.RootElement.TryGetProperty("hsnCode", out var hsnProp))
                        hsnCode = hsnProp.GetString();
                    if (doc.RootElement.TryGetProperty("invoiceValueInr", out var invProp) &&
                        invProp.ValueKind == JsonValueKind.Number)
                        invoiceValueInr = invProp.GetDecimal();
                    if (doc.RootElement.TryGetProperty("remarks", out var remProp))
                        remarks = remProp.GetString();

                    generatedAtUtc = latestGenLog.CreatedAtUtc;

                    int extraHours = extensionLogs.Count * 24;
                    int baseValidHours = plan != null && plan.EwayBillValidHours > 0
                        ? plan.EwayBillValidHours
                        : CalculateValidityHours(distanceKm);

                    totalValidHours = baseValidHours + extraHours;
                    validUntilUtc = generatedAtUtc.Value.AddHours(totalValidHours.Value);
                    remainingHours = Math.Round((validUntilUtc.Value - now).TotalHours, 1);
                }
                catch
                {
                    ewayBillNumber = null;
                }
            }

            bool isGenerated = !string.IsNullOrWhiteSpace(ewayBillNumber);
            string partBStatus = !isGenerated
                ? "Not Generated"
                : assignment != null
                    ? "Part-B Linked"
                    : "Part-A Only";

            string complianceStatus;
            if (cancelLog != null)
            {
                complianceStatus = "Cancelled";
            }
            else if (!isGenerated)
            {
                complianceStatus = "Not Generated";
            }
            else if (s.Status == "Delivered")
            {
                complianceStatus = "Closed · Delivered";
            }
            else if (assignment == null)
            {
                complianceStatus = "Pending Part-B Vehicle";
            }
            else if (remainingHours.HasValue && remainingHours.Value <= 0)
            {
                complianceStatus = "Expired";
            }
            else if (remainingHours.HasValue && remainingHours.Value <= 8)
            {
                complianceStatus = "Expiring Soon";
            }
            else
            {
                complianceStatus = "Active & Compliant";
            }

            return new
            {
                shipmentId = s.Id,
                trackingNumber = s.TrackingNumber,
                customerName = s.Customer?.CompanyName ?? "",
                origin = s.Origin,
                destination = s.Destination,
                shipmentStatus = s.Status,
                cargoName = s.CargoName,
                weightKg = s.TotalWeightKg,
                isGenerated,
                ewayBillNumber,
                hsnCode,
                invoiceValueInr,
                remarks,
                partBStatus,
                isConsolidated,
                vehicleNumber = assignment?.Vehicle?.RegistrationNumber,
                vehicleType = assignment?.Vehicle?.VehicleType,
                driverName = assignment?.Driver?.FullName,
                routeCode = plan?.RouteCode,
                distanceKm = plan?.TotalDistanceKm,
                generatedAtUtc,
                validUntilUtc,
                totalValidHours,
                remainingHours,
                extensionCount = extensionLogs.Count,
                complianceStatus
            };
        }).ToList();

        return Ok(records);
    }

    [HttpPost("eway-bills/generate")]
    public async Task<IActionResult> GenerateOrUpdateEwayBill([FromBody] GenerateEwayBillRequest request)
    {
        if (request.ShipmentId <= 0)
            return BadRequest(new { message = "Please select a valid shipment." });

        if (string.IsNullOrWhiteSpace(request.HsnCode))
            return BadRequest(new { message = "HSN code is required." });

        if (request.InvoiceValueInr <= 0)
            return BadRequest(new { message = "Invoice value must be greater than zero." });

        var shipment = await _db.Shipments.FirstOrDefaultAsync(s => s.Id == request.ShipmentId);
        if (shipment == null)
            return NotFound(new { message = "Shipment not found." });

        if (shipment.Status != "Confirmed" && shipment.Status != "Assigned")
        {
            return Conflict(new
            {
                message = $"Cannot generate or modify E-Way Bill for {shipment.TrackingNumber} because its status is {shipment.Status}. Only Confirmed or Assigned pre-dispatch shipments are eligible."
            });
        }

        var ewayNumber = string.IsNullOrWhiteSpace(request.EwayBillNumber)
            ? Generate12DigitEwayBillNumber()
            : request.EwayBillNumber.Trim();

        var details = JsonSerializer.Serialize(new
        {
            ewayBillNumber = ewayNumber,
            hsnCode = request.HsnCode.Trim(),
            invoiceValueInr = request.InvoiceValueInr,
            transportMode = "Road",
            remarks = string.IsNullOrWhiteSpace(request.Remarks) ? null : request.Remarks.Trim()
        });

        _db.AuditLogs.Add(new AuditLog
        {
            UserId = GetUserId(),
            Action = "EWAY_GENERATED",
            EntityType = "EWayBill",
            EntityId = shipment.Id.ToString(),
            Details = details,
            CreatedAtUtc = DateTime.UtcNow
        });

        await _db.SaveChangesAsync();

        return Ok(new
        {
            ewayBillNumber = ewayNumber,
            message = $"E-Way Bill {ewayNumber} saved to MySQL for {shipment.TrackingNumber}."
        });
    }

    [HttpPost("eway-bills/{shipmentId:long}/extend")]
    public async Task<IActionResult> ExtendValidity(long shipmentId, [FromBody] ExtendEwayBillRequest request)
    {
        var shipment = await _db.Shipments.FirstOrDefaultAsync(s => s.Id == shipmentId);
        if (shipment == null)
            return NotFound(new { message = "Shipment not found." });

        if (shipment.Status != "InTransit")
            return Conflict(new { message = "Validity extension is only allowed for shipments currently InTransit." });

        var hasGenerated = await _db.AuditLogs.AnyAsync(al =>
            al.EntityType == "EWayBill" &&
            al.EntityId == shipmentId.ToString() &&
            al.Action == "EWAY_GENERATED");

        if (!hasGenerated)
            return BadRequest(new { message = "Generate an E-Way Bill for this shipment before extending its validity." });

        if (string.IsNullOrWhiteSpace(request.Reason))
            return BadRequest(new { message = "Extension reason is required." });

        var currentHub = string.IsNullOrWhiteSpace(request.CurrentHub) ? shipment.Origin : request.CurrentHub.Trim();

        var details = JsonSerializer.Serialize(new
        {
            reason = request.Reason.Trim(),
            extendedHours = 24,
            currentHub
        });

        _db.AuditLogs.Add(new AuditLog
        {
            UserId = GetUserId(),
            Action = "EWAY_EXTENDED",
            EntityType = "EWayBill",
            EntityId = shipment.Id.ToString(),
            Details = details,
            CreatedAtUtc = DateTime.UtcNow
        });

        _db.ShipmentTrackingEvents.Add(new ShipmentTrackingEvent
        {
            ShipmentId = shipment.Id,
            Status = shipment.Status,
            Location = currentHub,
            Description = $"E-Way Bill validity extended by +24 hrs ({request.Reason.Trim()}).",
            Source = "Compliance",
            RecordedByUserId = GetUserId(),
            EventTimestampUtc = DateTime.UtcNow
        });

        await _db.SaveChangesAsync();

        return Ok(new
        {
            message = $"E-Way Bill validity extended by +24 hours for {shipment.TrackingNumber}."
        });
    }
}

public sealed class GenerateEwayBillRequest
{
    public long ShipmentId { get; set; }
    public string? EwayBillNumber { get; set; }
    public string HsnCode { get; set; } = string.Empty;
    public decimal InvoiceValueInr { get; set; }
    public string? Remarks { get; set; }
}

public sealed class ExtendEwayBillRequest
{
    public string Reason { get; set; } = string.Empty;
    public string? CurrentHub { get; set; }
}