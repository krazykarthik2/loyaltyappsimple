$ErrorActionPreference = "Stop"

& "$PSScriptRoot\buildboth.ps1"
& "$PSScriptRoot\pushtomobile.ps1"
