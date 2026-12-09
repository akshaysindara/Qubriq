using System;
using Microsoft.EntityFrameworkCore.Migrations;
using MySql.EntityFrameworkCore.Metadata;

#nullable disable

namespace Qubriq.API.Migrations
{
    /// <inheritdoc />
    public partial class AddLogisticsHubsAndDisruptionLogs : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "LogisticsHubs",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("MySQL:ValueGenerationStrategy", MySQLValueGenerationStrategy.IdentityColumn),
                    Code = table.Column<string>(type: "varchar(20)", maxLength: 20, nullable: false),
                    Name = table.Column<string>(type: "varchar(120)", maxLength: 120, nullable: false),
                    City = table.Column<string>(type: "varchar(100)", maxLength: 100, nullable: false),
                    Region = table.Column<string>(type: "varchar(100)", maxLength: 100, nullable: false),
                    Latitude = table.Column<decimal>(type: "decimal(10,7)", precision: 10, scale: 7, nullable: false),
                    Longitude = table.Column<decimal>(type: "decimal(10,7)", precision: 10, scale: 7, nullable: false),
                    CapacityUnits = table.Column<int>(type: "int", nullable: false),
                    CurrentLoadUnits = table.Column<int>(type: "int", nullable: false),
                    Status = table.Column<string>(type: "varchar(30)", maxLength: 30, nullable: false),
                    UpdatedAtUtc = table.Column<DateTime>(type: "datetime(6)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_LogisticsHubs", x => x.Id);
                })
                .Annotation("MySQL:Charset", "utf8mb4");

            migrationBuilder.CreateTable(
                name: "DisruptionNotificationLogs",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("MySQL:ValueGenerationStrategy", MySQLValueGenerationStrategy.IdentityColumn),
                    ShipmentId = table.Column<long>(type: "bigint", nullable: false),
                    HubId = table.Column<long>(type: "bigint", nullable: false),
                    DisruptionKey = table.Column<string>(type: "varchar(100)", maxLength: 100, nullable: false),
                    IsSimulated = table.Column<bool>(type: "tinyint(1)", nullable: false),
                    SentAtUtc = table.Column<DateTime>(type: "datetime(6)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_DisruptionNotificationLogs", x => x.Id);
                    table.ForeignKey(
                        name: "FK_DisruptionNotificationLogs_LogisticsHubs_HubId",
                        column: x => x.HubId,
                        principalTable: "LogisticsHubs",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_DisruptionNotificationLogs_Shipments_ShipmentId",
                        column: x => x.ShipmentId,
                        principalTable: "Shipments",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                })
                .Annotation("MySQL:Charset", "utf8mb4");

            migrationBuilder.CreateTable(
                name: "HubConnections",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("MySQL:ValueGenerationStrategy", MySQLValueGenerationStrategy.IdentityColumn),
                    EdgeCode = table.Column<string>(type: "varchar(30)", maxLength: 30, nullable: false),
                    FromHubId = table.Column<long>(type: "bigint", nullable: false),
                    ToHubId = table.Column<long>(type: "bigint", nullable: false),
                    Highway = table.Column<string>(type: "varchar(40)", maxLength: 40, nullable: false),
                    DistanceKm = table.Column<decimal>(type: "decimal(10,2)", precision: 10, scale: 2, nullable: false),
                    TransitHours = table.Column<decimal>(type: "decimal(6,2)", precision: 6, scale: 2, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_HubConnections", x => x.Id);
                    table.ForeignKey(
                        name: "FK_HubConnections_LogisticsHubs_FromHubId",
                        column: x => x.FromHubId,
                        principalTable: "LogisticsHubs",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_HubConnections_LogisticsHubs_ToHubId",
                        column: x => x.ToHubId,
                        principalTable: "LogisticsHubs",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                })
                .Annotation("MySQL:Charset", "utf8mb4");

            migrationBuilder.CreateIndex(
                name: "IX_DisruptionNotificationLogs_HubId",
                table: "DisruptionNotificationLogs",
                column: "HubId");

            migrationBuilder.CreateIndex(
                name: "IX_DisruptionNotificationLogs_ShipmentId_HubId_DisruptionKey",
                table: "DisruptionNotificationLogs",
                columns: new[] { "ShipmentId", "HubId", "DisruptionKey" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_HubConnections_EdgeCode",
                table: "HubConnections",
                column: "EdgeCode",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_HubConnections_FromHubId",
                table: "HubConnections",
                column: "FromHubId");

            migrationBuilder.CreateIndex(
                name: "IX_HubConnections_ToHubId",
                table: "HubConnections",
                column: "ToHubId");

            migrationBuilder.CreateIndex(
                name: "IX_LogisticsHubs_Code",
                table: "LogisticsHubs",
                column: "Code",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "DisruptionNotificationLogs");

            migrationBuilder.DropTable(
                name: "HubConnections");

            migrationBuilder.DropTable(
                name: "LogisticsHubs");
        }
    }
}
