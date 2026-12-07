namespace Qubriq.API.Models;

public class VehicleTelemetryLog
{
    public long Id { get; set; }
    public long RoutePlanId { get; set; }
    public long VehicleId { get; set; }
    public decimal Latitude { get; set; }
    public decimal Longitude { get; set; }
    public decimal SpeedKmh { get; set; }
    public int CurrentLegSequence { get; set; } = 1;
    public int LegProgressPercent { get; set; }
    public int DelayMinutes { get; set; }
    public string CorridorStatus { get; set; } = "On Schedule"; // On Schedule, Delayed, Completed
    public DateTime RecordedAtUtc { get; set; } = DateTime.UtcNow;

    public RoutePlan RoutePlan { get; set; } = null!;
    public Vehicle Vehicle { get; set; } = null!;
}