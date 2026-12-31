---
derived_from: README.md
lang: id
synced_rev: v0.4.0
---

<div align="center">

<img src="../../../docs/assets/ske-logo.png" alt="Starter Kit Everything (SKE) Logo" width="120" />

<h1>Starter Kit Everything (SKE)</h1>

<p>
  <strong>Harness rekayasa tingkat proyek yang ringan untuk pengembangan perangkat lunak berbantuan AI.</strong><br />
  Menjembatani <strong>Developer ↔ SKE ↔ AI Agent</strong> agar proyek baru (greenfield) maupun proyek existing (brownfield) tetap terstruktur, terukur, dan dapat diverifikasi.
</p>

<p>
  <a href="../../../README.md">English</a> ·
  <a href="../id/README.md">Bahasa Indonesia</a> ·
  <a href="../zh-CN/README.md">简体中文</a> ·
  <a href="../ja/README.md">日本語</a> ·
  <a href="../es/README.md">Español</a> ·
  <a href="../fr/README.md">Français</a> ·
  <a href="../ar/README.md">العربية</a> ·
  <a href="../hi/README.md">हिन्दी</a> ·
  <a href="../ru/README.md">Русский</a> ·
  <a href="../pt/README.md">Português</a>
</p>

[![Version: 0.4.1](https://img.shields.io/badge/version-0.4.1%20(private)-yellow)](../../../package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](../../../LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18-339933)](../../../package.json)
[![Zero Runtime Deps](https://img.shields.io/badge/ESM-zero%20runtime%20deps-brightgreen)](../../../package.json)

</div>

> **Catatan terjemahan turunan:** Dokumen ini adalah terjemahan lengkap dari [`README.md`](../../../README.md) (English kanonikal). Jika ada perbedaan, versi English adalah acuan utama. Kebijakan bahasa: [`docs/i18n/README.md`](../README.md).
>
> **Catatan distribusi:** `package.json` saat ini masih `"private": true` (`version: 0.4.1`). SKE belum dipublikasikan ke registry npm publik. Pasang secara lokal dari satu folder clone (`npm link`) atau tarball `.tgz` dari GitHub Release / `npm pack` (unduhan langsung tanpa auth berlaku jika repositori bersifat publik).

---

## Mulai Cepat — Salin-Tempel ke AI Agent

Tempel prompt ini ke AI agent Anda (Claude Code, Codex CLI, Gemini CLI, OpenCode, atau Antigravity). Agent akan memasang SKE sekali di satu folder pusat, menginisialisasi proyek Anda, dan memulai percakapan dengan bahasa yang mudah dipahami.

```text
Tolong pasangkan Starter Kit Everything (SKE) untuk saya (catatan: package.json masih "private": true, belum ada di npm publik):
1. Clone https://github.com/kazanaruishere-max/starter-kit-everything.git ke ~/Tools/starter-kit-everything (jika belum ada) lalu jalankan `npm link`.
2. Di folder proyek saya saat ini, jalankan `ske init --mode local --profile standard` (jika folder ini belum menjadi git repo, jalankan `git init` lalu `ske sync` sebelum `git add`).
3. Jangan langsung menulis kode. Tanyakan apa yang ingin saya bangun atau ubah, lalu ajukan opsi singkat A/B/C dengan 1 default dan tampilkan 1 ringkasan Project Plan untuk persetujuan saya sebelum mulai coding.
```

### Quick Start Manual (3 Langkah)

Jika Anda ingin menjalankan perintahnya sendiri:

1. **Install sekali (folder pusat):**
   ```bash
   git clone https://github.com/kazanaruishere-max/starter-kit-everything.git ~/Tools/starter-kit-everything && cd ~/Tools/starter-kit-everything && npm link
   ```
   *(Alternatif: pasang dari tarball `.tgz` lokal via GitHub Release / `npm pack`.)*
2. **Inisialisasi proyek Anda:**
   ```bash
   cd /path/to/your-project && ske init --mode local --profile standard
   ```
   Jika folder belum berupa git repo, jalankan `git init` lalu `ske sync` sebelum `git add .` (pada `--mode local`). Gunakan `--mode team` agar dokumen/ADR tim bisa di-commit sementara state runtime (`.ske/`, `.handoff/STATE.md`) tetap diabaikan.
3. **Jelaskan tujuan Anda dalam 3–4 kalimat:** Agent akan memeriksa kode existing (brownfield) atau mengajukan opsi **A / B / C** + 1 default (greenfield), menampilkan 1 ringkasan **Project Plan** untuk persetujuan Anda, dan menjalankan pemeriksaan SKE di balik layar dengan bahasa biasa.

### Perintah Alur Kerja Utama (Sekilas)

- **`ske docs init [--with api,data-model,design-system,operations]`** — Menyiapkan 4 dokumen inti milik proyek (`README.md`, `docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`) + 4 dokumen kondisional opsional dengan status `DRAFT` / `APPROVED` / `NEEDS_UPDATE` / `VERIFIED` (divalidasi oleh `ske docs check`).
- **`ske next [--json]`** — Kompas Agent deterministik read-only yang melaporkan `phase`, `blockers[]`, `agentCommands[]`, dan `humanAction` lintas sesi.

---

## Verifikasi & Status Saat Ini (`v0.4.1`)

| Area | Status | Catatan |
| --- | --- | --- |
| CI Matrix | `PASS` | GitHub Actions di Ubuntu & Windows (`pull_request` + `main`, Node 18/20/22 + smoke E2E `gitleaks` `8.30.1`); macOS dijadwalkan harian / `workflow_dispatch` di `.github/workflows/ci-macos.yml` (0 run tercatat sejauh ini) |
| `ske check` | `PASS` | Pemeriksaan template & kontrak diverifikasi langsung lewat `node scripts/ske.mjs check` |
| Always-Loaded Token Budget | `PASS` | Target `<= 1200 / 2000` token (`AGENTS.md` + `GEMINI.md` + `CLAUDE.md` + `.handoff/STATE.md`, dicek lewat `node scripts/ske.mjs check`) |
| Runtime Dependencies | `0` | Pure Node.js ESM (`>= 18`), `"private": true` |
| Live E2E Proof | `PARTIAL` | 1 greenfield Astro static docs build + isolated `ske e2e` PASS; brownfield & cross-harness live suite masih bertahap |
| Benchmark LLM A/B/C | `PENDING_BLIND_QUALITY` | Baseline Wave 1 beku di [`benchmarks/v0.2.0/baseline.json`](../../../benchmarks/v0.2.0/baseline.json); ringkasan Wave 2 (`n=3` `A-B-C`, `n=1` `B-only`) di [`benchmarks/v0.3.0/wave2-results-note.md`](../../../benchmarks/v0.3.0/wave2-results-note.md). SKE diposisikan sebagai **deterministic control plane** (`ske add` resolver, `ske review --diff`, `ske task` isolasi, `ske check`) — bukan klaim hemat token di tugas single-turn |

> **Catatan terjemahan:** Hanya English (`README.md`) dan Bahasa Indonesia (`docs/i18n/id/README.md`) yang aktif disinkronkan pada `v0.4.1`. 8 file bahasa lain di `docs/i18n/` masih berupa stub `v0.2.0`.

---

## Alur Kerja SKE

```mermaid
flowchart LR
    Dev["Developer<br/>(intent & approvals)"] <--> Agent["AI Agent<br/>(OpenCode, Claude Code,<br/>Codex CLI, Antigravity)"]
    Agent <--> CLI["SKE CLI<br/>(init, scan, preflight,<br/>guard, secret-scan, audit, ci)"]
    CLI <--> Repo["Target Repo<br/>(code, ADR, diagrams,<br/>TaskPacket, VERIFY.md)"]
```

- **Developer** memegang kendali atas keputusan `HIGH`, persetujuan Tier C/D, merge, dan rilis.
- **AI Agent** melakukan eksplorasi, perencanaan, pengeditan di dalam `allowedPaths`, dan menjalankan pemeriksaan deterministik.
- **SKE CLI** menyediakan guardrails local-first berbasis Node.js (`>= 18`) tanpa dependensi runtime dan menyimpan state dalam file biasa (`AGENTS.md`, `GEMINI.md`, `CLAUDE.md`, `.handoff/`).

---

## Alur Kerja & Fitur Inti (`v0.4.1`)

SKE memisahkan **ketatnya gerbang alur kerja (`--tier`)** dari **tema/domain proyek yang dipilih (`--profile`)** dan **cara git melacak file SKE (`--mode`)**.

### Tipe Alur Kerja (`--tier`)

| Tier | Cocok Untuk | File Starter & Gerbang | `TBD-VERIFY` | Protected Branch |
| --- | --- | --- | --- | --- |
| `lite` (simple) | Skrip cepat, prototipe, hackathon solo | File starter minimal; 2 dokumen inti (`README.md`, `docs/PRD.md`) | Diperbolehkan | `warn` **hanya** di `--mode local`; `block` di `--mode team` |
| `standard` (medium, default) | Aplikasi web, API, CLI, tim kecil–menengah | Menambah `task-packet-template.md`, `task-packet.example.json`, `diagram-template.md`, `audit`, `e2e`; 4 dokumen inti | Diperbolehkan saat `steered: false` | Selalu `block` |
| `strict` (hard, non-enterprise) | Sistem multi-modul, polyglot, robotics, repo sensitif keselamatan | Artefak sama seperti `standard` dengan gerbang verifikasi ketat | **Diblokir** (`ske check` gagal) | Selalu `block` |

**Security Floor (wajib aktif di semua tier, termasuk `lite`):**
- `secret-scan` tetap fail-closed (tidak bisa dilewati bila ada secret atau kegagalan scanner).
- Path Tier D (`.env*`, `.pem`, `.key`, kredensial, file keselamatan robotics) tetap `BLOCKED`.
- Pemeriksaan cakupan `allowedPaths` / `forbiddenPaths` tetap ditegakkan.
- `--mode team` selalu memaksa `protectedBranchPolicy: "block"` sekalipun di `tier: "lite"`.
- `SKE_CLI_PATH` pada `ske-ci-team.yml` tetap fail-closed (`exit 1` bila tidak diset atau hilang).

```bash
# Prototipe solo sederhana (exclude git lokal)
ske init ./my-proto --tier lite --profile hackathon --mode local

# Aplikasi web tim standar
ske init ./my-app --tier standard --profile web-app --mode team

# Layanan ketat siap produksi
ske init ./my-service --tier strict --profile backend-api --mode team
```

*(Flag legacy `--profile hackathon|standard|robotics` dan `--preset minimal|standard|robotics` tetap didukung lewat `resolveTierAndProfiles()`.)*

### Tema Proyek (`--profile`, opt-in `ske list` / `ske add` / `ske remove`)

Sepenuhnya offline ([`docs/EXTENSIONS.md`](../../../docs/EXTENSIONS.md)), menjaga file always-loaded `<= 2000` token:
- **16 `project-profile`:** (saat ini di `docs/registry/project-profiles.json`)
  - *Domain:* `web-app`, `mobile-app`, `backend-api`, `saas-data-backend`, `high-assurance-polyglot`, `ai-agent-app`, `hackathon`
  - *Robotics (sub-track terpisah):* `robotics` (induk/indeks), `robotics-sim`, `robotics-ros2`, `robotics-embedded`
  - *Deploy:* `deploy-github-pages`, `deploy-netlify`, `deploy-vercel`
  - *Infra & Auth:* `custom-domain`, `auth-better-auth`
- **6 `skill-pack`** (seluruhnya membawa `trustLevel: "external-unverified"`, `integrity: null`, `precedence: "ske-core-wins"`): `unslop` (disiplin kode, copy, dan visual/UI anti-slop), `karpathy-engineering`, `security-audit`, `founder-product`, `superpowers` (panduan `external-unverified`), `ecc` (panduan `external-reference`).

### 3. Template Diagram Arsitektur & ADR
- [`docs/project/adr-stack-template.md`](../../../docs/project/adr-stack-template.md) — template ADR stack ringkas yang wajib saat `steered: true`.
- [`docs/project/diagram-template.md`](../../../docs/project/diagram-template.md) — starter Mermaid siap pakai untuk **System Context & Boundaries**, **Primary Request / Data Flow**, dan **State / Module Dependency / Deployment Topology** (ikut disalin otomatis pada profil `standard` dan `robotics`).

### 4. CI/CD Opt-In & Release Prep Berbasis Tahap
- `ske ci` (CI default; `--cd github-pages|netlify|vercel` opsional yang hanya dipicu manual atau via tag, tanpa secret hardcoded). Lihat [`docs/CI_CD_AND_RELEASE.md`](../../../docs/CI_CD_AND_RELEASE.md).
- `ske release-prep --stage mvp|beta|production --tag vX.Y.Z` — generator draft-only yang menghasilkan `RELEASE_NOTES.md`, `RELEASE_CHECKLIST.md`, `DEPLOYMENT_CHECKLIST.md`, dan `ROLLBACK_PLAN.md` tanpa menjalankan `git tag`, `git push`, atau `npm publish`.

### 5. Rekomendasi Pasangan Model
- **Reasoning model:** Discovery, scoping brownfield, Two-Way Brainstorming, perencanaan arsitektur, dan audit kritis.
- **Fast model:** Implementasi rutin `TaskPacket`, dokumentasi, dan refactor ringan.

### 6. Template Pencatatan Token Manual
- [`docs/project/token-log-template.md`](../../../docs/project/token-log-template.md) — tabel terstruktur untuk membandingkan sesi `baseline` vs `ske` secara manual (salin angka aktual dari UI harness atau dashboard billing).

### 7. Engine Dokumen Proyek (`ske docs`) & Kompas Agent (`ske next`)
- `ske docs init [--with api,data-model,design-system,operations]` membuat 4 dokumen inti milik proyek user (`README.md`, `docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`; profil `hackathon` cukup `README.md` + `docs/PRD.md`) dan hanya dokumen kondisional yang diminta. Tidak dimasukkan ke `.git/info/exclude`; divalidasi oleh `ske docs check` dan `ske check` saat `steered: true`.
- `ske next [--json]` adalah kompas read-only yang melaporkan `phase`, `blockers[]`, `agentCommands[]`, dan `humanAction`.

---

## Batasan Jujur

- **Batas runtime Anti-YOLO:** `AGENTS.md`, `GEMINI.md`, dan `CLAUDE.md` memerintahkan agent berhenti untuk persetujuan manusia pada item `HIGH` / Tier C/D, tetapi file Markdown tidak dapat mengunci pengaturan auto-approve secara paksa di dalam runtime IDE/harness eksternal.
- **Pencatatan token manual:** CLI lokal tidak membaca telemetry billing IDE/harness; penggunaan token harus dicatat manual memakai `docs/project/token-log-template.md`.
- **Fallback `gitleaks`:** `ske secret-scan` memprioritaskan `gitleaks` bila terpasang; jika tidak, beralih ke aturan regex bawaan Node yang cakupannya lebih sempit (melewati file biner dan `> 512 KB`) serta menampilkan panduan instalasi.
- **`hooks/pre-commit` di Windows:** Git hook opt-in berupa skrip POSIX `sh`; pengguna Windows PowerShell memerlukan `sh` (misalnya Git Bash) di `PATH`. `ske hooks` mendiagnosa ketersediaan `node`, `sh`, dan `gitleaks` beserta petunjuk ringkas.
- **Validasi mode tim:** `--mode team` terverifikasi lewat tes otomatis (termasuk `SKE_CLI_PATH` fail-closed pada `ske-ci-team.yml`), belum diuji dalam repositori tim multi-manusia nyata.
- **Heuristik statis:** `ske audit`, `ske adopt`, dan `ske scan` memakai heuristik regex/manifest deterministik (bukan parser AST penuh); temuan orphan dilabeli `candidate`, dan catatan AI/LLM serta saran `project-profile` di `ske adopt` bersifat advisory (hanya ID valid dari `docs/registry/project-profiles.json`).
- **Distribusi privat:** `package.json` tetap `"private": true` pada `v0.4.1` sampai maintainer menerbitkan rilis publik.
- **Cakupan terjemahan:** Hanya `README.md` (EN) dan `docs/i18n/id/README.md` (ID) yang disinkronkan pada `v0.4.1`; 8 file `docs/i18n/*/README.md` lainnya masih berupa stub `v0.2.0`.
- **Benchmark agent nyata:** Blind `quality_score` Wave 2 masih `UNVERIFIED` / `PENDING` (`benchmarks/v0.3.0/wave2-results-note.md`); SKE diposisikan sebagai deterministic control plane, bukan klaim hemat token di tugas single-turn.

---

## Dokumentasi Utama & Terjemahan

- [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md) — matriks status fitur yang jujur
- [`docs/EXTENSIONS.md`](../../../docs/EXTENSIONS.md) — aturan katalog `skill-pack` dan `project-profile`
- [`docs/CI_CD_AND_RELEASE.md`](../../../docs/CI_CD_AND_RELEASE.md) — panduan `ske ci` dan `ske release-prep --stage`
- [`docs/TEAM_WORKFLOW.md`](../../../docs/TEAM_WORKFLOW.md) — panduan alur `--mode team`
- [`docs/project/diagram-template.md`](../../../docs/project/diagram-template.md) — starter diagram arsitektur Mermaid
- [`docs/project/token-log-template.md`](../../../docs/project/token-log-template.md) — template log token sesi manual
- [`docs/i18n/README.md`](../README.md) — kebijakan terjemahan (English adalah acuan kanonikal)
- [`SECURITY.md`](../../../SECURITY.md) · [`CONTRIBUTING.md`](../../../CONTRIBUTING.md) · [`CHANGELOG.md`](../../../CHANGELOG.md) · [`LICENSE`](../../../LICENSE)
