#!/usr/bin/env pwsh
# STE project initializer (PowerShell). Copies this template into <Target> and validates it.
# Usage: pwsh -File scripts/ste-init.ps1 <target-dir> [-Force]
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$Target,
  [switch]$Force
)

$ErrorActionPreference = 'Stop'
$srcRoot = (Split-Path -Parent $PSScriptRoot)
$destRoot = if ([System.IO.Path]::IsPathRooted($Target)) { $Target } else { Join-Path (Get-Location).Path $Target }

if (Test-Path -LiteralPath $destRoot) {
  $existing = @(Get-ChildItem -LiteralPath $destRoot -Force -ErrorAction SilentlyContinue)
  if ($existing.Count -gt 0 -and -not $Force) {
    Write-Error "Target '$destRoot' is not empty. Re-run with -Force to overwrite template files."
    exit 1
  }
}
New-Item -ItemType Directory -Path $destRoot -Force | Out-Null

# Copy template files (exclude VCS metadata and local caches).
$skipDirs = @('.git', '.worktrees')
Get-ChildItem -LiteralPath $srcRoot -Force | Where-Object { $_.Name -notin $skipDirs } | ForEach-Object {
  Copy-Item -LiteralPath $_.FullName -Destination $destRoot -Recurse -Force
}

Write-Output "Initialized STE project at: $destRoot"
Write-Output ""
Write-Output "Next steps:"
Write-Output "  1. Open the project in your agent CLI (OpenCode, Claude Code, Codex CLI, Antigravity, omp, or generic)."
Write-Output "  2. OpenCode/omp: run /steer. Others: say 'Follow .opencode/skills/steer/SKILL.md'."
Write-Output "  3. Answer intake, then /plan -> /task -> build -> /verify."

# Validate the initialized copy.
$check = Join-Path $destRoot 'scripts\ste-check.ps1'
if (Test-Path -LiteralPath $check) {
  & pwsh -NoProfile -File $check
  if ($LASTEXITCODE -ne 0) { Write-Error "ste-check failed in initialized project (exit $LASTEXITCODE)."; exit 1 }
}
exit 0
