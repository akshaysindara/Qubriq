using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Qubriq.API.Data;
using Qubriq.API.DTOs.LoadOptimization;
using Qubriq.API.Models;
using Qubriq.API.Services.LoadOptimization;

namespace Qubriq.API.Controllers;

[ApiController]
[Route("api/load-optimization")]
[Authorize(Roles = "Admin,OperationsDispatcher")]
public sealed class LoadOptimizationController : ControllerBase
{
    private const string RequiredPermission = "fleet.load_optimization.run";

    private readonly QubriqDbContext _db;
    private readonly ILoadOptimizationService _optimizationService;

    public LoadOptimizationController(
        QubriqDbContext db,
        ILoadOptimizationService optimizationService)
    {
        _db = db;
        _optimizationService = optimizationService;
    }

    private long? UserId()
    {
        var value = User.FindFirst("sub")?.Value
            ?? User.FindFirst(ClaimTypes.NameIdentifier)?.Value;

        return long.TryParse(value, out var id) ? id : null;
    }

    private async Task<bool> Allowed()
    {
        var id = UserId();

        if (!id.HasValue)
            return false;

        var activeUser = await _db.Users
            .AnyAsync(x => x.Id == id.Value && x.IsActive);

        if (!activeUser)
            return false;

        return await _db.UserRoles
            .Where(x => x.UserId == id.Value)
            .Join(
                _db.RolePermissions,
                userRole => userRole.RoleId,
                rolePermission => rolePermission.RoleId,
                (_, rolePermission) => rolePermission)
            .AnyAsync(x =>
                x.IsAllowed &&
                x.Permission.Code == RequiredPermission);
    }

    private async Task<IActionResult?> CheckPermission()
    {
        return await Allowed() ? null : Forbid();
    }

    private static List<object> MapShipmentPackages(Shipment shipment, int stopSequence)
    {
        if (shipment.Packages != null && shipment.Packages.Count > 0)
        {
            return shipment.Packages
                .OrderBy(p => p.Id)
                .Select(p => (object)new
                {
                    id = p.Id,
                    shipmentId = shipment.Id,
                    trackingNumber = shipment.TrackingNumber,
                    origin = shipment.Origin,
                    destination = shipment.Destination,
                    stopSequence,
                    description = string.IsNullOrWhiteSpace(p.Description)
                        ? $"{shipment.TrackingNumber} — {shipment.CargoName ?? "Cargo"}"
                        : $"{shipment.TrackingNumber} — {p.Description}",
                    packageCode = p.PackageCode ?? shipment.TrackingNumber,
                    category = p.Category ?? shipment.CargoCategory ?? "General",
                    quantity = Math.Max(1, p.Quantity),
                    lengthCm = p.LengthCm,
                    widthCm = p.WidthCm,
                    heightCm = p.HeightCm,
                    weightKg = p.WeightKg,
                    isFragile = p.IsFragile
                })
                .ToList();
        }

        var qty = Math.Max(1, shipment.PackageCount ?? 1);
        var totalWt = shipment.TotalWeightKg ?? 1m;
        var unitWt = Math.Round(totalWt / qty, 2);

        return new List<object>
        {
            new
            {
                id = -shipment.Id,
                shipmentId = shipment.Id,
                trackingNumber = shipment.TrackingNumber,
                origin = shipment.Origin,
                destination = shipment.Destination,
                stopSequence,
                description = $"{shipment.TrackingNumber} — {shipment.CargoName ?? "Cargo"}",
                packageCode = shipment.TrackingNumber,
                category = shipment.CargoCategory ?? "General",
                quantity = qty,
                lengthCm = shipment.LengthCm ?? 100m,
                widthCm = shipment.WidthCm ?? 100m,
                heightCm = shipment.HeightCm ?? 100m,
                weightKg = unitWt > 0 ? unitWt : 1m,
                isFragile = shipment.IsFragile ?? false
            }
        };
    }

    // Manual / consolidated optimization endpoint.
    [HttpPost("optimize")]
    public async Task<IActionResult> Optimize(
        [FromBody] LoadOptimizationRequest request)
    {
        var denied = await CheckPermission();
        if (denied != null)
            return denied;

        try
        {
            return Ok(_optimizationService.Optimize(request));
        }
        catch (ArgumentException ex)
        {
            return BadRequest(new { message = ex.Message });
        }
    }

    // Lists all saved optimization runs across the fleet from MySQL.
    [HttpGet("runs")]
    public async Task<IActionResult> GetAllRuns()
    {
        var denied = await CheckPermission();
        if (denied != null)
            return denied;

        var runs = await _db.OptimizationRuns
            .AsNoTracking()
            .OrderByDescending(x => x.CreatedAtUtc)
            .Take(50)
            .Select(x => new
            {
                id = x.Id,
                shipmentId = x.ShipmentId,
                trackingNumber = x.Shipment.TrackingNumber,
                origin = x.Shipment.Origin,
                destination = x.Shipment.Destination,
                vehicleId = x.VehicleId,
                registrationNumber = x.Vehicle.RegistrationNumber,
                algorithm = x.Algorithm,
                status = x.Status,
                isFeasible = x.IsFeasible,
                totalPackages = x.TotalPackages,
                placedPackages = x.PlacedPackages,
                unplacedPackages = x.UnplacedPackages,
                totalWeightKg = x.TotalWeightKg,
                usedWeightKg = x.UsedWeightKg,
                volumeUtilizationPercent = x.VolumeUtilizationPercent,
                weightUtilizationPercent = x.WeightUtilizationPercent,
                createdAtUtc = x.CreatedAtUtc
            })
            .ToListAsync();

        return Ok(runs);
    }

    // Persists a manual/consolidated 3D optimization run directly to MySQL.
    [HttpPost("shipments/{shipmentId:long}/vehicles/{vehicleId:long}/runs")]
    public async Task<IActionResult> SaveShipmentRun(
        long shipmentId,
        long vehicleId,
        [FromBody] SaveOptimizationRunRequest request)
    {
        var denied = await CheckPermission();
        if (denied != null)
            return denied;

        var userId = UserId();
        if (!userId.HasValue)
            return Forbid();

        var assignment = await _db.ShipmentAssignments
            .Include(x => x.Shipment)
                .ThenInclude(x => x.Packages)
            .Include(x => x.Vehicle)
            .FirstOrDefaultAsync(x =>
                x.ShipmentId == shipmentId &&
                x.VehicleId == vehicleId &&
                x.Status == "Active");

        if (assignment == null)
            return NotFound(new { message = "Active shipment-vehicle assignment not found." });

        var vehicle = assignment.Vehicle;
        var shipment = assignment.Shipment;

        LoadOptimizationResponse? snapshot = null;
        if (!string.IsNullOrWhiteSpace(request.ResultSnapshotJson))
        {
            try
            {
                snapshot = JsonSerializer.Deserialize<LoadOptimizationResponse>(
                    request.ResultSnapshotJson,
                    new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
            }
            catch
            {
                snapshot = null;
            }
        }

        var fallbackPackage = shipment.Packages.OrderBy(p => p.Id).FirstOrDefault();
        if (fallbackPackage == null && (snapshot?.Placements?.Count > 0 || snapshot?.UnplacedItems?.Count > 0))
        {
            fallbackPackage = new ShipmentPackage
            {
                ShipmentId = shipment.Id,
                PackageCode = shipment.TrackingNumber,
                Description = shipment.CargoName ?? $"Cargo ({shipment.TrackingNumber})",
                Category = shipment.CargoCategory,
                Quantity = Math.Max(1, shipment.PackageCount ?? 1),
                LengthCm = shipment.LengthCm ?? 100m,
                WidthCm = shipment.WidthCm ?? 100m,
                HeightCm = shipment.HeightCm ?? 100m,
                WeightKg = shipment.TotalWeightKg ?? 1m,
                IsFragile = shipment.IsFragile ?? false
            };
            _db.ShipmentPackages.Add(fallbackPackage);
            await _db.SaveChangesAsync();
        }

        var run = new OptimizationRun
        {
            ShipmentId = shipmentId,
            VehicleId = vehicleId,
            CreatedByUserId = userId.Value,
            Algorithm = "ExtremePoint3D-Heuristic",
            Status = string.IsNullOrWhiteSpace(request.Status) ? "Feasible" : request.Status,
            IsFeasible = snapshot?.IsFeasible ?? !string.Equals(request.Status, "Partial", StringComparison.OrdinalIgnoreCase),

            VehicleLengthCm = vehicle.CargoLengthCm ?? 1000m,
            VehicleWidthCm = vehicle.CargoWidthCm ?? 250m,
            VehicleHeightCm = vehicle.CargoHeightCm ?? 250m,
            VehicleCapacityKg = vehicle.CapacityKg,

            TotalPackages = request.TotalPackages,
            PlacedPackages = request.PlacedPackages,
            UnplacedPackages = Math.Max(0, request.TotalPackages - request.PlacedPackages),

            TotalWeightKg = request.TotalWeightKg,
            UsedWeightKg = snapshot?.PlacedCargoWeightKg ?? request.TotalWeightKg,
            WeightUtilizationPercent = request.WeightUtilizationPercent,
            VolumeUtilizationPercent = request.VolumeUtilizationPercent,

            Warnings = JsonSerializer.Serialize(snapshot?.Warnings ?? new List<string>()),
            CreatedAtUtc = DateTime.UtcNow
        };

        if (fallbackPackage != null && snapshot != null)
        {
            foreach (var item in snapshot.Placements ?? new List<PackagePlacementDto>())
            {
                run.Placements.Add(new PackagePlacement
                {
                    ShipmentPackageId = fallbackPackage.Id,
                    UnitNumber = item.UnitNumber,
                    PackageDescription = item.Description ?? fallbackPackage.Description,
                    LengthCm = item.LengthCm,
                    WidthCm = item.WidthCm,
                    HeightCm = item.HeightCm,
                    WeightKg = item.WeightKg,
                    IsFragile = item.IsFragile,
                    PlacementStatus = "Placed",
                    X = item.X,
                    Y = item.Y,
                    Z = item.Z,
                    Orientation = item.Orientation ?? "Default"
                });
            }

            foreach (var item in snapshot.UnplacedItems ?? new List<UnplacedPackageDto>())
            {
                run.Placements.Add(new PackagePlacement
                {
                    ShipmentPackageId = fallbackPackage.Id,
                    UnitNumber = item.UnitNumber,
                    PackageDescription = item.Description ?? fallbackPackage.Description,
                    LengthCm = fallbackPackage.LengthCm,
                    WidthCm = fallbackPackage.WidthCm,
                    HeightCm = fallbackPackage.HeightCm,
                    WeightKg = item.WeightKg,
                    IsFragile = fallbackPackage.IsFragile,
                    PlacementStatus = "Unplaced",
                    X = null,
                    Y = null,
                    Z = null,
                    Orientation = null,
                    UnplacedReason = item.Reason ?? "No valid placement."
                });
            }
        }

        _db.OptimizationRuns.Add(run);
        await _db.SaveChangesAsync();

        // Automatically generate E-Way Bill on 3D cargo load approval
        var compliance = await _db.ComplianceRecords
            .FirstOrDefaultAsync(c => c.ShipmentId == shipmentId);
        if (compliance != null && !compliance.IsEwayBillRegistered)
        {
            var nowUtc = DateTime.UtcNow;
            compliance.EwayBillNumber = $"EWB{nowUtc:yyyyMMdd}{Random.Shared.Next(1000, 9999)}";
            compliance.GeneratedAtUtc = nowUtc;
            compliance.ValidUntilUtc = nowUtc.AddDays(3);
            compliance.VehicleNumber = vehicle.RegistrationNumber;
            compliance.DocumentNumber = shipment.TrackingNumber;
            compliance.DocumentDateUtc = shipment.CreatedAtUtc;
            compliance.IsEwayBillRegistered = true;
            compliance.ComplianceStatus = "E-Way Bill Generated (Auto)";
            compliance.UpdatedAtUtc = nowUtc;

            _db.AuditLogs.Add(new AuditLog
            {
                UserId = UserId(),
                Action = "EWAY_GENERATED",
                EntityType = "Compliance",
                EntityId = shipmentId.ToString(),
                Details = $"Auto-generated E-Way Bill {compliance.EwayBillNumber} on 3D load approval for {shipment.TrackingNumber}.",
                CreatedAtUtc = nowUtc
            });

            await _db.SaveChangesAsync();
        }

        return Ok(new
        {
            id = run.Id,
            optimizationRunId = run.Id,
            shipmentId = run.ShipmentId,
            vehicleId = run.VehicleId,
            createdAtUtc = run.CreatedAtUtc
        });
    }

    // Lists shipments that have a currently active vehicle assignment, including all consolidated bookings.
    [HttpGet("assigned-shipments")]
    public async Task<IActionResult> GetAssignedShipments()
    {
        var denied = await CheckPermission();
        if (denied != null)
            return denied;

        var assignments = await _db.ShipmentAssignments
            .AsNoTracking()
            .Where(x =>
                x.Status == "Active" &&
                x.ReleasedAtUtc == null)
            .Include(x => x.Shipment)
                .ThenInclude(x => x.Packages)
            .Include(x => x.Vehicle)
            .OrderByDescending(x => x.AssignedAtUtc)
            .ToListAsync();

        var assignmentIds = assignments.Select(a => a.Id).ToList();

        var consolidations = await _db.ShipmentConsolidations
            .AsNoTracking()
            .Where(c => assignmentIds.Contains(c.PrimaryShipmentAssignmentId))
            .Include(c => c.ConsolidatedShipment)
                .ThenInclude(s => s.Packages)
            .OrderBy(c => c.StopSequence)
            .ToListAsync();

        var result = assignments.Select(x =>
        {
            var childLinks = consolidations
                .Where(c => c.PrimaryShipmentAssignmentId == x.Id)
                .OrderBy(c => c.StopSequence)
                .ToList();

            var orderedShipments = new List<(Shipment Shipment, int StopSeq)>
            {
                (x.Shipment, 1)
            };

            foreach (var child in childLinks)
            {
                orderedShipments.Add((child.ConsolidatedShipment, child.StopSequence + 1));
            }

            // LIFO loading order: final stop loaded deepest first
            var lifoPackages = orderedShipments
                .OrderByDescending(entry => entry.StopSeq)
                .SelectMany(entry => MapShipmentPackages(entry.Shipment, entry.StopSeq))
                .ToList();

            var consolidatedBookings = orderedShipments
                .Select(entry => new
                {
                    shipmentId = entry.Shipment.Id,
                    bookingId = entry.Shipment.TrackingNumber,
                    origin = entry.Shipment.Origin,
                    destination = entry.Shipment.Destination,
                    cargoName = entry.Shipment.CargoName,
                    cargoCategory = entry.Shipment.CargoCategory,
                    packageCount = entry.Shipment.PackageCount ?? 1,
                    weightKg = entry.Shipment.TotalWeightKg ?? 0m,
                    lengthCm = entry.Shipment.LengthCm,
                    widthCm = entry.Shipment.WidthCm,
                    heightCm = entry.Shipment.HeightCm,
                    isFragile = entry.Shipment.IsFragile ?? false,
                    status = entry.Shipment.Status,
                    stopSequence = entry.StopSeq,
                    isPrimary = entry.Shipment.Id == x.ShipmentId
                })
                .ToList();

            return new
            {
                assignmentId = x.Id,
                shipmentId = x.ShipmentId,
                trackingNumber = x.Shipment.TrackingNumber,
                origin = x.Shipment.Origin,
                destination = x.Shipment.Destination,
                shipmentStatus = x.Shipment.Status,

                vehicleId = x.VehicleId,
                registrationNumber = x.Vehicle.RegistrationNumber,
                vehicleType = x.Vehicle.VehicleType,
                capacityKg = x.Vehicle.CapacityKg,
                lengthCm = x.Vehicle.CargoLengthCm,
                widthCm = x.Vehicle.CargoWidthCm,
                heightCm = x.Vehicle.CargoHeightCm,

                consolidatedBookings,
                packages = lifoPackages
            };
        }).ToList();

        return Ok(result);
    }

    // Runs the optimizer against actual primary + consolidated shipment package records.
    [HttpPost("shipments/{shipmentId:long}/vehicles/{vehicleId:long}/optimize")]
    public async Task<IActionResult> OptimizeShipment(
        long shipmentId,
        long vehicleId)
    {
        var denied = await CheckPermission();
        if (denied != null)
            return denied;

        var userId = UserId();
        if (!userId.HasValue)
            return Forbid();

        var assignment = await _db.ShipmentAssignments
            .Include(x => x.Shipment)
                .ThenInclude(x => x.Packages)
            .Include(x => x.Vehicle)
            .FirstOrDefaultAsync(x =>
                x.ShipmentId == shipmentId &&
                x.VehicleId == vehicleId &&
                x.Status == "Active" &&
                x.ReleasedAtUtc == null);

        if (assignment == null)
        {
            return BadRequest(new
            {
                message = "No active assignment exists between this shipment and vehicle."
            });
        }

        var vehicle = assignment.Vehicle;

        if (vehicle.CargoLengthCm is null ||
            vehicle.CargoWidthCm is null ||
            vehicle.CargoHeightCm is null ||
            vehicle.CargoLengthCm <= 0 ||
            vehicle.CargoWidthCm <= 0 ||
            vehicle.CargoHeightCm <= 0 ||
            vehicle.CapacityKg <= 0)
        {
            return BadRequest(new
            {
                message = "The assigned vehicle is missing valid cargo dimensions or payload capacity. Update the vehicle in Fleet Management."
            });
        }

        var childLinks = await _db.ShipmentConsolidations
            .Where(c => c.PrimaryShipmentAssignmentId == assignment.Id)
            .Include(c => c.ConsolidatedShipment)
                .ThenInclude(s => s.Packages)
            .OrderByDescending(c => c.StopSequence)
            .ToListAsync();

        var allShipmentsLifo = childLinks
            .Select(c => c.ConsolidatedShipment)
            .Append(assignment.Shipment)
            .ToList();

        var packageGroups = new List<ShipmentPackage>();
        foreach (var shp in allShipmentsLifo)
        {
            if (shp.Packages != null && shp.Packages.Count > 0)
            {
                packageGroups.AddRange(shp.Packages.OrderBy(p => p.Id));
            }
            else
            {
                var qty = Math.Max(1, shp.PackageCount ?? 1);
                var totalWt = shp.TotalWeightKg ?? 1m;
                var synthetic = new ShipmentPackage
                {
                    ShipmentId = shp.Id,
                    PackageCode = shp.TrackingNumber,
                    Description = $"{shp.TrackingNumber} — {shp.CargoName ?? "Cargo"}",
                    Category = shp.CargoCategory,
                    Quantity = qty,
                    LengthCm = shp.LengthCm ?? 100m,
                    WidthCm = shp.WidthCm ?? 100m,
                    HeightCm = shp.HeightCm ?? 100m,
                    WeightKg = Math.Max(0.01m, Math.Round(totalWt / qty, 2)),
                    IsFragile = shp.IsFragile ?? false
                };
                _db.ShipmentPackages.Add(synthetic);
                packageGroups.Add(synthetic);
            }
        }

        if (_db.ChangeTracker.HasChanges())
        {
            await _db.SaveChangesAsync();
        }

        if (packageGroups.Any(x =>
            x.Quantity < 1 ||
            x.LengthCm <= 0 ||
            x.WidthCm <= 0 ||
            x.HeightCm <= 0 ||
            x.WeightKg <= 0))
        {
            return BadRequest(new
            {
                message = "One or more shipment package records have invalid quantity, dimensions or weight."
            });
        }

        var request = new LoadOptimizationRequest
        {
            VehicleLengthCm = vehicle.CargoLengthCm.Value,
            VehicleWidthCm = vehicle.CargoWidthCm.Value,
            VehicleHeightCm = vehicle.CargoHeightCm.Value,
            MaxPayloadKg = vehicle.CapacityKg,

            Packages = packageGroups.Select(x => new PackageInputDto
            {
                PackageId = x.Id.ToString(),
                Description = x.Description,
                LengthCm = x.LengthCm,
                WidthCm = x.WidthCm,
                HeightCm = x.HeightCm,
                WeightKg = x.WeightKg,
                Quantity = x.Quantity,
                IsFragile = x.IsFragile
            }).ToList()
        };

        LoadOptimizationResponse result;

        try
        {
            result = _optimizationService.Optimize(request);
        }
        catch (ArgumentException ex)
        {
            return BadRequest(new { message = ex.Message });
        }

        var packageLookup = packageGroups.ToDictionary(x => x.Id);

        var run = new OptimizationRun
        {
            ShipmentId = shipmentId,
            VehicleId = vehicleId,
            CreatedByUserId = userId.Value,
            Algorithm = "ExtremePoint3D-Heuristic",
            Status = result.Status,
            IsFeasible = result.IsFeasible,

            VehicleLengthCm = vehicle.CargoLengthCm.Value,
            VehicleWidthCm = vehicle.CargoWidthCm.Value,
            VehicleHeightCm = vehicle.CargoHeightCm.Value,
            VehicleCapacityKg = vehicle.CapacityKg,

            TotalPackages = result.TotalPackages,
            PlacedPackages = result.PlacedPackages,
            UnplacedPackages = result.UnplacedPackages,

            TotalWeightKg = result.TotalCargoWeightKg,
            UsedWeightKg = result.PlacedCargoWeightKg,
            WeightUtilizationPercent = result.PayloadUtilizationPercent,
            VolumeUtilizationPercent = result.VolumeUtilizationPercent,

            Warnings = JsonSerializer.Serialize(result.Warnings),
            CreatedAtUtc = DateTime.UtcNow
        };

        foreach (var item in result.Placements)
        {
            if (!long.TryParse(item.PackageId, out var packageId) ||
                !packageLookup.TryGetValue(packageId, out var sourcePackage))
            {
                return BadRequest(new
                {
                    message = "The optimizer returned a package ID that does not belong to this shipment."
                });
            }

            run.Placements.Add(new PackagePlacement
            {
                ShipmentPackageId = sourcePackage.Id,
                UnitNumber = item.UnitNumber,
                PackageDescription = item.Description ?? sourcePackage.Description,

                LengthCm = item.LengthCm,
                WidthCm = item.WidthCm,
                HeightCm = item.HeightCm,
                WeightKg = item.WeightKg,
                IsFragile = item.IsFragile,

                PlacementStatus = "Placed",
                X = item.X,
                Y = item.Y,
                Z = item.Z,
                Orientation = item.Orientation
            });
        }

        foreach (var item in result.UnplacedItems)
        {
            if (!long.TryParse(item.PackageId, out var packageId) ||
                !packageLookup.TryGetValue(packageId, out var sourcePackage))
            {
                return BadRequest(new
                {
                    message = "The optimizer returned an unplaced package ID that does not belong to this shipment."
                });
            }

            run.Placements.Add(new PackagePlacement
            {
                ShipmentPackageId = sourcePackage.Id,
                UnitNumber = item.UnitNumber,
                PackageDescription = item.Description ?? sourcePackage.Description,

                LengthCm = sourcePackage.LengthCm,
                WidthCm = sourcePackage.WidthCm,
                HeightCm = sourcePackage.HeightCm,
                WeightKg = item.WeightKg,
                IsFragile = sourcePackage.IsFragile,

                PlacementStatus = "Unplaced",
                X = null,
                Y = null,
                Z = null,
                Orientation = null,
                UnplacedReason = item.Reason
            });
        }

        await using var transaction = await _db.Database.BeginTransactionAsync();

        try
        {
            _db.OptimizationRuns.Add(run);
            await _db.SaveChangesAsync();
            await transaction.CommitAsync();
        }
        catch
        {
            await transaction.RollbackAsync();
            throw;
        }

        return Ok(new
        {
            optimizationRunId = run.Id,
            shipmentId = run.ShipmentId,
            vehicleId = run.VehicleId,
            createdAtUtc = run.CreatedAtUtc,
            result
        });
    }

    [HttpGet("shipments/{shipmentId:long}/runs")]
    public async Task<IActionResult> GetShipmentRuns(long shipmentId)
    {
        var denied = await CheckPermission();
        if (denied != null)
            return denied;

        var exists = await _db.Shipments
            .AnyAsync(x => x.Id == shipmentId);

        if (!exists)
            return NotFound(new { message = "Shipment not found." });

        var runs = await _db.OptimizationRuns
            .AsNoTracking()
            .Where(x => x.ShipmentId == shipmentId)
            .OrderByDescending(x => x.CreatedAtUtc)
            .Select(x => new
            {
                id = x.Id,
                shipmentId = x.ShipmentId,
                vehicleId = x.VehicleId,
                vehicleRegistration = x.Vehicle.RegistrationNumber,
                algorithm = x.Algorithm,
                status = x.Status,
                isFeasible = x.IsFeasible,
                totalPackages = x.TotalPackages,
                placedPackages = x.PlacedPackages,
                unplacedPackages = x.UnplacedPackages,
                totalWeightKg = x.TotalWeightKg,
                usedWeightKg = x.UsedWeightKg,
                volumeUtilizationPercent = x.VolumeUtilizationPercent,
                weightUtilizationPercent = x.WeightUtilizationPercent,
                createdAtUtc = x.CreatedAtUtc
            })
            .ToListAsync();

        return Ok(runs);
    }

    // Reconstructs the same response shape consumed by LoadScene3D.
    [HttpGet("runs/{runId:long}")]
    public async Task<IActionResult> GetRun(long runId)
    {
        var denied = await CheckPermission();
        if (denied != null)
            return denied;

        var run = await _db.OptimizationRuns
            .AsNoTracking()
            .Include(x => x.Placements)
            .FirstOrDefaultAsync(x => x.Id == runId);

        if (run == null)
            return NotFound(new { message = "Optimization run not found." });

        var placed = run.Placements
            .Where(x => x.PlacementStatus == "Placed")
            .Select(x => new PackagePlacementDto
            {
                PackageId = x.ShipmentPackageId.ToString(),
                Description = x.PackageDescription,
                UnitNumber = x.UnitNumber,
                X = x.X ?? 0,
                Y = x.Y ?? 0,
                Z = x.Z ?? 0,
                LengthCm = x.LengthCm,
                WidthCm = x.WidthCm,
                HeightCm = x.HeightCm,
                WeightKg = x.WeightKg,
                IsFragile = x.IsFragile,
                Orientation = x.Orientation ?? ""
            })
            .ToList();

        var unplaced = run.Placements
            .Where(x => x.PlacementStatus == "Unplaced")
            .Select(x => new UnplacedPackageDto
            {
                PackageId = x.ShipmentPackageId.ToString(),
                Description = x.PackageDescription,
                UnitNumber = x.UnitNumber,
                WeightKg = x.WeightKg,
                Reason = x.UnplacedReason ?? "No valid placement."
            })
            .ToList();

        List<string> warnings;

        try
        {
            warnings = string.IsNullOrWhiteSpace(run.Warnings)
                ? new List<string>()
                : JsonSerializer.Deserialize<List<string>>(run.Warnings)
                    ?? new List<string>();
        }
        catch (JsonException)
        {
            warnings = new List<string>
            {
                "Warnings could not be read from this saved optimization run."
            };
        }

        var response = new LoadOptimizationResponse
        {
            IsFeasible = run.IsFeasible,
            Status = run.Status,

            Vehicle = new VehicleSpaceDto
            {
                LengthCm = run.VehicleLengthCm,
                WidthCm = run.VehicleWidthCm,
                HeightCm = run.VehicleHeightCm,
                MaxPayloadKg = run.VehicleCapacityKg,
                UsedVolumeCm3 =
                    run.VehicleLengthCm *
                    run.VehicleWidthCm *
                    run.VehicleHeightCm *
                    run.VolumeUtilizationPercent / 100m,
                TotalVolumeCm3 =
                    run.VehicleLengthCm *
                    run.VehicleWidthCm *
                    run.VehicleHeightCm
            },

            TotalPackages = run.TotalPackages,
            PlacedPackages = run.PlacedPackages,
            UnplacedPackages = run.UnplacedPackages,

            TotalCargoWeightKg = run.TotalWeightKg,
            PlacedCargoWeightKg = run.UsedWeightKg,
            RemainingPayloadKg = run.VehicleCapacityKg - run.UsedWeightKg,

            VolumeUtilizationPercent = run.VolumeUtilizationPercent,
            PayloadUtilizationPercent = run.WeightUtilizationPercent,

            Placements = placed,
            UnplacedItems = unplaced,
            Warnings = warnings
        };

        return Ok(new
        {
            optimizationRunId = run.Id,
            shipmentId = run.ShipmentId,
            vehicleId = run.VehicleId,
            createdAtUtc = run.CreatedAtUtc,
            result = response
        });
    }
}

public sealed class SaveOptimizationRunRequest
{
    public string Status { get; set; } = "Feasible";
    public int PlacedPackages { get; set; }
    public int TotalPackages { get; set; }
    public decimal TotalWeightKg { get; set; }
    public decimal VolumeUtilizationPercent { get; set; }
    public decimal WeightUtilizationPercent { get; set; }
    public string? ResultSnapshotJson { get; set; }
}