namespace Qubriq.API.Models;

public class ShipmentRecipient
{
    public long Id { get; set; }

    public long ShipmentId { get; set; }

    public long UserId { get; set; }

    public string? RecipientName { get; set; }

    public string? RecipientEmail { get; set; }

    public string? RecipientPhone { get; set; }

    public int PackageCount { get; set; } = 1;

    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;

    public Shipment Shipment { get; set; } = null!;

    public User User { get; set; } = null!;
}