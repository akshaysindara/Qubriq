namespace Qubriq.API.Models;

public class RoutePlan
{
    public long Id { get; set; }
    public string RouteCode { get; set; } = string.Empty;
    public long ShipmentAssignmentId { get; set; }
    public long? OptimizationRunId { get; set; }
    public string CorridorType { get; set; } = "Primary";
    public string Status { get; set; } = "Approved"; // Approved, InTransit, Rerouted, Completed
    public decimal TotalDistanceKm { get; set; }
    public int EstimatedDurationMinutes { get; set; }
    public decimal EstimatedFuelCostInr { get; set; }
    public int EwayBillValidHours { get; set; }
    public bool SlaCompliant { get; set; } = true;
    public DateTime ApprovedAtUtc { get; set; } = DateTime.UtcNow;

    public ShipmentAssignment ShipmentAssignment { get; set; } = null!;
    public OptimizationRun? OptimizationRun { get; set; }
    public ICollection<RouteLeg> Legs { get; set; } = new List<RouteLeg>();
    public ICollection<VehicleTelemetryLog> TelemetryLogs { get; set; } = new List<VehicleTelemetryLog>();
}