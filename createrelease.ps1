$ErrorActionPreference = "Stop"

$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) {
    throw "C# compiler not found at $csc"
}

New-Item -ItemType Directory -Path "release" -Force | Out-Null

& $csc /nologo /optimize /target:exe /out:"release\LoyaltyRewardSetup.exe" "installer\LoyaltyRewardSetup.cs"
if ($LASTEXITCODE -ne 0) {
    throw "Compilation failed"
}

Write-Host "Standalone release built: release\LoyaltyRewardSetup.exe"
