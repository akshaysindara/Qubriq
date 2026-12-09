namespace Qubriq.API.Models;

public class Payment
{
    public long Id { get; set; }

    public long InvoiceId { get; set; }

    public decimal AmountInr { get; set; }

    public string PaymentMethod { get; set; } = "BankTransfer";

    public string TransactionReference { get; set; } = string.Empty;

    public DateTime PaidAtUtc { get; set; } = DateTime.UtcNow;

    public Invoice Invoice { get; set; } = null!;
}
