using System.Data;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Qubriq.API.Data;
using Qubriq.API.DTOs.Admin;
using Qubriq.API.Models;

namespace Qubriq.API.Controllers;

[ApiController]
[Route("api/admin/users")]
[Authorize(Roles = "Admin")]
public class AdminUsersController : ControllerBase
{
    private readonly QubriqDbContext _db;
    private readonly PasswordHasher<User> _hasher = new();

    public AdminUsersController(QubriqDbContext db)
    {
        _db = db;
    }

    private long? AdminId()
    {
        var value = User.FindFirst("sub")?.Value ??
                    User.FindFirst(ClaimTypes.NameIdentifier)?.Value;

        return long.TryParse(value, out var id) ? id : null;
    }

    private async Task<bool> HasPermission(string code)
    {
        var id = AdminId();

        if (!id.HasValue)
            return false;

        return await _db.UserRoles
            .Where(x => x.UserId == id.Value)
            .Join(
                _db.RolePermissions,
                userRole => userRole.RoleId,
                rolePermission => rolePermission.RoleId,
                (userRole, rolePermission) => rolePermission)
            .AnyAsync(x =>
                x.IsAllowed &&
                x.Permission.Code == code);
    }

    [HttpPost("operations-dispatcher")]
    public async Task<IActionResult> CreateOperationsDispatcher(
        [FromBody] CreateOperationsDispatcherRequest request)
    {
        var accountPolicy = await _db.AccountRegistrationPolicies.FirstOrDefaultAsync(x => x.Id == 1);
        if (accountPolicy == null || !accountPolicy.AdminAccountCreationEnabled)
            return StatusCode(403, new { message = "Administrator account creation is disabled by policy." });
        if (!await HasPermission("users.create") ||
            !await HasPermission("users.assign_role"))
        {
            return Forbid();
        }

        if (request == null)
        {
            return BadRequest(new
            {
                message = "Dispatcher details are required."
            });
        }

        var adminId = AdminId();

        if (!adminId.HasValue)
        {
            return Forbid();
        }

        var name = request.FullName?.Trim() ?? string.Empty;
        var email = request.Email?.Trim().ToLowerInvariant() ?? string.Empty;
        var password = request.Password ?? string.Empty;

        if (string.IsNullOrWhiteSpace(name) || name.Length > 150)
        {
            return BadRequest(new
            {
                message = "Name is required and must not exceed 150 characters."
            });
        }

        if (string.IsNullOrWhiteSpace(email) || email.Length > 254)
        {
            return BadRequest(new
            {
                message = "A valid email address is required."
            });
        }

        try
        {
            var parsedEmail = new System.Net.Mail.MailAddress(email);

            if (!string.Equals(
                parsedEmail.Address,
                email,
                StringComparison.OrdinalIgnoreCase))
            {
                return BadRequest(new
                {
                    message = "A valid email address is required."
                });
            }
        }
        catch (FormatException)
        {
            return BadRequest(new
            {
                message = "A valid email address is required."
            });
        }

        if (password.Length < 12 || password.Length > 128)
        {
            return BadRequest(new
            {
                message = "Password must be 12-128 characters."
            });
        }

        await using var transaction =
            await _db.Database.BeginTransactionAsync(
                IsolationLevel.RepeatableRead);

        try
        {
            if (await _db.Users.AnyAsync(x => x.Email == email))
            {
                await transaction.RollbackAsync();

                return Conflict(new
                {
                    message = "Email already exists."
                });
            }

            var role = await _db.Roles
                .FirstOrDefaultAsync(x => x.Name == "OperationsDispatcher");

            if (role == null)
            {
                await transaction.RollbackAsync();

                return StatusCode(500, new
                {
                    message = "OperationsDispatcher role is missing. Verify RBAC seed data."
                });
            }

            var user = new User
            {
                FullName = name,
                Email = email,
                PasswordHash = null,
                RecipientType = null,
                IsActive = true,
                EmailVerified = false,
                CreatedAtUtc = DateTime.UtcNow,
                UpdatedAtUtc = DateTime.UtcNow
            };

            user.PasswordHash = _hasher.HashPassword(user, password);

            _db.Users.Add(user);

            await _db.SaveChangesAsync();

            _db.UserRoles.Add(new UserRole
            {
                UserId = user.Id,
                RoleId = role.Id,
                AssignedAtUtc = DateTime.UtcNow
            });

            _db.AuditLogs.Add(new AuditLog
            {
                UserId = adminId.Value,
                Action = "OPERATIONS_DISPATCHER_ACCOUNT_PROVISIONED",
                EntityType = "User",
                EntityId = user.Id.ToString(),
                Details = $"Role=OperationsDispatcher; Email={email}",
                CreatedAtUtc = DateTime.UtcNow
            });

            await _db.SaveChangesAsync();
            await transaction.CommitAsync();

            return Created(
                $"/api/admin/users/{user.Id}",
                new
                {
                    user.Id,
                    user.FullName,
                    user.Email,
                    Role = "OperationsDispatcher",
                    user.IsActive,
                    user.EmailVerified
                });
        }
        catch (DbUpdateException)
        {
            await transaction.RollbackAsync();

            return Conflict(new
            {
                message = "Account creation conflicted with existing database data."
            });
        }
        catch
        {
            await transaction.RollbackAsync();
            throw;
        }
    }

    [HttpGet]
    public async Task<IActionResult> ListUsers(
        [FromQuery] string? role,
        [FromQuery] string? search,
        [FromQuery] bool? isActive)
    {
        if (!await HasPermission("users.read")) return Forbid();

        var query = _db.Users
            .AsNoTracking()
            .Include(u => u.Customer)
            .Include(u => u.UserRoles)
                .ThenInclude(ur => ur.Role)
            .AsQueryable();

        if (isActive.HasValue)
            query = query.Where(u => u.IsActive == isActive.Value);

        if (!string.IsNullOrWhiteSpace(role) && !role.Equals("All", StringComparison.OrdinalIgnoreCase))
            query = query.Where(u => u.UserRoles.Any(ur => ur.Role.Name == role));

        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            query = query.Where(u =>
                u.FullName.Contains(term) ||
                u.Email.Contains(term) ||
                (u.PhoneNumber != null && u.PhoneNumber.Contains(term)));
        }

        var users = await query
            .OrderByDescending(u => u.CreatedAtUtc)
            .Select(u => new
            {
                u.Id,
                u.FullName,
                u.Email,
                u.PhoneNumber,
                roles = u.UserRoles.Select(ur => ur.Role.Name).ToList(),
                u.IsActive,
                u.RequiresAdminApproval,
                u.MustChangePassword,
                u.CreatedAtUtc,
                u.LastLoginAtUtc,
                organization = u.Customer != null ? u.Customer.CompanyName : null
            })
            .ToListAsync();

        return Ok(users);
    }

    [HttpPatch("{id:long}/status")]
    public async Task<IActionResult> UpdateUserStatus(long id, [FromBody] AdminUserStatusRequest request)
    {
        if (!await HasPermission("users.deactivate") && !await HasPermission("users.update"))
            return Forbid();

        var adminId = AdminId();
        var user = await _db.Users
            .Include(u => u.UserRoles)
                .ThenInclude(ur => ur.Role)
            .FirstOrDefaultAsync(u => u.Id == id);

        if (user == null) return NotFound(new { message = "User not found." });

        if (!request.IsActive)
        {
            var isAdmin = user.UserRoles.Any(ur => ur.Role.Name == "Admin");
            if (isAdmin)
            {
                var activeAdminCount = await _db.Users
                    .CountAsync(u => u.IsActive && u.UserRoles.Any(ur => ur.Role.Name == "Admin"));
                if (activeAdminCount <= 1)
                    return Conflict(new { message = "Cannot deactivate the last active Admin account." });
            }
        }

        user.IsActive = request.IsActive;
        user.UpdatedAtUtc = DateTime.UtcNow;

        _db.AuditLogs.Add(new AuditLog
        {
            UserId = adminId,
            Action = request.IsActive ? "USER_ACCOUNT_ACTIVATED" : "USER_ACCOUNT_DEACTIVATED",
            EntityType = "User",
            EntityId = user.Id.ToString(),
            Details = $"IsActive={request.IsActive}",
            CreatedAtUtc = DateTime.UtcNow
        });

        await _db.SaveChangesAsync();
        return Ok(new { user.Id, user.IsActive });
    }

    [HttpPut("{id:long}")]
    public async Task<IActionResult> UpdateUser(long id, [FromBody] AdminUpdateUserRequest request)
    {
        if (!await HasPermission("users.update")) return Forbid();

        var adminId = AdminId();
        var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == id);
        if (user == null) return NotFound(new { message = "User not found." });

        var name = request.FullName?.Trim();
        if (string.IsNullOrWhiteSpace(name) || name.Length > 150)
            return BadRequest(new { message = "Full name is required (max 150 chars)." });

        user.FullName = name;
        user.PhoneNumber = request.PhoneNumber?.Trim();
        user.UpdatedAtUtc = DateTime.UtcNow;

        _db.AuditLogs.Add(new AuditLog
        {
            UserId = adminId,
            Action = "USER_ACCOUNT_UPDATED",
            EntityType = "User",
            EntityId = user.Id.ToString(),
            Details = "Updated permitted profile fields.",
            CreatedAtUtc = DateTime.UtcNow
        });

        await _db.SaveChangesAsync();
        return Ok(new { user.Id, user.FullName, user.PhoneNumber });
    }

    [HttpPost("{id:long}/reset-password")]
    public async Task<IActionResult> ResetPassword(long id, [FromBody] AdminResetPasswordRequest request)
    {
        if (!await HasPermission("users.update")) return Forbid();

        if (string.IsNullOrEmpty(request.NewPassword) || request.NewPassword.Length < 12 || request.NewPassword.Length > 128)
            return BadRequest(new { message = "New password must be 12-128 characters." });

        var adminId = AdminId();
        var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == id);
        if (user == null) return NotFound(new { message = "User not found." });

        user.PasswordHash = _hasher.HashPassword(user, request.NewPassword);
        user.MustChangePassword = true;
        user.UpdatedAtUtc = DateTime.UtcNow;

        _db.AuditLogs.Add(new AuditLog
        {
            UserId = adminId,
            Action = "USER_PASSWORD_RESET",
            EntityType = "User",
            EntityId = user.Id.ToString(),
            Details = "Admin initiated password reset (MustChangePassword=true).",
            CreatedAtUtc = DateTime.UtcNow
        });

        await _db.SaveChangesAsync();
        return Ok(new { message = "Password reset successfully. User must change password on next sign-in." });
    }

    [HttpGet("{id:long}/activity")]
    public async Task<IActionResult> GetUserActivity(long id)
    {
        if (!await HasPermission("users.read")) return Forbid();

        var user = await _db.Users
            .AsNoTracking()
            .Include(u => u.Customer)
            .FirstOrDefaultAsync(u => u.Id == id);

        if (user == null) return NotFound(new { message = "User not found." });

        var customerShipments = user.Customer != null
            ? await _db.Shipments
                .AsNoTracking()
                .Where(s => s.CustomerId == user.Customer.Id)
                .OrderByDescending(s => s.CreatedAtUtc)
                .Take(20)
                .Select(s => new { s.Id, s.TrackingNumber, s.Origin, s.Destination, s.Status, s.CreatedAtUtc })
                .ToListAsync()
            : [];

        var recipientShipments = await _db.ShipmentRecipients
            .AsNoTracking()
            .Where(r => r.UserId == user.Id)
            .OrderByDescending(r => r.CreatedAtUtc)
            .Take(20)
            .Select(r => new { r.Shipment.Id, r.Shipment.TrackingNumber, r.Shipment.Origin, r.Shipment.Destination, r.Shipment.Status, r.CreatedAtUtc })
            .ToListAsync();

        return Ok(new { customerShipments, recipientShipments });
    }
}

public sealed class AdminUserStatusRequest
{
    public bool IsActive { get; set; }
}

public sealed class AdminUpdateUserRequest
{
    public string FullName { get; set; } = string.Empty;
    public string? PhoneNumber { get; set; }
}

public sealed class AdminResetPasswordRequest
{
    public string NewPassword { get; set; } = string.Empty;
}

