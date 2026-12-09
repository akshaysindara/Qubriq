namespace Qubriq.API.Models;

public class VehicleCategory
{
    public long Id { get; set; }

    public string Name { get; set; } = string.Empty;

    public string RequiredLicenseType { get; set; } = "LMV-Cargo";

    public decimal DefaultCapacityKg { get; set; }

    public decimal DefaultLengthCm { get; set; }

    public decimal DefaultWidthCm { get; set; }

    public decimal DefaultHeightCm { get; set; }

    public ICollection<Vehicle> Vehicles { get; set; } = new List<Vehicle>();
}
