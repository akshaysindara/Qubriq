using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Qubriq.API.Migrations
{
    /// <inheritdoc />
    public partial class AddVehiclePrimaryDriver : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<long>(
                name: "PrimaryDriverId",
                table: "Vehicles",
                type: "bigint",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "UpdatedAtUtc",
                table: "Vehicles",
                type: "datetime(6)",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Vehicles_PrimaryDriverId",
                table: "Vehicles",
                column: "PrimaryDriverId",
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "FK_Vehicles_Drivers_PrimaryDriverId",
                table: "Vehicles",
                column: "PrimaryDriverId",
                principalTable: "Drivers",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Vehicles_Drivers_PrimaryDriverId",
                table: "Vehicles");

            migrationBuilder.DropIndex(
                name: "IX_Vehicles_PrimaryDriverId",
                table: "Vehicles");

            migrationBuilder.DropColumn(
                name: "PrimaryDriverId",
                table: "Vehicles");

            migrationBuilder.DropColumn(
                name: "UpdatedAtUtc",
                table: "Vehicles");
        }
    }
}
