---
derived_from: README.md
lang: id
synced_rev: v0.5.1
---

<div align="center">

<img src="../../../docs/assets/ske-logo.png" alt="Starter Kit Everything (SKE) Logo" width="120" />

<h1>Starter Kit Everything (SKE)</h1>

<p>
  SKE memberi AI coding agent alur kerja terstruktur untuk merencanakan, mengeksekusi, memverifikasi, dan menyerahkan perubahan perangkat lunak — tanpa mengunci Anda ke satu AI harness.
</p>

<p>
  <a href="../../../README.md">English</a> ·
  <a href="../id/README.md">Bahasa Indonesia</a>
</p>

[![Version: 0.5.1](https://img.shields.io/badge/version-0.5.1%20(private)-yellow)](../../../package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](../../../LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18-339933)](../../../package.json)
[![Zero Runtime Deps](https://img.shields.io/badge/ESM-zero%20runtime%20deps-brightgreen)](../../../package.json)

</div>

> **Catatan terjemahan turunan:** Dokumen ini adalah terjemahan lengkap dari [`README.md`](../../../README.md) (English kanonikal). Jika ada perbedaan, versi English adalah acuan utama. Kebijakan bahasa: [`docs/i18n/README.md`](../README.md).
>
> **Catatan distribusi:** `package.json` saat ini masih `"private": true` (`version: 0.5.1`). SKE belum dipublikasikan ke npm publik. Pasang lokal dari satu folder clone (`npm link`) atau tarball `.tgz` hasil `npm pack`.

---

## Mulai Cepat — 2 Langkah (`ske init` → `ske next`)

Pasang sekali di satu folder pusat:

```bash
git clone https://github.com/kazanaruishere-max/starter-kit-everything.git ~/Tools/starter-kit-everything && cd ~/Tools/starter-kit-everything && npm link
```

Lalu di folder proyek **greenfield** maupun **brownfield**:

```bash
# Langkah 1: Inisialisasi SKE (deteksi otomatis command test/lint/typecheck/build; aman tanpa menimpa file custom)
ske init --mode local --tier standard

# Langkah 2: Minta SKE menentukan langkah berikutnya
ske next
```

Atau kirim satu prompt singkat ke AI agent mana pun (Claude Code, Codex CLI, Gemini CLI, OpenCode, atau Antigravity):

```text
Jalankan `ske next` dan kerjakan task <ID>. Ikuti AGENTS.md, jaga edit di dalam allowedPaths, jalankan `ske verify` sebelum selesai, lalu tutup dengan `ske handoff done`.
```

---

## Empat Pilar Utama (`v0.5.0`)

1. **2-Step Onboarding (`ske init` → `ske next`)**
   Mendeteksi otomatis perintah verifikasi yang tersedia dari `package.json`, `Cargo.toml`, `go.mod`, `pyproject.toml`/`pytest.ini`/`requirements.txt`, atau `Makefile`. Membuat/menyinkronkan `ske.config.json`, struktur `.handoff/` (`PLAN.md`, `LOG.md`, auto-generated `STATE.md`), dan adapter tipis (`AGENTS.md`, `GEMINI.md`, `CLAUDE.md`) dalam satu perintah. Aman untuk proyek *brownfield*: file milik user (`README.md`, `AGENTS.local.md`, `ske.config.json`, serta file plan/log di `.handoff/`) tidak pernah ditimpa tanpa `--force`.

2. **4-Step Deterministic Main Loop (`next` → `handoff start` → `verify` → `handoff done`)**
   Menjadikan `.handoff/` sebagai sumber kebenaran tunggal (*atomic SSOT*: `PLAN.md`, `tasks/<ID>.json`, `LOG.md`) dan menghasilkan `.handoff/STATE.md` otomatis (`<= 15` baris, `<= 120` token). `ske verify` menjalankan perintah verifikasi repo, `ske check`, dan `ske secret-scan`, lalu menyimpan bukti ke `.ske/last-verify.json`.

3. **Zero Domain Presets & Kustomisasi Aman**
   Preset domain telah dihapus. Atur ketatnya alur kerja cukup melalui `--tier` (`lite`, `standard`, `strict`) dan `--mode` (`local`, `team`) pada satu `ske.config.json`. Tambahkan instruksi lokal di `AGENTS.local.md` dan path sensitif tambahan di `customRiskPaths.tierC` / `customRiskPaths.tierD` tanpa bisa mematikan Security Floor Tier D inti.

4. **Dukungan Orchestrator Universal & Budget Token Hemat**
   Seluruh output CLI `--json` mengembalikan JSON tunggal yang valid (`schemaVersion: 1`, `stderrBytes: 0`). Server MCP stdio tanpa dependensi (`ske mcp`) menyediakan 16 tool untuk inspeksi *read-only* hingga loop penuh `next` / `verify` / `handoff`. Total instruksi *always-loaded* (`AGENTS.md` + `GEMINI.md` + `CLAUDE.md` + `.handoff/STATE.md`) tetap **`<= 850 / 2000` token** (diverifikasi langsung lewat `node scripts/ske.mjs check`).

---

## Arsitektur Ringkas

```mermaid
flowchart LR
    Dev["Developer<br/>(intent & approvals)"] <--> Agent["AI Agent<br/>(Claude Code, Codex CLI,<br/>Gemini CLI, OpenCode, Antigravity)"]
    Agent <--> Loop["SKE Core Loop<br/>(next -> handoff start -> verify -> handoff done)"]
    Loop <--> Repo["Target Repo<br/>(ske.config.json, AGENTS.local.md,<br/>.handoff/, VERIFY.md)"]
```

- **Developer** memegang kendali atas arsitektur, keputusan `HIGH`, persetujuan Tier C/D, merge, dan rilis.
- **AI Agent** melakukan eksplorasi, mengedit di dalam `allowedPaths`, menjalankan verifikasi deterministik, dan melaporkan output mentah + exit code.
- **SKE CLI / MCP** menegakkan schema, budget token, penjaga path, pemindaian secret, dan state `.handoff/` secara offline dengan `0` dependensi runtime.

---

## Pemisahan Core vs Modul Opsional

| Lapisan | Perintah / Aset | Fungsi |
| --- | --- | --- |
| **Core (Loop Utama)** | `init`, `next`, `handoff`, `verify`, `check`, `guard`, `secret-scan`, `docs`, `sync`, `hooks`, `mcp` | Onboarding 2 langkah, loop utama 4 langkah, `.handoff/` SSOT, Security Floor, dan Full-Loop MCP Server. |
| **Opsional: Isolasi Multi-Agent** | `ske task <subcommand>` | Lease atomik *single-host*, git worktree terisolasi, merge lock serial, dan cek `builder !== reviewer`. |
| **Opsional: Ekstensi Skill-Pack** | `list`, `add`, `remove` (`docs/registry/skill-packs.json`) | Panduan terkurasi offline yang dimuat *lazy-load* (tidak pernah masuk *always-loaded*). |
| **Opsional: Intel & CI** | `scan`, `context`, `impact`, `adopt`, `audit`, `review`, `ci`, `release-prep`, `upgrade` | Indeks lokal, analisis brownfield, audit statis, bundle review diff, template CI, dan draft catatan rilis. |

### Tier Alur Kerja (`--tier`) & Security Floor

| Tier | Cocok Untuk | `TBD-VERIFY` | Protected Branch |
| --- | --- | --- | --- |
| `lite` | Skrip cepat, prototipe, kerja solo | Diperbolehkan | `warn` hanya di `--mode local`; `block` di `--mode team` |
| `standard` (default) | Aplikasi web, API, CLI, tim | Diperbolehkan saat `steered: false` | Selalu `block` |
| `strict` | Sistem multi-modul, polyglot, sensitif keselamatan | **Diblokir** (`ske check` gagal) | Selalu `block` |

**Security Floor (tidak dapat ditawar di semua tier):**
- `secret-scan` tetap fail-closed (tidak bisa dilewati bila ada secret atau kegagalan scanner).
- Path Tier D inti (`.env*`, `.pem`, `.key`, `id_rsa*`, `.git/**`) tetap `BLOCKED` dan tidak dapat dimatikan lewat `customRiskPaths`.
- Pemeriksaan cakupan `allowedPaths` / `forbiddenPaths` tetap ditegakkan oleh `ske guard`.
- `--mode team` selalu memaksa `protectedBranchPolicy: "block"` meskipun pada `tier: "lite"`.
- `SKE_CLI_PATH` pada `ske-ci-team.yml` tetap fail-closed (`exit 1` bila tidak diset atau hilang).

### Ekstensi Terkurasi — 6 `skill-pack` (`docs/registry/skill-packs.json`)

Seluruh 6 pack dimuat secara *lazy-load* offline (tidak pernah `always-loaded`) dengan hash `integrity` SHA-256 (LF-normalized):
- *First-party verified (`trustLevel: "first-party-verified"`):* `unslop`, `karpathy-engineering`, `security-audit`, `founder-product`
- *Panduan referensi eksternal (`trustLevel: "external-unverified"`):* `superpowers`, `ecc`

Lihat [`docs/EXTENSIONS.md`](../../../docs/EXTENSIONS.md) untuk commit pin, lisensi, dan atribusi lengkap.

---

## Apa yang Dicek SKE vs. yang Tetap Anda Tinjau

`ske verify` hanya menjalankan **pemeriksaan deterministik**:
- Pemindaian secret (`ske secret-scan`, fail-closed)
- Penjaga cakupan path & risiko (`allowedPaths`, Tier D terkunci, `customRiskPaths`)
- Perintah proyek dan `customGates` aditif di `ske.config.json`

`ske verify` **tidak** memeriksa:
- Kesesuaian kebutuhan produk & kebenaran logika bisnis
- Maksud arsitektur di luar pemeriksaan yang dikonfigurasi

Tinjauan manusia tetap wajib sebelum merge atau rilis. Jika ada file berubah setelah `ske verify`, `ske handoff done` mendeteksi bukti basi (`STALE_VERIFY_EVIDENCE` pada `tier: "strict"` kecuali `--allow-unverified` diberikan; peringatan eksplisit pada `lite`/`standard`).

---

## Verifikasi & Status Saat Ini (`v0.5.1`)

| Area | Status | Catatan |
| --- | --- | --- |
| CI Matrix | `PASS` | GitHub Actions di Ubuntu & Windows (Node 18/20/22 + smoke E2E `gitleaks` `8.30.1`); macOS Node 18/20/22 via `.github/workflows/ci-macos.yml` |
| `ske check` | `PASS` | Diverifikasi langsung lewat `node scripts/ske.mjs check` |
| Budget Token Always-Loaded | `PASS` | `<= 850 / 2000` token (`AGENTS.md` + `GEMINI.md` + `CLAUDE.md` + `.handoff/STATE.md`); `.handoff/STATE.md` `<= 120` token |
| Dependensi Runtime | `0` | Pure Node.js ESM (`>= 18`), `"private": true`, `"license": "MIT"` |
| Smoke Paket `.tgz` | `PASS` | Smoke `.tgz` terisolasi lulus untuk skenario *greenfield* dan *brownfield* |
| Benchmark LLM A/B | `UNVERIFIED` | SKE diposisikan sebagai *deterministic control plane*, bukan klaim hemat token satu turn (log manual: [`docs/project/token-log-template.md`](../../../docs/project/token-log-template.md)) |

---

## Batasan Jujur

- **Batas runtime Anti-YOLO:** Instruksi Markdown mengarahkan AI agent berhenti untuk persetujuan manusia pada item `HIGH` / Tier C/D, tetapi tidak dapat mengunci pengaturan auto-approve di dalam runtime IDE eksternal.
- **Fallback `gitleaks`:** Tanpa `gitleaks` lokal, `ske secret-scan` beralih ke regex bawaan Node (melewati file biner dan `> 512 KB`) dan melaporkan `fallbackReason` di `warnings[]`.
- **`hooks/pre-commit` di Windows:** Hook POSIX `sh` memerlukan `sh` (misalnya Git Bash) di `PATH`; `ske hooks` mendiagnosa ketersediaan dan merujuk ke `scripts/commands/pre-commit-runner.mjs`.
- **Attestasi identitas reviewer:** Pemeriksaan `builder !== reviewer` pada `ske task integrate` membandingkan string identifier CLI tanpa attestasi kriptografis dari harness eksternal.
- **Distribusi privat:** `package.json` tetap `"private": true` pada `v0.5.1` sampai maintainer menerbitkan rilis publik ke npm.
- **Terjemahan:** Hanya English (`README.md`) dan Bahasa Indonesia (`docs/i18n/id/README.md`) yang aktif dirawat.

---

## Uninstall / Rollback

- **Hapus aturan exclude lokal (`--mode local`):** jalankan `ske init --clean-exclude` di folder proyek untuk menghapus hanya blok `SKE-MANAGED` dari `.git/info/exclude` dan `.ske/state/exclude-pending.json`.
- **Hapus file SKE dari proyek:** hapus file yang tercatat di `.ske/state/managed-manifest.json` (plus `.ske/` dan `.handoff/` jika tidak lagi diperlukan). Kode sumber aplikasi Anda tidak pernah diubah oleh `ske init`.
- **Lepas tautan CLI global:** jalankan `npm unlink -g ske-tooling`.

## Troubleshooting

- **`STALE_VERIFY_EVIDENCE` saat `ske handoff done`:** ada file berubah setelah `ske verify` terakhir. Jalankan ulang `ske verify`, lalu jalankan `ske handoff done`.
- **`TASK_ALREADY_ACTIVE` / `TASK_ALREADY_DONE`:** cek `ske handoff status` sebelum memanggil `start` atau `done` lagi.
- **`HANDOFF_LOCK_TIMEOUT`:** proses lain sedang memegang `.handoff/.lock`. Tunggu sebentar lalu coba lagi; lock dari PID mati atau lebih dari 30 detik direklamasi otomatis.
- **Command belum terdeteksi saat `ske init`:** buka `ske.config.json` lalu isi perintah `test`/`lint`/`typecheck`/`build` proyek Anda di bagian `"commands"`.

---

## Dokumentasi & Tautan

- [`docs/SYSTEM_DESIGN.md`](../../../docs/SYSTEM_DESIGN.md) — arsitektur, kontrak CLI, 16 tool MCP, dan `.handoff/` SSOT
- [`docs/EXTENSIONS.md`](../../../docs/EXTENSIONS.md) — katalog `skill-pack` terkurasi dan aturan trust
- [`docs/TEAM_WORKFLOW.md`](../../../docs/TEAM_WORKFLOW.md) — panduan alur `--mode team`
- [`docs/CI_CD_AND_RELEASE.md`](../../../docs/CI_CD_AND_RELEASE.md) — panduan `ske ci` dan `ske release-prep`
- [`SECURITY.md`](../../../SECURITY.md) · [`CONTRIBUTING.md`](../../../CONTRIBUTING.md) · [`CHANGELOG.md`](../../../CHANGELOG.md) · [`LICENSE`](../../../LICENSE)
