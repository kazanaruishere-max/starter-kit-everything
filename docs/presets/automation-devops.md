# Preset: automation-devops

- **Use when:** deliverable is automation scripts, n8n/workflow pipelines, infrastructure as code, CI/CD, or operational tooling.
- **Default stack (preference; confirm with operator):** Bash/PowerShell/Python `uv` scripts; n8n JSON workflows; Terraform/OpenTofu, Ansible, Docker/Compose, GitHub Actions. Verification: shellcheck/PSScriptAnalyzer, `ruff`/`pytest` for Python, `terraform fmt -check`/`validate`, `actionlint`, `docker compose config`, workflow dry-runs.
- **Verify commands (confirm existence first; never run apply/deploy in acceptance):**
  ```powershell
  # examples — include only what exists in the repo:
  # uv run ruff check . && uv run pytest -q
  # shellcheck <script>   (or: Invoke-ScriptAnalyzer on PowerShell)
  # terraform fmt -check && terraform validate
  # actionlint .github/workflows/*.yml
  git diff --check
  ```
- **Lint/typecheck:** schema validation where available; idempotency for scripts/workflows; dry-run/plan mode required before any mutating operation.
- **Conventions:** scripts under `scripts/` (or `automation/`), workflows under `.github/workflows/` or `workflows/`, IaC under `infra/`; shared helpers in a small module, not copy-paste; inputs via parameters/env with documented defaults.
- **Add to invariants:** no live credentials in repo or logs; no automatic `apply`/`deploy`/`destroy` or push to production; every mutating command has a dry-run or plan output; webhooks/secrets handled via secret store references only; destructive operations require explicit human approval.
- **Ownership seeds:** `scripts/**`, `infra/**`, `.github/workflows/**`, `tests/**`.
- **Notes:** production deploy is a human-gated operation (`GATE-RELEASE`), never part of an agent acceptance command. Keep a rollback path documented for any infra change.
