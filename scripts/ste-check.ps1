#!/usr/bin/env pwsh
# STE template integrity check. Read-only: never edits files, never touches the network.
[CmdletBinding()]
param(
  [string]$Root = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = 'Stop'
$script:Root = (Resolve-Path -LiteralPath $Root).Path
$script:Errors = [System.Collections.Generic.List[string]]::new()
$script:Checks = 0

function Add-Err([string]$Message) { $script:Errors.Add($Message) | Out-Null }

function Get-Text([string]$Rel) {
  $p = Join-Path $script:Root $Rel
  if (-not (Test-Path -LiteralPath $p -PathType Leaf)) { return $null }
  return (Get-Content -LiteralPath $p -Raw -Encoding UTF8)
}

function Get-Frontmatter([string]$Text) {
  if ($null -eq $Text) { return $null }
  $m = [regex]::Match($Text, '(?s)\A---\r?\n(.*?)\r?\n---')
  if ($m.Success) { return $m.Groups[1].Value }
  return $null
}

function Get-RepoMdFiles {
  $files = @()
  foreach ($n in @('AGENTS.md', 'CLAUDE.md', 'README.md', 'VERIFY.md', 'CONTRIBUTING.md', 'SECURITY.md', 'CHANGELOG.md')) {
    $p = Join-Path $script:Root $n
    if (Test-Path -LiteralPath $p -PathType Leaf) { $files += Get-Item -LiteralPath $p }
  }
  foreach ($d in @('docs', '.opencode', '.github', 'examples')) {
    $dir = Join-Path $script:Root $d
    if (Test-Path -LiteralPath $dir -PathType Container) {
      $files += Get-ChildItem -LiteralPath $dir -Recurse -File -Filter '*.md'
    }
  }
  return $files
}

function Test-RequiredFiles {
  $required = @(
    'AGENTS.md', 'CLAUDE.md', 'README.md', 'VERIFY.md', 'opencode.json', '.agents/skills.json',
    '.opencode/agents/lead.md', '.opencode/agents/architect.md', '.opencode/agents/research.md',
    '.opencode/agents/security.md', '.opencode/agents/verifier.md', '.opencode/agents/builder.md',
    '.opencode/commands/steer.md', '.opencode/commands/status.md', '.opencode/commands/plan.md',
    '.opencode/commands/task.md', '.opencode/commands/research.md', '.opencode/commands/verify.md',
    '.opencode/commands/handoff.md', '.opencode/commands/refactor.md',
    '.opencode/skills/steer/SKILL.md', '.opencode/skills/task-protocol/SKILL.md',
    '.opencode/skills/invariants/SKILL.md', '.opencode/skills/milestone-gate/SKILL.md',
    '.opencode/skills/verify/SKILL.md', '.opencode/skills/handoff/SKILL.md',
    'docs/project/agent-state.md', 'docs/project/agent-contract.md', 'docs/project/AUTONOMOUS_BUILDER.md',
    'docs/project/invariant-cheatsheet.md', 'docs/project/clean-code-rules.md', 'docs/project/architecture.md',
    'docs/project/requirements.md', 'docs/project/code-ownership.md', 'docs/project/REPO_BOUNDARY.md',
    'docs/project/RESEARCH_SOURCES.md', 'docs/project/task-packet-template.md',
    'docs/project/decision-log.md', 'docs/project/risk-register.md',
    'docs/adr/ADR-000-template.md', 'docs/adr/ADR-001-ste-meta-architecture.md',
    'docs/presets/README.md', 'docs/presets/generic.md', 'docs/presets/fullstack-web.md',
    'docs/presets/frontend-web.md', 'docs/presets/backend-api.md', 'docs/presets/mobile.md',
    'docs/presets/desktop.md', 'docs/presets/data-ml-ai.md', 'docs/presets/cli-library.md',
    'docs/presets/automation-devops.md', 'docs/presets/game-interactive.md',
    'docs/presets/systems-embedded.md', 'docs/presets/custom.md',
    'docs/harnesses.md', 'docs/i18n/README.md', 'docs/i18n/id/README.md',
    'scripts/ste-init.ps1', 'scripts/ste-init.sh',
    'examples/steer-transcript.md', 'examples/cli-todo/README.md',
    'examples/cli-todo/pyproject.toml', 'examples/cli-todo/STEERED-SNAPSHOT.md',
    'examples/cli-todo/src/todo_app/core.py', 'examples/cli-todo/src/todo_app/store.py',
    'examples/cli-todo/src/todo_app/cli.py', 'examples/cli-todo/tests/test_todo.py',
    '.github/workflows/ste-check.yml',
    '.github/PULL_REQUEST_TEMPLATE.md',
    '.github/ISSUE_TEMPLATE/bug_report.yml', '.github/ISSUE_TEMPLATE/feature_request.yml',
    '.github/ISSUE_TEMPLATE/config.yml',
    '.handoff/latest.md', '.handoff/plans/PLAN-REGISTER.md', '.handoff/tasks/TASK-INDEX.md',
    '.handoff/tasks/TASK-000-EXAMPLE.md', '.handoff/research/BRIEF-TEMPLATE.md',
    '.handoff/steering/STEER-TEMPLATE.md', 'scripts/ste-check.ps1'
  )
  foreach ($rel in $required) {
    if (-not (Test-Path -LiteralPath (Join-Path $script:Root $rel) -PathType Leaf)) {
      Add-Err "Missing required file: $rel"
    }
  }
  $script:Checks += $required.Count
}

function Test-JsonManifests {
  $parsed = @{}
  foreach ($rel in @('opencode.json', '.agents/skills.json')) {
    $text = Get-Text $rel
    if ($null -eq $text) { continue }
    try { $parsed[$rel] = $text | ConvertFrom-Json }
    catch { Add-Err "Invalid JSON in ${rel}: $($_.Exception.Message)" }
    $script:Checks++
  }
  if ($parsed.ContainsKey('opencode.json')) {
    $cfg = $parsed['opencode.json']
    $agentRel = ".opencode/agents/$($cfg.default_agent).md"
    if (-not (Test-Path -LiteralPath (Join-Path $script:Root $agentRel))) {
      Add-Err "opencode.json default_agent '$($cfg.default_agent)' has no $agentRel"
    }
    foreach ($prop in $cfg.command.PSObject.Properties) {
      $tpl = [string]$prop.Value.template
      foreach ($m in [regex]::Matches($tpl, '\{file:([^}]+)\}')) {
        $path = $m.Groups[1].Value
        if (-not (Test-Path -LiteralPath (Join-Path $script:Root $path))) {
          Add-Err "opencode.json command '$($prop.Name)' references missing template file: $path"
        }
      }
      $agent = [string]$prop.Value.agent
      if ($agent -and -not (Test-Path -LiteralPath (Join-Path $script:Root ".opencode/agents/$agent.md"))) {
        Add-Err "opencode.json command '$($prop.Name)' references missing agent: $agent"
      }
    }
    $script:Checks++
  }
  if ($parsed.ContainsKey('.agents/skills.json')) {
    $manifest = $parsed['.agents/skills.json']
    foreach ($entry in @($manifest.entries)) {
      if (-not $entry.path) { Add-Err '.agents/skills.json entry missing path'; continue }
      if (-not (Test-Path -LiteralPath (Join-Path $script:Root ([string]$entry.path)))) {
        Add-Err ".agents/skills.json entry path missing: $($entry.path)"
      }
    }
    $script:Checks++
  }
}

function Test-Frontmatter {
  foreach ($dir in @('.opencode/skills', '.opencode/agents')) {
    $full = Join-Path $script:Root $dir
    if (-not (Test-Path -LiteralPath $full -PathType Container)) { continue }
    $files = Get-ChildItem -LiteralPath $full -Recurse -File -Filter '*.md' |
      Where-Object { $_.Name -eq 'SKILL.md' -or $dir -eq '.opencode/agents' }
    foreach ($f in $files) {
      $rel = $f.FullName.Substring($script:Root.Length).TrimStart('\', '/').Replace('\', '/')
      $fm = Get-Frontmatter (Get-Content -LiteralPath $f.FullName -Raw -Encoding UTF8)
      if ($null -eq $fm) { Add-Err "Missing YAML frontmatter: $rel"; continue }
      if ($fm -notmatch '(?m)^description:\s*\S') { Add-Err "Frontmatter missing description: $rel" }
      if ($dir -eq '.opencode/skills') {
        if ($fm -notmatch '(?m)^name:\s*\S') { Add-Err "Skill frontmatter missing name: $rel" }
        $declared = [regex]::Match($fm, '(?m)^name:\s*(\S+)').Groups[1].Value
        if ($declared -and $declared -ne $f.Directory.Name) {
          Add-Err "Skill name '$declared' does not match folder '$($f.Directory.Name)': $rel"
        }
      } elseif ($fm -notmatch '(?m)^mode:\s*\S') {
        Add-Err "Agent frontmatter missing mode: $rel"
      }
      $script:Checks++
    }
  }
  $commands = Join-Path $script:Root '.opencode/commands'
  if (Test-Path -LiteralPath $commands -PathType Container) {
    foreach ($f in Get-ChildItem -LiteralPath $commands -File -Filter '*.md') {
      $raw = Get-Content -LiteralPath $f.FullName -Raw -Encoding UTF8
      if ([string]::IsNullOrWhiteSpace($raw)) { Add-Err "Empty command file: .opencode/commands/$($f.Name)" }
      $script:Checks++
    }
  }
}

function Test-InternalPaths {
  $pattern = '(?<![\w/\\.-])((?:docs|\.opencode|\.handoff|\.agents|\.github|examples|scripts)/[A-Za-z0-9_./-]+\.(?:md|json|ps1|ya?ml|toml|sh))'
  foreach ($f in Get-RepoMdFiles) {
    $rel = $f.FullName.Substring($script:Root.Length).TrimStart('\', '/').Replace('\', '/')
    $text = Get-Content -LiteralPath $f.FullName -Raw -Encoding UTF8
    if ($null -eq $text) { continue }
    foreach ($m in [regex]::Matches($text, $pattern)) {
      $ref = $m.Groups[1].Value.TrimEnd('.')
      if ($ref -match '\.\.' -or $ref -match '<') { continue }
      $target = Join-Path $script:Root $ref
      if (-not (Test-Path -LiteralPath $target)) {
        # Example snapshots describe a steered project's files (ADR-002-stack-*, steering logs) that
        # intentionally do not exist in this template repo. Skip nonexistent ADR/steer paths under examples/.
        $isExampleSnapshot = $rel -like 'examples/*' -and (
          $ref -like 'docs/adr/ADR-*-stack-*.md' -or $ref -like '.handoff/steering/STEER-*.md')
        if (-not $isExampleSnapshot) { Add-Err "Broken path reference '$ref' in $rel" }
      }
      $script:Checks++
    }
  }
}

function Test-I18n {
  $base = Join-Path $script:Root 'docs/i18n'
  if (-not (Test-Path -LiteralPath $base -PathType Container)) { return }
  foreach ($locale in Get-ChildItem -LiteralPath $base -Directory) {
    foreach ($f in Get-ChildItem -LiteralPath $locale.FullName -Recurse -File -Filter '*.md') {
      $rel = $f.FullName.Substring($script:Root.Length).TrimStart('\', '/').Replace('\', '/')
      $fm = Get-Frontmatter (Get-Content -LiteralPath $f.FullName -Raw -Encoding UTF8)
      if ($null -eq $fm) { Add-Err "Derived translation missing frontmatter: $rel"; continue }
      foreach ($field in @('derived_from', 'lang', 'synced_rev')) {
        if ($fm -notmatch "(?m)^${field}:\s*\S") { Add-Err "i18n header missing '$field': $rel" }
      }
      $source = [regex]::Match($fm, '(?m)^derived_from:\s*(\S+)').Groups[1].Value
      if ($source -and -not (Test-Path -LiteralPath (Join-Path $script:Root $source))) {
        Add-Err "i18n derived_from missing: '$source' in $rel"
      }
      $script:Checks++
    }
  }
}

function Test-SteeredState {
  $text = Get-Text 'docs/project/agent-state.md'
  if ($null -eq $text) { return }
  $fm = Get-Frontmatter $text
  if ($null -eq $fm) { Add-Err 'agent-state.md missing frontmatter'; return }
  $steeredMatch = [regex]::Match($fm, '(?m)^steered:\s*(true|false)\s*$')
  if (-not $steeredMatch.Success) { Add-Err 'agent-state.md missing boolean steered field'; return }
  $steered = $steeredMatch.Groups[1].Value -eq 'true'
  $preset = [regex]::Match($fm, '(?m)^preset:\s*"?([^"\r\n]+)"?').Groups[1].Value.Trim()
  $ssot = @('VERIFY.md', 'docs/project/invariant-cheatsheet.md')
  $markers = 0
  $hits = @()
  foreach ($rel in $ssot) {
    $t = Get-Text $rel
    if ($null -eq $t) { continue }
    $c = ([regex]::Matches($t, 'TBD-PRESET')).Count
    if ($c -gt 0) { $hits += "$rel ($c)"; $markers += $c }
  }
  if ($steered) {
    if ($markers -gt 0) { Add-Err "steered: true but TBD-PRESET markers remain in: $($hits -join ', ')" }
    if (-not $preset -or $preset -eq 'unset') {
      Add-Err 'steered: true requires a preset in agent-state.md'
    } elseif (-not (Test-Path -LiteralPath (Join-Path $script:Root "docs/presets/$preset.md"))) {
      Add-Err "steered: true but preset '$preset' has no docs/presets/$preset.md"
    }
    $stackAdrs = @(Get-ChildItem -LiteralPath (Join-Path $script:Root 'docs/adr') -File -Filter 'ADR-*-stack-*.md' -ErrorAction SilentlyContinue)
    if ($stackAdrs.Count -eq 0) { Add-Err 'steered: true requires a stack ADR: docs/adr/ADR-<NNN>-stack-<slug>.md' }
  }
  Write-Output "state: steered=$steered preset=$preset tbd-preset-markers=$markers"
  $script:Checks++
}

Test-RequiredFiles
Test-JsonManifests
Test-Frontmatter
Test-InternalPaths
Test-I18n
Test-SteeredState

if ($script:Errors.Count -gt 0) {
  $script:Errors | ForEach-Object { Write-Output "ERROR: $_" }
  Write-Output "STE check FAILED: $($script:Errors.Count) error(s)"
  exit 1
}
Write-Output "STE check OK: $($script:Checks) checks passed"
exit 0
