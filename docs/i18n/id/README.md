---
derived_from: README.md
lang: id
synced_rev: v0.6.1
---

<div align="center">

<img src="https://raw.githubusercontent.com/kazanaruishere-max/starter-kit-everything/main/docs/assets/ske-logo.png" alt="Starter Kit Everything (SKE) Logo" width="120" />

<h1>Starter Kit Everything (SKE)</h1>

<p>
  SKE memberi AI coding agent alur kerja terstruktur untuk merencanakan, mengeksekusi, memverifikasi, dan menyerahkan perubahan perangkat lunak — tanpa mengunci Anda ke satu AI coding tool.
</p>

<p>
  <a href="https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/README.md">English</a> ·
  <a href="https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/i18n/id/README.md">Bahasa Indonesia</a>
</p>

[![npm](https://img.shields.io/npm/v/ske-tooling?color=cb3837)](https://www.npmjs.com/package/ske-tooling)
[![Version: 0.6.1](https://img.shields.io/badge/version-0.6.1-blue)](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18-339933)](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/package.json)
[![Zero Runtime Deps](https://img.shields.io/badge/ESM-zero%20runtime%20deps-brightgreen)](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/package.json)

</div>

> **Catatan terjemahan turunan:** Dokumen ini adalah terjemahan lengkap dari [`README.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/README.md) (English kanonikal). Jika ada perbedaan, versi English adalah acuan utama. Kebijakan bahasa: [`docs/i18n/README.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/i18n/README.md).
>
> **Distribusi:** `ske-tooling` adalah devDependency Node.js (`>= 18`) open-source MIT tanpa dependensi runtime di npm. Pasang lewat `npm install --save-dev ske-tooling` dan jalankan perintah melalui `npx ske ...`.

---

## Apa itu SKE? (Fungsi, Kapan Dipakai, & Kecocokan Proyek)

**Starter Kit Everything (SKE)** adalah *local-first CLI guardrail & verification loop* tanpa dependensi runtime. SKE menjaga agar AI coding agent tetap bekerja di dalam batas file yang diizinkan (`allowedPaths`), tidak membocorkan secret, dan tidak menutup task sebelum test serta verifikasi terbaru benar-benar lulus.

**Masalah yang diselesaikan:**
1. **AI agent mengedit file random di luar scope task** → diblokir oleh `outside_allowed_paths` (`Risk Tier C`).
2. **AI agent mengklaim "done" setelah edit kecil tanpa re-test** → diblokir oleh `STALE_VERIFY_EVIDENCE`.
3. **Secret atau credential tidak sengaja ter-stage atau ter-commit** → diblokir oleh `secret-scan` dan Tier D Security Floor.

### Kapan Dipakai & Kecocokan Proyek

| Jenis Proyek | Kecocokan | Setup yang Disarankan |
| --- | --- | --- |
| **Solo / Indie Dev memakai AI coding agent** (aplikasi web, API, CLI, bot, MVP serius) | **Ideal** | `--mode local --tier standard` |
| **Tim Kecil–Menengah (2–15 engineer)** memakai AI agent di repo bersama | **Ideal** | `--mode team --tier standard` atau `strict` |
| **Repo berisiko tinggi / butuh kepatuhan ketat** dengan gate discovery & spesifikasi di awal | **Cocok** | `--tier strict` |
| **Skrip kecil 1–3 file yang diedit manual tanpa AI** | **Lewati (overkill)** | SKE paling terasa manfaatnya saat AI agent menyentuh codebase Anda |

### Memilih Tier dalam 10 Detik

- **`lite`**: ringan, peringatan non-blocking untuk eksperimen cepat.
- **`standard` (default)**: *fast-path* tanpa beban dokumen di awal; memblokir edit di luar scope, secret, dan evidence basi (`STALE_VERIFY_EVIDENCE`).
- **`strict`**: seluruh proteksi `standard` ditambah gate `DISCOVERY.md` / `ske preflight` / template desain untuk proyek kompleks atau tim besar.

**Memilih Mode:**
- **`--mode local`**: menyembunyikan seluruh file SKE lewat `.git/info/exclude` — cocok dipakai diam-diam di repo kerja/tim tanpa mengotori `git status` atau PR rekan kerja.
- **`--mode team`**: melacak konfigurasi SKE di git agar seluruh tim & CI memakai pagar pengaman yang sama.

---

## Mulai Cepat

Jalankan perintah lintas-shell berikut (aman di Windows PowerShell 5.1, `pwsh`, macOS, dan Linux) di dalam **proyek baru maupun proyek existing**:

```bash
# 1. Pasang SKE sebagai devDependency dari npm
npm install --save-dev ske-tooling

# 2. Proyek git existing: commit package.json dan package-lock.json sebelum verify pertama
#    (atau masukkan keduanya ke --allowed agar npx ske verify tidak menandainya di luar cakupan)
git add package.json package-lock.json
git commit -m "chore: add ske-tooling"

# 3. Inisialisasi SKE (deteksi otomatis test/lint/typecheck/build; aman tanpa menimpa file custom)
npx ske init --mode local --tier standard

# 4. Jalankan loop utama 4 langkah
npx ske next
npx ske handoff start TASK-001 --title "Add feature" --allowed "src/**,test/**"
npx ske verify
npx ske handoff done TASK-001 --summary "Added feature and tests"
```

> **Catatan:** Pada `tier: "lite"` dan `tier: "standard"`, `npx ske next` langsung mengarahkan Anda ke `npx ske handoff start` tanpa memblokir pada checklist discovery atau dokumen desain.

**Contoh `npx ske verify` menangkap edit di luar scope:**

```text
secretScan: PASS (regex fallback)
guard: FAIL riskTier=C violations=1
  VIOLATION [outside_allowed_paths]: README.md
  allowedPaths: src/**, test/**
  FIX: revert out-of-scope edits or update allowedPaths in .handoff/tasks/<ID>.json
commands: PASS (npm test)
```

---

## Panduan untuk AI Coding Agent (Jalankan SKE Secara Otomatis)

### Prompt Siap Salin untuk Developer ("Arahkan AI agent Anda")

Tempel prompt singkat ini ke Claude Code, Cursor, Gemini CLI, Codex CLI, OpenCode, atau Antigravity:

> *"This repo uses `ske-tooling`. Before editing code, run `npx ske next --json` and check `.handoff/STATE.md`. Start work with `npx ske handoff start <TASK-ID> --title "<goal>" --allowed "<globs>"`, edit only files inside `allowedPaths`, run `npx ske verify --json` after your final edit, and close with `npx ske handoff done <TASK-ID> --summary "<result>"`. Never bypass `STALE_VERIFY_EVIDENCE` without asking me first."*

### Loop Deterministik untuk AI Agent (5 Aturan)

1. **Selalu gunakan `--json`** (`npx ske next --json`, `npx ske verify --json`, `npx ske handoff status --json`) untuk output terstruktur (`schemaVersion: 1`, `stderrBytes: 0`).
2. **Cek state terlebih dahulu:** baca `.handoff/STATE.md` dan `AGENTS.md` / `CLAUDE.md` / `GEMINI.md` sebelum mulai bekerja.
3. **Tetap di dalam `allowedPaths`:** jika perlu menyentuh file di luar scope, minta izin user atau perbarui `allowedPaths` di `.handoff/tasks/<ID>.json` sebelum menjalankan `verify`.
4. **Jangan pernah menutup task dengan evidence basi:** setiap edit setelah `npx ske verify` wajib diikuti `npx ske verify` ulang sebelum `npx ske handoff done`.
5. **Integrasi MCP opsional:** agent yang mendukung MCP dapat terhubung lewat `npx ske mcp` (detail 16 tools tersedia di [`docs/SYSTEM_DESIGN.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/SYSTEM_DESIGN.md)).

<details>
<summary>Snippet konfigurasi MCP cepat</summary>

```json
{
  "mcpServers": {
    "ske": {
      "command": "npx",
      "args": ["-y", "-p", "ske-tooling", "ske", "mcp"]
    }
  }
}
```

</details>

---

## Desain Inti

1. **Onboarding Cepat (`npx ske init` → `npx ske next`)**
   Mendeteksi otomatis perintah verifikasi dari `package.json`, `Cargo.toml`, `go.mod`, `pyproject.toml`/`pytest.ini`/`requirements.txt`, atau `Makefile`. Membuat `ske.config.json`, `.handoff/` (`PLAN.md`, `LOG.md`, auto-generated `STATE.md`), dan instruksi agent ringkas (`AGENTS.md`, `GEMINI.md`, `CLAUDE.md`) dalam satu perintah. Aman untuk proyek existing: `README.md`, `AGENTS.local.md`, `AGENTS.md` custom, `ske.config.json`, serta file `.handoff/` milik user tidak pernah ditimpa tanpa `--force`.

2. **Loop Utama Deterministik (`next` → `handoff start` → `verify` → `handoff done`)**
   Menyimpan riwayat task di `.handoff/` (`PLAN.md`, `tasks/<ID>.json`, `LOG.md`) dan membuat ulang `.handoff/STATE.md` ringkas (`<= 15` baris, `<= 120` token). `npx ske verify` menjalankan pemindaian secret, penjaga cakupan/risiko, perintah proyek, dan `customGates`, lalu menyimpan bukti ke `.ske/last-verify.json`.

3. **Konfigurasi Tier Sederhana & Kustomisasi Aman**
   Atur ketatnya alur kerja cukup lewat `--tier` (`lite`, `standard`, `strict`) dan `--mode` (`local`, `team`) di `ske.config.json`. Tambahkan instruksi lokal di `AGENTS.local.md` dan path sensitif tambahan di `customRiskPaths.tierC` / `customRiskPaths.tierD` tanpa melemahkan blokir path sensitif inti.

4. **Kompatibilitas Multi-Agent & Budget Token Kecil**
   Seluruh output CLI `--json` mengembalikan JSON tunggal yang valid (`schemaVersion: 1`, `stderrBytes: 0`). Server MCP stdio tanpa dependensi (`npx ske mcp`) menyediakan 16 tool untuk inspeksi *read-only* hingga loop `next` / `verify` / `handoff`. Total instruksi *always-loaded* (`AGENTS.md` + `GEMINI.md` + `CLAUDE.md` + `.handoff/STATE.md`) tetap **`<= 850 / 2000` token** (diverifikasi langsung lewat `npx ske check`).

---

## Arsitektur Ringkas

```mermaid
flowchart LR
    Dev["Developer<br/>(intent & approvals)"] <--> Agent["AI Coding Agent<br/>(Claude Code, Codex CLI,<br/>Gemini CLI, OpenCode, Antigravity)"]
    Agent <--> Loop["SKE Core Loop<br/>(next -> handoff start -> verify -> handoff done)"]
    Loop <--> Repo["Target Repo<br/>(ske.config.json, AGENTS.local.md,<br/>.handoff/, VERIFY.md)"]
```

- **Developer** memegang kendali atas arsitektur, keputusan berdampak tinggi, persetujuan Tier C/D, merge, dan rilis.
- **AI Coding Agent** melakukan eksplorasi, mengedit di dalam `allowedPaths`, menjalankan verifikasi deterministik, dan melaporkan output mentah + exit code.
- **SKE CLI / MCP** menegakkan schema, budget token, penjaga path, pemindaian secret, dan state `.handoff/` secara offline dengan `0` dependensi runtime.

---

## Risk Tier (A / B / C / D)

| Risk Tier | Arti | Perilaku Default |
| --- | --- | --- |
| `A` | Risiko rendah / dokumen & perubahan aman *read-only* | Diizinkan |
| `B` | Perubahan kode normal di dalam `allowedPaths` | Diizinkan |
| `C` | Perubahan di luar `allowedPaths` atau path risiko kustom | Diblokir sampai diperbaiki atau disetujui |
| `D` | Secret & file sensitif (`.env*`, `.pem`, `.key`, `id_rsa*`) | Selalu diblokir |

### Tier Alur Kerja (`--tier`) & Security Floor

| Tier | Cocok Untuk | Perintah Verifikasi Belum Diisi | Protected Branch |
| --- | --- | --- | --- |
| `lite` | Skrip cepat, prototipe, kerja solo | Diperbolehkan | `warn` hanya di `--mode local`; `block` di `--mode team` |
| `standard` (default) | Aplikasi web, API, CLI, tim | Diperbolehkan saat setup | Selalu `block` |
| `strict` | Sistem multi-modul, polyglot, sensitif keselamatan | **Diblokir** (`npx ske verify` / `npx ske check` gagal) | Selalu `block` |

**Security Floor (aktif di semua tier):**
- `secret-scan` tetap fail-closed (tidak bisa dilewati bila ada secret atau kegagalan scanner).
- Path Tier D inti (`.env*`, `.pem`, `.key`, `id_rsa*`, `.git/**`) tetap `BLOCKED` dan tidak dapat dimatikan lewat `customRiskPaths`.
- Pemeriksaan cakupan `allowedPaths` / `forbiddenPaths` tetap ditegakkan oleh `npx ske guard`.
- `--mode team` selalu memaksa `protectedBranchPolicy: "block"` meskipun pada `tier: "lite"`.

---

## Apa yang Dicek SKE vs. yang Tetap Anda Tinjau

`npx ske verify` hanya menjalankan **pemeriksaan deterministik**:
- Pemindaian secret (`npx ske secret-scan`, fail-closed)
- Penjaga cakupan path & risiko (`allowedPaths`, Tier D terkunci, `customRiskPaths`)
- Perintah proyek dan `customGates` aditif di `ske.config.json`

`npx ske verify` **tidak** memeriksa:
- Kesesuaian kebutuhan produk & kebenaran logika bisnis
- Maksud arsitektur di luar pemeriksaan yang dikonfigurasi

Tinjauan manusia tetap wajib sebelum merge atau rilis. Jika ada file berubah setelah `npx ske verify`, `npx ske handoff done` memblokir penutupan task dengan `STALE_VERIFY_EVIDENCE` pada tier **`standard`** maupun **`strict`** (jalankan ulang `npx ske verify`, atau berikan `--allow-unverified` yang akan mencatat `status: "STALE"` dan penanda `[STALE]` di `STATE.md`, `LOG.md`, dan `handoff status`).

---

## Uninstall / Rollback

Hapus SKE dengan bersih dalam 3 langkah tanpa menyentuh kode aplikasi atau file custom Anda. File `ske.config.json` dan `VERIFY.md` buatan SKE yang belum dimodifikasi akan dihapus otomatis, sedangkan file yang sudah Anda edit tetap dipertahankan.

```bash
# Lihat pratinjau file yang akan dihapus dan dipertahankan
npx ske uninstall --dry-run

# Hapus file ske-managed, .ske/, file SKE di .handoff/, dan blok git exclude lokal
npx ske uninstall

# Lepas paket npm
npm uninstall ske-tooling
```

## Troubleshooting

- **`STALE_VERIFY_EVIDENCE` saat `npx ske handoff done`:** aktif di tier `standard` dan `strict` setiap kali ada file berubah setelah `npx ske verify` terakhir. Jalankan `npx ske verify`, lalu ulangi `npx ske handoff done <ID> --summary "..."` (atau berikan `--allow-unverified` untuk menutup dengan penanda `[STALE]`).
- **`TASK_ALREADY_ACTIVE` / `TASK_ALREADY_DONE`:** cek `npx ske handoff status` sebelum memanggil `start` atau `done` lagi.
- **Command belum terdeteksi saat `npx ske init`:** buka `ske.config.json` lalu isi perintah `test`/`lint`/`typecheck`/`build` proyek Anda di bagian `"commands"`.

---

## Batasan Jujur

- **Batas instruksi:** Aturan Markdown mengarahkan AI agent berhenti untuk persetujuan manusia pada perubahan berdampak tinggi atau Tier C/D, tetapi tidak dapat mengunci pengaturan auto-approve di dalam runtime IDE eksternal.
- **Fallback `gitleaks`:** Tanpa `gitleaks` lokal, `npx ske secret-scan` beralih ke regex bawaan Node (melewati file biner dan `> 512 KB`) dan melaporkan `fallbackReason` di `warnings[]`.
- **`hooks/pre-commit` di Windows:** Hook POSIX `sh` memerlukan `sh` (misalnya Git Bash) di `PATH`; `npx ske hooks` mendiagnosa ketersediaan dan merujuk ke `scripts/commands/pre-commit-runner.mjs`.
- **Cek identitas reviewer:** `npx ske task integrate` hanya memastikan string ID reviewer dan builder berbeda, tanpa attestasi kriptografis dari alat eksternal.
- **Terjemahan:** Hanya English (`README.md`) dan Bahasa Indonesia (`docs/i18n/id/README.md`) yang aktif dirawat.

---

## Lanjutan / Referensi

### Pemisahan Core vs Modul Opsional

| Lapisan | Perintah / Aset | Fungsi |
| --- | --- | --- |
| **Core (Loop Utama)** | `init`, `uninstall`, `next`, `handoff`, `verify`, `check`, `guard`, `secret-scan`, `docs`, `sync`, `hooks`, `mcp` | Onboarding, rollback aman, loop utama 4 langkah, state `.handoff/`, Security Floor, dan MCP server. |
| **Opsional: Isolasi Multi-Agent** | `npx ske task <subcommand>` | Lease lokal per-task, git worktree terisolasi, pemeriksaan integrasi berurutan, dan cek ID reviewer terpisah. |
| **Opsional: Ekstensi Skill-Pack** | `list`, `add`, `remove` (`docs/registry/skill-packs.json`) | Panduan terkurasi offline yang dimuat *lazy-load* (tidak pernah masuk *always-loaded*). |
| **Opsional: Intel & CI** | `scan`, `context`, `impact`, `adopt`, `audit`, `review`, `ci`, `release-prep`, `upgrade` | Indeks lokal, inspeksi proyek existing, audit statis, bundle review diff, template CI, dan draft catatan rilis. |

### Ekstensi Terkurasi — 6 `skill-pack` (`docs/registry/skill-packs.json`)

Seluruh 6 pack dimuat secara *lazy-load* offline (tidak pernah *always-loaded*) dengan hash integritas SHA-256:
- *First-party verified (`trustLevel: "first-party-verified"`):* `unslop`, `karpathy-engineering`, `security-audit`, `founder-product`
- *Panduan referensi eksternal (`trustLevel: "external-unverified"`):* `superpowers`, `ecc`

Lihat [`docs/EXTENSIONS.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/EXTENSIONS.md) untuk commit pin, lisensi, dan atribusi lengkap.

### Detail Internal & CI

- **Link global (opsional, Unix/macOS/Git Bash):** clone repositori ke folder tools pusat lalu jalankan `npm link` agar dapat memanggil `ske` tanpa awalan `npx`.
- **`.handoff/.lock` (`HANDOFF_LOCK_TIMEOUT`):** proses lain sedang memegang `.handoff/.lock`. Tunggu sebentar lalu coba lagi; lock dari PID mati atau lebih dari 30 detik direklamasi otomatis.
- **Team CI (`SKE_CLI_PATH`):** `SKE_CLI_PATH` pada `ske-ci-team.yml` tetap fail-closed (`exit 1` bila tidak diset atau hilang).
- **Checklist discovery (`ske preflight`):** jalankan `npx ske preflight` hanya saat memakai `tier: "strict"` atau saat proyek membutuhkan `.handoff/DISCOVERY.md` terisi penuh sebelum coding.

### Verifikasi & Status Saat Ini (`v0.6.1`)

| Area | Status | Catatan |
| --- | --- | --- |
| CI Matrix | `PASS` | GitHub Actions di Ubuntu & Windows (Node 18/20/22 + smoke E2E `gitleaks` `8.30.1`); macOS Node 18/20/22 via `.github/workflows/ci-macos.yml` |
| `npx ske check` | `PASS` | Diverifikasi langsung lewat `npx ske check` |
| Budget Token Always-Loaded | `PASS` | `<= 850 / 2000` token (`AGENTS.md` + `GEMINI.md` + `CLAUDE.md` + `.handoff/STATE.md`); `.handoff/STATE.md` `<= 120` token |
| Dependensi Runtime | `0` | Pure Node.js ESM (`>= 18`), `"private": false`, `"license": "MIT"` |
| Smoke Paket `.tgz` | `PASS` | Smoke `.tgz` terisolasi lulus untuk skenario proyek baru maupun proyek existing |
| Benchmark LLM A/B | `UNVERIFIED` | SKE diposisikan sebagai *deterministic control plane*, bukan klaim hemat token satu turn (log manual: [`docs/project/token-log-template.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/project/token-log-template.md)) |

---

## Dokumentasi & Tautan

- [`docs/SYSTEM_DESIGN.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/SYSTEM_DESIGN.md) — arsitektur, kontrak CLI, 16 tool MCP, dan alur `.handoff/`
- [`docs/EXTENSIONS.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/EXTENSIONS.md) — katalog `skill-pack` terkurasi dan aturan trust
- [`docs/TEAM_WORKFLOW.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/TEAM_WORKFLOW.md) — panduan alur `--mode team`
- [`docs/CI_CD_AND_RELEASE.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/docs/CI_CD_AND_RELEASE.md) — panduan `ske ci` dan `ske release-prep`
- [`SECURITY.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/SECURITY.md) · [`CONTRIBUTING.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/CONTRIBUTING.md) · [`CHANGELOG.md`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/CHANGELOG.md) · [`LICENSE`](https://github.com/kazanaruishere-max/starter-kit-everything/blob/main/LICENSE)
