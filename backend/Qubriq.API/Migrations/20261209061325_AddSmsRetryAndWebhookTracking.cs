using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Qubriq.API.Migrations
{
    /// <inheritdoc />
    public partial class AddSmsRetryAndWebhookTracking : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "ErrorCode",
                table: "SmsOutboxMessages",
                type: "longtext",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "IsPermanentFailure",
                table: "SmsOutboxMessages",
                type: "tinyint(1)",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<DateTime>(
                name: "NextRetryAtUtc",
                table: "SmsOutboxMessages",
                type: "datetime(6)",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "RetryCount",
                table: "SmsOutboxMessages",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<bool>(
                name: "SmsConsent",
                table: "ShipmentRecipients",
                type: "tinyint(1)",
                nullable: false,
                defaultValue: false);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "ErrorCode",
                table: "SmsOutboxMessages");

            migrationBuilder.DropColumn(
                name: "IsPermanentFailure",
                table: "SmsOutboxMessages");

            migrationBuilder.DropColumn(
                name: "NextRetryAtUtc",
                table: "SmsOutboxMessages");

            migrationBuilder.DropColumn(
                name: "RetryCount",
                table: "SmsOutboxMessages");

            migrationBuilder.DropColumn(
                name: "SmsConsent",
                table: "ShipmentRecipients");
        }
    }
}
