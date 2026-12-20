# i18n Policy — Canonical English, Derived Translations

## Rules
1. **English is canonical** for all technical SSOT docs: `AGENTS.md`, `VERIFY.md`, `docs/project/*`, `docs/adr/*`, `docs/presets/*`, `docs/harnesses.md`, `.agents/skills/*`, `docs/roles.md`, `.opencode/commands/*`, `.opencode/agents/*`.
2. **Conversation language** follows the operator. `docs/project/agent-state.md` holds `operator_language` (`auto` = mirror the operator) and `canonical_language: en`. Agents reply in the operator's language; SSOT files stay English unless the operator explicitly asks for a translated copy.
3. **Derived translations** live under `docs/i18n/<bcp47-locale>/` mirroring the source path (example: `docs/i18n/id/README.md` for `README.md`). Each derived file MUST start with:
   ```yaml
   ---
   derived_from: README.md
   lang: id
   synced_rev: ste-v1
   ---
   ```
   - `derived_from`: repo-relative path of the English source.
   - `lang`: BCP-47 tag (`id`, `es`, `pt-BR`, `zh-Hans`, ...).
   - `synced_rev`: commit SHA or state label the translation was made from.
4. **English wins every conflict.** Derived docs MUST NOT add, remove, or alter rules; summarize and link to the English source.
5. **On demand only.** Generate a locale when the operator asks (e.g. "terjemahkan `VERIFY.md` ke Bahasa Indonesia"). Do not bulk-translate the repository; do not commit machine translation without operator request.
6. **Refresh or mark stale.** When the English source changes, update the translation and `synced_rev`, or mark it `status: stale`. Never leave a silently wrong translation.
7. **Any language is allowed.** Common examples: `id`, `es`, `fr`, `de`, `pt-BR`, `ja`, `zh-Hans`, `ar`, `hi`, `ru`, `ko`, `tr`, `vi` — the list is not restrictive.

## Validation
`scripts/ske-check.ps1` verifies that every `docs/i18n/<locale>/*.md` file (except this README) has the three header fields and that `derived_from` exists in the repo.
