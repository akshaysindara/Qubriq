using System.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Qubriq.API.Data;
using Qubriq.API.DTOs.LoadOptimization;
using Qubriq.API.Models;
using Qubriq.API.Services.LoadOptimization;

namespace Qubriq.API.Controllers;

[ApiController]
[Authorize(Roles = "Admin,OperationsDispatcher")]
[Route("api/fleet")]
public class FleetController : ControllerBase
{
    private readonly QubriqDbContext _db;
    private readonly ILoadOptimizationService _optimizationService;

    public FleetController(QubriqDbContext db, ILoadOptimizationService optimizationService)
    {
        _db = db;
        _optimizationService = optimizationService;
    }

    private sealed record CompatibilityReport(
        bool IsCompatible,
        int TotalPackages,
        int PlacedPackages,
        int UnplacedPackages,
        decimal RequiredWeightKg,
        decimal VehicleCapacityKg,
        decimal RequiredVolumeM3,
        decimal? VehicleVolumeM3,
        List<object> Reasons,
        string SummaryMessage);

    private CompatibilityReport EvaluateFullBookingCompatibility(
        Shipment? shipment,
        Vehicle vehicle,
        IReadOnlyList<ShipmentPackage> packages)
    {
        if (shipment == null)
        {
            var vehVolOnly = vehicle.CargoLengthCm.HasValue && vehicle.CargoWidthCm.HasValue && vehicle.CargoHeightCm.HasValue
                ? Math.Round((vehicle.CargoLengthCm.Value * vehicle.CargoWidthCm.Value * vehicle.CargoHeightCm.Value) / 1_000_000m, 2)
                : (decimal?)null;
            return new CompatibilityReport(true, 0, 0, 0, 0m, vehicle.CapacityKg, 0m, vehVolOnly, new List<object>(), string.Empty);
        }

        var totalPackages = packages.Count > 0
            ? packages.Sum(p => Math.Max(1, p.Quantity))
            : Math.Max(1, shipment.PackageCount ?? 1);

        var reqWeight = shipment.TotalWeightKg
            ?? (packages.Count > 0 ? packages.Sum(p => p.WeightKg * Math.Max(1, p.Quantity)) : 0m);

        var reqVolM3 = packages.Count > 0
            ? Math.Round(packages.Sum(p => (p.LengthCm * p.WidthCm * p.HeightCm / 1_000_000m) * Math.Max(1, p.Quantity)), 3)
            : (shipment.LengthCm.HasValue && shipment.WidthCm.HasValue && shipment.HeightCm.HasValue
                ? Math.Round((shipment.LengthCm.Value * shipment.WidthCm.Value * shipment.HeightCm.Value / 1_000_000m) * totalPackages, 3)
                : 0m);

        var vehVolM3 = vehicle.CargoLengthCm.HasValue && vehicle.CargoWidthCm.HasValue && vehicle.CargoHeightCm.HasValue
            ? Math.Round((vehicle.CargoLengthCm.Value * vehicle.CargoWidthCm.Value * vehicle.CargoHeightCm.Value) / 1_000_000m, 3)
            : (decimal?)null;

        var reasons = new List<object>();

        if (reqWeight > vehicle.CapacityKg)
        {
            var excess = Math.Round(reqWeight - vehicle.CapacityKg, 2);
            reasons.Add(new
            {
                code = "WEIGHT_EXCEEDED",
                title = "Weight Capacity Exceeded",
                vehicleValue = $"{vehicle.CapacityKg:0.##} kg",
                requiredValue = $"{reqWeight:0.##} kg",
                excessValue = $"{excess:0.##} kg",
                detail = $"Vehicle capacity is {vehicle.CapacityKg:0.##} kg, booking requires {reqWeight:0.##} kg (excess: {excess:0.##} kg)."
            });
        }

        if (vehVolM3.HasValue && reqVolM3 > vehVolM3.Value)
        {
            var excessVol = Math.Round(reqVolM3 - vehVolM3.Value, 3);
            reasons.Add(new
            {
                code = "VOLUME_EXCEEDED",
                title = "Loading Volume Exceeded",
                vehicleValue = $"{vehVolM3.Value:0.###} m³",
                requiredValue = $"{reqVolM3:0.###} m³",
                excessValue = $"{excessVol:0.###} m³",
                detail = $"Vehicle available volume is {vehVolM3.Value:0.###} m³, booking requires {reqVolM3:0.###} m³ (excess: {excessVol:0.###} m³)."
            });
        }

        int placedCount = totalPackages;
        int unplacedCount = 0;

        if (vehicle.CargoLengthCm.HasValue && vehicle.CargoWidthCm.HasValue && vehicle.CargoHeightCm.HasValue)
        {
            var optPackages = packages.Count > 0
                ? packages.Select(p => new PackageInputDto
                {
                    PackageId = p.Id.ToString(),
                    Description = p.Description ?? shipment.CargoName ?? "Cargo",
                    Quantity = Math.Max(1, p.Quantity),
                    LengthCm = p.LengthCm,
                    WidthCm = p.WidthCm,
                    HeightCm = p.HeightCm,
                    WeightKg = p.WeightKg,
                    IsFragile = p.IsFragile
                }).ToList()
                : (shipment.LengthCm.HasValue && shipment.WidthCm.HasValue && shipment.HeightCm.HasValue
                    ? new List<PackageInputDto>
                    {
                        new()
                        {
                            PackageId = shipment.Id.ToString(),
                            Description = shipment.CargoName ?? "Cargo",
                            Quantity = totalPackages,
                            LengthCm = shipment.LengthCm.Value,
                            WidthCm = shipment.WidthCm.Value,
                            HeightCm = shipment.HeightCm.Value,
                            WeightKg = totalPackages > 0 ? Math.Max(0.1m, reqWeight / totalPackages) : reqWeight,
                            IsFragile = shipment.IsFragile ?? false
                        }
                    }
                    : new List<PackageInputDto>());

            if (optPackages.Count > 0)
            {
                var opt = _optimizationService.Optimize(new LoadOptimizationRequest
                {
                    VehicleLengthCm = vehicle.CargoLengthCm.Value,
                    VehicleWidthCm = vehicle.CargoWidthCm.Value,
                    VehicleHeightCm = vehicle.CargoHeightCm.Value,
                    MaxPayloadKg = vehicle.CapacityKg,
                    Packages = optPackages
                });

                placedCount = opt.PlacedPackages;
                unplacedCount = opt.UnplacedPackages;

                if (!opt.IsFeasible || opt.UnplacedPackages > 0)
                {
                    var sampleReasons = opt.UnplacedItems
                        .Select(u => u.Reason)
                        .Where(r => !string.IsNullOrWhiteSpace(r))
                        .Distinct()
                        .Take(3)
                        .ToList();

                    reasons.Add(new
                    {
                        code = "PLACEMENT_INFEASIBLE",
                        title = "3D Physical Placement / Dimension Incompatibility",
                        vehicleValue = $"{placedCount} of {totalPackages} packages fit",
                        requiredValue = $"{totalPackages} packages",
                        excessValue = $"{unplacedCount} unplaced",
                        detail = $"Only {placedCount} of {totalPackages} packages physically fit ({unplacedCount} unplaced). {string.Join(" ", sampleReasons)}"
                    });
                }
            }
        }

        var isCompat = reasons.Count == 0;
        var summary = isCompat
            ? string.Empty
            : $"Vehicle {vehicle.RegistrationNumber} cannot accommodate the complete booking ({shipment.TrackingNumber}). Assignment is not permitted.";

        return new CompatibilityReport(
            isCompat, totalPackages, placedCount, unplacedCount,
            reqWeight, vehicle.CapacityKg, reqVolM3, vehVolM3,
            reasons, summary);
    }

    private async Task ReconcileFleetAvailabilityAsync()
    {
        var staleAssignments = await _db.ShipmentAssignments
            .Include(a => a.Shipment)
            .Where(a => a.Status == "Active" &&
                        (a.Shipment.Status == "Delivered" || a.Shipment.Status == "Cancelled"))
            .ToListAsync();

        var now = DateTime.UtcNow;
        foreach (var a in staleAssignments)
        {
            a.Status = a.Shipment.Status == "Cancelled" ? "Cancelled" : "Completed";
            a.ReleasedAtUtc ??= now;
        }

        var unclosedCompleted = await _db.ShipmentAssignments
            .Where(a => (a.Status == "Completed" || a.Status == "Cancelled") && a.ReleasedAtUtc == null)
            .ToListAsync();

        foreach (var a in unclosedCompleted)
        {
            a.ReleasedAtUtc = now;
        }

        if (staleAssignments.Count > 0 || unclosedCompleted.Count > 0)
        {
            await _db.SaveChangesAsync();
        }

        var activeVehicleIds = (await _db.ShipmentAssignments
            .AsNoTracking()
            .Where(a => a.Status == "Active" && a.ReleasedAtUtc == null)
            .Select(a => a.VehicleId)
            .ToListAsync()).ToHashSet();

        var activeDriverIds = (await _db.ShipmentAssignments
            .AsNoTracking()
            .Where(a => a.Status == "Active" && a.ReleasedAtUtc == null)
            .Select(a => a.DriverId)
            .ToListAsync()).ToHashSet();

        var vehiclesToSync = await _db.Vehicles
            .Where(v => v.Status == "Assigned" || v.Status == "OnTrip" || v.Status == "Available")
            .ToListAsync();

        bool changed = false;
        foreach (var v in vehiclesToSync)
        {
            if (activeVehicleIds.Contains(v.Id))
            {
                if (v.Status == "Available")
                {
                    v.Status = "Assigned";
                    changed = true;
                }
            }
            else if (v.Status == "Assigned" || v.Status == "OnTrip")
            {
                v.Status = "Available";
                changed = true;
            }
        }

        var driversToSync = await _db.Drivers
            .Where(d => d.Status == "Assigned" || d.Status == "Available")
            .ToListAsync();

        foreach (var d in driversToSync)
        {
            if (activeDriverIds.Contains(d.Id))
            {
                if (d.Status == "Available")
                {
                    d.Status = "Assigned";
                    changed = true;
                }
            }
            else if (d.Status == "Assigned")
            {
                d.Status = "Available";
                changed = true;
            }
        }

        if (changed)
        {
            await _db.SaveChangesAsync();
        }
    }

    // VEHICLES
    [HttpGet("vehicles")]
    public async Task<IActionResult> GetVehicles()
    {
        await ReconcileFleetAvailabilityAsync();
        await EnsureCategoriesSeededAsync();

        var vehicles = await _db.Vehicles
            .AsNoTracking()
            .Include(v => v.VehicleCategory)
            .Include(v => v.PrimaryDriver)
            .OrderBy(x => x.RegistrationNumber)
            .ToListAsync();

        var activeAssignments = await _db.ShipmentAssignments
            .AsNoTracking()
            .Include(a => a.Shipment)
            .Include(a => a.Driver)
            .Where(a => a.Status == "Active" && a.ReleasedAtUtc == null)
            .ToListAsync();

        var byVehicle = activeAssignments
            .GroupBy(a => a.VehicleId)
            .ToDictionary(g => g.Key, g => g.First());

        var result = vehicles.Select(v =>
        {
            byVehicle.TryGetValue(v.Id, out var active);
            var volumeM3 = v.CargoLengthCm.HasValue && v.CargoWidthCm.HasValue && v.CargoHeightCm.HasValue
                ? Math.Round((v.CargoLengthCm.Value * v.CargoWidthCm.Value * v.CargoHeightCm.Value) / 1_000_000m, 2)
                : (decimal?)null;

            return new
            {
                v.Id,
                v.RegistrationNumber,
                v.VehicleType,
                v.VehicleCategoryId,
                categoryName = v.VehicleCategory?.Name ?? v.VehicleType,
                v.CapacityKg,
                v.CargoLengthCm,
                v.CargoWidthCm,
                v.CargoHeightCm,
                availableVolumeM3 = volumeM3,
                v.Status,
                v.PrimaryDriverId,
                v.UpdatedAtUtc,
                primaryDriver = v.PrimaryDriver == null ? null : new
                {
                    v.PrimaryDriver.Id,
                    v.PrimaryDriver.FullName,
                    v.PrimaryDriver.Phone,
                    v.PrimaryDriver.LicenseNumber,
                    v.PrimaryDriver.LicenseType,
                    v.PrimaryDriver.Status,
                    v.PrimaryDriver.IsActive
                },
                activeAssignment = active == null ? null : new
                {
                    active.Id,
                    active.ShipmentId,
                    trackingNumber = active.Shipment.TrackingNumber,
                    driverName = active.Driver.FullName,
                    active.Status
                }
            };
        });

        return Ok(result);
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
            VehicleCategoryId = request.VehicleCategoryId,
            CapacityKg = request.CapacityKg,
            CargoLengthCm = request.CargoLengthCm,
            CargoWidthCm = request.CargoWidthCm,
            CargoHeightCm = request.CargoHeightCm,
            Status = "Available",
            UpdatedAtUtc = DateTime.UtcNow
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
        vehicle.UpdatedAtUtc = DateTime.UtcNow;
        await _db.SaveChangesAsync();

        return Ok(vehicle);
    }

    [HttpPut("vehicles/{id:long}/primary-driver")]
    public async Task<IActionResult> AssignPrimaryDriver(
        long id,
        [FromBody] AssignPrimaryDriverRequest request)
    {
        await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead);

        var vehicle = await _db.Vehicles
            .Include(v => v.VehicleCategory)
            .FirstOrDefaultAsync(v => v.Id == id);
        if (vehicle == null)
            return NotFound(new { message = "Vehicle not found." });

        var hasActiveTrip = await _db.ShipmentAssignments
            .AnyAsync(a => a.VehicleId == id && a.Status == "Active" && a.ReleasedAtUtc == null);
        if (hasActiveTrip)
            return Conflict(new { message = "Cannot change primary driver while vehicle has an active shipment assignment." });

        if (!request.DriverId.HasValue)
        {
            vehicle.PrimaryDriverId = null;
            vehicle.UpdatedAtUtc = DateTime.UtcNow;
            await _db.SaveChangesAsync();
            await tx.CommitAsync();
            return Ok(new { vehicleId = vehicle.Id, primaryDriverId = (long?)null, message = "Primary driver unassigned." });
        }

        var driver = await _db.Drivers.FirstOrDefaultAsync(d => d.Id == request.DriverId.Value);
        if (driver == null)
            return NotFound(new { message = "Driver not found." });
        if (!driver.IsActive)
            return BadRequest(new { message = $"Driver {driver.FullName} is inactive." });

        var driverActiveTrip = await _db.ShipmentAssignments
            .AnyAsync(a => a.DriverId == driver.Id && a.Status == "Active" && a.ReleasedAtUtc == null);
        if (driverActiveTrip)
            return Conflict(new { message = $"Driver {driver.FullName} is currently on an active trip." });

        var existingVehicleForDriver = await _db.Vehicles
            .FirstOrDefaultAsync(v => v.PrimaryDriverId == driver.Id && v.Id != vehicle.Id);
        if (existingVehicleForDriver != null)
            return Conflict(new { message = $"Driver {driver.FullName} is already permanently assigned to {existingVehicleForDriver.RegistrationNumber}." });

        var reqLicense = RequiredLicenseForVehicle(vehicle);
        if (LicenseTier(driver.LicenseType) < LicenseTier(reqLicense))
            return BadRequest(new { message = $"Driver license ({driver.LicenseType}) is incompatible with {reqLicense} required for {vehicle.VehicleType}." });

        vehicle.PrimaryDriverId = driver.Id;
        vehicle.UpdatedAtUtc = DateTime.UtcNow;
        await _db.SaveChangesAsync();
        await tx.CommitAsync();

        return Ok(new
        {
            vehicleId = vehicle.Id,
            primaryDriverId = driver.Id,
            driverName = driver.FullName,
            message = $"{driver.FullName} assigned as primary driver for {vehicle.RegistrationNumber}."
        });
    }

    // DRIVERS
    [HttpGet("drivers")]
    public async Task<IActionResult> GetDrivers()
    {
        await ReconcileFleetAvailabilityAsync();

        var drivers = await _db.Drivers
            .AsNoTracking()
            .Include(d => d.PrimaryVehicle)
            .OrderBy(x => x.FullName)
            .ToListAsync();

        var activeAssignments = await _db.ShipmentAssignments
            .AsNoTracking()
            .Include(a => a.Shipment)
            .Where(a => a.Status == "Active" && a.ReleasedAtUtc == null)
            .ToListAsync();

        var byDriver = activeAssignments
            .GroupBy(a => a.DriverId)
            .ToDictionary(g => g.Key, g => g.First());

        var result = drivers.Select(d =>
        {
            byDriver.TryGetValue(d.Id, out var active);
            return new
            {
                d.Id,
                d.FullName,
                d.Phone,
                d.LicenseNumber,
                d.LicenseType,
                d.IsActive,
                d.Status,
                assignedVehicle = d.PrimaryVehicle == null ? null : new
                {
                    d.PrimaryVehicle.Id,
                    d.PrimaryVehicle.RegistrationNumber,
                    d.PrimaryVehicle.VehicleType,
                    d.PrimaryVehicle.Status
                },
                activeAssignment = active == null ? null : new
                {
                    active.Id,
                    active.ShipmentId,
                    trackingNumber = active.Shipment.TrackingNumber,
                    active.Status
                }
            };
        });

        return Ok(result);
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
            LicenseType = string.IsNullOrWhiteSpace(request.LicenseType) ? "LMV-Cargo" : request.LicenseType.Trim(),
            IsActive = true,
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
        await ReconcileFleetAvailabilityAsync();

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
                isParentActive = x.Status == "Active",
                isInTransit = inTransitAssignmentIds.Contains(x.Id)
            });
        }

        foreach (var c in consolidations)
        {
            bool parentActive = c.PrimaryShipmentAssignment.Status == "Active";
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
                status = parentActive
                    ? $"Consolidated ({c.PrimaryShipmentAssignment.Shipment.TrackingNumber})"
                    : $"Completed · Consolidated ({c.PrimaryShipmentAssignment.Shipment.TrackingNumber})",
                isConsolidated = true,
                isParentActive = parentActive,
                isInTransit = parentActive && inTransitAssignmentIds.Contains(c.PrimaryShipmentAssignmentId)
            });
        }

        return Ok(rows);
    }

    [HttpPost("assignments")]
    public async Task<IActionResult> CreateAssignment(
        [FromBody] CreateAssignmentRequest request)
    {
        await ReconcileFleetAvailabilityAsync();

        await using var transaction =
            await _db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead);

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

        await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead);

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

    private async Task EnsureCategoriesSeededAsync()
    {
        var defaults = new List<VehicleCategory>
        {
            new() { Name = "Mini Truck", RequiredLicenseType = "LMV-Cargo", DefaultCapacityKg = 1000, DefaultLengthCm = 240, DefaultWidthCm = 150, DefaultHeightCm = 150 },
            new() { Name = "Pickup Truck", RequiredLicenseType = "LMV-Cargo", DefaultCapacityKg = 1500, DefaultLengthCm = 270, DefaultWidthCm = 170, DefaultHeightCm = 160 },
            new() { Name = "Tata Ace / Small Commercial Vehicle", RequiredLicenseType = "LMV-Cargo", DefaultCapacityKg = 750, DefaultLengthCm = 210, DefaultWidthCm = 145, DefaultHeightCm = 140 },
            new() { Name = "Light Commercial Vehicle", RequiredLicenseType = "LMV-Cargo", DefaultCapacityKg = 3500, DefaultLengthCm = 420, DefaultWidthCm = 190, DefaultHeightCm = 190 },
            new() { Name = "Medium Commercial Vehicle", RequiredLicenseType = "MCV-Cargo", DefaultCapacityKg = 7500, DefaultLengthCm = 550, DefaultWidthCm = 220, DefaultHeightCm = 220 },
            new() { Name = "Heavy Truck", RequiredLicenseType = "HGV", DefaultCapacityKg = 16000, DefaultLengthCm = 720, DefaultWidthCm = 240, DefaultHeightCm = 240 },
            new() { Name = "Container Truck", RequiredLicenseType = "Trailer-HGV", DefaultCapacityKg = 25000, DefaultLengthCm = 1200, DefaultWidthCm = 244, DefaultHeightCm = 259 }
        };

        var existingNames = await _db.VehicleCategories
            .Select(c => c.Name)
            .ToListAsync();
        var existingSet = new HashSet<string>(existingNames, StringComparer.OrdinalIgnoreCase);

        var missing = defaults.Where(d => !existingSet.Contains(d.Name)).ToList();
        if (missing.Count > 0)
        {
            _db.VehicleCategories.AddRange(missing);
            await _db.SaveChangesAsync();
        }
    }

    private static int LicenseTier(string? licenseType) => licenseType switch
    {
        "Trailer-HGV" => 4,
        "HGV" => 3,
        "MCV-Cargo" => 2,
        _ => 1
    };

    private static string RequiredLicenseForVehicle(Vehicle v)
    {
        if (v.VehicleCategory != null) return v.VehicleCategory.RequiredLicenseType;
        if (v.CapacityKg >= 20000) return "Trailer-HGV";
        if (v.CapacityKg >= 10000) return "HGV";
        if (v.CapacityKg >= 4000) return "MCV-Cargo";
        return "LMV-Cargo";
    }

    [HttpGet("categories")]
    public async Task<IActionResult> GetCategories([FromQuery] long? shipmentId)
    {
        await EnsureCategoriesSeededAsync();

        Shipment? shipment = null;
        List<ShipmentPackage> shipmentPackages = new();
        if (shipmentId.HasValue)
        {
            shipment = await _db.Shipments.AsNoTracking().FirstOrDefaultAsync(s => s.Id == shipmentId.Value);
            if (shipment != null)
            {
                shipmentPackages = await _db.ShipmentPackages
                    .AsNoTracking()
                    .Where(p => p.ShipmentId == shipment.Id)
                    .ToListAsync();
            }
        }
        var cargoWeight = shipment?.TotalWeightKg ?? 0m;
        var cargoVolumeM3 = shipment != null && shipment.LengthCm.HasValue && shipment.WidthCm.HasValue && shipment.HeightCm.HasValue
            ? (shipment.LengthCm.Value * shipment.WidthCm.Value * shipment.HeightCm.Value) / 1_000_000m * (shipment.PackageCount ?? 1)
            : 0m;

        var categories = await _db.VehicleCategories
            .AsNoTracking()
            .OrderBy(c => c.DefaultCapacityKg)
            .ToListAsync();

        var vehicles = await _db.Vehicles.AsNoTracking().ToListAsync();
        var freeDrivers = await _db.Drivers
            .AsNoTracking()
            .Where(d => d.IsActive && d.Status == "Available" &&
                        !_db.ShipmentAssignments.Any(a => a.DriverId == d.Id && a.Status == "Active" && a.ReleasedAtUtc == null))
            .ToListAsync();

        var result = categories.Select(c =>
        {
            var catVehicles = vehicles.Where(v =>
                v.VehicleCategoryId == c.Id ||
                (!v.VehicleCategoryId.HasValue && v.VehicleType.Equals(c.Name, StringComparison.OrdinalIgnoreCase)) ||
                (!v.VehicleCategoryId.HasValue && c.Name.Contains(v.VehicleType, StringComparison.OrdinalIgnoreCase))).ToList();

            var totalCount = catVehicles.Count;
            var availableCount = catVehicles.Count(v => v.Status == "Available");
            var assignedCount = catVehicles.Count(v => v.Status == "InUse" || v.Status == "Assigned" || v.Status == "OnTrip");
            var maintenanceCount = catVehicles.Count(v => v.Status == "Maintenance" || v.Status == "Under Maintenance");
            var defaultVolM3 = Math.Round((c.DefaultLengthCm * c.DefaultWidthCm * c.DefaultHeightCm) / 1_000_000m, 2);
            var reqTier = LicenseTier(c.RequiredLicenseType);
            var compatibleDrivers = freeDrivers.Count(d => LicenseTier(d.LicenseType) >= reqTier);

            string statusLabel;
            if (totalCount == 0) statusLabel = "Unavailable";
            else if (availableCount == totalCount) statusLabel = "Available";
            else if (availableCount > 0) statusLabel = "Partially Available";
            else if (assignedCount > 0) statusLabel = "Fully Assigned";
            else if (maintenanceCount > 0) statusLabel = "Under Maintenance";
            else statusLabel = "Unavailable";

            var fitsWeight = cargoWeight <= 0 || c.DefaultCapacityKg >= cargoWeight || catVehicles.Any(v => v.Status == "Available" && v.CapacityKg >= cargoWeight);
            var fitsVol = cargoVolumeM3 <= 0 || defaultVolM3 >= cargoVolumeM3;

            string suitability;
            if (totalCount == 0) suitability = "No Vehicles Registered";
            else if (availableCount == 0) suitability = statusLabel;
            else if (shipment == null) suitability = statusLabel;
            else if (!fitsWeight || !fitsVol) suitability = "Exceeds Capacity";
            else if (compatibleDrivers == 0) suitability = "No Compatible Driver";
            else if (cargoWeight > 0 && c.DefaultCapacityKg <= cargoWeight * 2.5m) suitability = "Optimal Fit";
            else suitability = "Suitable";

            return new
            {
                c.Id,
                c.Name,
                c.RequiredLicenseType,
                c.DefaultCapacityKg,
                defaultVolumeM3 = defaultVolM3,
                dimensions = $"{c.DefaultLengthCm:0} × {c.DefaultWidthCm:0} × {c.DefaultHeightCm:0} cm",
                totalVehiclesCount = totalCount,
                availableVehiclesCount = availableCount,
                assignedVehiclesCount = assignedCount,
                maintenanceVehiclesCount = maintenanceCount,
                statusLabel,
                compatibleDriversAvailable = compatibleDrivers,
                suitability
            };
        });

        return Ok(result);
    }

    [HttpGet("selectable-vehicles")]
    public async Task<IActionResult> GetSelectableVehicles([FromQuery] long? shipmentId, [FromQuery] long? categoryId)
    {
        await EnsureCategoriesSeededAsync();

        Shipment? shipment = null;
        List<ShipmentPackage> shipmentPackages = new();
        if (shipmentId.HasValue)
        {
            shipment = await _db.Shipments.AsNoTracking().FirstOrDefaultAsync(s => s.Id == shipmentId.Value);
            if (shipment != null)
            {
                shipmentPackages = await _db.ShipmentPackages
                    .AsNoTracking()
                    .Where(p => p.ShipmentId == shipment.Id)
                    .ToListAsync();
            }
        }
        var cargoWeight = shipment?.TotalWeightKg ?? 0m;
        var cargoVolumeM3 = shipment != null && shipment.LengthCm.HasValue && shipment.WidthCm.HasValue && shipment.HeightCm.HasValue
            ? (shipment.LengthCm.Value * shipment.WidthCm.Value * shipment.HeightCm.Value) / 1_000_000m * (shipment.PackageCount ?? 1)
            : 0m;

        var categories = await _db.VehicleCategories.AsNoTracking().ToListAsync();
        var vehicles = await _db.Vehicles
            .AsNoTracking()
            .Include(v => v.VehicleCategory)
            .OrderBy(v => v.CapacityKg)
            .ToListAsync();

        var freeDrivers = await _db.Drivers
            .AsNoTracking()
            .Where(d => d.IsActive && d.Status == "Available" &&
                        !_db.ShipmentAssignments.Any(a => a.DriverId == d.Id && a.Status == "Active" && a.ReleasedAtUtc == null))
            .ToListAsync();

        var result = vehicles.Select(v =>
        {
            var resolvedCat = v.VehicleCategory ?? categories.FirstOrDefault(c =>
                c.Name.Equals(v.VehicleType, StringComparison.OrdinalIgnoreCase) ||
                c.Name.Contains(v.VehicleType, StringComparison.OrdinalIgnoreCase));

            var compat = EvaluateFullBookingCompatibility(shipment, v, shipmentPackages);
            var volumeM3 = compat.VehicleVolumeM3;

            var reqLicense = resolvedCat?.RequiredLicenseType ?? RequiredLicenseForVehicle(v);
            var reqTier = LicenseTier(reqLicense);
            var compatibleDriverCount = freeDrivers.Count(d => LicenseTier(d.LicenseType) >= reqTier);

            string suitability;
            if (v.Status != "Available") suitability = "Unavailable";
            else if (!compat.IsCompatible) suitability = "Unsuitable";
            else if (compatibleDriverCount == 0) suitability = "No Compatible Driver";
            else if (compat.RequiredWeightKg > 0 && v.CapacityKg <= compat.RequiredWeightKg * 2.5m) suitability = "Optimal Fit";
            else suitability = "Suitable";

            return new
            {
                v.Id,
                v.RegistrationNumber,
                v.VehicleType,
                vehicleCategoryId = resolvedCat?.Id,
                categoryName = resolvedCat?.Name ?? v.VehicleType,
                requiredLicenseType = reqLicense,
                v.CapacityKg,
                availableVolumeM3 = volumeM3,
                dimensions = v.CargoLengthCm.HasValue && v.CargoWidthCm.HasValue && v.CargoHeightCm.HasValue
                    ? $"{v.CargoLengthCm:0} × {v.CargoWidthCm:0} × {v.CargoHeightCm:0} cm"
                    : "Not specified",
                v.Status,
                compatibleDriversAvailable = compatibleDriverCount,
                suitability,
                isCompatible = compat.IsCompatible && v.Status == "Available",
                totalPackages = compat.TotalPackages,
                placedPackages = compat.PlacedPackages,
                unplacedPackages = compat.UnplacedPackages,
                requiredWeightKg = compat.RequiredWeightKg,
                requiredVolumeM3 = compat.RequiredVolumeM3,
                incompatibilityReasons = compat.Reasons,
                incompatibilitySummary = compat.SummaryMessage
            };
        });

        if (categoryId.HasValue)
        {
            result = result.Where(x => x.vehicleCategoryId == categoryId.Value);
        }

        return Ok(result);
    }

    [HttpGet("match-driver")]
    public async Task<IActionResult> MatchDriver([FromQuery] long vehicleId)
    {
        var vehicle = await _db.Vehicles
            .AsNoTracking()
            .Include(v => v.VehicleCategory)
            .Include(v => v.PrimaryDriver)
            .FirstOrDefaultAsync(v => v.Id == vehicleId);

        if (vehicle == null) return NotFound(new { message = "Vehicle not found." });

        var reqLicense = RequiredLicenseForVehicle(vehicle);
        var reqTier = LicenseTier(reqLicense);

        var freeDrivers = await _db.Drivers
            .AsNoTracking()
            .Where(d => d.IsActive && d.Status == "Available" &&
                        !_db.ShipmentAssignments.Any(a => a.DriverId == d.Id && a.Status == "Active" && a.ReleasedAtUtc == null))
            .OrderBy(d => d.Id)
            .ToListAsync();

        var compatible = freeDrivers
            .Where(d => LicenseTier(d.LicenseType) >= reqTier)
            .Select(d => new
            {
                d.Id,
                d.FullName,
                d.Phone,
                d.LicenseNumber,
                d.LicenseType,
                d.Status,
                isPrimaryForVehicle = vehicle.PrimaryDriverId == d.Id
            })
            .OrderByDescending(d => d.isPrimaryForVehicle)
            .ToList();

        var matched = compatible.FirstOrDefault();
        return Ok(new
        {
            requiredLicenseType = reqLicense,
            matchedReason = matched == null
                ? null
                : matched.isPrimaryForVehicle
                    ? "Primary Assigned Driver"
                    : "Available Compatible Driver",
            matchedDriver = matched,
            compatibleDrivers = compatible
        });
    }

    [HttpPost("auto-assign")]
    public async Task<IActionResult> AutoAssign([FromBody] AutoAssignRequest request)
    {
        await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead);

        var shipment = await _db.Shipments.FirstOrDefaultAsync(s => s.Id == request.ShipmentId);
        if (shipment == null) return NotFound(new { message = "Shipment not found." });

        if (await _db.ShipmentAssignments.AnyAsync(a => a.ShipmentId == shipment.Id && a.Status == "Active" && a.ReleasedAtUtc == null))
            return Conflict(new { message = "Shipment already has an active assignment." });

        var vehicle = await _db.Vehicles
            .Include(v => v.VehicleCategory)
            .FirstOrDefaultAsync(v => v.Id == request.VehicleId);
        if (vehicle == null) return NotFound(new { message = "Vehicle not found." });
        if (vehicle.Status != "Available")
            return Conflict(new { message = $"Vehicle {vehicle.RegistrationNumber} is not available ({vehicle.Status})." });

        var shipmentPackages = await _db.ShipmentPackages
            .AsNoTracking()
            .Where(p => p.ShipmentId == shipment.Id)
            .ToListAsync();

        var compat = EvaluateFullBookingCompatibility(shipment, vehicle, shipmentPackages);
        if (!compat.IsCompatible)
        {
            return BadRequest(new
            {
                message = compat.SummaryMessage,
                totalPackages = compat.TotalPackages,
                placedPackages = compat.PlacedPackages,
                unplacedPackages = compat.UnplacedPackages,
                requiredWeightKg = compat.RequiredWeightKg,
                vehicleCapacityKg = compat.VehicleCapacityKg,
                requiredVolumeM3 = compat.RequiredVolumeM3,
                vehicleVolumeM3 = compat.VehicleVolumeM3,
                reasons = compat.Reasons
            });
        }

        var reqLicense = RequiredLicenseForVehicle(vehicle);
        var reqTier = LicenseTier(reqLicense);

        Driver? driver;
        if (request.DriverId.HasValue)
        {
            driver = await _db.Drivers.FirstOrDefaultAsync(d => d.Id == request.DriverId.Value);
            if (driver == null) return NotFound(new { message = "Selected driver not found." });
            if (!driver.IsActive || driver.Status != "Available")
                return Conflict(new { message = $"Driver {driver.FullName} is not available." });
            if (await _db.ShipmentAssignments.AnyAsync(a => a.DriverId == driver.Id && a.Status == "Active" && a.ReleasedAtUtc == null))
                return Conflict(new { message = $"Driver {driver.FullName} is already assigned to another active shipment." });
            if (LicenseTier(driver.LicenseType) < reqTier)
                return BadRequest(new { message = $"Driver license ({driver.LicenseType}) is incompatible with {reqLicense} required for {vehicle.VehicleType}." });
        }
        else
        {
            var candidates = await _db.Drivers
                .Where(d => d.IsActive && d.Status == "Available" &&
                            !_db.ShipmentAssignments.Any(a => a.DriverId == d.Id && a.Status == "Active" && a.ReleasedAtUtc == null))
                .OrderBy(d => d.Id)
                .ToListAsync();
            driver = candidates.FirstOrDefault(d => d.Id == vehicle.PrimaryDriverId && LicenseTier(d.LicenseType) >= reqTier)
                ?? candidates.FirstOrDefault(d => LicenseTier(d.LicenseType) >= reqTier);
            if (driver == null)
                return Conflict(new { message = $"No available active driver with {reqLicense} or higher license." });
        }

        var assignment = new ShipmentAssignment
        {
            ShipmentId = shipment.Id,
            VehicleId = vehicle.Id,
            DriverId = driver.Id,
            Status = "Active",
            AssignedAtUtc = DateTime.UtcNow
        };

        _db.ShipmentAssignments.Add(assignment);
        vehicle.Status = "InUse";
        vehicle.UpdatedAtUtc = DateTime.UtcNow;
        driver.Status = "OnTrip";
        shipment.Status = "Assigned";

        await _db.SaveChangesAsync();
        await tx.CommitAsync();

        return Ok(new
        {
            assignment.Id,
            shipmentId = shipment.Id,
            trackingNumber = shipment.TrackingNumber,
            vehicleId = vehicle.Id,
            registrationNumber = vehicle.RegistrationNumber,
            driverId = driver.Id,
            driverName = driver.FullName,
            driverPhone = driver.Phone,
            driverLicense = driver.LicenseNumber,
            driverLicenseType = driver.LicenseType,
            status = assignment.Status
        });
    }

    [HttpPost("assignments/{id:long}/release")]
    public async Task<IActionResult> ReleaseAssignment(long id)
    {
        await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead);

        var assignment = await _db.ShipmentAssignments
            .Include(a => a.Vehicle)
            .Include(a => a.Driver)
            .Include(a => a.Shipment)
            .FirstOrDefaultAsync(a => a.Id == id);

        if (assignment == null)
            return NotFound(new { message = "Assignment not found." });

        if (assignment.Status != "Active")
            return Conflict(new { message = "Assignment is already released or completed." });

        assignment.Status = "Released";
        assignment.ReleasedAtUtc = DateTime.UtcNow;

        var otherVehicleActive = await _db.ShipmentAssignments
            .AnyAsync(a => a.Id != assignment.Id && a.VehicleId == assignment.VehicleId && a.Status == "Active" && a.ReleasedAtUtc == null);
        if (!otherVehicleActive && assignment.Vehicle.Status != "Maintenance")
        {
            assignment.Vehicle.Status = "Available";
            assignment.Vehicle.UpdatedAtUtc = DateTime.UtcNow;
        }

        var otherDriverActive = await _db.ShipmentAssignments
            .AnyAsync(a => a.Id != assignment.Id && a.DriverId == assignment.DriverId && a.Status == "Active" && a.ReleasedAtUtc == null);
        if (!otherDriverActive && assignment.Driver.IsActive)
        {
            assignment.Driver.Status = "Available";
        }

        if (assignment.Shipment.Status == "Assigned")
        {
            assignment.Shipment.Status = "Confirmed";
        }

        await _db.SaveChangesAsync();
        await tx.CommitAsync();

        return Ok(new
        {
            assignment.Id,
            status = assignment.Status,
            vehicleStatus = assignment.Vehicle.Status,
            driverStatus = assignment.Driver.Status
        });
    }
}

public sealed class AssignPrimaryDriverRequest
{
    public long? DriverId { get; set; }
}

public sealed class AutoAssignRequest
{
    public long ShipmentId { get; set; }
    public long VehicleId { get; set; }
    public long? DriverId { get; set; }
}

public sealed class CreateVehicleRequest
{
    public string RegistrationNumber { get; set; } = "";
    public string VehicleType { get; set; } = "";
    public long? VehicleCategoryId { get; set; }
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
    public string? LicenseType { get; set; }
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