$ErrorActionPreference = "Stop"

$env:JAVA_HOME = "C:\Program Files\Java\jdk-17"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$gradle = "C:\Users\karthikkrazy\.gradle\wrapper\dists\gradle-8.9-bin\90cnw93cvbtalezasaz0blq0a\gradle-8.9\bin\gradle.bat"

Push-Location "$PSScriptRoot\userloyaltyreward-android"
& $gradle assembleDebug
if ($LASTEXITCODE -ne 0) { Pop-Location; throw "User app build failed" }
Pop-Location

Push-Location "$PSScriptRoot\adminloyaltyreward-android"
& $gradle assembleDebug
if ($LASTEXITCODE -ne 0) { Pop-Location; throw "Admin app build failed" }
Pop-Location

Write-Host "Both APKs built successfully."
