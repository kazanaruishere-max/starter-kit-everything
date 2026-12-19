---
derived_from: README.md
lang: id
synced_rev: ste-v1
---

# Starter Kit Everything (STE) — Ringkasan Bahasa Indonesia

> Terjemahan turunan dari `README.md` (English). Jika ada perbedaan, versi English yang menang.

STE adalah template proyek yang dijalankan oleh AI agent: `AGENTS.md` + `docs/` menjadi kontrak netral untuk harness apa pun (OpenCode, Claude Code, Codex CLI, Antigravity, omp, generic).

## Alur Singkat
1. **Steer** — `/steer` (atau baca `.opencode/skills/steer/SKILL.md`) menanyakan tujuan, jenis proyek, stack, constraints, success criteria, lalu memilih satu preset di `docs/presets/` dan menulis dokumen proyek: `VERIFY.md`, invariant, architecture, requirements, ADR stack, dan log `.handoff/steering/`.
2. **Plan** — `/plan` mengisi `docs/project/architecture.md` + ADR.
3. **Task** — `/task` membuat task packet scope-locked di `.handoff/tasks/`.
4. **Build** — `builder` mengeksekusi hanya `allowed_paths` dan melaporkan bukti.
5. **Verify** — `/verify` menjalankan perintah di `VERIFY.md` + acceptance commands.
6. **Handoff** — `/handoff` menulis `.handoff/latest.md`; merge hanya oleh manusia.

## Aturan Kunci
- Project harus `steered: true` sebelum task boleh dibuat.
- `base_commit` harus SHA nyata, bukan `null`/`"HEAD"`.
- Dilarang `git merge` / `gh pr merge` oleh agent.
- Dokumen kanonik berbahasa Inggris; obrolan mengikuti bahasa operator.
- Cek integritas template: `pwsh -NoProfile -File scripts/ste-check.ps1`.
