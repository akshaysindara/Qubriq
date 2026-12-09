using System;
using Microsoft.EntityFrameworkCore.Migrations;
using MySql.EntityFrameworkCore.Metadata;

#nullable disable

namespace Qubriq.API.Migrations
{
    /// <inheritdoc />
    public partial class AddDispatcherSignupAndAutoRecipientSupport : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "MustChangePassword",
                table: "Users",
                type: "tinyint(1)",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "PhoneNumber",
                table: "Users",
                type: "varchar(30)",
                maxLength: 30,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "PackageCount",
                table: "ShipmentRecipients",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<string>(
                name: "RecipientEmail",
                table: "ShipmentRecipients",
                type: "longtext",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "RecipientName",
                table: "ShipmentRecipients",
                type: "longtext",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "RecipientPhone",
                table: "ShipmentRecipients",
                type: "longtext",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "SmsOutboxMessages",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("MySQL:ValueGenerationStrategy", MySQLValueGenerationStrategy.IdentityColumn),
                    RecipientPhone = table.Column<string>(type: "varchar(30)", maxLength: 30, nullable: false),
                    MessageBody = table.Column<string>(type: "varchar(1000)", maxLength: 1000, nullable: false),
                    Purpose = table.Column<string>(type: "varchar(50)", maxLength: 50, nullable: false),
                    RelatedEntityType = table.Column<string>(type: "varchar(50)", maxLength: 50, nullable: true),
                    RelatedEntityId = table.Column<string>(type: "varchar(64)", maxLength: 64, nullable: true),
                    Status = table.Column<string>(type: "varchar(20)", maxLength: 20, nullable: false),
                    ProviderName = table.Column<string>(type: "varchar(40)", maxLength: 40, nullable: true),
                    ErrorMessage = table.Column<string>(type: "varchar(500)", maxLength: 500, nullable: true),
                    IsSimulated = table.Column<bool>(type: "tinyint(1)", nullable: false),
                    CreatedAtUtc = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    ProcessedAtUtc = table.Column<DateTime>(type: "datetime(6)", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_SmsOutboxMessages", x => x.Id);
                })
                .Annotation("MySQL:Charset", "utf8mb4");

            migrationBuilder.CreateIndex(
                name: "IX_SmsOutboxMessages_Status_CreatedAtUtc",
                table: "SmsOutboxMessages",
                columns: new[] { "Status", "CreatedAtUtc" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "SmsOutboxMessages");

            migrationBuilder.DropColumn(
                name: "MustChangePassword",
                table: "Users");

            migrationBuilder.DropColumn(
                name: "PhoneNumber",
                table: "Users");

            migrationBuilder.DropColumn(
                name: "PackageCount",
                table: "ShipmentRecipients");

            migrationBuilder.DropColumn(
                name: "RecipientEmail",
                table: "ShipmentRecipients");

            migrationBuilder.DropColumn(
                name: "RecipientName",
                table: "ShipmentRecipients");

            migrationBuilder.DropColumn(
                name: "RecipientPhone",
                table: "ShipmentRecipients");
        }
    }
}
