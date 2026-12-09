namespace Qubriq.API.Models;

public class DisruptionNotificationLog
{
    public long Id { get; set; }

    public long ShipmentId { get; set; }

    public long HubId { get; set; }

    public string DisruptionKey { get; set; } = string.Empty;

    public bool IsSimulated { get; set; }

    public DateTime SentAtUtc { get; set; } = DateTime.UtcNow;

    public Shipment Shipment { get; set; } = null!;

    public LogisticsHub Hub { get; set; } = null!;
}
