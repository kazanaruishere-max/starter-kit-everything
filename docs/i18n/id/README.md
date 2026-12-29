---
derived_from: README.md
lang: id
synced_rev: 06e5512
---

<div align="center">

<img src="../../../docs/assets/ske-logo.png" alt="Starter Kit Everything (SKE) Logo" width="132" />

<h1>Starter Kit Everything (SKE)</h1>

<p>
  <strong>Pondasi Rekayasa untuk Pengembangan Perangkat Lunak Berbantuan AI.</strong><br />
  Pondasi rekayasa local-first yang membantu developer dan AI agent memahami, merencanakan, serta mengerjakan proyek perangkat lunak dengan alur kerja terstruktur, batasan eksplisit, dan hasil yang dapat diverifikasi.
</p>

<p><em>Pahami codebase mana pun. Bangun dengan struktur. Eksekusi dengan kendali. Verifikasi setiap perubahan.</em></p>

<p>
  <a href="../../../README.md">English</a> ·
  <a href="../zh-CN/README.md">简体中文</a> ·
  <a href="../id/README.md">Bahasa Indonesia</a> ·
  <a href="../ja/README.md">日本語</a> ·
  <a href="../es/README.md">Español</a> ·
  <a href="../fr/README.md">Français</a> ·
  <a href="../hi/README.md">हिन्दी</a> ·
  <a href="../ru/README.md">Русский</a> ·
  <a href="../pt/README.md">Português</a>
</p>

[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](../../../LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18-339933)](../../../package.json)
[![ESM | Zero Runtime Deps](https://img.shields.io/badge/ESM-zero%20runtime%20deps-brightgreen)](../../../package.json)
[![Local-First](https://img.shields.io/badge/architecture-local--first-informational)](../../../docs/project/architecture.md)
[![Status: Beta Prep](https://img.shields.io/badge/status-beta%20prep%20(private)-yellow)](../../../package.json)

</div>

> **Catatan terjemahan turunan:** Dokumen ini adalah terjemahan turunan dari [`README.md`](../../../README.md) (English). Jika ada perbedaan, versi English adalah acuan utama. Kebijakan bahasa: [`docs/i18n/README.md`](../README.md).
>
> **Pemberitahuan pra-rilis:** `package.json` saat ini masih `"private": true` (`version: 0.1.0`), dan belum ada release tag yang dipublikasikan. Gunakan SKE dari clone lokal atau tarball lokal (`npm pack`).

---

## Masalah — Mengapa SKE Ada

AI coding agent dapat menulis kode dengan cepat, tetapi proyek perangkat lunak tetap rentan bermasalah ketika struktur rekayasa di sekitarnya tidak ada:

1. **Konteks proyek terfragmentasi** — Keputusan, batasan arsitektur, dan konvensi tersebar di chat, issue, dan catatan sementara.
2. **Perencanaan tidak terstruktur** — Pekerjaan dimulai langsung dari prompt tanpa cakupan jelas, non-goals, atau penyelesaian pertanyaan pemblokir di awal.
3. **Eksekusi tidak konsisten** — Harness dan sesi yang berbeda mengikuti alur kerja berbeda, menghasilkan kualitas yang tidak merata pada repositori yang sama.
4. **Batasan rekayasa lemah** — Tanpa daftar path yang diizinkan dan risk tier eksplisit, agent berisiko mengubah file tak terkait atau area sensitif secara tidak sengaja.
5. **Hasil tidak terverifikasi** — Ringkasan bahasa alami ("tes lulus") menggantikan pemeriksaan deterministik, exit code, dan bukti yang bisa diperiksa.
6. **Kontinuitas pengembangan rapuh** — Konteks hilang antar sesi sehingga serah terima antara manusia dan agent menjadi tidak andal.

> **Masalahnya bukan sekadar AI agent membutuhkan lebih banyak skill. Mereka membutuhkan pondasi rekayasa yang andal untuk bekerja di dalamnya.**

---

## Apa Itu SKE?

**Starter Kit Everything (SKE)** adalah pondasi rekayasa local-first dan netral terhadap harness untuk pengembangan perangkat lunak berbantuan AI. SKE menata konteks repositori, artefak perencanaan, batasan cakupan, dan gerbang verifikasi deterministik dalam file biasa di dalam proyek Anda.

SKE **bukan** pengganti AI coding agent otonom. SKE menyediakan struktur tingkat proyek, guardrails, dan perkakas verifikasi tempat developer dan AI agent bekerja.

| Prinsip | Arti |
| :--- | :--- |
| **Local-first** | Alur kerja inti berjalan secara lokal menggunakan file Markdown/JSON biasa dan modul bawaan Node.js. Tidak membutuhkan backend hosted atau vector database. |
| **Harness-neutral** | `AGENTS.md`, `docs/`, dan `.agents/skills/` berperan sebagai inti netral sehingga tim dapat berpindah atau menggabungkan AI coding CLI tanpa menulis ulang aturan proyek. |
| **Contract-driven** | Perubahan dibatasi oleh keputusan discovery eksplisit (`.handoff/DISCOVERY.md`), task packet (`allowedPaths`, `riskTier`), dan aturan repositori. |
| **Verification-oriented** | Penerimaan bergantung pada perintah deterministik, exit code, dan bukti yang tercatat, bukan klaim agent yang tidak terverifikasi. |

---

## Mengapa Pondasi Rekayasa Penting & Ekosistem Komplementer

> **Agent yang lebih baik dan skill yang lebih baik tidak menghilangkan kebutuhan akan pondasi rekayasa yang lebih baik.**

Perangkat berbeda menyelesaikan lapisan berbeda dalam pengembangan berbantuan AI. SKE dirancang **saling melengkapi (komplementer)**, bukan menggantikan framework agent, koleksi skill, atau coding harness:

| Lapisan | Contoh | Peran |
| :--- | :--- | :--- |
| **Workflow & Agent Toolkits** | [Everything Claude Code (ECC)](https://github.com/affaan-m/ECC), Superpowers | Mengoptimalkan cara agent bekerja: alur kerja yang dapat digunakan ulang, skill, konvensi, dan pola produktivitas developer. |
| **Agent Skills** | `.agents/skills/*/SKILL.md` | Mengemas prosedur berulang dan panduan domain yang diikuti oleh agent. |
| **MCP (Model Context Protocol)** | Server MCP eksternal atau lokal | Menghubungkan agent ke alat eksternal, dokumentasi, atau utilitas deterministik lokal (SKE menyediakan server MCP stdio lokal opsional di `scripts/mcp-server.mjs`). |
| **AI Coding Harness** | OpenCode, Claude Code, Codex CLI, Antigravity, omp | Menjalankan prompt, membaca konteks, mengedit file, dan menjalankan perintah di lingkungan developer. |
| **Project-Level Engineering Foundation** | **SKE** | Menentukan source of truth tingkat proyek, gerbang discovery, kontrak tugas dengan cakupan terkunci, risk tier, dan pemeriksaan verifikasi deterministik di dalam repositori. |

---

## Kapabilitas Inti

Label status mengikuti kondisi aktual repositori di [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md):

| Subsistem | Yang Disediakan | Status |
| :--- | :--- | :--- |
| **Project Intelligence** | Pengindeksan regex deterministik (`scan`), pengambilan konteks beranggaran (`context`), analisis dampak dependensi balik (`impact`), dan inspeksi brownfield (`adopt`) secara lokal di `.ske/`. Adapter bahasa mencakup JS/TS, Python, Go, Rust, C/C++, dan file generik (bukan parser AST penuh). | `Implemented` (parsial untuk adapter multi-bahasa & paket robotics) |
| **Context Engineering** | Entrypoint netral kanonik (`AGENTS.md`), file inti beranggaran, status lintas sesi `.handoff/STATE.md`, dan `.agents/skills/` sebagai rumah skill kanonik yang disinkronkan via `ske sync`. | `Implemented` |
| **Planning & Contracts** | Gerbang discovery pra-eksekusi (`.handoff/DISCOVERY.md` via `ske preflight`), skema task packet (`docs/schemas/task-packet.schema.json`), dan catatan rilis draft-only (`ske release-prep`). | `Implemented` |
| **Governance & Safety** | Penegakan cakupan, proteksi branch, risk tier `A`/`B`/`C`/`D` (`ske guard`), pemindaian secret (`ske secret-scan`), dan penguatan terhadap prompt injection pada parser CLI. | `Implemented` |
| **Execution Control** | Installer starter selektif (`ske init`), pemeriksaan keamanan `ske sync`/`ske upgrade`, runner tes git worktree terisolasi (`ske e2e`), dan server MCP stdio lokal (`ske mcp`, 6 tool). | `Implemented` |
| **Verification & Evidence** | Validator template/proyek (`ske check`), audit kebersihan statis (`ske audit` — parsial, kandidat berbasis regex), suite kesesuaian lintas harness, dan protokol benchmark agent nyata (`docs/benchmarks/wave5b-protocol.md`). | `Implemented` (audit parsial; benchmark LLM nyata `Unverified`; rilis publik npm `Planned`) |

> Catatan: Klasifikasi tingkat fitur mencakup `Implemented`, `Experimental`, `Unverified`, dan `Planned` (lihat [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md) untuk tabel lengkap dan batasan jujur).

---

## Cara Kerja SKE

```mermaid
flowchart LR
    A["Project Understanding<br/>(scan, context, DISCOVERY.md)"] --> B["Planning & Task Contract<br/>(preflight, TaskPacket)"]
    B --> C["Controlled Execution<br/>(AI Agent inside Harness)"]
    C --> D["Deterministic Verification & Evidence<br/>(guard, secret-scan, audit, e2e)"]
    D --> E["Human Decision<br/>(Review, Merge, or Iterate)"]
```

- **AI agent** tetap melakukan penalaran, eksplorasi, dan penulisan kode di dalam harness pilihan Anda.
- **SKE** menyediakan status proyek terstruktur, batasan tugas, dan gerbang CLI deterministik di sekitar pekerjaan tersebut.
- **Manusia** memegang persetujuan akhir atas keputusan discovery, pull request, merge, dan rilis. SKE tidak mengklaim pengiriman otonom penuh.

---

## Siklus Hidup Proyek (Target Workflows)

SKE **dirancang untuk** alur kerja target berikut:

| Tahap | Target Workflow | Artefak / Perintah Utama SKE |
| :--- | :--- | :--- |
| **Greenfield** | Mengubah ide baru menjadi repositori starter terstruktur sebelum penulisan kode dimulai. | `ske init --preset minimal\|standard\|robotics`, `.handoff/DISCOVERY.md`, `ske preflight` |
| **MVP to Production** | Menambahkan kontrak yang lebih ketat, secret scanning, audit, pemeriksaan E2E terisolasi, dan draf persiapan rilis saat prototipe berkembang. | `TaskPacket`, `ske guard`, `ske secret-scan`, `ske audit`, `ske e2e`, `ske release-prep` |
| **Brownfield / Existing Production** | Mengadopsi pengindeksan terstruktur dan pemeriksaan kesiapan secara bertahap di codebase yang sudah ada. | `ske adopt`, `ske scan`, `ske context`, `ske impact` |

Bagian ini menjelaskan alur kerja target, bukan jaminan bahwa semua lingkungan produksi sudah tercakup secara langsung.

---

## Kompatibilitas Platform & Runtime

- **Runtime:** Node.js `>= 18`
- **Sistem modul:** Murni ESM (`"type": "module"`)
- **Dependensi:** Nol dependensi runtime dan nol dependensi dev

Status CI OS di bawah ini mencerminkan workflow run `main` terbaru ([`52354396665`](https://github.com/kazanaruishere-max/starter-kit-everything/actions/runs/52354396665), commit `06e5512`):

| OS | `ske-check` | `fresh-install-smoke` | `example-cli-todo` | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Linux / Ubuntu** (`ubuntu-latest`) | Pass | Pass | Pass | `Verified CI` |
| **Windows** (`windows-latest`) | Pass | Pass | Pass | `Verified CI` |
| **macOS** (`macos-latest`) | Runner not acquired (15m capacity timeout) | Runner not acquired (15m capacity timeout) | Pass | `Pending final CI confirmation` |

---

## Kompatibilitas AI Harness

Berdasarkan [`tests/harness-conformance.test.mjs`](../../../tests/harness-conformance.test.mjs), [`docs/harnesses.md`](../../../docs/harnesses.md), dan [`docs/harnesses/capability-matrix.md`](../../../docs/harnesses/capability-matrix.md):

| Harness | File Entry | Status Kompatibilitas |
| :--- | :--- | :--- |
| **OpenCode** | `AGENTS.md` + `opencode.json` | `Structural conformance` |
| **Claude Code** | `CLAUDE.md` -> `AGENTS.md` | `Structural conformance` |
| **Codex CLI** | `AGENTS.md` | `Structural conformance` |
| **omp** | `AGENTS.md` / `CLAUDE.md` | `Structural conformance` |
| **Antigravity** | `AGENTS.md` / `GEMINI.md` | `Limited live-tested (6/6 MCP tools)` |
| **Generic** | `AGENTS.md` | `Fallback conformance` |

> **Penting:** *Structural conformance tidak menyiratkan kompatibilitas runtime langsung yang lengkap ataupun penegakan izin native.* Pengujian klien MCP langsung baru tercatat pada Antigravity CLI (`ske-mcp_ske`, 6/6 tool; `approveTierC: true` ditolak). Lihat [`docs/benchmarks/e2e-validation-plan.md`](../../../docs/benchmarks/e2e-validation-plan.md).

---

## Quick Start & Pengalaman Pertama Kali

### Prasyarat

- **Node.js >= 18**
- **git**
- Opsional: **gitleaks** (disarankan untuk cakupan pemindaian secret yang lebih luas; jika tidak tersedia, `ske secret-scan` beralih ke aturan regex bawaan Node)

### Instalasi / Penggunaan Lokal (`"private": true`)

Karena `package.json` saat ini `"private": true`, SKE **belum** dipublikasikan sebagai paket npm publik. Gunakan dari clone lokal atau tarball lokal yang dibuat dengan `npm pack`:

```bash
git clone https://github.com/kazanaruishere-max/starter-kit-everything.git
cd starter-kit-everything

# Opsional: buat atau inspeksi tarball lokal
npm pack --dry-run
```

### Alur Perintah CLI Inti

```bash
# 1. Inisialisasi file starter di proyek target (preset: minimal | standard | robotics)
node scripts/ske.mjs init ../my-app --preset standard

# 2. Validasi struktur repositori (auto-detect mode=project atau mode=template)
node scripts/ske.mjs check ../my-app

# 3. Periksa gerbang discovery pra-eksekusi
node scripts/ske.mjs preflight --root ../my-app

# 4. Tegakkan cakupan TaskPacket, proteksi branch, dan risk tier (skema camelCase)
node scripts/ske.mjs guard --packet ./task-packet.json --root ../my-app

# 5. Pindai secret dan jalankan audit kebersihan read-only
node scripts/ske.mjs secret-scan --root ../my-app
node scripts/ske.mjs audit --root ../my-app

# 6. Generator catatan rilis draft-only dan read-only secara default
node scripts/ske.mjs release-prep --tag v0.1.0-beta.1
```

Catatan penting saat pertama kali menjalankan:
- **`ske preflight` sengaja keluar dengan status `BLOCKED` pada proyek hasil `init` baru.** Starter `.handoff/DISCOVERY.md` menyertakan tiga pertanyaan berdampak `HIGH` (`D-001`–`D-003`) berstatus `open` / `TBD`. Jawab dengan keputusan konkret sebelum implementasi dimulai.
- **`ske guard` memerlukan JSON `TaskPacket` dengan key `camelCase`** (`id`, `objective`, `baseCommit`, `status`, `dependencies`, `allowedPaths`, `forbiddenPaths`, `riskTier`, `acceptanceCriteria`, `verificationCommands`) sesuai [`docs/schemas/task-packet.schema.json`](../../../docs/schemas/task-packet.schema.json). Lihat [`docs/project/task-packet-template.md`](../../../docs/project/task-packet-template.md) untuk alur packet Markdown.
- **`ske audit` bersifat read-only** dan melaporkan temuan `candidate` berbasis regex statis (bukan vonis dead-code absolut).
- **`ske release-prep` bersifat draft-only dan read-only secara default.** Perintah ini tidak pernah menjalankan `git tag`, `git commit`, `git push`, atau `npm publish`.

---

## Contoh / Demo

Lihat [`examples/cli-todo`](../../../examples/cli-todo) untuk contoh CLI Python yang dapat dijalankan dan diuji lintas Linux, Windows, serta macOS di CI.

---

## Keamanan, Keandalan & Kualitas Rekayasa

Proteksi yang telah diimplementasikan dan diuji di repositori ini:

- **Pembatasan path & pertahanan symlink:** Melindungi dari path traversal dan pelarian symlink/junction di luar direktori target/root (`init`, `preflight`, `guard`, `secret-scan`, `scan`).
- **Penguatan terhadap prompt injection pada parser CLI:** `preflight` menghapus komentar HTML dan menjaga header tabel tetap utuh terhadap teks yang disisipkan; `guard` menolak `allowedPaths` yang berisi traversal atau path absolut.
- **Atomic writes & pembaruan aman:** `writeFileAtomic` (file sementara + rename), ketahanan terhadap dirty-state/cache rusak, serta alur `ske sync`/`ske upgrade` yang mempertahankan file yang dimodifikasi lokal kecuali `--force` diberikan.
- **Audit read-only & persiapan rilis draft-only:** `audit` tidak mengubah source code pengguna; `release-prep` default hanya pratinjau stdout dan menolak menimpa file tanpa `--force`.
- **Kebersihan supply-chain & CI:** Nol dependensi runtime/dev di `package.json`; workflow CI menggunakan `permissions: contents: read`, SHA-pinned Actions, verifikasi checksum SHA-256 `gitleaks` fail-closed, dan uji asap fresh-install lintas OS.

**Batasan eksplisit:**
- Kontrol ini mencakup gerbang CLI deterministik dan batas input tertentu.
- Kontrol ini **tidak** menjamin perlindungan penuh terhadap penalaran LLM berbahaya di luar gerbang CLI, lingkungan developer yang telah terkompromi, filesystem race condition (TOCTOU), maupun ketahanan kehilangan daya (power-loss durability).
- Laporkan kerentanan sesuai [`SECURITY.md`](../../../SECURITY.md).

---

## Benchmark & Bukti

- Protokol: [`docs/benchmarks/wave5b-protocol.md`](../../../docs/benchmarks/wave5b-protocol.md)
- Hasil: [`docs/benchmarks/wave5b-results.md`](../../../docs/benchmarks/wave5b-results.md)

Eksekusi benchmark LLM konteks segar nyata (Group A vs Group C) saat ini berstatus **`UNVERIFIED` / `PENDING`**. Tidak ada klaim persentase penghematan token atau penurunan halusinasi sampai transkrip sesi mentah dicatat di `wave5b-results.md`.

---

## Roadmap

| Tahap | Fokus | Status |
| :--- | :--- | :--- |
| **`v0.1.0-beta.1`** | Dokumentasi beta, stabilitas CI lintas OS (termasuk konfirmasi runner macOS), pelaksanaan benchmark agent nyata Wave 5B, dan uji live harness manual. | Dalam persiapan (tag belum dipublikasikan) |
| **`v0.2+`** | Verifikasi live pada harness tambahan, peningkatan akurasi adapter bahasa, dan adapter terverifikasi opsional bagi harness yang tidak membaca `AGENTS.md`. | `Planned` |
| **`v1.0.0`** | Kontrak CLI/skema stabil, benchmark agent nyata terverifikasi, dan alur rilis publik yang disetujui maintainer. | `Planned` |

Status detail per fitur: [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md).

---

## Dokumentasi, Kontribusi, Lisensi & Atribusi

### Dokumentasi Utama

- [`docs/project/architecture.md`](../../../docs/project/architecture.md) — ringkasan arsitektur sistem
- [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md) — status jujur per fitur dan keterbatasannya
- [`docs/harnesses.md`](../../../docs/harnesses.md) & [`docs/harnesses/capability-matrix.md`](../../../docs/harnesses/capability-matrix.md) — matriks harness dan postur izin
- [`docs/mcp.md`](../../../docs/mcp.md) — konfigurasi server MCP opt-in dan aturan keamanan
- [`docs/project/discovery-template.md`](../../../docs/project/discovery-template.md) — template discovery pra-eksekusi
- [`docs/project/task-packet-template.md`](../../../docs/project/task-packet-template.md) — template task packet
- [`docs/benchmarks/wave5b-protocol.md`](../../../docs/benchmarks/wave5b-protocol.md) — protokol mini benchmark
- [`docs/i18n/README.md`](../README.md) — kebijakan i18n (English adalah acuan utama)
- [`CONTRIBUTING.md`](../../../CONTRIBUTING.md) — panduan kontribusi
- [`CHANGELOG.md`](../../../CHANGELOG.md) — catatan perubahan repositori
- [`SECURITY.md`](../../../SECURITY.md) — kebijakan pelaporan keamanan

### Lisensi & Atribusi

Starter Kit Everything (SKE) adalah proyek first-party yang dikelola oleh `kazanaru` (`kazanaruishere-max`), dirilis di bawah **MIT License**. Lihat [`LICENSE`](../../../LICENSE) dan [`NOTICE.md`](../../../NOTICE.md) untuk detail kepemilikan dan asal-usul.
