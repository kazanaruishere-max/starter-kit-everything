---
derived_from: README.md
lang: id
synced_rev: v0.2.0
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

[![Version: 0.2.0](https://img.shields.io/badge/version-0.2.0%20(private)-yellow)](../../../package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](../../../LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18-339933)](../../../package.json)
[![Zero Runtime Deps](https://img.shields.io/badge/ESM-zero%20runtime%20deps-brightgreen)](../../../package.json)

</div>

> **Catatan terjemahan turunan:** Dokumen ini adalah terjemahan lengkap dari [`README.md`](../../../README.md) (English kanonikal). Jika ada perbedaan, versi English adalah acuan utama. Kebijakan bahasa: [`docs/i18n/README.md`](../README.md).
>
> **Catatan distribusi:** `package.json` saat ini masih `"private": true` (`version: 0.2.0`). SKE belum dipublikasikan ke registry npm publik. Pasang secara lokal dari satu folder clone (`npm link`) atau tarball `.tgz` dari GitHub Release / `npm pack`.

---

## Quick Start 3 Langkah (Tanpa Dobel Folder)

Anda **tidak** perlu menggandakan folder SKE ke setiap proyek. Simpan SKE sekali di satu folder pusat, lalu inisialisasi proyek Anda secara terpisah.

### 1. Install SKE Sekali

```bash
git clone https://github.com/kazanaruishere-max/starter-kit-everything.git ~/Tools/starter-kit-everything
cd ~/Tools/starter-kit-everything
npm link
```

*(Alternatif: unduh tarball `.tgz` dari GitHub Release atau jalankan `npm pack`, lalu pasang secara lokal dari file tersebut.)*

### 2. Inisialisasi Proyek Anda

```bash
cd /path/to/your-project
ske init --mode local --profile standard
```

- **`--mode local` (default):** mencatat file terkelola SKE ke `.git/info/exclude`, sehingga `.gitignore` tidak tersentuh dan `git status` tetap bersih.
- **`--mode team`:** menjaga state runtime (`.ske/`, `.handoff/STATE.md`) tetap diabaikan, sementara `AGENTS.md`, ADR, diagram, serta skill pack/profile tim dapat di-commit dan dibagikan.

### 3. Ngobrol dengan AI Agent

Tulis 3–4 kalimat tujuan proyek (atau perubahan yang diinginkan). Agent akan menjalankan alurnya:
- **Brownfield (proyek existing):** menjalankan `ske scan` (dan `ske adopt` bila sesuai) *sebelum* mengajukan opsi, agar tidak menanyakan hal yang jawabannya sudah ada di codebase.
- **Greenfield (proyek baru):** langsung mengajukan opsi ringkas **A / B / C** (dengan 1 default) untuk keputusan `HIGH` serta rekomendasi domain profile / skill pack, lalu menunggu persetujuan Anda.
- Setelah disetujui, agent menulis `.handoff/DISCOVERY.md` / JSON `TaskPacket` dan mengoperasikan `ske preflight`, `ske check`, `ske guard`, `ske secret-scan`, dan `ske audit`.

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

## Fitur Inti `v0.2.0`

### 1. Profil Skala (`ske init --profile`)
- **`hackathon`** — starter ringan (file minimal, `warn` pada protected branch di `--mode local`).
- **`standard`** — menambahkan `task-packet-template.md`, `task-packet.example.json`, `diagram-template.md`, `audit`, `e2e`, dan blokir protected branch.
- **`robotics`** — memperluas `standard` dengan `domainProfile: "robotics"` dan pemeriksaan path keselamatan Tier C/D tambahan.

### 2. Katalog Opt-In (`ske list` / `ske add` / `ske remove`)
Sepenuhnya offline ([`docs/EXTENSIONS.md`](../../../docs/EXTENSIONS.md)), menjaga file always-loaded `<= 2000` token:
- **6 `skill-pack`:** `unslop` (disiplin kode, copy, dan visual/UI anti-slop), `karpathy-engineering`, `security-audit`, `founder-product`, `superpowers` (panduan `external-unverified`), `ecc` (panduan `external-reference`).
- **8 `project-profile`:**
  - *Domain:* `web-app`, `mobile-app`, `backend-api`
  - *Deploy:* `deploy-github-pages`, `deploy-netlify`, `deploy-vercel`
  - *Infra & Auth:* `custom-domain`, `auth-better-auth`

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

---

## Batasan Jujur

- **Batas runtime Anti-YOLO:** `AGENTS.md`, `GEMINI.md`, dan `CLAUDE.md` memerintahkan agent berhenti untuk persetujuan manusia pada item `HIGH` / Tier C/D, tetapi file Markdown tidak dapat mengunci pengaturan auto-approve secara paksa di dalam runtime IDE/harness eksternal.
- **Pencatatan token manual:** CLI lokal tidak membaca telemetry billing IDE/harness; penggunaan token harus dicatat manual memakai `docs/project/token-log-template.md`.
- **Fallback `gitleaks`:** `ske secret-scan` memprioritaskan `gitleaks` bila terpasang; jika tidak, beralih ke aturan regex bawaan Node yang cakupannya lebih sempit.
- **Heuristik statis:** `ske audit` dan `ske scan` memakai ekstraksi regex deterministik (bukan parser AST penuh); temuan orphan dilabeli `candidate`.
- **Distribusi privat:** `package.json` tetap `"private": true` pada `v0.2.0` sampai maintainer menerbitkan rilis publik.
- **Benchmark agent nyata:** Pengujian LLM konteks segar A/B (`docs/benchmarks/wave5b-results.md`) masih berstatus `UNVERIFIED` / `PENDING`.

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
