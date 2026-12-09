using System;
using Microsoft.EntityFrameworkCore.Migrations;
using MySql.EntityFrameworkCore.Metadata;

#nullable disable

namespace Qubriq.API.Migrations
{
    /// <inheritdoc />
    public partial class AddComplianceRecords : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "ComplianceRecords",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("MySQL:ValueGenerationStrategy", MySQLValueGenerationStrategy.IdentityColumn),
                    ShipmentId = table.Column<long>(type: "bigint", nullable: false),
                    TrackingNumber = table.Column<string>(type: "varchar(60)", maxLength: 60, nullable: false),
                    ConsignorName = table.Column<string>(type: "varchar(200)", maxLength: 200, nullable: true),
                    ConsignorAddress = table.Column<string>(type: "varchar(500)", maxLength: 500, nullable: true),
                    ConsigneeName = table.Column<string>(type: "varchar(200)", maxLength: 200, nullable: true),
                    ConsigneeAddress = table.Column<string>(type: "varchar(500)", maxLength: 500, nullable: true),
                    Origin = table.Column<string>(type: "varchar(250)", maxLength: 250, nullable: false),
                    Destination = table.Column<string>(type: "varchar(250)", maxLength: 250, nullable: false),
                    DistanceKm = table.Column<decimal>(type: "decimal(10,2)", precision: 10, scale: 2, nullable: true),
                    ComplianceStatus = table.Column<string>(type: "varchar(60)", maxLength: 60, nullable: false),
                    IsEwayBillRegistered = table.Column<bool>(type: "tinyint(1)", nullable: false),
                    EwayBillNumber = table.Column<string>(type: "varchar(40)", maxLength: 40, nullable: true),
                    GeneratedAtUtc = table.Column<DateTime>(type: "datetime(6)", nullable: true),
                    ValidUntilUtc = table.Column<DateTime>(type: "datetime(6)", nullable: true),
                    TransporterId = table.Column<string>(type: "varchar(60)", maxLength: 60, nullable: true),
                    VehicleNumber = table.Column<string>(type: "varchar(40)", maxLength: 40, nullable: true),
                    DocumentNumber = table.Column<string>(type: "varchar(60)", maxLength: 60, nullable: true),
                    DocumentDateUtc = table.Column<DateTime>(type: "datetime(6)", nullable: true),
                    SupportingDocumentName = table.Column<string>(type: "varchar(255)", maxLength: 255, nullable: true),
                    CreatedAtUtc = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    UpdatedAtUtc = table.Column<DateTime>(type: "datetime(6)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ComplianceRecords", x => x.Id);
                    table.ForeignKey(
                        name: "FK_ComplianceRecords_Shipments_ShipmentId",
                        column: x => x.ShipmentId,
                        principalTable: "Shipments",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                })
                .Annotation("MySQL:Charset", "utf8mb4");

            migrationBuilder.CreateIndex(
                name: "IX_ComplianceRecords_ShipmentId",
                table: "ComplianceRecords",
                column: "ShipmentId",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ComplianceRecords");
        }
    }
}
