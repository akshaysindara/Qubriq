namespace Qubriq.API.Models;

public class Invoice
{
    public long Id { get; set; }

    public long ShipmentId { get; set; }

    public long CustomerId { get; set; }

    public string InvoiceNumber { get; set; } = string.Empty;

    public decimal AmountInr { get; set; }

    public string Status { get; set; } = "Pending"; // Pending, Paid, Overdue

    public DateTime IssuedAtUtc { get; set; } = DateTime.UtcNow;

    public DateTime? PaidAtUtc { get; set; }

    public Shipment Shipment { get; set; } = null!;

    public Customer Customer { get; set; } = null!;

    public ICollection<Payment> Payments { get; set; } = new List<Payment>();
}
