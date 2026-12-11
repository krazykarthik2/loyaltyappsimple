$ErrorActionPreference = "Stop"

$userApk = "$PSScriptRoot\userloyaltyreward-android\app\build\outputs\apk\debug\app-debug.apk"
$adminApk = "$PSScriptRoot\adminloyaltyreward-android\app\build\outputs\apk\debug\app-debug.apk"

if (-not (Test-Path $userApk)) { throw "Missing $userApk. Run buildboth.ps1 first." }
if (-not (Test-Path $adminApk)) { throw "Missing $adminApk. Run buildboth.ps1 first." }

Write-Host "Installing User App..."
adb install -r $userApk
if ($LASTEXITCODE -ne 0) { throw "Failed to install User App" }

Write-Host "Installing Admin App..."
adb install -r $adminApk
if ($LASTEXITCODE -ne 0) { throw "Failed to install Admin App" }

Write-Host "Both apps pushed to mobile/emulator."
