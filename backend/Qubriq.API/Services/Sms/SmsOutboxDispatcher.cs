using Microsoft.EntityFrameworkCore;
using Qubriq.API.Data;

namespace Qubriq.API.Services.Sms;

public sealed class SmsOutboxDispatcher
{
    private readonly QubriqDbContext _db;
    private readonly ISmsProvider _smsProvider;
    private readonly ILogger<SmsOutboxDispatcher> _logger;

    public SmsOutboxDispatcher(
        QubriqDbContext db,
        ISmsProvider smsProvider,
        ILogger<SmsOutboxDispatcher> logger)
    {
        _db = db;
        _smsProvider = smsProvider;
        _logger = logger;
    }

    public async Task<int> DispatchPendingAsync(CancellationToken ct = default)
    {
        var pending = await _db.SmsOutboxMessages
            .Where(x => x.Status == "Pending")
            .OrderBy(x => x.CreatedAtUtc)
            .Take(50)
            .ToListAsync(ct);

        if (pending.Count == 0)
        {
            return 0;
        }

        var sentCount = 0;

        foreach (var item in pending)
        {
            if (!_smsProvider.IsConfigured)
            {
                item.Status = "SkippedNotConfigured";
                item.ProviderName = _smsProvider.ProviderName;
                item.ErrorMessage = "SMS provider is not configured.";
                item.ProcessedAtUtc = DateTime.UtcNow;
                continue;
            }

            var result = await _smsProvider.SendAsync(item.RecipientPhone, item.MessageBody, ct);
            item.ProviderName = result.ProviderName;
            item.ProcessedAtUtc = DateTime.UtcNow;

            if (result.Success)
            {
                item.Status = "Sent";
                item.ErrorMessage = null;
                sentCount++;
            }
            else
            {
                item.Status = "Failed";
                item.ErrorMessage = result.ErrorMessage;
                _logger.LogWarning(
                    "SMS outbox item {OutboxId} failed via {Provider}.",
                    item.Id,
                    result.ProviderName);
            }

            // Redact credential-bearing SMS bodies once processed.
            if (string.Equals(item.Purpose, "RecipientCredentials", StringComparison.OrdinalIgnoreCase))
            {
                item.MessageBody = "[REDACTED AFTER DISPATCH]";
            }
        }

        await _db.SaveChangesAsync(ct);
        return sentCount;
    }
}
