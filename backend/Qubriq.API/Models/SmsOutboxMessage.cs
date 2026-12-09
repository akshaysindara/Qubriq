namespace Qubriq.API.Models;

public class SmsOutboxMessage
{
    public long Id { get; set; }

    public string RecipientPhone { get; set; } = string.Empty;

    public string MessageBody { get; set; } = string.Empty;

    public string Purpose { get; set; } = string.Empty;

    public string? RelatedEntityType { get; set; }

    public string? RelatedEntityId { get; set; }

    public string Status { get; set; } = "Pending";

    public string? ProviderName { get; set; }

    public string? ErrorMessage { get; set; }

    public bool IsSimulated { get; set; }

    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;

    public DateTime? ProcessedAtUtc { get; set; }
}
