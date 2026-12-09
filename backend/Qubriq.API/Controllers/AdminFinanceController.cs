using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Qubriq.API.Data;
using Qubriq.API.Models;

namespace Qubriq.API.Controllers;

[ApiController]
[Authorize(Roles = "Admin")]
[Route("api/admin/finance")]
public sealed class AdminFinanceController : ControllerBase
{
    private readonly QubriqDbContext _db;

    public AdminFinanceController(QubriqDbContext db)
    {
        _db = db;
    }

    [HttpGet]
    public async Task<IActionResult> GetFinanceSummary(CancellationToken ct)
    {
        var invoices = await _db.Invoices
            .AsNoTracking()
            .Include(i => i.Customer)
            .Include(i => i.Shipment)
            .Include(i => i.Payments)
            .OrderByDescending(i => i.IssuedAtUtc)
            .ToListAsync(ct);

        var payments = await _db.Payments
            .AsNoTracking()
            .Include(p => p.Invoice)
                .ThenInclude(i => i.Customer)
            .Include(p => p.Invoice)
                .ThenInclude(i => i.Shipment)
            .OrderByDescending(p => p.PaidAtUtc)
            .ToListAsync(ct);

        var totalShipmentRevenue = invoices.Sum(i => i.AmountInr);
        var completedPayments = payments.Sum(p => p.AmountInr);
        var pendingPayments = Math.Max(0m, totalShipmentRevenue - completedPayments);
        var outstandingInvoices = invoices.Count(i => i.Status != "Paid");

        var customerSummary = invoices
            .GroupBy(i => new { i.CustomerId, Name = i.Customer.CompanyName })
            .Select(g =>
            {
                var billed = g.Sum(x => x.AmountInr);
                var paid = g.SelectMany(x => x.Payments).Sum(p => p.AmountInr);
                return new
                {
                    customerId = g.Key.CustomerId,
                    customerName = g.Key.Name,
                    invoiceCount = g.Count(),
                    totalBilledInr = billed,
                    totalPaidInr = paid,
                    outstandingInr = Math.Max(0m, billed - paid)
                };
            })
            .OrderByDescending(x => x.totalBilledInr)
            .ToList();

        var monthlyTrends = invoices
            .GroupBy(i => new { i.IssuedAtUtc.Year, i.IssuedAtUtc.Month })
            .OrderBy(g => g.Key.Year).ThenBy(g => g.Key.Month)
            .Select(g => new
            {
                month = $"{g.Key.Year}-{g.Key.Month:D2}",
                billedInr = g.Sum(x => x.AmountInr),
                collectedInr = g.SelectMany(x => x.Payments).Sum(p => p.AmountInr)
            })
            .ToList();

        return Ok(new
        {
            totalShipmentRevenueInr = totalShipmentRevenue,
            bookingRevenueInr = totalShipmentRevenue,
            pendingPaymentsInr = pendingPayments,
            completedPaymentsInr = completedPayments,
            outstandingInvoicesCount = outstandingInvoices,
            customerSummary,
            monthlyTrends,
            shipmentCharges = invoices.Select(i => new
            {
                i.Id,
                i.InvoiceNumber,
                shipmentId = i.ShipmentId,
                trackingNumber = i.Shipment.TrackingNumber,
                customerName = i.Customer.CompanyName,
                i.AmountInr,
                paidInr = i.Payments.Sum(p => p.AmountInr),
                i.Status,
                i.IssuedAtUtc
            }),
            paymentHistory = payments.Select(p => new
            {
                p.Id,
                p.InvoiceId,
                invoiceNumber = p.Invoice.InvoiceNumber,
                trackingNumber = p.Invoice.Shipment.TrackingNumber,
                customerName = p.Invoice.Customer.CompanyName,
                p.AmountInr,
                p.PaymentMethod,
                p.TransactionReference,
                p.PaidAtUtc
            })
        });
    }

    public sealed class CreateInvoiceRequest
    {
        public long ShipmentId { get; set; }
        public decimal AmountInr { get; set; }
    }

    [HttpPost("invoices")]
    public async Task<IActionResult> CreateInvoice([FromBody] CreateInvoiceRequest request, CancellationToken ct)
    {
        if (request.AmountInr <= 0)
            return BadRequest(new { message = "Invoice amount must be greater than zero." });

        var shipment = await _db.Shipments.FirstOrDefaultAsync(s => s.Id == request.ShipmentId, ct);
        if (shipment == null) return NotFound(new { message = "Shipment not found." });

        var invoice = new Invoice
        {
            ShipmentId = shipment.Id,
            CustomerId = shipment.CustomerId,
            InvoiceNumber = $"INV-{DateTime.UtcNow:yyyyMMdd}-{Guid.NewGuid().ToString("N")[..6].ToUpperInvariant()}",
            AmountInr = request.AmountInr,
            Status = "Pending",
            IssuedAtUtc = DateTime.UtcNow
        };

        _db.Invoices.Add(invoice);
        await _db.SaveChangesAsync(ct);

        return Created($"/api/admin/finance/invoices/{invoice.Id}", new { invoice.Id, invoice.InvoiceNumber, invoice.AmountInr, invoice.Status });
    }

    public sealed class RecordPaymentRequest
    {
        public decimal AmountInr { get; set; }
        public string PaymentMethod { get; set; } = "BankTransfer";
        public string TransactionReference { get; set; } = string.Empty;
    }

    [HttpPost("invoices/{id:long}/pay")]
    public async Task<IActionResult> RecordPayment(long id, [FromBody] RecordPaymentRequest request, CancellationToken ct)
    {
        if (request.AmountInr <= 0 || string.IsNullOrWhiteSpace(request.TransactionReference))
            return BadRequest(new { message = "Valid amount and transaction reference are required." });

        var invoice = await _db.Invoices.Include(i => i.Payments).FirstOrDefaultAsync(i => i.Id == id, ct);
        if (invoice == null) return NotFound(new { message = "Invoice not found." });

        var payment = new Payment
        {
            InvoiceId = invoice.Id,
            AmountInr = request.AmountInr,
            PaymentMethod = request.PaymentMethod.Trim(),
            TransactionReference = request.TransactionReference.Trim(),
            PaidAtUtc = DateTime.UtcNow
        };

        _db.Payments.Add(payment);
        var totalPaid = invoice.Payments.Sum(p => p.AmountInr) + request.AmountInr;
        if (totalPaid >= invoice.AmountInr)
        {
            invoice.Status = "Paid";
            invoice.PaidAtUtc = DateTime.UtcNow;
        }

        await _db.SaveChangesAsync(ct);
        return Ok(new { payment.Id, invoiceStatus = invoice.Status, totalPaid });
    }
}
