using System.Data;
using System.Net.Mail;
using System.Security.Claims;
using System.Security.Cryptography;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Qubriq.API.Data;
using Qubriq.API.DTOs;
using Qubriq.API.Models;
using Qubriq.API.Services.Sms;

namespace Qubriq.API.Controllers;

[ApiController]
[Authorize]
[Route("api/bookings")]
public class BookingsController : ControllerBase
{
    private readonly QubriqDbContext _db;
    private readonly SmsOutboxDispatcher _smsOutbox;
    private readonly PasswordHasher<User> _passwordHasher = new();

    public BookingsController(QubriqDbContext db, SmsOutboxDispatcher smsOutbox)
    {
        _db = db;
        _smsOutbox = smsOutbox;
    }

    private long? GetAuthenticatedUserId()
    {
        var subject =
            User.FindFirst("sub")?.Value ??
            User.FindFirst(ClaimTypes.NameIdentifier)?.Value;

        if (long.TryParse(subject, out var userId))
        {
            return userId;
        }

        return null;
    }

    private async Task<bool> HasPermissionAsync(
        long userId,
        string permissionCode)
    {
        return await _db.UserRoles
            .Where(userRole => userRole.UserId == userId)
            .Join(
                _db.RolePermissions,
                userRole => userRole.RoleId,
                rolePermission => rolePermission.RoleId,
                (userRole, rolePermission) => rolePermission)
            .AnyAsync(rolePermission =>
                rolePermission.IsAllowed &&
                rolePermission.Permission.Code == permissionCode);
    }

    // GET: api/bookings
    // Internal users see all permitted bookings.
    // Booking customers see only their own bookings.
    [HttpGet]
    [Authorize(Policy = "BookingsRead")]
    public async Task<IActionResult> GetBookings(
        [FromQuery] string? status,
        [FromQuery] string? search)
    {
        var userId = GetAuthenticatedUserId();

        if (!userId.HasValue)
        {
            return Unauthorized();
        }

        var canReadAll = await HasPermissionAsync(
            userId.Value,
            "bookings.read_all");

        var query = _db.Shipments
            .AsNoTracking()
            .Include(x => x.Customer)
            .AsQueryable();

        if (!canReadAll)
        {
            query = query.Where(x =>
                x.Customer.UserId == userId.Value);
        }

        if (!string.IsNullOrWhiteSpace(status) &&
            !status.Equals("All", StringComparison.OrdinalIgnoreCase))
        {
            query = query.Where(x => x.Status == status);
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();

            query = query.Where(x =>
                x.TrackingNumber.Contains(term) ||
                x.Customer.CompanyName.Contains(term));
        }

        var bookings = await query
            .OrderByDescending(x => x.CreatedAtUtc)
            .Select(x => new
            {
                x.Id,
                bookingId = x.TrackingNumber,
                trackingNumber = x.TrackingNumber,
                customer = x.Customer.CompanyName,
                customerName = x.Customer.CompanyName,
                origin = x.Origin,
                destination = x.Destination,
                pickupLocation = x.Origin,
                deliveryLocation = x.Destination,
                cargoType = x.CargoCategory,
                cargoName = x.CargoName,
                weight = x.TotalWeightKg,
                totalWeightKg = x.TotalWeightKg,
                x.PackageCount,
                x.LengthCm,
                x.WidthCm,
                x.HeightCm,
                x.IsFragile,
                x.Priority,
                bookingDate = x.CreatedAtUtc,
                pickupDate = x.PickupDateUtc,
                expectedDeliveryDate = x.ExpectedDeliveryUtc,
                x.Status
            })
            .ToListAsync();

        return Ok(bookings);
    }

    // GET: api/bookings/customers
    // Only users with bookings.read_all can list customer records.
    [HttpGet("customers")]
    [Authorize(Policy = "BookingsReadAll")]
    public async Task<IActionResult> GetCustomers()
    {
        var customers = await _db.Customers
            .AsNoTracking()
            .Where(x => x.IsActive)
            .OrderBy(x => x.CompanyName)
            .Select(x => new
            {
                x.Id,
                x.CompanyName,
                x.ContactName,
                x.Email,
                x.Phone,
                x.Address
            })
            .ToListAsync();

        return Ok(customers);
    }

    // POST: api/bookings
    [HttpPost]
    [Authorize(Policy = "BookingsCreate")]
    public async Task<IActionResult> CreateBooking(
        [FromBody] CreateBookingRequest request)
    {
        var userId = GetAuthenticatedUserId();

        if (!userId.HasValue)
        {
            return Unauthorized();
        }

        var canReadAll = await HasPermissionAsync(
            userId.Value,
            "bookings.read_all");

        Customer? customer = null;

        if (canReadAll)
        {
            if (!request.CustomerId.HasValue ||
                request.CustomerId.Value <= 0)
            {
                return BadRequest(new
                {
                    message = "A valid customer must be selected."
                });
            }

            customer = await _db.Customers
                .FirstOrDefaultAsync(x =>
                    x.Id == request.CustomerId.Value &&
                    x.IsActive);
        }
        else
        {
            // Never trust a customer ID submitted by an external customer.
            // Resolve the customer's own profile from the authenticated user.
            customer = await _db.Customers
                .FirstOrDefaultAsync(x =>
                    x.UserId == userId.Value &&
                    x.IsActive);
        }

        if (customer == null)
        {
            return BadRequest(new
            {
                message = canReadAll
                    ? "Select an active customer before creating a booking."
                    : "Your account does not have an active customer profile. Contact Qubriq support."
            });
        }

        if (request.PickupDateUtc == default)
        {
            return BadRequest(new
            {
                message = "A valid pickup date is required."
            });
        }

        if (request.ExpectedDeliveryUtc.HasValue &&
            request.ExpectedDeliveryUtc.Value < request.PickupDateUtc)
        {
            return BadRequest(new
            {
                message = "Expected delivery cannot be earlier than pickup."
            });
        }

        var receivers = request.Receivers?
            .Where(r => r != null)
            .ToList();

        if (receivers != null && receivers.Count > 0)
        {
            var seenTracking = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            for (var i = 0; i < receivers.Count; i++)
            {
                var rec = receivers[i];
                var recEmail = rec.Email?.Trim().ToLowerInvariant() ?? string.Empty;
                var recPhone = rec.PhoneNumber?.Trim() ?? string.Empty;
                var digits = new string(recPhone.Where(char.IsDigit).ToArray());

                if (string.IsNullOrWhiteSpace(rec.FullName) || rec.FullName.Trim().Length > 150)
                    return BadRequest(new { message = $"Receiver #{i + 1}: full name is required." });

                try
                {
                    if (!string.Equals(new MailAddress(recEmail).Address, recEmail, StringComparison.OrdinalIgnoreCase))
                        return BadRequest(new { message = $"Receiver #{i + 1}: invalid email address." });
                }
                catch (FormatException)
                {
                    return BadRequest(new { message = $"Receiver #{i + 1}: invalid email address." });
                }

                if (digits.Length < 7 || digits.Length > 15)
                    return BadRequest(new { message = $"Receiver #{i + 1}: valid phone number (7-15 digits) is required." });

                if (rec.PackageCount < 1)
                    return BadRequest(new { message = $"Receiver #{i + 1}: package count must be at least 1." });

                if (!string.IsNullOrWhiteSpace(rec.TrackingNumber))
                {
                    var tn = rec.TrackingNumber.Trim().ToUpperInvariant();
                    if (!seenTracking.Add(tn))
                        return BadRequest(new { message = $"Duplicate tracking ID '{tn}' in receiver list." });
                }
            }

            if (seenTracking.Count > 0)
            {
                var existingTn = await _db.Shipments
                    .Where(s => seenTracking.Contains(s.TrackingNumber))
                    .Select(s => s.TrackingNumber)
                    .FirstOrDefaultAsync();
                if (existingTn != null)
                    return Conflict(new { message = $"Tracking ID '{existingTn}' already exists." });
            }
        }

        await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable);

        var createdShipments = new List<Shipment>();
        var recipientRole = await _db.Roles.FirstOrDefaultAsync(r => r.Name == "ShipmentRecipient");

        if (receivers != null && receivers.Count > 0)
        {
            if (recipientRole == null)
            {
                await tx.RollbackAsync();
                return StatusCode(500, new { message = "ShipmentRecipient role is missing." });
            }

            foreach (var rec in receivers)
            {
                var trackingNumber = string.IsNullOrWhiteSpace(rec.TrackingNumber)
                    ? $"QBR-{DateTime.UtcNow:yyyyMMdd}-{Guid.NewGuid().ToString("N")[..8].ToUpperInvariant()}"
                    : rec.TrackingNumber.Trim().ToUpperInvariant();

                var shipment = new Shipment
                {
                    TrackingNumber = trackingNumber,
                    CustomerId = customer.Id,
                    Origin = request.Origin.Trim(),
                    Destination = request.Destination.Trim(),
                    Status = request.Status,
                    CreatedAtUtc = DateTime.UtcNow,
                    ExpectedDeliveryUtc = request.ExpectedDeliveryUtc,
                    CargoName = request.CargoName.Trim(),
                    CargoCategory = request.CargoCategory?.Trim(),
                    PackageCount = rec.PackageCount,
                    TotalWeightKg = request.TotalWeightKg,
                    LengthCm = request.LengthCm,
                    WidthCm = request.WidthCm,
                    HeightCm = request.HeightCm,
                    IsFragile = request.IsFragile,
                    SpecialHandlingRequirements = request.SpecialHandlingRequirements?.Trim(),
                    Priority = request.Priority,
                    PickupDateUtc = request.PickupDateUtc,
                    DeliveryTimeWindow = request.DeliveryTimeWindow?.Trim(),
                    AdditionalInstructions = request.AdditionalInstructions?.Trim()
                };

                _db.Shipments.Add(shipment);
                await _db.SaveChangesAsync();
                createdShipments.Add(shipment);

                var recEmail = rec.Email.Trim().ToLowerInvariant();
                var recPhone = rec.PhoneNumber.Trim();
                var recName = rec.FullName.Trim();

                var recipientUser = await _db.Users
                    .Include(u => u.UserRoles)
                    .FirstOrDefaultAsync(u => u.Email == recEmail);

                string? tempPassword = null;
                if (recipientUser == null)
                {
                    tempPassword = GenerateSecureTempPassword();
                    recipientUser = new User
                    {
                        FullName = recName,
                        Email = recEmail,
                        PhoneNumber = recPhone,
                        RecipientType = "FinalRecipient",
                        IsActive = true,
                        EmailVerified = false,
                        MustChangePassword = true,
                        CreatedAtUtc = DateTime.UtcNow,
                        UpdatedAtUtc = DateTime.UtcNow
                    };
                    recipientUser.PasswordHash = _passwordHasher.HashPassword(recipientUser, tempPassword);
                    _db.Users.Add(recipientUser);
                    await _db.SaveChangesAsync();

                    _db.UserRoles.Add(new UserRole
                    {
                        UserId = recipientUser.Id,
                        RoleId = recipientRole.Id,
                        AssignedAtUtc = DateTime.UtcNow
                    });
                }
                else
                {
                    if (string.IsNullOrWhiteSpace(recipientUser.PhoneNumber))
                        recipientUser.PhoneNumber = recPhone;
                    if (string.IsNullOrWhiteSpace(recipientUser.RecipientType))
                        recipientUser.RecipientType = "FinalRecipient";
                    if (!recipientUser.UserRoles.Any(ur => ur.RoleId == recipientRole.Id))
                    {
                        _db.UserRoles.Add(new UserRole
                        {
                            UserId = recipientUser.Id,
                            RoleId = recipientRole.Id,
                            AssignedAtUtc = DateTime.UtcNow
                        });
                    }
                }

                _db.ShipmentRecipients.Add(new ShipmentRecipient
                {
                    ShipmentId = shipment.Id,
                    UserId = recipientUser.Id,
                    RecipientName = recName,
                    RecipientEmail = recEmail,
                    RecipientPhone = recPhone,
                    PackageCount = rec.PackageCount,
                    CreatedAtUtc = DateTime.UtcNow
                });

                _db.ComplianceRecords.Add(new ComplianceRecord
                {
                    ShipmentId = shipment.Id,
                    TrackingNumber = shipment.TrackingNumber,
                    ConsignorName = customer.CompanyName,
                    ConsignorAddress = customer.Address,
                    ConsigneeName = recName,
                    Origin = shipment.Origin,
                    Destination = shipment.Destination,
                    ComplianceStatus = "Pending E-Way Bill",
                    IsEwayBillRegistered = false,
                    CreatedAtUtc = DateTime.UtcNow,
                    UpdatedAtUtc = DateTime.UtcNow
                });

                var smsBody = tempPassword != null
                    ? $"Qubriq: Shipment {trackingNumber} booked for you. Login: {recEmail} Temp Password: {tempPassword} (change on first login)."
                    : $"Qubriq: Shipment {trackingNumber} booked for you. Sign in with {recEmail} to track your delivery.";

                _db.SmsOutboxMessages.Add(new SmsOutboxMessage
                {
                    RecipientPhone = recPhone,
                    MessageBody = smsBody,
                    Purpose = "RecipientCredentials",
                    RelatedEntityType = "Shipment",
                    RelatedEntityId = shipment.Id.ToString(),
                    Status = "Pending",
                    CreatedAtUtc = DateTime.UtcNow
                });
            }

            await _db.SaveChangesAsync();
        }
        else
        {
            var trackingNumber =
                $"QBR-{DateTime.UtcNow:yyyyMMdd}-" +
                Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();

            var shipment = new Shipment
            {
                TrackingNumber = trackingNumber,
                CustomerId = customer.Id,
                Origin = request.Origin.Trim(),
                Destination = request.Destination.Trim(),
                Status = request.Status,
                CreatedAtUtc = DateTime.UtcNow,
                ExpectedDeliveryUtc = request.ExpectedDeliveryUtc,

                CargoName = request.CargoName.Trim(),
                CargoCategory = request.CargoCategory?.Trim(),
                PackageCount = request.PackageCount,
                TotalWeightKg = request.TotalWeightKg,
                LengthCm = request.LengthCm,
                WidthCm = request.WidthCm,
                HeightCm = request.HeightCm,
                IsFragile = request.IsFragile,
                SpecialHandlingRequirements =
                    request.SpecialHandlingRequirements?.Trim(),

                Priority = request.Priority,
                PickupDateUtc = request.PickupDateUtc,
                DeliveryTimeWindow = request.DeliveryTimeWindow?.Trim(),
                AdditionalInstructions =
                    request.AdditionalInstructions?.Trim()
            };

            _db.Shipments.Add(shipment);
            await _db.SaveChangesAsync();
            createdShipments.Add(shipment);

            _db.ComplianceRecords.Add(new ComplianceRecord
            {
                ShipmentId = shipment.Id,
                TrackingNumber = shipment.TrackingNumber,
                ConsignorName = customer.CompanyName,
                ConsignorAddress = customer.Address,
                ConsigneeName = customer.ContactName,
                Origin = shipment.Origin,
                Destination = shipment.Destination,
                ComplianceStatus = "Pending E-Way Bill",
                IsEwayBillRegistered = false,
                CreatedAtUtc = DateTime.UtcNow,
                UpdatedAtUtc = DateTime.UtcNow
            });
            await _db.SaveChangesAsync();
        }

        await tx.CommitAsync();

        // Dispatch outbox SMS outside the DB transaction.
        if (receivers != null && receivers.Count > 0)
        {
            await _smsOutbox.DispatchPendingAsync();
        }

        var primary = createdShipments[0];
        return CreatedAtAction(
            nameof(GetBookings),
            new { },
            new
            {
                primary.Id,
                primary.TrackingNumber,
                primary.Status,
                shipments = createdShipments.Select(s => new
                {
                    s.Id,
                    s.TrackingNumber,
                    s.Status,
                    s.PackageCount
                }),
                message = createdShipments.Count > 1
                    ? $"{createdShipments.Count} shipments booked and recipient accounts provisioned."
                    : "Booking created successfully."
            });
    }

    private static string GenerateSecureTempPassword()
    {
        const string upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
        const string lower = "abcdefghijkmnopqrstuvwxyz";
        const string digits = "23456789";
        const string symbols = "!@#$%*";
        const string all = upper + lower + digits + symbols;

        Span<char> chars = stackalloc char[14];
        chars[0] = upper[RandomNumberGenerator.GetInt32(upper.Length)];
        chars[1] = lower[RandomNumberGenerator.GetInt32(lower.Length)];
        chars[2] = digits[RandomNumberGenerator.GetInt32(digits.Length)];
        chars[3] = symbols[RandomNumberGenerator.GetInt32(symbols.Length)];

        for (var i = 4; i < chars.Length; i++)
        {
            chars[i] = all[RandomNumberGenerator.GetInt32(all.Length)];
        }

        for (var i = chars.Length - 1; i > 0; i--)
        {
            var j = RandomNumberGenerator.GetInt32(i + 1);
            (chars[i], chars[j]) = (chars[j], chars[i]);
        }

        return new string(chars);
    }
}
