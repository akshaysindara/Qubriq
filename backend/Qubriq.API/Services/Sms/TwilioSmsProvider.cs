using System.Net.Http.Headers;
using System.Text;

namespace Qubriq.API.Services.Sms;

public sealed class TwilioSmsProvider : ISmsProvider
{
    private readonly HttpClient _http;
    private readonly IConfiguration _config;
    private readonly ILogger<TwilioSmsProvider> _logger;

    public TwilioSmsProvider(
        HttpClient http,
        IConfiguration config,
        ILogger<TwilioSmsProvider> logger)
    {
        _http = http;
        _config = config;
        _logger = logger;
    }

    public string ProviderName => "Twilio";

    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(_config["Sms:Twilio:AccountSid"]) &&
        !string.IsNullOrWhiteSpace(_config["Sms:Twilio:AuthToken"]) &&
        !string.IsNullOrWhiteSpace(_config["Sms:Twilio:FromNumber"]);

    public async Task<SmsSendResult> SendAsync(
        string toPhone,
        string message,
        CancellationToken ct = default)
    {
        if (!IsConfigured)
        {
            return new SmsSendResult(
                false,
                ProviderName,
                "Twilio SMS credentials are not configured.");
        }

        var sid = _config["Sms:Twilio:AccountSid"]!;
        var token = _config["Sms:Twilio:AuthToken"]!;
        var from = _config["Sms:Twilio:FromNumber"]!;

        var url = $"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json";
        using var req = new HttpRequestMessage(HttpMethod.Post, url);
        var auth = Convert.ToBase64String(Encoding.ASCII.GetBytes($"{sid}:{token}"));
        req.Headers.Authorization = new AuthenticationHeaderValue("Basic", auth);
        req.Content = new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["To"] = toPhone,
            ["From"] = from,
            ["Body"] = message
        });

        try
        {
            using var res = await _http.SendAsync(req, ct);
            if (!res.IsSuccessStatusCode)
            {
                _logger.LogWarning(
                    "Twilio SMS delivery failed with status {StatusCode}.",
                    (int)res.StatusCode);
                return new SmsSendResult(
                    false,
                    ProviderName,
                    $"Twilio returned HTTP {(int)res.StatusCode}");
            }

            return new SmsSendResult(true, ProviderName);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Twilio SMS request failed.");
            return new SmsSendResult(false, ProviderName, "Twilio request failed.");
        }
    }
}
