namespace Qubriq.API.Services.Sms;

public sealed class MockSmsProvider : ISmsProvider
{
    private readonly ILogger<MockSmsProvider> _logger;

    public MockSmsProvider(ILogger<MockSmsProvider> logger)
    {
        _logger = logger;
    }

    public string ProviderName => "MockSmsProvider";

    public bool IsConfigured => true;

    public Task<SmsSendResult> SendAsync(
        string toPhone,
        string message,
        CancellationToken ct = default)
    {
        var masked = MaskPhone(toPhone);
        // Never log message body or temporary passwords.
        _logger.LogInformation(
            "[MockSMS] Dispatched SMS notification to {MaskedPhone} (length={Length}).",
            masked,
            message?.Length ?? 0);

        return Task.FromResult(new SmsSendResult(true, ProviderName));
    }

    private static string MaskPhone(string phone)
    {
        if (string.IsNullOrWhiteSpace(phone) || phone.Length <= 4)
        {
            return "****";
        }

        return new string('*', phone.Length - 4) + phone[^4..];
    }
}
