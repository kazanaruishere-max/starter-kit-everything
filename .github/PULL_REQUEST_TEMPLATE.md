<!-- Describe the change and the problem it solves. Link the issue if one exists. -->

## Summary

## Verification (paste verbatim output)
- [ ] `pwsh -NoProfile -File scripts/ste-check.ps1` → exit 0
- [ ] `git diff --check` → exit 0
- [ ] Example/tests run if touched (paste output)

## Checklist
- [ ] Scope stays within the issue; no drive-by refactors
- [ ] New files registered in `docs/project/code-ownership.md`
- [ ] `CHANGELOG.md` updated under Unreleased
- [ ] No secrets, no absolute local paths
- [ ] Human merges only (agents never run `git merge` / `gh pr merge`)
