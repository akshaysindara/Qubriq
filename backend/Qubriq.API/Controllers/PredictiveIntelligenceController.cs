using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;
using Qubriq.API.Data;
using Qubriq.API.Services.PredictiveIntelligence;

namespace Qubriq.API.Controllers;

[ApiController]
[Route("api/predictive-intelligence")]
[Authorize(Roles = "Admin,OperationsDispatcher")]
public class PredictiveIntelligenceController : ControllerBase
{
    private readonly QubriqDbContext _db;
    private readonly PredictiveIntelligenceService _predictive;

    public PredictiveIntelligenceController(
        QubriqDbContext db,
        PredictiveIntelligenceService predictive)
    {
        _db = db;
        _predictive = predictive;
    }

    private long? UserId()
    {
        var value = User.FindFirst("sub")?.Value
            ?? User.FindFirst(ClaimTypes.NameIdentifier)?.Value;

        return long.TryParse(value, out var id) ? id : null;
    }

    private async Task<bool> Allowed(string permission)
    {
        var id = UserId();
        if (!id.HasValue) return false;

        if (!await _db.Users.AnyAsync(x => x.Id == id.Value && x.IsActive))
            return false;

        return await _db.UserRoles
            .Where(x => x.UserId == id.Value)
            .Join(_db.RolePermissions, ur => ur.RoleId, rp => rp.RoleId, (_, rp) => rp)
            .AnyAsync(x => x.IsAllowed && x.Permission.Code == permission);
    }

    private static List<PredictionFactorDto> ParseFactors(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return new();
        try
        {
            return JsonSerializer.Deserialize<List<PredictionFactorDto>>(json) ?? new();
        }
        catch
        {
            return new();
        }
    }

    [HttpGet("dashboard")]
    public async Task<IActionResult> GetDashboard()
    {
        if (!await Allowed("predictions.view"))
            return Forbid();

        var activeShipments = await _db.Shipments
            .AsNoTracking()
            .Where(s => s.Status != "Delivered" && s.Status != "Cancelled" && s.Status != "Rejected")
            .Select(s => new
            {
                s.Id,
                s.TrackingNumber,
                s.Origin,
                s.Destination,
                s.Status,
                s.Priority,
                s.CreatedAtUtc,
                s.ExpectedDeliveryUtc,
                LatestPrediction = s.Predictions
                    .OrderByDescending(p => p.CreatedAtUtc)
                    .FirstOrDefault(),
                PreviousPrediction = s.Predictions
                    .OrderByDescending(p => p.CreatedAtUtc)
                    .Skip(1)
                    .FirstOrDefault()
            })
            .ToListAsync();

        var evaluated = activeShipments.Where(x => x.LatestPrediction != null).ToList();

        var highRisk = evaluated.Count(x => x.LatestPrediction!.RiskLevel == "High");
        var mediumRisk = evaluated.Count(x => x.LatestPrediction!.RiskLevel == "Medium");
        var lowRisk = evaluated.Count(x => x.LatestPrediction!.RiskLevel == "Low");

        var predictedLate = evaluated.Count(x => x.LatestPrediction!.PredictedDelayMinutes > 0);
        var avgDelayMinutes = evaluated.Count > 0
            ? Math.Round(evaluated.Average(x => Math.Max(0, x.LatestPrediction!.PredictedDelayMinutes)), 1)
            : 0;

        var activeAlertsCount = await _db.PredictionAlerts
            .CountAsync(a => !a.IsAcknowledged);

        // 7-day demand forecast based on trailing 28-day day-of-week shipment averages
        // (combines real bookings + background HistoricalLaneRecords so forecasts work cleanly)
        var since28Days = DateTime.UtcNow.Date.AddDays(-28);

        var realRecentDates = await _db.Shipments
            .AsNoTracking()
            .Where(s => s.CreatedAtUtc >= since28Days)
            .Select(s => s.CreatedAtUtc)
            .ToListAsync();

        var backgroundRecentDates = await _db.HistoricalLaneRecords
            .AsNoTracking()
            .Where(h => h.DispatchedAtUtc >= since28Days)
            .Select(h => h.DispatchedAtUtc)
            .ToListAsync();

        var recentShipments = realRecentDates
            .Concat(backgroundRecentDates)
            .ToList();

        var dayOfWeekAvg = Enum.GetValues<DayOfWeek>()
            .ToDictionary(
                dow => dow,
                dow =>
                {
                    var count = recentShipments.Count(d => d.DayOfWeek == dow);
                    return Math.Round(count / 4.0, 1);
                });

        var next7Start = DateTime.UtcNow.Date.AddDays(1);
        var next7End = DateTime.UtcNow.Date.AddDays(8);
        var scheduledPickupDates = await _db.Shipments
            .AsNoTracking()
            .Where(s => s.PickupDateUtc.HasValue && s.PickupDateUtc.Value >= next7Start && s.PickupDateUtc.Value < next7End)
            .Select(s => s.PickupDateUtc!.Value.Date)
            .ToListAsync();

        var forecast7Days = Enumerable.Range(1, 7)
            .Select(offset =>
            {
                var date = DateTime.UtcNow.Date.AddDays(offset);
                var histAvg = dayOfWeekAvg[date.DayOfWeek];
                var expected = recentShipments.Count == 0 ? 0 : (int)Math.Round(histAvg);
                var actualCount = scheduledPickupDates.Count(d => d == date);
                return new
                {
                    date = date.ToString("yyyy-MM-dd"),
                    day = date.ToString("ddd"),
                    expectedShipments = expected,
                    historicalAverage = histAvg,
                    actualScheduledShipments = actualCount
                };
            })
            .ToList();

        // Top risky lanes from delivered history (real + background HistoricalLaneRecords)
        var realDelivered = await _db.Shipments
            .AsNoTracking()
            .Where(s =>
                s.Status == "Delivered" &&
                s.ActualDispatchedAtUtc.HasValue &&
                s.ActualDeliveredAtUtc.HasValue)
            .Select(s => new
            {
                s.Origin,
                s.Destination,
                DispatchAt = s.ActualDispatchedAtUtc!.Value,
                DeliveredAt = s.ActualDeliveredAtUtc!.Value,
                ExpectedAt = s.ExpectedDeliveryUtc
            })
            .ToListAsync();

        var backgroundDelivered = await _db.HistoricalLaneRecords
            .AsNoTracking()
            .Select(h => new
            {
                h.Origin,
                h.Destination,
                DispatchAt = h.DispatchedAtUtc,
                DeliveredAt = h.DeliveredAtUtc,
                ExpectedAt = h.PromisedDeliveryUtc
            })
            .ToListAsync();

        var deliveredHistory = realDelivered
            .Concat(backgroundDelivered)
            .ToList();

        var routeRisks = deliveredHistory
            .GroupBy(x => new { x.Origin, x.Destination })
            .Select(g =>
            {
                var total = g.Count();
                var avgHours = Math.Round(g.Average(x => (x.DeliveredAt - x.DispatchAt).TotalHours), 1);
                var lateCount = g.Count(x => x.ExpectedAt.HasValue && x.DeliveredAt > x.ExpectedAt.Value);
                var lateRate = total > 0 ? Math.Round((double)lateCount / total * 100, 1) : 0;
                return new
                {
                    lane = $"{g.Key.Origin} -> {g.Key.Destination}",
                    g.Key.Origin,
                    g.Key.Destination,
                    tripCount = total,
                    avgTransitHours = avgHours,
                    lateRatePercent = lateRate,
                    riskLevel = lateRate >= 35 ? "High" : lateRate >= 20 ? "Medium" : "Low"
                };
            })
            .OrderByDescending(x => x.lateRatePercent)
            .Take(6)
            .ToList();

        var alerts = await _db.PredictionAlerts
            .AsNoTracking()
            .OrderBy(a => a.IsAcknowledged)
            .ThenByDescending(a => a.CreatedAtUtc)
            .Take(50)
            .Select(a => new
            {
                a.Id,
                a.ShipmentId,
                trackingNumber = a.Shipment.TrackingNumber,
                origin = a.Shipment.Origin,
                destination = a.Shipment.Destination,
                a.AlertType,
                a.Severity,
                a.Title,
                a.Message,
                a.RecommendedAction,
                a.IsAcknowledged,
                a.AcknowledgedAtUtc,
                a.CreatedAtUtc
            })
            .ToListAsync();

        var activeRouteIntelligence = activeShipments
            .GroupBy(s => new { s.Origin, s.Destination })
            .Select(g =>
            {
                var scored = g.Where(x => x.LatestPrediction != null).ToList();
                var hCount = scored.Count(x => x.LatestPrediction!.RiskLevel == "High");
                var mCount = scored.Count(x => x.LatestPrediction!.RiskLevel == "Medium");
                var lCount = scored.Count(x => x.LatestPrediction!.RiskLevel == "Low");
                var avgDelay = scored.Count > 0
                    ? Math.Round(scored.Average(x => Math.Max(0, x.LatestPrediction!.PredictedDelayMinutes)), 1)
                    : 0;
                var level = hCount > 0 ? "High" : mCount > 0 ? "Medium" : "Low";
                return new
                {
                    lane = $"{g.Key.Origin} -> {g.Key.Destination}",
                    g.Key.Origin,
                    g.Key.Destination,
                    activeShipmentsCount = g.Count(),
                    highRiskCount = hCount,
                    mediumRiskCount = mCount,
                    lowRiskCount = lCount,
                    avgPredictedDelayMinutes = avgDelay,
                    routeRiskLevel = level
                };
            })
            .OrderByDescending(x => x.highRiskCount)
            .ThenByDescending(x => x.avgPredictedDelayMinutes)
            .ToList();

        var shipmentsList = activeShipments
            .OrderByDescending(x => x.LatestPrediction?.DelayProbability ?? -1m)
            .Select(x => new
            {
                x.Id,
                x.TrackingNumber,
                x.Origin,
                x.Destination,
                x.Status,
                x.Priority,
                x.CreatedAtUtc,
                x.ExpectedDeliveryUtc,
                prediction = x.LatestPrediction == null ? null : new
                {
                    x.LatestPrediction.Id,
                    x.LatestPrediction.PredictedEtaUtc,
                    x.LatestPrediction.PredictedDelayMinutes,
                    x.LatestPrediction.DelayProbability,
                    x.LatestPrediction.RiskLevel,
                    x.LatestPrediction.ConfidenceScore,
                    x.LatestPrediction.ModelVersion,
                    factors = ParseFactors(x.LatestPrediction.FactorsJson),
                    x.LatestPrediction.CreatedAtUtc
                },
                previousPrediction = x.PreviousPrediction == null ? null : new
                {
                    x.PreviousPrediction.Id,
                    x.PreviousPrediction.PredictedEtaUtc,
                    x.PreviousPrediction.PredictedDelayMinutes,
                    x.PreviousPrediction.RiskLevel,
                    x.PreviousPrediction.CreatedAtUtc
                }
            })
            .ToList();

        // Model accuracy summary from PredictionActuals
        var actuals = await _db.PredictionActuals
            .AsNoTracking()
            .OrderByDescending(a => a.RecordedAtUtc)
            .Take(200)
            .ToListAsync();

        var meanAbsoluteErrorMinutes = actuals.Count > 0
            ? Math.Round(actuals.Average(a => a.AbsoluteErrorMinutes), 1)
            : 0;

        return Ok(new
        {
            kpis = new
            {
                totalActiveShipments = activeShipments.Count,
                highRiskCount = highRisk,
                mediumRiskCount = mediumRisk,
                lowRiskCount = lowRisk,
                predictedLateCount = predictedLate,
                avgPredictedDelayMinutes = avgDelayMinutes,
                next7DaysExpectedShipments = forecast7Days.Sum(x => x.expectedShipments),
                activeAlertsCount,
                evaluatedActualsCount = actuals.Count,
                meanAbsoluteErrorMinutes,
                hasForecastHistory = recentShipments.Count > 0,
                trailing28DayCount = recentShipments.Count
            },
            forecast7Days,
            routeRisks,
            activeRouteIntelligence,
            alerts,
            shipments = shipmentsList
        });
    }

    [HttpGet("export-pdf")]
    public async Task<IActionResult> ExportReportPdf()
    {
        if (!await Allowed("predictions.view"))
            return Forbid();

        var activeShipments = await _db.Shipments
            .AsNoTracking()
            .Where(s => s.Status != "Delivered" && s.Status != "Cancelled" && s.Status != "Rejected")
            .Select(s => new
            {
                s.TrackingNumber,
                s.Origin,
                s.Destination,
                s.Status,
                s.ExpectedDeliveryUtc,
                Latest = s.Predictions.OrderByDescending(p => p.CreatedAtUtc).FirstOrDefault()
            })
            .ToListAsync();

        var openAlerts = await _db.PredictionAlerts
            .AsNoTracking()
            .Where(a => !a.IsAcknowledged)
            .OrderByDescending(a => a.CreatedAtUtc)
            .Take(30)
            .Select(a => new { a.AlertType, a.Severity, Tracking = a.Shipment.TrackingNumber, a.Title, a.CreatedAtUtc })
            .ToListAsync();

        var generatedAt = DateTime.UtcNow.ToString("yyyy-MM-dd HH:mm:ss 'UTC'");
        var high = activeShipments.Count(x => x.Latest?.RiskLevel == "High");
        var med = activeShipments.Count(x => x.Latest?.RiskLevel == "Medium");
        var low = activeShipments.Count(x => x.Latest?.RiskLevel == "Low");

        var pdfBytes = Document.Create(container =>
        {
            container.Page(page =>
            {
                page.Size(PageSizes.A4);
                page.Margin(28);
                page.DefaultTextStyle(x => x.FontSize(9));

                page.Header().Column(col =>
                {
                    col.Item().Text("QUBRIQ — PREDICTIVE INTELLIGENCE OPERATIONAL REPORT").Bold().FontSize(14).FontColor(Colors.Blue.Darken3);
                    col.Item().Text($"Generated: {generatedAt} · Model: Trailing 28-day baseline & rule-based risk scoring").FontSize(8).FontColor(Colors.Grey.Darken1);
                    col.Item().PaddingTop(4).LineHorizontal(1).LineColor(Colors.Grey.Lighten1);
                });

                page.Content().PaddingVertical(10).Column(col =>
                {
                    col.Spacing(10);
                    col.Item().Text($"Active Shipments: {activeShipments.Count} · High Risk: {high} · Medium Risk: {med} · Low Risk: {low} · Open Alerts: {openAlerts.Count}").Bold();

                    col.Item().Text("High & Medium Risk Shipments").Bold().FontSize(11);
                    var risky = activeShipments.Where(x => x.Latest?.RiskLevel == "High" || x.Latest?.RiskLevel == "Medium").ToList();
                    if (risky.Count == 0)
                    {
                        col.Item().Text("No High or Medium risk active shipments.");
                    }
                    else
                    {
                        col.Item().Table(t =>
                        {
                            t.ColumnsDefinition(c => { c.RelativeColumn(2); c.RelativeColumn(3); c.RelativeColumn(1); c.RelativeColumn(1); });
                            t.Header(h => { h.Cell().Text("Tracking ID").Bold(); h.Cell().Text("Route").Bold(); h.Cell().Text("Risk").Bold(); h.Cell().Text("Delay (min)").Bold(); });
                            foreach (var r in risky)
                            {
                                t.Cell().Text(r.TrackingNumber);
                                t.Cell().Text($"{r.Origin} -> {r.Destination}");
                                t.Cell().Text(r.Latest!.RiskLevel);
                                t.Cell().Text(r.Latest!.PredictedDelayMinutes.ToString());
                            }
                        });
                    }

                    col.Item().Text("Open Prediction Alerts").Bold().FontSize(11);
                    if (openAlerts.Count == 0)
                    {
                        col.Item().Text("No unacknowledged prediction alerts.");
                    }
                    else
                    {
                        col.Item().Table(t =>
                        {
                            t.ColumnsDefinition(c => { c.RelativeColumn(2); c.RelativeColumn(2); c.RelativeColumn(1); c.RelativeColumn(3); });
                            t.Header(h => { h.Cell().Text("Tracking ID").Bold(); h.Cell().Text("Type").Bold(); h.Cell().Text("Severity").Bold(); h.Cell().Text("Title").Bold(); });
                            foreach (var a in openAlerts)
                            {
                                t.Cell().Text(a.Tracking);
                                t.Cell().Text(a.AlertType);
                                t.Cell().Text(a.Severity);
                                t.Cell().Text(a.Title);
                            }
                        });
                    }
                });

                page.Footer().Row(row =>
                {
                    row.RelativeItem().Text($"Qubriq Predictive Intelligence · {generatedAt}").FontSize(8).FontColor(Colors.Grey.Darken1);
                    row.RelativeItem().AlignRight().Text(x => { x.Span("Page ").FontSize(8); x.CurrentPageNumber().FontSize(8); });
                });
            });
        }).GeneratePdf();

        return File(pdfBytes, "application/pdf", $"Qubriq-Predictive-Report-{DateTime.UtcNow:yyyyMMdd}.pdf");
    }

    [HttpGet("shipments/{id:long}")]
    public async Task<IActionResult> GetShipmentPredictionDetails(long id)
    {
        if (!await Allowed("predictions.view"))
            return Forbid();

        var shipment = await _db.Shipments
            .AsNoTracking()
            .Where(s => s.Id == id)
            .Select(s => new
            {
                s.Id,
                s.TrackingNumber,
                s.Origin,
                s.Destination,
                s.Status,
                s.Priority,
                s.CreatedAtUtc,
                s.PickupDateUtc,
                s.ActualPickupAtUtc,
                s.ActualDispatchedAtUtc,
                s.ExpectedDeliveryUtc,
                s.ActualDeliveredAtUtc
            })
            .FirstOrDefaultAsync();

        if (shipment == null)
            return NotFound(new { message = "Shipment not found." });

        var predictions = await _db.ShipmentPredictions
            .AsNoTracking()
            .Where(p => p.ShipmentId == id)
            .OrderByDescending(p => p.CreatedAtUtc)
            .Take(15)
            .ToListAsync();

        var trackingEvents = await _db.ShipmentTrackingEvents
            .AsNoTracking()
            .Where(e => e.ShipmentId == id)
            .OrderBy(e => e.EventTimestampUtc)
            .Select(e => new
            {
                e.Id,
                e.Status,
                e.Location,
                e.Description,
                e.Source,
                e.EventTimestampUtc
            })
            .ToListAsync();

        return Ok(new
        {
            shipment,
            predictions = predictions.Select(p => new
            {
                p.Id,
                p.PromisedDeliveryUtc,
                p.PredictedEtaUtc,
                p.PredictedDelayMinutes,
                p.DelayProbability,
                p.RiskLevel,
                p.ConfidenceScore,
                factors = ParseFactors(p.FactorsJson),
                p.ModelVersion,
                p.CreatedAtUtc
            }),
            trackingEvents
        });
    }

    [HttpPost("shipments/{id:long}/predict")]
    public async Task<IActionResult> RunPrediction(long id)
    {
        if (!await Allowed("predictions.run"))
            return Forbid();

        var shipment = await _db.Shipments.FirstOrDefaultAsync(s => s.Id == id);
        if (shipment == null)
            return NotFound(new { message = "Shipment not found." });

        var prediction = await _predictive.EvaluateAndSaveShipmentPredictionAsync(shipment);
        await _db.SaveChangesAsync();

        return Ok(new
        {
            prediction.Id,
            prediction.ShipmentId,
            prediction.PredictedEtaUtc,
            prediction.PredictedDelayMinutes,
            prediction.DelayProbability,
            prediction.RiskLevel,
            prediction.ConfidenceScore,
            factors = ParseFactors(prediction.FactorsJson),
            prediction.CreatedAtUtc
        });
    }

    [HttpPost("evaluate-all")]
    public async Task<IActionResult> EvaluateAllActive()
    {
        if (!await Allowed("predictions.run"))
            return Forbid();

        var activeShipments = await _db.Shipments
            .Where(s => s.Status != "Delivered" && s.Status != "Cancelled" && s.Status != "Rejected")
            .ToListAsync();

        foreach (var shipment in activeShipments)
        {
            await _predictive.EvaluateAndSaveShipmentPredictionAsync(shipment);
        }

        await _db.SaveChangesAsync();

        return Ok(new { evaluatedCount = activeShipments.Count });
    }

    [HttpPost("alerts/{id:long}/acknowledge")]
    public async Task<IActionResult> AcknowledgeAlert(long id)
    {
        if (!await Allowed("alerts.acknowledge"))
            return Forbid();

        var alert = await _db.PredictionAlerts.FirstOrDefaultAsync(a => a.Id == id);
        if (alert == null)
            return NotFound(new { message = "Alert not found." });

        alert.IsAcknowledged = true;
        alert.AcknowledgedByUserId = UserId();
        alert.AcknowledgedAtUtc = DateTime.UtcNow;

        await _db.SaveChangesAsync();

        return Ok(new { alert.Id, alert.IsAcknowledged, alert.AcknowledgedAtUtc });
    }
}