namespace Qubriq.API.Models;

public class ComplianceRecord
{
    public long Id { get; set; }

    public long ShipmentId { get; set; }

    public string TrackingNumber { get; set; } = string.Empty;

    public string? ConsignorName { get; set; }

    public string? ConsignorAddress { get; set; }

    public string? ConsigneeName { get; set; }

    public string? ConsigneeAddress { get; set; }

    public string Origin { get; set; } = string.Empty;

    public string Destination { get; set; } = string.Empty;

    public decimal? DistanceKm { get; set; }

    public string ComplianceStatus { get; set; } = "Pending E-Way Bill";

    public bool IsEwayBillRegistered { get; set; }

    public string? EwayBillNumber { get; set; }

    public DateTime? GeneratedAtUtc { get; set; }

    public DateTime? ValidUntilUtc { get; set; }

    public string? TransporterId { get; set; }

    public string? VehicleNumber { get; set; }

    public string? DocumentNumber { get; set; }

    public DateTime? DocumentDateUtc { get; set; }

    public string? SupportingDocumentName { get; set; }

    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;

    public DateTime UpdatedAtUtc { get; set; } = DateTime.UtcNow;

    public Shipment Shipment { get; set; } = null!;
}
