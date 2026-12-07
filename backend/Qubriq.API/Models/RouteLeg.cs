namespace Qubriq.API.Models;

public class RouteLeg
{
    public long Id { get; set; }
    public long RoutePlanId { get; set; }
    public int Sequence { get; set; }
    public string FromHub { get; set; } = string.Empty;
    public string ToHub { get; set; } = string.Empty;
    public decimal DistanceKm { get; set; }
    public int DurationMinutes { get; set; }
    public DateTime PlannedArrivalUtc { get; set; }
    public DateTime? ActualArrivalUtc { get; set; }
    public string LegStatus { get; set; } = "Pending"; // Pending, Active, Completed
    public decimal RiskPercent { get; set; }

    public RoutePlan RoutePlan { get; set; } = null!;
}