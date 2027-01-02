---
derived_from: README.md
lang: id
synced_rev: v0.5.2
---

<div align="center">

<img src="https://raw.githubusercontent.com/kazanaruishere-max/starter-kit-everything/main/docs/assets/ske-logo.png" alt="Starter Kit Everything (SKE) Logo" width="120" />

<h1>Starter Kit Everything (SKE)</h1>

<p>
  SKE memberi AI coding agent alur kerja terstruktur untuk merencanakan, mengeksekusi, memverifikasi, dan menyerahkan perubahan perangkat lunak — tanpa mengunci Anda ke satu AI harness.
</p>

<p>
  <a href="https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/README.md">English</a> ·
  <a href="https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/i18n/id/README.md">Bahasa Indonesia</a>
</p>

[![Version: 0.5.2](https://img.shields.io/badge/version-0.5.2%20(private)-yellow)](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18-339933)](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/package.json)
[![Zero Runtime Deps](https://img.shields.io/badge/ESM-zero%20runtime%20deps-brightgreen)](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/package.json)

</div>

> **Catatan terjemahan turunan:** Dokumen ini adalah terjemahan lengkap dari [`README.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/README.md) (English kanonikal). Jika ada perbedaan, versi English adalah acuan utama. Kebijakan bahasa: [`docs/i18n/README.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/i18n/README.md).
>
> **Catatan distribusi:** `package.json` saat ini masih `"private": true` (`version: 0.5.2`). SKE belum dipublikasikan ke npm publik. Pasang lokal sebagai devDependency (`npm install --save-dev <path-to-tgz>`), dari clone (`npm link`), atau tarball `.tgz` hasil `npm pack`.

---

## Mulai Cepat

Pasang secara lokal di proyek Anda (disarankan saat memakai tarball `.tgz`):

```bash
npm install --save-dev ./ske-tooling-0.5.2.tgz
```

Atau pasang global sekali dari folder clone pusat:

```bash
git clone https://github.com/kazanaruishere-max/starter-kit-everything.git ~/Tools/starter-kit-everything && cd ~/Tools/starter-kit-everything && npm link
```

Lalu jalankan setup 2 langkah dan alur kerja 4 langkah di folder proyek **greenfield** maupun **brownfield** (hapus awalan `npx` jika terpasang global):

```bash
# Setup (deteksi otomatis command test/lint/typecheck/build; aman tanpa menimpa file custom)
npx ske init --mode local --tier standard

# Loop utama 4 langkah
npx ske next
npx ske handoff start TASK-001 --title "Add feature" --allowed "src/**,test/**"
npx ske verify
npx ske handoff done TASK-001 --summary "Added feature and tests"
```

> **Tentang `ske preflight`:** Pada `tier: "lite"` dan `tier: "standard"`, `ske next` langsung mengarahkan Anda ke `ske handoff start` tanpa memblokir pada checklist discovery atau dokumen desain. Jalankan `ske preflight` hanya saat memakai `tier: "strict"` atau saat proyek membutuhkan `.handoff/DISCOVERY.md` terisi penuh sebelum coding.

Atau kirim satu prompt singkat ke AI agent mana pun (Claude Code, Codex CLI, Gemini CLI, OpenCode, atau Antigravity):

```text
Jalankan `ske next` dan kerjakan task <ID>. Ikuti AGENTS.md, jaga edit di dalam allowedPaths, jalankan `ske verify` sebelum selesai, lalu tutup dengan `ske handoff done`.
```

---

## Desain Inti (`v0.5.x`)

1. **Onboarding Cepat (`ske init` → `ske next`)**
   Mendeteksi otomatis perintah verifikasi dari `package.json`, `Cargo.toml`, `go.mod`, `pyproject.toml`/`pytest.ini`/`requirements.txt`, atau `Makefile`. Membuat `ske.config.json`, `.handoff/` (`PLAN.md`, `LOG.md`, auto-generated `STATE.md`), dan instruksi agent ringkas (`AGENTS.md`, `GEMINI.md`, `CLAUDE.md`) dalam satu perintah. Aman untuk proyek existing: `README.md`, `AGENTS.local.md`, `ske.config.json`, serta file plan/log `.handoff/` tidak pernah ditimpa tanpa `--force`.

2. **Loop Utama Deterministik (`next` → `handoff start` → `verify` → `handoff done`)**
   Menyimpan riwayat task di `.handoff/` (`PLAN.md`, `tasks/<ID>.json`, `LOG.md`) dan membuat ulang `.handoff/STATE.md` ringkas (`<= 15` baris, `<= 120` token). `ske verify` menjalankan pemindaian secret, penjaga cakupan/risiko, perintah proyek, dan `customGates`, lalu menyimpan bukti ke `.ske/last-verify.json`.

3. **Konfigurasi Tier Sederhana & Kustomisasi Aman**
   Atur ketatnya alur kerja cukup lewat `--tier` (`lite`, `standard`, `strict`) dan `--mode` (`local`, `team`) di `ske.config.json`. Tambahkan instruksi lokal di `AGENTS.local.md` dan path sensitif tambahan di `customRiskPaths.tierC` / `customRiskPaths.tierD` tanpa melemahkan blokir path sensitif inti.

4. **Kompatibilitas Multi-Agent & Budget Token Kecil**
   Seluruh output CLI `--json` mengembalikan JSON tunggal yang valid (`schemaVersion: 1`, `stderrBytes: 0`). Server MCP stdio tanpa dependensi (`ske mcp`) menyediakan 16 tool untuk inspeksi *read-only* hingga loop `next` / `verify` / `handoff`. Total instruksi *always-loaded* (`AGENTS.md` + `GEMINI.md` + `CLAUDE.md` + `.handoff/STATE.md`) tetap **`<= 850 / 2000` token** (diverifikasi langsung lewat `node scripts/ske.mjs check`).

---

## Arsitektur Ringkas

```mermaid
flowchart LR
    Dev["Developer<br/>(intent & approvals)"] <--> Agent["AI Agent<br/>(Claude Code, Codex CLI,<br/>Gemini CLI, OpenCode, Antigravity)"]
    Agent <--> Loop["SKE Core Loop<br/>(next -> handoff start -> verify -> handoff done)"]
    Loop <--> Repo["Target Repo<br/>(ske.config.json, AGENTS.local.md,<br/>.handoff/, VERIFY.md)"]
```

- **Developer** memegang kendali atas arsitektur, keputusan berdampak tinggi, persetujuan Tier C/D, merge, dan rilis.
- **AI Agent** melakukan eksplorasi, mengedit di dalam `allowedPaths`, menjalankan verifikasi deterministik, dan melaporkan output mentah + exit code.
- **SKE CLI / MCP** menegakkan schema, budget token, penjaga path, pemindaian secret, dan state `.handoff/` secara offline dengan `0` dependensi runtime.

---

## Pemisahan Core vs Modul Opsional

| Lapisan | Perintah / Aset | Fungsi |
| --- | --- | --- |
| **Core (Loop Utama)** | `init`, `next`, `handoff`, `verify`, `check`, `guard`, `secret-scan`, `docs`, `sync`, `hooks`, `mcp` | Onboarding, loop utama 4 langkah, state `.handoff/`, Security Floor, dan MCP server. |
| **Opsional: Isolasi Multi-Agent** | `ske task <subcommand>` | Lease lokal per-task, git worktree terisolasi, pemeriksaan integrasi berurutan, dan cek ID reviewer terpisah. |
| **Opsional: Ekstensi Skill-Pack** | `list`, `add`, `remove` (`docs/registry/skill-packs.json`) | Panduan terkurasi offline yang dimuat *lazy-load* (tidak pernah masuk *always-loaded*). |
| **Opsional: Intel & CI** | `scan`, `context`, `impact`, `adopt`, `audit`, `review`, `ci`, `release-prep`, `upgrade` | Indeks lokal, inspeksi brownfield, audit statis, bundle review diff, template CI, dan draft catatan rilis. |

### Tier Alur Kerja (`--tier`) & Security Floor

| Tier | Cocok Untuk | Perintah Verifikasi Belum Diisi | Protected Branch |
| --- | --- | --- | --- |
| `lite` | Skrip cepat, prototipe, kerja solo | Diperbolehkan | `warn` hanya di `--mode local`; `block` di `--mode team` |
| `standard` (default) | Aplikasi web, API, CLI, tim | Diperbolehkan saat setup | Selalu `block` |
| `strict` | Sistem multi-modul, polyglot, sensitif keselamatan | **Diblokir** (`ske verify` / `ske check` gagal) | Selalu `block` |

**Security Floor (aktif di semua tier):**
- `secret-scan` tetap fail-closed (tidak bisa dilewati bila ada secret atau kegagalan scanner).
- Path Tier D inti (`.env*`, `.pem`, `.key`, `id_rsa*`, `.git/**`) tetap `BLOCKED` dan tidak dapat dimatikan lewat `customRiskPaths`.
- Pemeriksaan cakupan `allowedPaths` / `forbiddenPaths` tetap ditegakkan oleh `ske guard`.
- `--mode team` selalu memaksa `protectedBranchPolicy: "block"` meskipun pada `tier: "lite"`.
- `SKE_CLI_PATH` pada `ske-ci-team.yml` tetap fail-closed (`exit 1` bila tidak diset atau hilang).

### Ekstensi Terkurasi — 6 `skill-pack` (`docs/registry/skill-packs.json`)

Seluruh 6 pack dimuat secara *lazy-load* offline (tidak pernah *always-loaded*) dengan hash integritas SHA-256:
- *First-party verified (`trustLevel: "first-party-verified"`):* `unslop`, `karpathy-engineering`, `security-audit`, `founder-product`
- *Panduan referensi eksternal (`trustLevel: "external-unverified"`):* `superpowers`, `ecc`

Lihat [`docs/EXTENSIONS.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/EXTENSIONS.md) untuk commit pin, lisensi, dan atribusi lengkap.

---

## Apa yang Dicek SKE vs. yang Tetap Anda Tinjau

`ske verify` hanya menjalankan **pemeriksaan deterministik**:
- Pemindaian secret (`ske secret-scan`, fail-closed)
- Penjaga cakupan path & risiko (`allowedPaths`, Tier D terkunci, `customRiskPaths`)
- Perintah proyek dan `customGates` aditif di `ske.config.json`

`ske verify` **tidak** memeriksa:
- Kesesuaian kebutuhan produk & kebenaran logika bisnis
- Maksud arsitektur di luar pemeriksaan yang dikonfigurasi

Tinjauan manusia tetap wajib sebelum merge atau rilis. Jika ada file berubah setelah `ske verify`, `ske handoff done` menandai bukti sebagai basi (`STALE_VERIFY_EVIDENCE` pada `tier: "strict"` kecuali `--allow-unverified` diberikan; status `STALE` + peringatan pada `lite`/`standard`).

---

## Verifikasi & Status Saat Ini (`v0.5.2`)

| Area | Status | Catatan |
| --- | --- | --- |
| CI Matrix | `PASS` | GitHub Actions di Ubuntu & Windows (Node 18/20/22 + smoke E2E `gitleaks` `8.30.1`); macOS Node 18/20/22 via `.github/workflows/ci-macos.yml` |
| `ske check` | `PASS` | Diverifikasi langsung lewat `node scripts/ske.mjs check` |
| Budget Token Always-Loaded | `PASS` | `<= 850 / 2000` token (`AGENTS.md` + `GEMINI.md` + `CLAUDE.md` + `.handoff/STATE.md`); `.handoff/STATE.md` `<= 120` token |
| Dependensi Runtime | `0` | Pure Node.js ESM (`>= 18`), `"private": true`, `"license": "MIT"` |
| Smoke Paket `.tgz` | `PASS` | Smoke `.tgz` terisolasi lulus untuk skenario *greenfield* dan *brownfield* |
| Benchmark LLM A/B | `UNVERIFIED` | SKE diposisikan sebagai *deterministic control plane*, bukan klaim hemat token satu turn (log manual: [`docs/project/token-log-template.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/project/token-log-template.md)) |

---

## Batasan Jujur

- **Batas instruksi:** Aturan Markdown mengarahkan AI agent berhenti untuk persetujuan manusia pada perubahan berdampak tinggi atau Tier C/D, tetapi tidak dapat mengunci pengaturan auto-approve di dalam runtime IDE eksternal.
- **Fallback `gitleaks`:** Tanpa `gitleaks` lokal, `ske secret-scan` beralih ke regex bawaan Node (melewati file biner dan `> 512 KB`) dan melaporkan `fallbackReason` di `warnings[]`.
- **`hooks/pre-commit` di Windows:** Hook POSIX `sh` memerlukan `sh` (misalnya Git Bash) di `PATH`; `ske hooks` mendiagnosa ketersediaan dan merujuk ke `scripts/commands/pre-commit-runner.mjs`.
- **Cek identitas reviewer:** `ske task integrate` hanya memastikan string ID reviewer dan builder berbeda, tanpa attestasi kriptografis dari alat eksternal.
- **Distribusi privat:** `package.json` tetap `"private": true` pada `v0.5.2` sampai maintainer menerbitkan rilis publik ke npm.
- **Terjemahan:** Hanya English (`README.md`) dan Bahasa Indonesia (`docs/i18n/id/README.md`) yang aktif dirawat.

---

## Uninstall / Rollback

1. **Hapus aturan git exclude lokal (`--mode local`):**
   ```bash
   npx ske init --clean-exclude
   ```
2. **Hapus file scaffold dan folder SKE** (kode sumber aplikasi Anda tidak pernah diubah oleh `ske init`):
   - Hapus file yang tercatat di `.ske/state/managed-manifest.json`
   - Hapus folder `.ske/` dan `.handoff/`
   - Hapus folder `docs/project/` jika kosong (dan `docs/` jika kosong)
3. **Lepas paket:**
   ```bash
   npm uninstall ske-tooling
   ```
   (Atau `npm unlink -g ske-tooling` jika dipasang global.)

## Troubleshooting

- **`STALE_VERIFY_EVIDENCE` saat `ske handoff done`:** ada file berubah setelah `ske verify` terakhir. Jalankan ulang `ske verify`, lalu jalankan `ske handoff done`.
- **`TASK_ALREADY_ACTIVE` / `TASK_ALREADY_DONE`:** cek `ske handoff status` sebelum memanggil `start` atau `done` lagi.
- **`HANDOFF_LOCK_TIMEOUT`:** proses lain sedang memegang `.handoff/.lock`. Tunggu sebentar lalu coba lagi; lock dari PID mati atau lebih dari 30 detik direklamasi otomatis.
- **Command belum terdeteksi saat `ske init`:** buka `ske.config.json` lalu isi perintah `test`/`lint`/`typecheck`/`build` proyek Anda di bagian `"commands"`.

---

## Dokumentasi & Tautan

- [`docs/SYSTEM_DESIGN.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/SYSTEM_DESIGN.md) — arsitektur, kontrak CLI, 16 tool MCP, dan alur `.handoff/`
- [`docs/EXTENSIONS.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/EXTENSIONS.md) — katalog `skill-pack` terkurasi dan aturan trust
- [`docs/TEAM_WORKFLOW.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/TEAM_WORKFLOW.md) — panduan alur `--mode team`
- [`docs/CI_CD_AND_RELEASE.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/CI_CD_AND_RELEASE.md) — panduan `ske ci` dan `ske release-prep`
- [`SECURITY.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/SECURITY.md) · [`CONTRIBUTING.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/CONTRIBUTING.md) · [`CHANGELOG.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/CHANGELOG.md) · [`LICENSE`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/LICENSE)
