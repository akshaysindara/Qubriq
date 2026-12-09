namespace Qubriq.API.Services.Sms;

public sealed record SmsSendResult(
    bool Success,
    string ProviderName,
    string? ErrorMessage = null);

public interface ISmsProvider
{
    string ProviderName { get; }

    bool IsConfigured { get; }

    Task<SmsSendResult> SendAsync(
        string toPhone,
        string message,
        CancellationToken ct = default);
}
