namespace Qubriq.API.Models;

public class ShipmentConsolidation
{
    public long Id { get; set; }
    public long PrimaryShipmentAssignmentId { get; set; }
    public long ConsolidatedShipmentId { get; set; }
    public int StopSequence { get; set; } = 1;
    public DateTime ConsolidatedAtUtc { get; set; } = DateTime.UtcNow;

    public ShipmentAssignment PrimaryShipmentAssignment { get; set; } = null!;
    public Shipment ConsolidatedShipment { get; set; } = null!;
}