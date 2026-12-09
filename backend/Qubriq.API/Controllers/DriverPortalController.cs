using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Qubriq.API.Data;
using Qubriq.API.Models;

namespace Qubriq.API.Controllers;

[ApiController]
public class DriverPortalController : ControllerBase
{
    private readonly QubriqDbContext _db;
    private readonly PasswordHasher<User> _passwordHasher = new();

    public DriverPortalController(QubriqDbContext db)
    {
        _db = db;
    }

    public sealed class DriverSignupRequest
    {
        public string FullName { get; set; } = string.Empty;
        public string Email { get; set; } = string.Empty;
        public string PhoneNumber { get; set; } = string.Empty;
        public string LicenseNumber { get; set; } = string.Empty;
        public string LicenseType { get; set; } = "LMV-Cargo";
        public string Password { get; set; } = string.Empty;
    }

    [AllowAnonymous]
    [HttpPost("/api/auth/register/driver")]
    public async Task<IActionResult> RegisterDriver([FromBody] DriverSignupRequest request, CancellationToken ct)
    {
        var fullName = request.FullName?.Trim() ?? "";
        var email = request.Email?.Trim().ToLowerInvariant() ?? "";
        var phone = request.PhoneNumber?.Trim() ?? "";
        var licenseNo = request.LicenseNumber?.Trim().ToUpperInvariant() ?? "";
        var licenseType = string.IsNullOrWhiteSpace(request.LicenseType) ? "LMV-Cargo" : request.LicenseType.Trim();

        if (fullName.Length < 2 || string.IsNullOrWhiteSpace(email) || string.IsNullOrWhiteSpace(phone) || string.IsNullOrWhiteSpace(licenseNo))
            return BadRequest(new { message = "Full name, email, phone number, and license number are required." });

        if (string.IsNullOrWhiteSpace(request.Password) || request.Password.Length < 12)
            return BadRequest(new { message = "Password must be at least 12 characters." });

        if (await _db.Users.AnyAsync(u => u.Email == email, ct))
            return Conflict(new { message = "An account with this email already exists." });

        var role = await _db.Roles.FirstOrDefaultAsync(r => r.Name == "ShipmentRecipient", ct);
        if (role == null)
            return StatusCode(500, new { message = "ShipmentRecipient role not found." });

        var user = new User
        {
            FullName = fullName,
            Email = email,
            PhoneNumber = phone,
            IsActive = true,
            EmailVerified = true,
            RecipientType = "DeliveryPersonnel",
            CreatedAtUtc = DateTime.UtcNow,
            UpdatedAtUtc = DateTime.UtcNow
        };
        user.PasswordHash = _passwordHasher.HashPassword(user, request.Password);

        _db.Users.Add(user);
        await _db.SaveChangesAsync(ct);

        _db.UserRoles.Add(new UserRole
        {
            UserId = user.Id,
            RoleId = role.Id,
            AssignedAtUtc = DateTime.UtcNow
        });

        var existingDriver = await _db.Drivers.FirstOrDefaultAsync(d => d.LicenseNumber == licenseNo, ct);
        if (existingDriver != null)
        {
            existingDriver.UserId = user.Id;
            existingDriver.FullName = fullName;
            existingDriver.Phone = phone;
            existingDriver.LicenseType = licenseType;
            existingDriver.IsActive = true;
        }
        else
        {
            _db.Drivers.Add(new Driver
            {
                FullName = fullName,
                Phone = phone,
                LicenseNumber = licenseNo,
                LicenseType = licenseType,
                Status = "Available",
                IsActive = true,
                UserId = user.Id
            });
        }

        await _db.SaveChangesAsync(ct);
        return Ok(new { message = "Driver account created. You can now sign in.", userId = user.Id });
    }

    [Authorize(Roles = "ShipmentRecipient")]
    [HttpGet("/api/driver/portal")]
    public async Task<IActionResult> GetDriverPortal(CancellationToken ct)
    {
        var sub = User.FindFirst("sub")?.Value ?? User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
        if (!long.TryParse(sub, out var userId)) return Unauthorized();

        var driver = await _db.Drivers.AsNoTracking().FirstOrDefaultAsync(d => d.UserId == userId, ct);
        if (driver == null)
            return Ok(new { driver = (object?)null, tasks = Array.Empty<object>(), routes = Array.Empty<object>(), ewayBills = Array.Empty<object>() });

        var assignments = await _db.ShipmentAssignments
            .AsNoTracking()
            .Where(a => a.DriverId == driver.Id)
            .OrderByDescending(a => a.AssignedAtUtc)
            .ToListAsync(ct);

        var shipmentIds = assignments.Select(a => a.ShipmentId).Distinct().ToList();
        var vehicleIds = assignments.Select(a => a.VehicleId).Distinct().ToList();

        var shipments = await _db.Shipments.AsNoTracking().Where(s => shipmentIds.Contains(s.Id)).ToDictionaryAsync(s => s.Id, ct);
        var vehicles = await _db.Vehicles.AsNoTracking().Where(v => vehicleIds.Contains(v.Id)).ToDictionaryAsync(v => v.Id, ct);

        var tasks = assignments.Select(a =>
        {
            shipments.TryGetValue(a.ShipmentId, out var s);
            vehicles.TryGetValue(a.VehicleId, out var v);
            return new
            {
                assignmentId = a.Id,
                shipmentId = a.ShipmentId,
                trackingNumber = s?.TrackingNumber ?? "—",
                origin = s?.Origin ?? "—",
                destination = s?.Destination ?? "—",
                cargoName = s?.CargoName ?? "Cargo",
                weightKg = s?.TotalWeightKg ?? 0m,
                shipmentStatus = s?.Status ?? "Assigned",
                assignmentStatus = a.Status,
                vehicleRegistration = v?.RegistrationNumber ?? "—",
                assignedAtUtc = a.AssignedAtUtc
            };
        }).ToList();

        var assignmentIds = assignments.Select(a => a.Id).ToList();
        var routes = await _db.RoutePlans
            .AsNoTracking()
            .Include(r => r.Legs)
            .Where(r => assignmentIds.Contains(r.ShipmentAssignmentId))
            .OrderByDescending(r => r.ApprovedAtUtc)
            .Select(r => new
            {
                r.Id,
                r.RouteCode,
                r.CorridorType,
                r.TotalDistanceKm,
                r.EstimatedDurationMinutes,
                r.Status,
                legs = r.Legs.OrderBy(l => l.Id).Select(l => new
                {
                    l.Id,
                    l.FromHub,
                    l.ToHub,
                    l.DistanceKm
                }).ToList()
            })
            .ToListAsync(ct);

        var ewayBills = await _db.ComplianceRecords
            .AsNoTracking()
            .Where(c => shipmentIds.Contains(c.ShipmentId))
            .OrderByDescending(c => c.UpdatedAtUtc)
            .Select(c => new
            {
                c.Id,
                c.ShipmentId,
                c.TrackingNumber,
                c.EwayBillNumber,
                c.ComplianceStatus,
                c.IsEwayBillRegistered,
                c.VehicleNumber,
                c.Origin,
                c.Destination,
                c.GeneratedAtUtc,
                c.ValidUntilUtc
            })
            .ToListAsync(ct);

        return Ok(new
        {
            driver = new { driver.Id, driver.FullName, driver.Phone, driver.LicenseNumber, driver.LicenseType, driver.Status },
            tasks,
            routes,
            ewayBills
        });
    }
}
