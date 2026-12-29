#!/usr/bin/env pwsh
# Thin wrapper — all logic lives in scripts/ske.mjs (Node core, zero deps).
# Usage: pwsh -File scripts/ske-init.ps1 <target-dir> [-Force] [--preset <name>] [--dry-run] [--json]
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true, Position = 0)][string]$Target,
  [switch]$Force,
  [Parameter(ValueFromRemainingArguments = $true)][string[]]$Rest = @()
)

$ErrorActionPreference = 'Stop'
$core = Join-Path $PSScriptRoot 'ske.mjs'
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Output "SKE init needs Node.js >= 18 (https://nodejs.org/). Install Node, then re-run."
  Write-Output "SKE projects do not depend on Node at runtime; this is tooling only."
  exit 2
}
$ver = (& node --version) -replace '^v', ''
if ([int]($ver.Split('.')[0]) -lt 18) {
  Write-Output "SKE init needs Node.js >= 18 (found v$ver). Install Node, then re-run."
  exit 2
}
$argsList = @('init', $Target)
if ($Force) { $argsList += '--force' }
if ($Rest.Count -gt 0) { $argsList += $Rest }
& node $core @argsList
exit $LASTEXITCODE
