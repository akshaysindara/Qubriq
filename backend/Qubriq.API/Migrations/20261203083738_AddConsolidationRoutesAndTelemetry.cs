using System;
using Microsoft.EntityFrameworkCore.Migrations;
using MySql.EntityFrameworkCore.Metadata;

#nullable disable

namespace Qubriq.API.Migrations
{
    /// <inheritdoc />
    public partial class AddConsolidationRoutesAndTelemetry : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "RoutePlans",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("MySQL:ValueGenerationStrategy", MySQLValueGenerationStrategy.IdentityColumn),
                    RouteCode = table.Column<string>(type: "varchar(40)", maxLength: 40, nullable: false),
                    ShipmentAssignmentId = table.Column<long>(type: "bigint", nullable: false),
                    OptimizationRunId = table.Column<long>(type: "bigint", nullable: true),
                    CorridorType = table.Column<string>(type: "varchar(40)", maxLength: 40, nullable: false),
                    Status = table.Column<string>(type: "varchar(40)", maxLength: 40, nullable: false),
                    TotalDistanceKm = table.Column<decimal>(type: "decimal(10,2)", precision: 10, scale: 2, nullable: false),
                    EstimatedDurationMinutes = table.Column<int>(type: "int", nullable: false),
                    EstimatedFuelCostInr = table.Column<decimal>(type: "decimal(12,2)", precision: 12, scale: 2, nullable: false),
                    EwayBillValidHours = table.Column<int>(type: "int", nullable: false),
                    SlaCompliant = table.Column<bool>(type: "tinyint(1)", nullable: false),
                    ApprovedAtUtc = table.Column<DateTime>(type: "datetime(6)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RoutePlans", x => x.Id);
                    table.ForeignKey(
                        name: "FK_RoutePlans_OptimizationRuns_OptimizationRunId",
                        column: x => x.OptimizationRunId,
                        principalTable: "OptimizationRuns",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.SetNull);
                    table.ForeignKey(
                        name: "FK_RoutePlans_ShipmentAssignments_ShipmentAssignmentId",
                        column: x => x.ShipmentAssignmentId,
                        principalTable: "ShipmentAssignments",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                })
                .Annotation("MySQL:Charset", "utf8mb4");

            migrationBuilder.CreateTable(
                name: "ShipmentConsolidations",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("MySQL:ValueGenerationStrategy", MySQLValueGenerationStrategy.IdentityColumn),
                    PrimaryShipmentAssignmentId = table.Column<long>(type: "bigint", nullable: false),
                    ConsolidatedShipmentId = table.Column<long>(type: "bigint", nullable: false),
                    StopSequence = table.Column<int>(type: "int", nullable: false),
                    ConsolidatedAtUtc = table.Column<DateTime>(type: "datetime(6)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ShipmentConsolidations", x => x.Id);
                    table.ForeignKey(
                        name: "FK_ShipmentConsolidations_ShipmentAssignments_PrimaryShipmentAs~",
                        column: x => x.PrimaryShipmentAssignmentId,
                        principalTable: "ShipmentAssignments",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_ShipmentConsolidations_Shipments_ConsolidatedShipmentId",
                        column: x => x.ConsolidatedShipmentId,
                        principalTable: "Shipments",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                })
                .Annotation("MySQL:Charset", "utf8mb4");

            migrationBuilder.CreateTable(
                name: "RouteLegs",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("MySQL:ValueGenerationStrategy", MySQLValueGenerationStrategy.IdentityColumn),
                    RoutePlanId = table.Column<long>(type: "bigint", nullable: false),
                    Sequence = table.Column<int>(type: "int", nullable: false),
                    FromHub = table.Column<string>(type: "varchar(150)", maxLength: 150, nullable: false),
                    ToHub = table.Column<string>(type: "varchar(150)", maxLength: 150, nullable: false),
                    DistanceKm = table.Column<decimal>(type: "decimal(10,2)", precision: 10, scale: 2, nullable: false),
                    DurationMinutes = table.Column<int>(type: "int", nullable: false),
                    PlannedArrivalUtc = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    ActualArrivalUtc = table.Column<DateTime>(type: "datetime(6)", nullable: true),
                    LegStatus = table.Column<string>(type: "varchar(30)", maxLength: 30, nullable: false),
                    RiskPercent = table.Column<decimal>(type: "decimal(5,2)", precision: 5, scale: 2, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RouteLegs", x => x.Id);
                    table.ForeignKey(
                        name: "FK_RouteLegs_RoutePlans_RoutePlanId",
                        column: x => x.RoutePlanId,
                        principalTable: "RoutePlans",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                })
                .Annotation("MySQL:Charset", "utf8mb4");

            migrationBuilder.CreateTable(
                name: "VehicleTelemetryLogs",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("MySQL:ValueGenerationStrategy", MySQLValueGenerationStrategy.IdentityColumn),
                    RoutePlanId = table.Column<long>(type: "bigint", nullable: false),
                    VehicleId = table.Column<long>(type: "bigint", nullable: false),
                    Latitude = table.Column<decimal>(type: "decimal(10,7)", precision: 10, scale: 7, nullable: false),
                    Longitude = table.Column<decimal>(type: "decimal(10,7)", precision: 10, scale: 7, nullable: false),
                    SpeedKmh = table.Column<decimal>(type: "decimal(6,2)", precision: 6, scale: 2, nullable: false),
                    CurrentLegSequence = table.Column<int>(type: "int", nullable: false),
                    LegProgressPercent = table.Column<int>(type: "int", nullable: false),
                    DelayMinutes = table.Column<int>(type: "int", nullable: false),
                    CorridorStatus = table.Column<string>(type: "varchar(40)", maxLength: 40, nullable: false),
                    RecordedAtUtc = table.Column<DateTime>(type: "datetime(6)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_VehicleTelemetryLogs", x => x.Id);
                    table.ForeignKey(
                        name: "FK_VehicleTelemetryLogs_RoutePlans_RoutePlanId",
                        column: x => x.RoutePlanId,
                        principalTable: "RoutePlans",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_VehicleTelemetryLogs_Vehicles_VehicleId",
                        column: x => x.VehicleId,
                        principalTable: "Vehicles",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                })
                .Annotation("MySQL:Charset", "utf8mb4");

            migrationBuilder.CreateIndex(
                name: "IX_RouteLegs_RoutePlanId_Sequence",
                table: "RouteLegs",
                columns: new[] { "RoutePlanId", "Sequence" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_RoutePlans_OptimizationRunId",
                table: "RoutePlans",
                column: "OptimizationRunId");

            migrationBuilder.CreateIndex(
                name: "IX_RoutePlans_RouteCode",
                table: "RoutePlans",
                column: "RouteCode",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_RoutePlans_ShipmentAssignmentId",
                table: "RoutePlans",
                column: "ShipmentAssignmentId");

            migrationBuilder.CreateIndex(
                name: "IX_RoutePlans_Status",
                table: "RoutePlans",
                column: "Status");

            migrationBuilder.CreateIndex(
                name: "IX_ShipmentConsolidations_ConsolidatedShipmentId",
                table: "ShipmentConsolidations",
                column: "ConsolidatedShipmentId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_ShipmentConsolidations_PrimaryShipmentAssignmentId",
                table: "ShipmentConsolidations",
                column: "PrimaryShipmentAssignmentId");

            migrationBuilder.CreateIndex(
                name: "IX_VehicleTelemetryLogs_RecordedAtUtc",
                table: "VehicleTelemetryLogs",
                column: "RecordedAtUtc");

            migrationBuilder.CreateIndex(
                name: "IX_VehicleTelemetryLogs_RoutePlanId",
                table: "VehicleTelemetryLogs",
                column: "RoutePlanId");

            migrationBuilder.CreateIndex(
                name: "IX_VehicleTelemetryLogs_VehicleId",
                table: "VehicleTelemetryLogs",
                column: "VehicleId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "RouteLegs");

            migrationBuilder.DropTable(
                name: "ShipmentConsolidations");

            migrationBuilder.DropTable(
                name: "VehicleTelemetryLogs");

            migrationBuilder.DropTable(
                name: "RoutePlans");
        }
    }
}
