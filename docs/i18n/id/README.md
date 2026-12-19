---
derived_from: README.md
lang: id
synced_rev: 4d15146
---

# Starter Kit Everything (STE) — Ringkasan Bahasa Indonesia

> Terjemahan turunan dari `README.md` (English). Jika ada perbedaan, versi English yang menang. Kebijakan bahasa: `docs/i18n/README.md`.

STE adalah starter kit netral-harness yang mengubah ide operator menjadi proyek yang berjalan dengan disiplin: intent → steering → plan → task packet → build → verify → merge oleh manusia.

## Satu loop: Operator ⇄ Harness → STE → Operator
- **Operator (manusia):** menjelaskan ide dengan bahasa alami, bertanya, brainstorming.
- **Harness (CLI agent apa pun):** jembatan percakapan; OpenCode, Claude Code, Codex, Antigravity, omp, atau generic.
- **STE:** menyusun jawaban menjadi SSOT terstruktur (requirements, architecture, invariants, task packets, gates) lalu operator mengonfirmasi.
Tidak ada harness yang diwajibkan: `AGENTS.md` + `docs/` adalah inti netral; skill kanonik di `.agents/skills/`.

## Dua kedalaman: MVP vs Production
- **MVP (level ide):** `/steer` atau `/steer --quick` — apa yang dibangun, kira-kira untuk siapa, hasil sukses, ≤5 fitur inti, constraints, stack/default, definition of done. Output: scope `REQ-MVP-*`, preset overlay, `VERIFY.md`, task packet awal.
- **Production (jangka panjang):** `/promote` setelah MVP jalan (atau target profile production) — target user/persona, skala, SLO, keamanan/compliance/data sensitif, deploy/ops, biaya, kegagalan/rollback, ownership. Output: gap table, stack-selection matrix, threat model, blueprint yang relevan, release checklist.
`ste.config.json` menyimpan profile; tabel gate di `docs/PROFILES.md`. MVP default; promosi eksplisit dan disetujui manusia.

## Harness yang didukung
Terverifikasi resmi (2026-12-19): OpenCode, Claude Code, Codex CLI, Antigravity, omp, generic. Harness lain didukung lewat baseline universal `AGENTS.md` + prosedur file biasa. Adapter native hanya ditambahkan untuk harness yang tidak membaca `AGENTS.md`, dan hanya dari docs resmi. Detail: `docs/harnesses.md`.

## MCP
Tidak ada MCP server yang dijalankan default. `docs/mcp.md` menjelaskan cara mengaktifkan server pinned secara opt-in (Context7 `@upstash/context7-mcp@4.9.15`) di harness Anda sendiri, plus aturan audit keamanan. `mcp.example.json` adalah template nonaktif yang divalidasi `ste check`.

## Pelengkap ECC
STE melengkapi [ECC](https://github.com/affaan-m/ECC): ECC mengoptimalkan harness (skills, instincts, memory, security), STE menata proyek dari ide ke MVP/production (contract, steering, presets, SSOT, task scope-locked, gate verifikasi).

## Mulai
`Use this template` → clone → buka di agent CLI → `/steer` (atau: "Follow `.agents/skills/steer/SKILL.md`"). Lalu `/plan` → `/task` → build → `/verify` → `/handoff`. Merge hanya oleh manusia.

Integritas template: `node scripts/ste.mjs check` (setelah edit skill: `node scripts/ste.mjs sync`). Node ≥18 hanya untuk tooling STE, bukan runtime proyek.
