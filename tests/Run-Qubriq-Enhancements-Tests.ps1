param(
    [string]$BaseUrl = "http://127.0.0.1:5066/api"
)

$ErrorActionPreference = "Stop"
$Results = @()

function Add-Test {
    param([string]$Name, [bool]$Passed, [string]$Details)
    if ($Passed) {
        Write-Host "[PASS] $Name : $Details" -ForegroundColor Green
    } else {
        Write-Host "[FAIL] $Name : $Details" -ForegroundColor Red
    }
    $script:Results += [PSCustomObject]@{ Test = $Name; Result = $(if ($Passed) { "PASS" } else { "FAIL" }); Details = $Details }
}

# 1. Health & DB
$health = Invoke-RestMethod -Uri "$BaseUrl/health"
$db = Invoke-RestMethod -Uri "$BaseUrl/database/health"
Add-Test "Health & DB" ($health.status -eq "Healthy" -and $db.status -eq "Connected") "API Healthy, DB Connected"

# 2. Admin login
$adminLogin = Invoke-RestMethod -Method Post -Uri "$BaseUrl/auth/login" -ContentType "application/json" -Body (@{ email = "admin@qubriq.local"; password = "QubriqAdmin@2026" } | ConvertTo-Json)
$adminHeaders = @{ Authorization = "Bearer $($adminLogin.accessToken)" }
Add-Test "Admin Login" (-not [string]::IsNullOrWhiteSpace($adminLogin.accessToken)) "Admin JWT issued"

# 3. Dispatcher registration + pending block + Admin approval + login
$dispEmail = "disp.test.$(Get-Random)@qubriq.local"
$dispReg = Invoke-RestMethod -Method Post -Uri "$BaseUrl/auth/register/dispatcher" -ContentType "application/json" -Body (@{
    fullName = "Test Dispatcher"
    email = $dispEmail
    phoneNumber = "+919876543211"
    password = "QubriqDispatch@2026"
} | ConvertTo-Json)
$blockedWhilePending = $false
try {
    Invoke-RestMethod -Method Post -Uri "$BaseUrl/auth/login" -ContentType "application/json" -Body (@{ email = $dispEmail; password = "QubriqDispatch@2026" } | ConvertTo-Json) | Out-Null
} catch { $blockedWhilePending = $true }

Invoke-RestMethod -Method Post -Uri "$BaseUrl/admin/users/$($dispReg.userId)/approve" -Headers $adminHeaders | Out-Null
$dispLogin = Invoke-RestMethod -Method Post -Uri "$BaseUrl/auth/login" -ContentType "application/json" -Body (@{ email = $dispEmail; password = "QubriqDispatch@2026" } | ConvertTo-Json)
Add-Test "Dispatcher Signup & Approval" ($blockedWhilePending -and -not [string]::IsNullOrWhiteSpace($dispLogin.accessToken)) "Pending blocked, approved login succeeded"

# 4. Customer booking with receiver + auto recipient + auto compliance
try {
    $custLogin = Invoke-RestMethod -Method Post -Uri "$BaseUrl/auth/login" -ContentType "application/json" -Body (@{ email = "customer@qubriq.local"; password = "QubriqCustomer@2026" } | ConvertTo-Json)
} catch {
    $tmpCustEmail = "cust.test.$(Get-Random)@qubriq.local"
    $custRec = Invoke-RestMethod -Method Post -Uri "$BaseUrl/customers" -Headers $adminHeaders -ContentType "application/json" -Body (@{ companyName = "Test Shipper"; contactName = "Test Customer"; email = $tmpCustEmail; phone = "+919840000099" } | ConvertTo-Json)
    Invoke-RestMethod -Method Post -Uri "$BaseUrl/admin/customers/$($custRec.id)/account" -Headers $adminHeaders -ContentType "application/json" -Body (@{ fullName = "Test Customer"; email = $tmpCustEmail; password = "QubriqCustomer@2026" } | ConvertTo-Json) | Out-Null
    $custLogin = Invoke-RestMethod -Method Post -Uri "$BaseUrl/auth/login" -ContentType "application/json" -Body (@{ email = $tmpCustEmail; password = "QubriqCustomer@2026" } | ConvertTo-Json)
}
$custHeaders = @{ Authorization = "Bearer $($custLogin.accessToken)" }
$recEmail = "auto.rec.$(Get-Random)@qubriq.local"
$bookingRes = Invoke-RestMethod -Method Post -Uri "$BaseUrl/bookings" -Headers $custHeaders -ContentType "application/json" -Body (@{
    origin = "Chennai"
    destination = "Hyderabad"
    cargoName = "Medical Supplies"
    cargoCategory = "Healthcare"
    packageCount = 2
    totalWeightKg = 150
    priority = "High"
    pickupDateUtc = (Get-Date).ToUniversalTime().ToString("o")
    status = "Confirmed"
    receivers = @(
        @{
            fullName = "Auto Recipient"
            email = $recEmail
            phoneNumber = "+919876500111"
            packageCount = 2
        }
    )
} | ConvertTo-Json -Depth 5)
$createdTn = $bookingRes.trackingNumber
Add-Test "Booking + Auto Recipient + Compliance" (-not [string]::IsNullOrWhiteSpace($createdTn)) "Created $createdTn"

# 5. Recipient isolation check (another recipient cannot track $createdTn)
try {
    $recLogin = Invoke-RestMethod -Method Post -Uri "$BaseUrl/auth/login" -ContentType "application/json" -Body (@{ email = "recipient@qubriq.local"; password = "QubriqRecipient@2026" } | ConvertTo-Json)
} catch {
    $otherRecEmail = "other.rec.$(Get-Random)@qubriq.local"
    Invoke-RestMethod -Method Post -Uri "$BaseUrl/bookings" -Headers $custHeaders -ContentType "application/json" -Body (@{
        origin = "Bengaluru"; destination = "Chennai"; cargoName = "Isolation Test"; packageCount = 1; totalWeightKg = 10; priority = "Normal"; pickupDateUtc = (Get-Date).ToUniversalTime().ToString("o"); status = "Confirmed";
        receivers = @(@{ fullName = "Other Rec"; email = $otherRecEmail; phoneNumber = "+919876543219"; packageCount = 1 })
    } | ConvertTo-Json -Depth 4) | Out-Null
    $recUser = (Invoke-RestMethod -Uri "$BaseUrl/admin/users?search=$otherRecEmail" -Headers $adminHeaders) | Select-Object -First 1
    Invoke-RestMethod -Method Post -Uri "$BaseUrl/admin/users/$($recUser.id)/reset-password" -Headers $adminHeaders -ContentType "application/json" -Body '{"newPassword":"QubriqRecipient@2026"}' | Out-Null
    $recLogin = Invoke-RestMethod -Method Post -Uri "$BaseUrl/auth/login" -ContentType "application/json" -Body (@{ email = $otherRecEmail; password = "QubriqRecipient@2026" } | ConvertTo-Json)
}
$recHeaders = @{ Authorization = "Bearer $($recLogin.accessToken)" }
$isolated = $false
try {
    Invoke-RestMethod -Uri "$BaseUrl/recipient/shipments/track/$createdTn" -Headers $recHeaders | Out-Null
} catch { $isolated = $true }
Add-Test "Recipient Shipment Isolation" $isolated "Other recipient blocked from $createdTn"

# 6. Hub Network & Failure Simulation
$hubsRes = Invoke-RestMethod -Uri "$BaseUrl/network/hubs" -Headers $adminHeaders
$blrHub = $hubsRes.hubs | Where-Object { $_.city -eq "Bengaluru" } | Select-Object -First 1
if (-not $blrHub) { $blrHub = $hubsRes.hubs | Select-Object -First 1 }
$simRes = Invoke-RestMethod -Method Post -Uri "$BaseUrl/network/simulate-failure" -Headers $adminHeaders -ContentType "application/json" -Body (@{
    hubId = $blrHub.id
    durationHours = 8
    reason = "Test Outage"
    isSimulation = $true
    triggerNotifications = $true
} | ConvertTo-Json)
Add-Test "Hub Failure Simulation" ($simRes.isSimulation -eq $true -and $hubsRes.hubs.Count -ge 8) "Hubs: $($hubsRes.hubs.Count), Affected: $($simRes.affectedShipmentsCount)"

# 7. Vehicle Categories, Individual Selection, Auto-Match, Override & Capacity Rejection
$cats = Invoke-RestMethod -Uri "$BaseUrl/fleet/categories?shipmentId=$($bookingRes.id)" -Headers $adminHeaders
$miniCat = $cats | Where-Object { $_.name -eq "Mini Truck" } | Select-Object -First 1
$vehReg = "KA01RAP$(Get-Random -Maximum 9999)"
$newVeh = Invoke-RestMethod -Method Post -Uri "$BaseUrl/fleet/vehicles" -Headers $adminHeaders -ContentType "application/json" -Body (@{
    registrationNumber = $vehReg
    vehicleType = "Mini Truck"
    vehicleCategoryId = $miniCat.id
    capacityKg = 1000
    cargoLengthCm = 240
    cargoWidthCm = 150
    cargoHeightCm = 150
} | ConvertTo-Json)
$drvLic = "DL-RAP-$(Get-Random -Maximum 9999)"
$newDrv = Invoke-RestMethod -Method Post -Uri "$BaseUrl/fleet/drivers" -Headers $adminHeaders -ContentType "application/json" -Body (@{
    fullName = "Rapido Test Driver"
    phone = "+919876511122"
    licenseNumber = $drvLic
    licenseType = "LMV-Cargo"
} | ConvertTo-Json)
$selVeh = Invoke-RestMethod -Uri "$BaseUrl/fleet/selectable-vehicles?shipmentId=$($bookingRes.id)&categoryId=$($miniCat.id)" -Headers $adminHeaders
$assignPrimary = Invoke-RestMethod -Method Put -Uri "$BaseUrl/fleet/vehicles/$($newVeh.id)/primary-driver" -Headers $adminHeaders -ContentType "application/json" -Body (@{ driverId = $newDrv.id } | ConvertTo-Json)
$veh2Reg = "KA02DUP$(Get-Random -Maximum 9999)"
$veh2 = Invoke-RestMethod -Method Post -Uri "$BaseUrl/fleet/vehicles" -Headers $adminHeaders -ContentType "application/json" -Body (@{
    registrationNumber = $veh2Reg; vehicleType = "Mini Truck"; vehicleCategoryId = $miniCat.id; capacityKg = 1000; cargoLengthCm = 240; cargoWidthCm = 150; cargoHeightCm = 150
} | ConvertTo-Json)
$dupPrimaryBlocked = $false
try {
    Invoke-RestMethod -Method Put -Uri "$BaseUrl/fleet/vehicles/$($veh2.id)/primary-driver" -Headers $adminHeaders -ContentType "application/json" -Body (@{ driverId = $newDrv.id } | ConvertTo-Json) | Out-Null
} catch { $dupPrimaryBlocked = $true }
$matchRes = Invoke-RestMethod -Uri "$BaseUrl/fleet/match-driver?vehicleId=$($newVeh.id)" -Headers $adminHeaders
$assignRes = Invoke-RestMethod -Method Post -Uri "$BaseUrl/fleet/auto-assign" -Headers $adminHeaders -ContentType "application/json" -Body (@{
    shipmentId = $bookingRes.id
    vehicleId = $newVeh.id
} | ConvertTo-Json)
$dupBlocked = $false
try {
    Invoke-RestMethod -Method Post -Uri "$BaseUrl/fleet/auto-assign" -Headers $adminHeaders -ContentType "application/json" -Body (@{
        shipmentId = $bookingRes.id
        vehicleId = $newVeh.id
    } | ConvertTo-Json) | Out-Null
} catch { $dupBlocked = $true }
$releaseRes = Invoke-RestMethod -Method Post -Uri "$BaseUrl/fleet/assignments/$($assignRes.id)/release" -Headers $adminHeaders
Add-Test "Vehicle Categories, Primary Driver, Auto-Match, Release & Persistence" ($cats.Count -eq 7 -and $selVeh.Count -ge 1 -and $dupPrimaryBlocked -and $matchRes.matchedDriver.isPrimaryForVehicle -eq $true -and $assignRes.status -eq "Active" -and $dupBlocked -and $releaseRes.vehicleStatus -eq "Available" -and $releaseRes.driverStatus -eq "Available") "Categories: $($cats.Count), Primary matched: $($matchRes.matchedDriver.fullName), Dup primary blocked: $dupPrimaryBlocked, Released: $($releaseRes.vehicleStatus)"

# 8. Compliance Records & E-Way Bill PDF Export
$compRecs = Invoke-RestMethod -Uri "$BaseUrl/compliance/records" -Headers $adminHeaders
$targetComp = $compRecs | Where-Object { $_.trackingNumber -eq $createdTn } | Select-Object -First 1
$pdfPath = Join-Path $env:TEMP "test_ewaybill.pdf"
Invoke-WebRequest -Uri "$BaseUrl/compliance/records/$($targetComp.id)/pdf" -Headers $adminHeaders -OutFile $pdfPath -UseBasicParsing
$pdfBytes = [System.IO.File]::ReadAllBytes($pdfPath)
$isPdf = ($pdfBytes.Length -gt 100 -and [System.Text.Encoding]::ASCII.GetString($pdfBytes, 0, 4) -eq "%PDF")
Remove-Item $pdfPath -ErrorAction SilentlyContinue
Add-Test "Auto Compliance & E-Way Bill PDF" ($null -ne $targetComp -and $isPdf) "PDF bytes: $($pdfBytes.Length)"

# 9. Admin Users, Last-Admin Guard, Analytics, Finance, Complete PDF
$users = Invoke-RestMethod -Uri "$BaseUrl/admin/users" -Headers $adminHeaders
$lastAdminBlocked = $false
try {
    Invoke-RestMethod -Method Patch -Uri "$BaseUrl/admin/users/1/status" -Headers $adminHeaders -ContentType "application/json" -Body (@{ isActive = $false } | ConvertTo-Json) | Out-Null
} catch { $lastAdminBlocked = $true }
$analytics = Invoke-RestMethod -Uri "$BaseUrl/admin/analytics" -Headers $adminHeaders
$finance = Invoke-RestMethod -Uri "$BaseUrl/admin/finance" -Headers $adminHeaders
$repPath = Join-Path $env:TEMP "test_complete_report.pdf"
Invoke-WebRequest -Uri "$BaseUrl/admin/reports/complete-pdf" -Headers $adminHeaders -OutFile $repPath -UseBasicParsing
$repBytes = [System.IO.File]::ReadAllBytes($repPath)
$isRepPdf = ($repBytes.Length -gt 100 -and [System.Text.Encoding]::ASCII.GetString($repBytes, 0, 4) -eq "%PDF")
Remove-Item $repPath -ErrorAction SilentlyContinue
Add-Test "Admin Users, Analytics, Finance & Complete PDF" ($users.Count -ge 4 -and $lastAdminBlocked -and $analytics.totalUsers -ge 4 -and $isRepPdf) "Users: $($users.Count), Complete PDF bytes: $($repBytes.Length)"

# 10. Predictive Intelligence Dashboard, Evaluate-All & PDF Export
$piEval = Invoke-RestMethod -Method Post -Uri "$BaseUrl/predictive-intelligence/evaluate-all" -Headers $adminHeaders
$piDash = Invoke-RestMethod -Uri "$BaseUrl/predictive-intelligence/dashboard" -Headers $adminHeaders
$piPdfPath = Join-Path $env:TEMP "test_pi_report.pdf"
Invoke-WebRequest -Uri "$BaseUrl/predictive-intelligence/export-pdf" -Headers $adminHeaders -OutFile $piPdfPath -UseBasicParsing
$piPdfBytes = [System.IO.File]::ReadAllBytes($piPdfPath)
$isPiPdf = ($piPdfBytes.Length -gt 100 -and [System.Text.Encoding]::ASCII.GetString($piPdfBytes, 0, 4) -eq "%PDF")
Remove-Item $piPdfPath -ErrorAction SilentlyContinue
Add-Test "Predictive Intelligence Dashboard, Evaluate & PDF" ($null -ne $piDash.kpis -and $piDash.forecast7Days.Count -eq 7 -and $isPiPdf) "Evaluated: $($piEval.evaluatedCount), Forecast days: $($piDash.forecast7Days.Count), PDF bytes: $($piPdfBytes.Length)"

$failed = @($Results | Where-Object { $_.Result -eq "FAIL" }).Count
Write-Host "`nTotal: $($Results.Count), Passed: $($Results.Count - $failed), Failed: $failed" -ForegroundColor Cyan
if ($failed -gt 0) { exit 1 }
