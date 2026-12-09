namespace Qubriq.API.Models;

public class LogisticsHub
{
    public long Id { get; set; }

    public string Code { get; set; } = string.Empty;

    public string Name { get; set; } = string.Empty;

    public string City { get; set; } = string.Empty;

    public string Region { get; set; } = string.Empty;

    public decimal Latitude { get; set; }

    public decimal Longitude { get; set; }

    public int CapacityUnits { get; set; } = 100;

    public int CurrentLoadUnits { get; set; }

    public string Status { get; set; } = "Operational"; // Operational, Delayed, Overloaded, Non-operational

    public DateTime UpdatedAtUtc { get; set; } = DateTime.UtcNow;
}
