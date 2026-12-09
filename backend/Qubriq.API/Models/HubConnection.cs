namespace Qubriq.API.Models;

public class HubConnection
{
    public long Id { get; set; }

    public string EdgeCode { get; set; } = string.Empty;

    public long FromHubId { get; set; }

    public long ToHubId { get; set; }

    public string Highway { get; set; } = string.Empty;

    public decimal DistanceKm { get; set; }

    public decimal TransitHours { get; set; }

    public LogisticsHub FromHub { get; set; } = null!;

    public LogisticsHub ToHub { get; set; } = null!;
}
