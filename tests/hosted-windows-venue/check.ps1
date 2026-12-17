# Private leaf of owned.ps1; that controller checks the receipt and own token first.
$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Windows required.' }
Add-Type -LiteralPath (Join-Path $PSScriptRoot 'Venue.cs')
[HubHostedVenue]::Observe()
