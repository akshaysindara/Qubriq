using System.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Qubriq.API.Data;
using Qubriq.API.Models;

namespace Qubriq.API.Controllers;

[ApiController]
[Authorize(Roles = "Admin,OperationsDispatcher")]
[Route("api/fleet")]
public class FleetController : ControllerBase
{
    private readonly QubriqDbContext _db;

    public FleetController(QubriqDbContext db)
    {
        _db = db;
    }

    // VEHICLES
    [HttpGet("vehicles")]
    public async Task<IActionResult> GetVehicles()
    {
        var activeVehicleIds = await _db.ShipmentAssignments
            .AsNoTracking()
            .Where(a => a.Status == "Active")
            .Select(a => a.VehicleId)
            .ToListAsync();
        var activeSet = activeVehicleIds.ToHashSet();

        var vehicles = await _db.Vehicles
            .AsNoTracking()
            .OrderBy(x => x.RegistrationNumber)
            .ToListAsync();

        foreach (var v in vehicles)
        {
            if (v.Status == "Available" && activeSet.Contains(v.Id))
            {
                v.Status = "Assigned";
            }
        }

        return Ok(vehicles);
    }

    [HttpPost("vehicles")]
    public async Task<IActionResult> CreateVehicle(
        [FromBody] CreateVehicleRequest request)
    {
        var reg = request.RegistrationNumber.Trim().ToUpperInvariant();

        if (await _db.Vehicles.AnyAsync(x => x.RegistrationNumber == reg))
        {
            return Conflict(new
            {
                message = "A vehicle with this registration number already exists."
            });
        }

        var vehicle = new Vehicle
        {
            RegistrationNumber = reg,
            VehicleType = request.VehicleType.Trim(),
            CapacityKg = request.CapacityKg,
            CargoLengthCm = request.CargoLengthCm,
            CargoWidthCm = request.CargoWidthCm,
            CargoHeightCm = request.CargoHeightCm,
            Status = "Available"
        };

        _db.Vehicles.Add(vehicle);
        await _db.SaveChangesAsync();

        return Ok(vehicle);
    }

    [HttpPut("vehicles/{id:long}")]
    public async Task<IActionResult> UpdateVehicle(
        long id,
        [FromBody] UpdateVehicleRequest request)
    {
        var vehicle = await _db.Vehicles.FindAsync(id);
        if (vehicle == null)
        {
            return NotFound(new { message = "Vehicle not found." });
        }

        var reg = request.RegistrationNumber.Trim().ToUpperInvariant();
        if (await _db.Vehicles.AnyAsync(x =>
            x.Id != id && x.RegistrationNumber == reg))
        {
            return Conflict(new
            {
                message = "Another vehicle already uses this registration number."
            });
        }

        vehicle.RegistrationNumber = reg;
        vehicle.VehicleType = request.VehicleType.Trim();
        vehicle.CapacityKg = request.CapacityKg;
        vehicle.CargoLengthCm = request.CargoLengthCm;
        vehicle.CargoWidthCm = request.CargoWidthCm;
        vehicle.CargoHeightCm = request.CargoHeightCm;

        await _db.SaveChangesAsync();
        return Ok(vehicle);
    }

    [HttpPatch("vehicles/{id:long}/status")]
    public async Task<IActionResult> UpdateVehicleStatus(
        long id,
        [FromBody] StatusUpdateRequest request)
    {
        var allowed = new[] { "Available", "Maintenance", "Inactive" };
        if (!allowed.Contains(request.Status))
        {
            return BadRequest(new
            {
                message = "Allowed statuses: Available, Maintenance, Inactive."
            });
        }

        var vehicle = await _db.Vehicles.FindAsync(id);
        if (vehicle == null)
        {
            return NotFound(new { message = "Vehicle not found." });
        }

        if (vehicle.Status == "OnTrip")
        {
            return Conflict(new
            {
                message = "Cannot manually change status while vehicle is OnTrip."
            });
        }

        vehicle.Status = request.Status;
        await _db.SaveChangesAsync();

        return Ok(vehicle);
    }

    // DRIVERS
    [HttpGet("drivers")]
    public async Task<IActionResult> GetDrivers()
    {
        var activeDriverIds = await _db.ShipmentAssignments
            .AsNoTracking()
            .Where(a => a.Status == "Active")
            .Select(a => a.DriverId)
            .ToListAsync();
        var activeSet = activeDriverIds.ToHashSet();

        var drivers = await _db.Drivers
            .AsNoTracking()
            .OrderBy(x => x.FullName)
            .ToListAsync();

        foreach (var d in drivers)
        {
            if (d.Status == "Available" && activeSet.Contains(d.Id))
            {
                d.Status = "Assigned";
            }
        }

        return Ok(drivers);
    }

    [HttpPost("drivers")]
    public async Task<IActionResult> CreateDriver(
        [FromBody] CreateDriverRequest request)
    {
        var license = request.LicenseNumber.Trim().ToUpperInvariant();

        if (await _db.Drivers.AnyAsync(x => x.LicenseNumber == license))
        {
            return Conflict(new
            {
                message = "A driver with this license number already exists."
            });
        }

        var driver = new Driver
        {
            FullName = request.FullName.Trim(),
            Phone = request.Phone?.Trim(),
            LicenseNumber = license,
            Status = "Available"
        };

        _db.Drivers.Add(driver);
        await _db.SaveChangesAsync();

        return Ok(driver);
    }

    [HttpPatch("drivers/{id:long}/status")]
    public async Task<IActionResult> UpdateDriverStatus(
        long id,
        [FromBody] StatusUpdateRequest request)
    {
        var allowed = new[] { "Available", "OnLeave", "Inactive" };
        if (!allowed.Contains(request.Status))
        {
            return BadRequest(new
            {
                message = "Allowed statuses: Available, OnLeave, Inactive."
            });
        }

        var driver = await _db.Drivers.FindAsync(id);
        if (driver == null)
        {
            return NotFound(new { message = "Driver not found." });
        }

        driver.Status = request.Status;
        await _db.SaveChangesAsync();

        return Ok(driver);
    }

    // ASSIGNMENTS
    [HttpGet("assignments")]
    public async Task<IActionResult> GetAssignments()
    {
        var assignments = await _db.ShipmentAssignments
            .AsNoTracking()
            .Include(x => x.Shipment)
            .Include(x => x.Driver)
            .Include(x => x.Vehicle)
            .OrderByDescending(x => x.AssignedAtUtc)
            .ToListAsync();

        var assignmentIds = assignments.Select(a => a.Id).ToList();

        var activeRoutes = await _db.RoutePlans
            .AsNoTracking()
            .Where(rp => assignmentIds.Contains(rp.ShipmentAssignmentId) && rp.Status != "Completed")
            .Select(rp => rp.ShipmentAssignmentId)
            .ToListAsync();
        var inTransitAssignmentIds = activeRoutes.ToHashSet();

        var consolidations = await _db.ShipmentConsolidations
            .AsNoTracking()
            .Include(c => c.ConsolidatedShipment)
            .Include(c => c.PrimaryShipmentAssignment)
                .ThenInclude(a => a.Shipment)
            .Include(c => c.PrimaryShipmentAssignment)
                .ThenInclude(a => a.Driver)
            .Include(c => c.PrimaryShipmentAssignment)
                .ThenInclude(a => a.Vehicle)
            .Where(c => assignmentIds.Contains(c.PrimaryShipmentAssignmentId))
            .OrderByDescending(c => c.ConsolidatedAtUtc)
            .ToListAsync();

        var rows = new List<object>();

        foreach (var x in assignments)
        {
            rows.Add(new
            {
                id = $"assign-{x.Id}",
                assignmentId = x.Id,
                shipmentId = x.ShipmentId,
                vehicleId = x.VehicleId,
                trackingNumber = x.Shipment.TrackingNumber,
                driver = x.Driver.FullName,
                vehicle = x.Vehicle.RegistrationNumber,
                x.AssignedAtUtc,
                x.Status,
                isConsolidated = false,
                isInTransit = inTransitAssignmentIds.Contains(x.Id)
            });
        }

        foreach (var c in consolidations)
        {
            rows.Add(new
            {
                id = $"cons-{c.Id}",
                assignmentId = c.PrimaryShipmentAssignmentId,
                shipmentId = c.ConsolidatedShipmentId,
                vehicleId = c.PrimaryShipmentAssignment.VehicleId,
                trackingNumber = c.ConsolidatedShipment.TrackingNumber,
                driver = c.PrimaryShipmentAssignment.Driver.FullName,
                vehicle = c.PrimaryShipmentAssignment.Vehicle.RegistrationNumber,
                assignedAtUtc = c.ConsolidatedAtUtc,
                status = $"Consolidated ({c.PrimaryShipmentAssignment.Shipment.TrackingNumber})",
                isConsolidated = true,
                isInTransit = inTransitAssignmentIds.Contains(c.PrimaryShipmentAssignmentId)
            });
        }

        return Ok(rows);
    }

    [HttpPost("assignments")]
    public async Task<IActionResult> CreateAssignment(
        [FromBody] CreateAssignmentRequest request)
    {
        await using var transaction =
            await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable);

        var shipment = await _db.Shipments.FindAsync(request.ShipmentId);
        if (shipment == null)
        {
            return NotFound(new { message = "Shipment not found." });
        }

        if (shipment.Status != "Confirmed")
        {
            return Conflict(new
            {
                message = "Only confirmed shipments can be assigned."
            });
        }

        if (await _db.ShipmentAssignments.AnyAsync(x =>
            x.ShipmentId == shipment.Id && x.Status == "Active"))
        {
            return Conflict(new
            {
                message = "This shipment already has an active assignment."
            });
        }

        if (await _db.ShipmentConsolidations.AnyAsync(x =>
            x.ConsolidatedShipmentId == shipment.Id))
        {
            return Conflict(new
            {
                message = "This shipment is already consolidated onto another vehicle."
            });
        }

        var driver = await _db.Drivers.FindAsync(request.DriverId);
        if (driver == null)
        {
            return NotFound(new { message = "Driver not found." });
        }

        if (driver.Status != "Available")
        {
            return Conflict(new
            {
                message = "Selected driver is not available."
            });
        }

        var vehicle = await _db.Vehicles.FindAsync(request.VehicleId);
        if (vehicle == null)
        {
            return NotFound(new { message = "Vehicle not found." });
        }

        if (vehicle.Status != "Available")
        {
            return Conflict(new
            {
                message = "Selected vehicle is not available."
            });
        }

        if (shipment.TotalWeightKg.HasValue &&
            shipment.TotalWeightKg.Value > vehicle.CapacityKg)
        {
            return Conflict(new
            {
                message = "Shipment weight exceeds the selected vehicle's capacity."
            });
        }

        var assignment = new ShipmentAssignment
        {
            ShipmentId = shipment.Id,
            DriverId = driver.Id,
            VehicleId = vehicle.Id,
            AssignedAtUtc = DateTime.UtcNow,
            Status = "Active"
        };

        shipment.Status = "Assigned";
        driver.Status = "Assigned";
        vehicle.Status = "Assigned";

        _db.ShipmentAssignments.Add(assignment);
        await _db.SaveChangesAsync();
        await transaction.CommitAsync();

        return Ok(new
        {
            assignment.Id,
            message = "Shipment assigned successfully."
        });
    }

    // CONSOLIDATION
    [HttpPost("assignments/consolidate")]
    public async Task<IActionResult> ConsolidateShipment([FromBody] ConsolidateRequest request)
    {
        if (request.PrimaryShipmentId <= 0 || request.VehicleId <= 0)
            return BadRequest(new { message = "Primary shipment and vehicle are required." });

        long childShipmentId = request.ConsolidatedShipmentId ?? 0;
        if (childShipmentId <= 0 && !string.IsNullOrWhiteSpace(request.ConsolidatedTrackingNumber))
        {
            var found = await _db.Shipments
                .AsNoTracking()
                .FirstOrDefaultAsync(s => s.TrackingNumber == request.ConsolidatedTrackingNumber.Trim());
            if (found != null) childShipmentId = found.Id;
        }

        if (childShipmentId <= 0)
            return BadRequest(new { message = "A valid confirmed shipment must be selected to consolidate." });

        await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable);

        var primaryAssignment = await _db.ShipmentAssignments
            .Include(a => a.Shipment)
            .Include(a => a.Vehicle)
            .FirstOrDefaultAsync(a =>
                a.ShipmentId == request.PrimaryShipmentId &&
                a.VehicleId == request.VehicleId &&
                a.Status == "Active");

        if (primaryAssignment == null)
            return NotFound(new { message = "Active primary vehicle assignment not found." });

        var activeRoute = await _db.RoutePlans
            .FirstOrDefaultAsync(rp => rp.ShipmentAssignmentId == primaryAssignment.Id && rp.Status != "Completed");
        if (activeRoute != null)
            return Conflict(new { message = $"Vehicle {primaryAssignment.Vehicle.RegistrationNumber} is already in transit on route {activeRoute.RouteCode} and locked." });

        var childShipment = await _db.Shipments.FirstOrDefaultAsync(s => s.Id == childShipmentId);
        if (childShipment == null)
            return NotFound(new { message = "Selected shipment to consolidate was not found." });

        if (childShipment.Status != "Confirmed")
            return Conflict(new { message = $"Shipment {childShipment.TrackingNumber} is already {childShipment.Status}." });

        var existingWeight = await _db.ShipmentConsolidations
            .Where(c => c.PrimaryShipmentAssignmentId == primaryAssignment.Id)
            .SumAsync(c => c.ConsolidatedShipment.TotalWeightKg ?? 0m);

        var totalLoad = (primaryAssignment.Shipment.TotalWeightKg ?? 0m) + existingWeight + (childShipment.TotalWeightKg ?? 0m);
        if (totalLoad > primaryAssignment.Vehicle.CapacityKg)
            return Conflict(new { message = $"Total combined load ({totalLoad:F1} kg) exceeds {primaryAssignment.Vehicle.RegistrationNumber} capacity ({primaryAssignment.Vehicle.CapacityKg:F1} kg)." });

        var maxSeq = await _db.ShipmentConsolidations
            .Where(c => c.PrimaryShipmentAssignmentId == primaryAssignment.Id)
            .Select(c => (int?)c.StopSequence)
            .MaxAsync() ?? 0;

        _db.ShipmentConsolidations.Add(new ShipmentConsolidation
        {
            PrimaryShipmentAssignmentId = primaryAssignment.Id,
            ConsolidatedShipmentId = childShipment.Id,
            StopSequence = maxSeq + 1,
            ConsolidatedAtUtc = DateTime.UtcNow
        });

        childShipment.Status = "Assigned";

        await _db.SaveChangesAsync();
        await tx.CommitAsync();

        return Ok(new
        {
            message = $"{childShipment.TrackingNumber} consolidated onto {primaryAssignment.Vehicle.RegistrationNumber}.",
            primaryShipmentId = primaryAssignment.ShipmentId,
            vehicleId = primaryAssignment.VehicleId,
            consolidatedShipmentId = childShipment.Id
        });
    }
}

public sealed class CreateVehicleRequest
{
    public string RegistrationNumber { get; set; } = "";
    public string VehicleType { get; set; } = "";
    public decimal CapacityKg { get; set; }
    public decimal? CargoLengthCm { get; set; }
    public decimal? CargoWidthCm { get; set; }
    public decimal? CargoHeightCm { get; set; }
}

public sealed class UpdateVehicleRequest
{
    public string RegistrationNumber { get; set; } = "";
    public string VehicleType { get; set; } = "";
    public decimal CapacityKg { get; set; }
    public decimal? CargoLengthCm { get; set; }
    public decimal? CargoWidthCm { get; set; }
    public decimal? CargoHeightCm { get; set; }
}

public sealed class StatusUpdateRequest
{
    public string Status { get; set; } = "";
}

public sealed class CreateDriverRequest
{
    public string FullName { get; set; } = "";
    public string? Phone { get; set; }
    public string LicenseNumber { get; set; } = "";
}

public sealed class CreateAssignmentRequest
{
    public long ShipmentId { get; set; }
    public long DriverId { get; set; }
    public long VehicleId { get; set; }
}

public sealed class ConsolidateRequest
{
    public long PrimaryShipmentId { get; set; }
    public long VehicleId { get; set; }
    public long? ConsolidatedShipmentId { get; set; }
    public string? ConsolidatedTrackingNumber { get; set; }
}