# SKE System Design, CLI UX Contract, Internal Workflow, & AI Agent Loop

> **Baseline Audit:** Commit `d83c48c` (`main`), `package.json` version `0.4.1`, tag `v0.4.0` (`026015c`) terverifikasi ancestor `HEAD`.
> **Status Dokumen:** Audit *read-only* berbasis kode aktual (tanpa perubahan runtime, schema, registry, atau file inti *always-loaded*).
> **Status PR Sebelumnya:** PR #71–#79 **sudah merged** di `main` (`7498dae`). Workflow `.github/workflows/ci-macos.yml` terverifikasi `completed / success` pada Run `52909914116` (Node 18/20/22 + `example-cli-todo-macos`).
> **Legenda Status Klaim:** `ENFORCED_BY_CODE` (dipaksa kode deterministik), `PARTIAL` (sebagian dipaksa kode, masih ada celah/bypass), `DOC_CONVENTION_ONLY` (hanya aturan prompt/dokumen), `BELUM ADA`, `BELUM TERVERIFIKASI`, `USULAN / TARGET`.

---

## 1. Posisi Produk, Prinsip Desain, & Batas Peran (`Human > AI > SKE`)

**Definisi Kanonik:** *Starter Kit Everything (SKE)* adalah toolkit *zero-runtime-dependency* berbasis Node.js `>=18` (ESM) yang menyediakan kontrak governance *harness-neutral*, validator deterministik, scanner rahasia/risiko statis, dan koordinasi *single-host* *worktree* agar kolaborasi manusia dan AI agent tetap terikat pada bukti kode aktual — terlepas dari *framework* atau LLM yang dipakai (`package.json:1-43`, `scripts/ske.mjs:1-4`).

### 1.1 Tabel Pembagian Wewenang (`Human > AI > SKE`)

| Peran | Wewenang Utama | Batasan Tegas |
| :--- | :--- | :--- |
| **Human (Operator)** | Menentukan tujuan, *scope*, arsitektur, `HIGH` decisions, approval Tier C/D (`--approve-tier-c`), rotasi secret, merge PR ke `main`, tag/release/deploy, dan *blind grading* benchmark. | Satu-satunya entitas yang boleh menandatangani risiko destruktif, *override* branch protection, dan memvalidasi klaim produk secara nyata (`AGENTS.md:20-21`, `docs/TEAM_WORKFLOW.md:50-55`). |
| **AI Agent (Builder / Reviewer)** | Eksplorasi *read-only*, menyusun opsi A/B/C & rencana, mengedit file di dalam `allowedPaths`, menjalankan verifikasi lokal, menyusun bundle review berbasis diff, dan melaporkan bukti mentah + exit code. | Dilarang meng-enable `--approve-tier-c` sendiri, mengedit di luar `allowedPaths`, *push* langsung ke `main`/`master`, merge PR sendiri, atau mengklaim selesai tanpa output mentah (`AGENTS.md:10-32`). |
| **SKE (Deterministic Tooling)** | Memvalidasi schema, budget token, link internal, parity registry, *task lease* atomik, konflik `allowedPaths`/`sharedPaths`, secret *staged*/tree, serta menghasilkan bundle review & laporan *read-only* dengan exit code pasti. | **Tidak** memanggil API LLM eksternal, **tidak** mengeksekusi skrip repo target tanpa flag eksplisit (`--verify-cmd` / `ske e2e`), **tidak** menjadi runtime dependency proyek user (`package.json:6`, `scripts/task-isolation.mjs:4-6`, `scripts/review-bundle.mjs:1-6`). |

### 1.2 Non-Negotiable Invariants (Security Floor)

Seluruh *workflow tier* (`lite`, `standard`, `strict`) mempertahankan *Security Floor* berikut:
- Secret scan sebelum commit (`hooks/pre-commit:1-31`, `scripts/commands/pre-commit-runner.mjs:1-58`) dan saat `ske guard` / `ske review`.
- Pemblokiran jalur Tier D (`.env`, `.env.*`, `.git/**`, `**/*.pem`, `**/*.key`, `**/id_rsa*`) kecuali template `.env.example`/`.env.sample`/`.env.template` (`scripts/governance.mjs:18-63`).
- Penegakan `allowedPaths`/`forbiddenPaths` pada `ske guard` dan `ske task ready`/`integrate` (`scripts/task-isolation.mjs:1033-1052`, `scripts/task-isolation.mjs:1318-1337`).
- Pemblokiran edit langsung pada *protected branch* (`main`, `master`) pada `tier=standard`/`strict` atau `mode=team`; *warn-only* hanya diizinkan pada `tier=lite` (atau legacy `profile=hackathon`) **dan** `mode=local` (`docs/schemas/ske.config.schema.json:77-80`).
- **Non-Goals:** SKE sengaja **bukan** distributed lock server, **bukan** CI/CD scheduler remote, **bukan** policy server terpusat, dan **bukan** pengganti branch protection di GitHub/GitLab (`docs/references/task-isolation.md:5`, `docs/TEAM_WORKFLOW.md:40-48`).

---

## 2. Hasil Audit Kondisi Aktual SKE (Baseline Jujur)

### 2.1 Peta Modul & Lapisan Repositori

| Lapisan | File / Direktori Aktual | Tanggung Jawab | Catatan Audit |
| :--- | :--- | :--- | :--- |
| **CLI Dispatcher & Validator** | `scripts/ske.mjs` (2.654 baris) | Dispatch 26 subcommand (`+ --version/--help`), `runCheck` (`template` & `project`), validator schema generik (`validateValueAgainstSchema`). | Monolitik; 7 command sudah diekstrak ke `scripts/commands/`, sisanya masih inline di `scripts/ske.mjs`. |
| **Extracted Command Handlers** | `scripts/commands/hooks.mjs`, `scripts/commands/init.mjs`, `scripts/commands/pre-commit-runner.mjs`, `scripts/commands/review.mjs`, `scripts/commands/secret-scan.mjs`, `scripts/commands/sync.mjs`, `scripts/commands/upgrade.mjs` | Handler terisolasi untuk `hooks`, `init`, `pre-commit`, `review`, `secret-scan`, `sync`, dan `upgrade`. | Pola ekstraksi bagus, namun `task`, `docs`, `audit`, `adopt`, `guard`, `next`, `ci`, `list`, `add`, `remove`, `release-prep` masih di `scripts/ske.mjs`. |
| **Config, Tier & Safety** | `scripts/init.mjs`, `scripts/tier-config.mjs`, `scripts/exclude.mjs`, `scripts/fs-safe.mjs`, `scripts/security.mjs`, `scripts/governance.mjs`, `scripts/preflight.mjs` | Resolusi `tier`/`profile`/`preset`, `.git/info/exclude` & `.gitignore` managed block, `checkSafePathInRoot`, secret scanner (`gitleaks` / regex fallback), TaskPacket guard, preflight `HIGH`. | Memiliki beberapa daftar skip-dir dan batas keamanan yang belum seluruhnya disatukan. |
| **Repo Intelligence (`scripts/intel/`)** | `scripts/intel/files.mjs`, `scripts/intel/scanner.mjs`, `scripts/intel/store.mjs`, `scripts/intel/facts.mjs`, `scripts/intel/context.mjs`, `scripts/intel/impact.mjs`, `scripts/intel/adopt.mjs`, `scripts/intel/audit.mjs`, `scripts/intel/robotics.mjs`, `scripts/intel/benchmark.mjs`, `scripts/intel/adapters/` (8 adapter bahasa) | Indexing inkremental `.ske/`, ekstraksi `ProjectFact`, retrieval konteks ber-budget, analisis dampak, audit statis, adopsi *brownfield* (*zero-write default*). | `scripts/intel/benchmark.mjs` terdeteksi *orphan candidate* oleh `ske audit .` (memang dikecualikan di `package.json:10`). |
| **Task Isolation & Review** | `scripts/task-isolation.mjs` (1.786+ baris), `scripts/review-bundle.mjs`, `scripts/docs-engine.mjs`, `scripts/next.mjs`, `scripts/e2e.mjs`, `scripts/release-prep.mjs`, `scripts/mcp-server.mjs` | Atomic single-host lease, worktree isolation, serial merge lock, `task summary`, bundle review *read-only*, manajemen 4+4 project docs, MCP stdio server. | Phase A hardening (`fix/loop-hardening-and-mcp-audit`): `integrateTask` menjalankan internal `scanFilesForSecrets` & menghapus `--no-verify`; `reclaimTask` fail-closed saat PID hidup (`--force-reclaim` opt-in); `maxAttempts` opsional. |
| **Extensions & Adapters** | `scripts/extensions.mjs`, `scripts/extension-resolver.mjs`, `scripts/registry.mjs`, `scripts/adapters/renderer.mjs`, `scripts/adapters/manifests/` | Resolusi SemVer/konflik ekstensi offline, render `AGENTS.md`/`GEMINI.md`/`CLAUDE.md` dari `templates/core-instructions.json`. | Seluruh 6 `skill-pack` memiliki `integrity: null` dan `trustLevel: "external-unverified"`. |
| **Hooks & CI** | `hooks/pre-commit`, `scripts/ci-templates.mjs`, `templates/ci/` (5 file), `.github/workflows/ci.yml`, `.github/workflows/ci-macos.yml` | Pre-commit secret gate lintas OS, CI template `local`/`team` + 3 CD template, CI repo sendiri (Ubuntu/Windows Node 18/20/22 + `gitleaks` E2E + fresh install smoke). | `ci-macos.yml` hanya cron/manual dispatch dan **0 run** (`BELUM TERVERIFIKASI`). |
| **Schemas, Registry, Templates** | `docs/schemas/` (adapter, extension, ske.config, task-lease, task-packet), `docs/registry/project-profiles.json` (16 profil), `docs/registry/skill-packs.json` (6 pack), `templates/project-profiles/` (16), `templates/skill-packs/` (6), `templates/project-docs/` (8) | Kontrak JSON, katalog kurasi offline, dan template *lazy-load*. | Diperiksa secara dinamis lewat `node scripts/ske.mjs check`. |
| **Tests & Benchmarks** | `tests/` (53 file `*.test.mjs`), `benchmarks/` (`BF-01..05`, `GF-01..05`, `RS-01..05`, `wave2-fixtures/`) | Unit/integration test, parity test dokumen-registry, security adversarial test, dan fixture benchmark. | `npm test` menjalankan seluruh file di `tests/*.test.mjs` secara dinamis (`package.json:38`). |

### 2.2 Status Budget *Always-Loaded* Aktual (Output Live `node scripts/ske.mjs check`)

| File *Always-Loaded* | Baris Aktual | Batas Baris (`ske.config.json`) | Estimasi Token | Sisa Margin ke Soft Target (`<= 1200`) | Sisa Margin ke Hard Cap (`2000`) |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `AGENTS.md` | 32 | 100 | ~659 | — | — |
| `GEMINI.md` | 10 | 20 | ~164 | — | — |
| `CLAUDE.md` | 10 | 20 | ~160 | — | — |
| `.handoff/STATE.md` | 12 | 60 | ~105 | — | — |
| **Total** | **64** | — | **~1088** | **112 token tersisa** | **912 token tersisa** |

Total pemeriksaan `node scripts/ske.mjs check` diverifikasi secara dinamis saat setiap CI/audit run (exit `0`, `steered=false`, `preset=unset`, `tbd-preset-markers=16`, `verify: tier=lite profile=mvp tbd-verify-markers=2`).

### 2.3 Daftar Temuan Gap, Drift, Duplikasi Primitive, & Celah *Fail-Closed*

| ID | Severity | Kondisi Aktual + Bukti (`file:line`) | Dampak | Target Perbaikan |
| :--- | :--- | :--- | :--- | :--- |
| **G-01** | **HIGH** (`SELESAI`) | `integrateTask` sebelumnya memakai `git commit --no-verify`. Kini menjalankan internal `scanFilesForSecrets` terhadap file merge/staged sebelum commit, menghapus `--no-verify`, dan memanggil `git merge --abort` bila secret ditemukan atau commit gagal (`scripts/task-isolation.mjs`). | Secret di branch worktree kini terblokir *fail-closed* sebelum masuk branch integrasi. | **Selesai** di `fix/loop-hardening-and-mcp-audit`. |
| **G-02** | **HIGH** (`SELESAI`) | `reclaimTask` kini memeriksa `isPidAlive(bundle.lease.holderPid)` dan menolak reclaim dengan `LEASE_HOLDER_ALIVE` kecuali flag opt-in `--force-reclaim` diberikan (`scripts/task-isolation.mjs`, `scripts/ske.mjs`). Selaras dengan `docs/references/task-isolation.md:42`. | Mencegah *split-brain* lokal akibat perebutan lease milik proses hidup. | **Selesai** di `fix/loop-hardening-and-mcp-audit`. |
| **G-03** | **HIGH** | `readProjectReviewPolicy` & `integrateTask` membandingkan `builderNorm === reviewerNorm` hanya sebagai string *case-insensitive* (`scripts/task-isolation.mjs:646-647`, `scripts/task-isolation.mjs:1265-1280`). Tidak ada verifikasi identitas kriptografis/session harness. | Satu AI agent dapat melewati syarat `builder != reviewer` di `tier=strict`/`mode=team` dengan mengisi `--reviewer` berbeda. | Batas arsitektur SKE (`USULAN / TARGET`: integrasi attestasi dari harness eksternal). |
| **G-04** | **HIGH** (`SELESAI`) | `.handoff/STATE.md` telah disegarkan ke kondisi `main` aktual pasca Batch 4 + PR #76 (`ffe2ac1`, `0.4.1`) dengan tetap menjaga total *always-loaded* `<= 1120 / 2000` token. | Orientasi agent kembali akurat tanpa melampaui budget token. | **Selesai** di `fix/loop-hardening-and-mcp-audit`. |
| **G-05** | **MEDIUM** | Snapshot lokal `.ske/` stale saat diaudit: `ske audit . --summary --json` melaporkan `staleSnapshotDetected: true` (`missing extractor metadata, expected=ske-intel-scanner@0.4.1`). | Audit tetap aman karena *re-scan in memory*, tetapi `.ske/` lokal tidak mencerminkan versi `0.4.1`. | Operasional lokal (jalankan `node scripts/ske.mjs scan --full` jika perlu cache segar). |
| **G-06** | **MEDIUM** (`SELESAI`) | Satu sumber `BASE_SKIP_DIRS`, `BUILD_OUTPUT_DIRS`, dan `CACHE_SKIP_DIRS` diekspor dari `scripts/fs-safe.mjs` (termasuk `.next`). `scripts/intel/files.mjs`, `scripts/ske.mjs`, `scripts/intel/adopt.mjs`, `scripts/governance.mjs`, dan `scripts/security.mjs` seluruhnya mengimpor/memperluas dari sana. | Menghilangkan drift folder terlewat antar subcommand. | **Selesai** di `refactor/system-design-cli-contract`. |
| **G-07** | **MEDIUM** (`SELESAI`) | Helper `scripts/cli-output.mjs` (`emitJsonResult`, `emitJsonError`) ditambahkan; `sync`, `hooks`, dan `upgrade` kini mendukung `--json` (`schemaVersion: 1`, `stderrBytes: 0`); `HELP_TEXT.upgrade` menyebut `--dry-run` eksplisit; jalur error `--json` di `guard`, `preflight`, `context`, `capabilities`, `task`, dan `release-prep` mencetak JSON ke `stdout` dengan `stderrBytes: 0`. | Seluruh CLI konsisten untuk manusia & orchestrator AI agent. | **Selesai** di `refactor/system-design-cli-contract`. |
| **G-08** | **MEDIUM** (`SELESAI`) | Regex ID fixture di `scripts/benchmark-runner.mjs` diganti nama menjadi `BENCHMARK_TASK_ID_RE` dengan komentar pembeda dari `TASK_ID_RE` produksi di `scripts/task-isolation.mjs`. | Menghilangkan ambiguitas pola ID produksi vs benchmark. | **Selesai** di `refactor/system-design-cli-contract`. |
| **G-09** | **MEDIUM** (`SELESAI`) | 4 pack lokal `first-party-curated` (`unslop`, `karpathy-engineering`, `security-audit`, `founder-product`) kini memiliki `integrity: "sha256-<hex>"` (LF-normalized) dan `trustLevel: "first-party-verified"` di `docs/registry/skill-packs.json`, manifest ekstensi, dan `docs/EXTENSIONS.md` serta diverifikasi `tests/docs-registry-parity.test.mjs`. Pack eksternal (`superpowers`, `ecc`) tetap `trustLevel: "external-unverified"` & `integrity: null` (`ecc` tetap `pinnedCommit: null`, `license: null`). | Sinyal *trust* membedakan template *first-party* terverifikasi dari referensi eksternal. | **Selesai** di `refactor/system-design-cli-contract`. |
| **G-10** | **MEDIUM** (`SELESAI`) | `docs/TEAM_WORKFLOW.md:5` telah diperbaiki dari `tests/local-team-mode.test.mjs` menjadi `tests/exclude-and-mode.test.mjs` dan label versi diperbarui ke `v0.4.1`. | Pembaca kembali dirujuk ke test nyata yang memverifikasi `--mode team`. | **Selesai** di `fix/loop-hardening-and-mcp-audit`. |
| **G-11** | **MEDIUM** (`SELESAI`) | `.github/workflows/ci-macos.yml` terverifikasi `completed / success` pada Run `52909914116` (`headSha: 7498dae642b0a1931033583b270ad0f2407a0996`): `example-cli-todo-macos`, `ske-check-macos (18)`, `(20)`, dan `(22)` seluruhnya `success`. | Kompatibilitas runtime macOS Node 18/20/22 terverifikasi pasca PR #79 (`fix/macos-stdout-flush-exit`). | **Selesai** (Run `52909914116`). |
| **G-12** | **LOW** | Tumpang tindih istilah konfigurasi legacy vs baru di `docs/schemas/ske.config.schema.json:18-45`: `tier`, `profiles`, `profile`, `preset`, `stackPreset`, `domainProfile`, dan `mode` hidup berdampingan. | Memerlukan resolusi multi-fallback (`scripts/ske.mjs:1158-1174`, `scripts/tier-config.mjs`) dan menyulitkan pembacaan skema oleh user baru. | Deprecation terjadwal di v0.5.0 / v1.0. |
| **G-13** | **LOW** | `runAudit` mengembalikan exit `0` bahkan bila ada temuan `high` kecuali `--strict` diberikan (`scripts/ske.mjs:1475`), sementara `runCheck` dan `runGuard` gagal *fail-closed* secara default. | Perlu pendokumentasian tegas agar CI tidak lupa menambahkan `--strict` saat memakai `ske audit`. | Dokumentasi & keseragaman kontrak CLI (Bagian 4). |

### 2.4 Ringkasan Audit `scripts/mcp-server.mjs` (Phase A)

Server MCP stdio (`scripts/mcp-server.mjs`, *zero-dependency* JSON-RPC 2.0) mengekspos tepat **6 tool** tanpa aksi eksekusi shell atau penulisan ke file produksi repo:

| Tool MCP | Side-Effect `.ske/` | Validasi Path Root | Proteksi Tier D / Secret | Status Audit |
| :--- | :--- | :--- | :--- | :--- |
| `ske_scan` | **Write cache** (`.ske/` eksplisit) | Root dari `startMcpServer(root)` | Hanya metadata indeks/facts | Aman sesuai kontrak deskripsi. |
| `ske_context` | **Read-only** | Tidak menerima path file | Tidak membaca `.env` / Tier D | Aman. |
| `ske_impact` | **Read-only** (`readOnly: true`, diperbaiki) | `assertInsideRoot` pada `files[]` & blokir `baseCommit` berawalan `-` (diperbaiki) | Tidak mengekspos isi secret | **Dikeraskan** di Phase A. |
| `ske_capabilities` | **Read-only** | Hanya `docs/registry/` | Tidak mengekspos secret | Aman. |
| `ske_adopt` | **Read-only** (`persist: false` default; deskripsi diperbaiki) | Bounded walk non-symlink | Tidak mengekspos isi secret | Deskripsi diselaraskan di Phase A. |
| `ske_guard_check` | **Read-only** | `assertInsideRoot` pada `packetPath` | Hardcode `approveTierC: false`, `allowProtectedBranch: false` | Aman. |

---

## 3. System Architecture & Lapisan Data / Modul

### 3.1 Diagram Arsitektur Internal SKE

```mermaid
flowchart TD
    User["Human / AI Agent / Harness"] --> CLI["scripts/ske.mjs (CLI Dispatcher)"]
    User --> Hook["hooks/pre-commit -> scripts/commands/pre-commit-runner.mjs"]
    User --> MCP["scripts/mcp-server.mjs (stdio MCP)"]

    subgraph Core["Core Governance & Config"]
        Config["ske.config.json + scripts/tier-config.mjs"]
        FSSafe["scripts/fs-safe.mjs (path containment, walk)"]
        Exclude["scripts/exclude.mjs (.git/info/exclude & .gitignore)"]
        Adapters["scripts/adapters/renderer.mjs + templates/core-instructions.json"]
    end

    subgraph Commands["Extracted Commands (scripts/commands/)"]
        CmdInit["init.mjs / upgrade.mjs / sync.mjs"]
        CmdSec["secret-scan.mjs + scripts/security.mjs"]
        CmdRev["review.mjs + scripts/review-bundle.mjs"]
        CmdHooks["hooks.mjs"]
    end

    subgraph Subsystems["Subsystems"]
        Intel["scripts/intel/* (files, scanner, store, impact, adopt, audit, robotics)"]
        TaskIso["scripts/task-isolation.mjs (leases, worktrees, merge lock)"]
        Guard["scripts/governance.mjs + scripts/preflight.mjs"]
        Docs["scripts/docs-engine.mjs + scripts/next.mjs"]
        Ext["scripts/extensions.mjs + scripts/extension-resolver.mjs"]
        CI["scripts/ci-templates.mjs + templates/ci/"]
    end

    CLI --> Core
    CLI --> Commands
    CLI --> Subsystems
    Hook --> CmdSec

    Intel -->|read/write opt-in| SkeCache[".ske/ (gitignored/excluded)"]
    TaskIso -->|read/write| TaskState[".handoff/tasks/<TASK-ID>/"]
    TaskIso -->|lock| IntLock[".ske/state/integration.lock"]
    CmdInit -->|write| CoreFiles["AGENTS.md / GEMINI.md / CLAUDE.md / ske.config.json"]
    CmdRev -->|read-only diff| Git["Git CLI / Worktrees"]
    CmdSec -->|external optional| Gitleaks["gitleaks (fallback: Node regex <=512KB)"]
    CI -->|generate| GH[".github/workflows/"]
```

### 3.2 Kontrak 4 Layer Konseptual

| Layer | Status Aktual | Isi / Mekanisme | Aturan Token / Muatan |
| :--- | :--- | :--- | :--- |
| **1. Core Always-Loaded** | `ENFORCED_BY_CODE` (`scripts/ske.mjs:503-533`) | `AGENTS.md`, `GEMINI.md`, `CLAUDE.md`, `.handoff/STATE.md` (dirender dari `templates/core-instructions.json`). | Wajib `<= 2000` token (hard cap `ske check`), target kerja `<= 1200` (aktual `~1088`). |
| **2. Tier Alur Kerja (`--tier`)** | `ENFORCED_BY_CODE` (`scripts/tier-config.mjs`, `docs/schemas/ske.config.schema.json:18-21`) | `lite`, `standard`, `strict` (menggantikan legacy `profile` / `preset`). | Mengatur *rigor* branch protection, `TBD-VERIFY`, dan syarat `reviewerAgent` independen (`scripts/task-isolation.mjs:646`). |
| **3. Domain Profiles & Skill-Packs (Lazy-Load)** | `ENFORCED_BY_CODE` (`scripts/extensions.mjs`, `docs/registry/`) | 16 `project-profile` + 6 `skill-pack`. Tidak pernah masuk *always-loaded* (`tests/docs-registry-parity.test.mjs:78`). | Disimpan di `templates/project-profiles/` & `templates/skill-packs/`; dipasang offline ke `.ske/profiles/` (local) atau `docs/profiles/` (team). |
| **4. External Harness Adapters** | `ENFORCED_BY_CODE` (`scripts/adapters/renderer.mjs`) | 3 manifest adapter (`agents-core`, `gemini-antigravity`, `claude-code`) + konfigurasi `opencode.json`. | Dijaga oleh `ske sync` dan hash check di `ske check`. |

### 3.3 Audit Shared Primitives (*Single Source of Truth*)

| Primitive | Lokasi Aktual (`file:line`) | Status Konsistensi | Kontrak Kanonik (`USULAN / TARGET`) |
| :--- | :--- | :--- | :--- |
| **Skip Directories** | `scripts/fs-safe.mjs:11`, `scripts/intel/files.mjs:10`, `scripts/ske.mjs:105`, `scripts/ske.mjs:854`, `scripts/intel/adopt.mjs:23`, `scripts/governance.mjs:56`, `scripts/security.mjs:12` | **DRIFT** (7 definisi terpisah; `.next` hilang di `fs-safe.mjs` & `ske.mjs:105`) | Satu `BASE_SKIP_DIRS` di `scripts/fs-safe.mjs` dengan ekstensi eksplisit bernama (`BUILD_DIRS`, `CACHE_DIRS`). |
| **Task ID Regex** | `scripts/task-isolation.mjs:75`, `docs/schemas/task-packet.schema.json:24`, `scripts/benchmark-runner.mjs:110` | **SEBAGIAN KONSISTEN** (task produksi identik; benchmark beda pola) | Ekspor `TASK_ID_RE` dari satu modul bersama; ubah nama di benchmark menjadi `BENCHMARK_TASK_ID_RE`. |
| **Versi & `SCANNER_EXTRACTOR`** | `scripts/fs-safe.mjs:194` (`readPackageVersion`), `scripts/intel/scanner.mjs:11-12` (`ske-intel-scanner@<ver>`) | **BAIK** (sudah satu sumber `package.json`) | Pertahankan `readPackageVersion(SKE_PACKAGE_ROOT)` sebagai satu-satunya sumber. |
| **Path Safety / Symlink / Traversal** | `scripts/fs-safe.mjs:44` (`checkSafePathInRoot`), `scripts/task-isolation.mjs:103` (`normalizePatternPath`) | **BAIK** (keduanya menolak `..`, NUL, absolut, symlink) | Pertahankan `checkSafePathInRoot` sebagai gerbang tunggal untuk operasi disk. |
| **Secret Placeholder & Masking** | `scripts/security.mjs:33-95` (`PLACEHOLDER_VOCAB`, `isPlaceholderSecret`, `maskSecret`) | **BAIK** (terpusat di `scripts/security.mjs`) | Gunakan kembali `maskSecret` di setiap reporter yang menyentuh string kredensial. |
| **Schema Version & Validator** | `scripts/ske.mjs:611` (`validateValueAgainstSchema`), `scripts/task-isolation.mjs:32` (`SCHEMA_VERSION = 1`), `scripts/extension-resolver.mjs:318` | **TERPISAH** (validator ad-hoc di tiap modul, semua `schemaVersion: 1`) | Ekstrak validator JSON schema minimal ke modul bersama agar pesan error seragam. |
| **Error Envelope Formatting** | Tersebar per command handler (`scripts/ske.mjs`, `scripts/commands/*.mjs`) | **DRIFT** (sebagian JSON ke `stdout`, sebagian teks ke `stderr` walau `--json`) | Satu helper `emitJsonError(code, message, extra)` untuk seluruh command. |

---

## 4. Kontrak UX CLI (`CLI Design System`)

### 4.1 Matriks Lengkap Subcommand Aktual (`scripts/ske.mjs` — 26 Subcommand)

| Subcommand | Default Side-Effect | Opt-in Write / Override Flag | `--json` | `--dry-run` | Exit Codes Aktual | Inkonsistensi / Catatan |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- |
| `init` | **Write** (aksi init) | `--force`, `--clean-exclude` | Ya | Ya | `0` ok, `1`/`2` fail | Aman (tidak menimpa tanpa `--force`). |
| `next` | **Read-only** | — | Ya | — | `0` ok, `2` arg err | `stderr` teks saat error argumen dengan `--json`? Tidak, `next` sudah emit JSON (`scripts/ske.mjs:2296`). |
| `check` | **Read-only** | `--strict` | Ya | — | `0` ok, `1` fail, `2` bad dir | JSON lengkap (`schemaVersion: 1`). |
| `docs <init\|status\|check>` | `status`/`check` **Read-only**; `init` **Write** | `--force`, `--with` | Ya | `init` | `0` ok, `1` fail, `2` arg err | Konsisten emit JSON saat `--json` (`scripts/ske.mjs:2235-2285`). |
| `review --diff` | **Read-only** (`stdout`) | `--output <path>`, `--fail-on-secret` | Ya | — | `0` ok, `1` secret/fail, `2` arg err | Konsisten emit JSON saat `--json` (`scripts/commands/review.mjs:89-160`). |
| `task <12 sub>` | `list`/`summary`/`status` **Read-only**; lainnya **Write** | `--dry-run` (`create`/`claim`/`start`/`migrate`), `--force`, `--cleanup-worktree` | Ya | Sebagian | `0` ok, `1` fail, `2` arg err | Beberapa error `<TASK-ID>` hilang masih cetak ke `stderr` walau `--json` (`scripts/ske.mjs:2376-2437`). |
| `guard` | **Read-only** | `--approve-tier-c`, `--allow-protected-branch` | Ya | — | `0` pass, `1` block, `2` arg err | Error argumen `--packet` hilang selalu teks `stderr` walau `--json` (`scripts/ske.mjs:2040-2046`). |
| `preflight` | **Read-only** | `--strict` | Ya | — | `0` ok, `1` blocked, `2` arg err | Error argumen ke `stderr` walau `--json`. |
| `secret-scan` | **Read-only** | `--staged`, `--files`, `--include-build`, `--include-ignored` | Ya | — | `0` clean, `1` finding, `2` git err | Terbaik: `--json` menjaga `stderrBytes: 0` termasuk warning fallback (`scripts/commands/secret-scan.mjs:75-140`). |
| `audit` | **Read-only** | `--severity`, `--summary`, `--strict` | Ya | — | `0` (walau `high` tanpa `--strict`), `1` (`--strict`+high), `2` arg err | Perilaku exit `0` default berbeda dari `check`/`guard`. |
| `scan` | **Write** (`.ske/`) | `--full` | Ya | Tidak | `0` ok, `2` arg err | Menulis cache `.ske/state/*` & `.ske/memory/*` secara default. |
| `context` | **Read-only** (baca `.ske/`) | `--budget` | Ya | — | `0` ok, `1` error, `2` arg err | Error ke `stderr` walau `--json` (`scripts/ske.mjs:1849-1870`). |
| `impact` | **Read-only** | `--files`, `--base` | Ya | — | `0` ok, `1` fail, `2` arg err | Sudah emit JSON saat `!result.ok`. |
| `adopt` | **Read-only** (*zero-write*) | `--persist` (tulis `.ske/`) | Ya | — | `0` ok, `2` arg err | Teladan *zero-write by default* (`scripts/ske.mjs:1707`). |
| `e2e` | **Exec** (jalankan `--cmd`) | `--cmd`, `--timeout` | Ya | — | `result.exitCode`, `2` arg err | Menjalankan perintah target secara eksplisit. |
| `capabilities` | **Read-only** | `--strict` | Ya | — | `0` ok/N/A, `1` fail, `2` arg err | Error saat `!result.ok` selalu ke `stderr` walau `--json` (`scripts/ske.mjs:1911-1916`). |
| `list` | **Read-only** | `--kind`, `--category`, `--installed` | Ya | — | `result.exitCode`, `2` arg err | Konsisten. |
| `add` | **Write** (offline copy) | `--replace`, `--force` | Ya | Ya | `result.exitCode`, `2` arg err | Offline-only, tanpa fetch jaringan. |
| `remove` | **Write** (hapus aman) | `--force` | Ya | Ya | `result.exitCode`, `2` arg err | Menjaga edit lokal kecuali `--force`. |
| `ci` | **Write** (`.github/workflows/`) | `--cd`, `--force` | Ya | Ya | `result.exitCode`, `2` arg err | Fail-closed placeholder untuk `team`. |
| `detect` | **Read-only** | — | Ya | — | `0` ok, `2` arg err | Bersih & read-only. |
| `sync` | **Write** (adapter & `.claude/skills/`) | `--force` | Ya | Ya | `0` ok, `1` conflict/err, `2` arg err | Seragam (`schemaVersion: 1`, `stderrBytes: 0`). |
| `hooks` | **Read-only** (default) / **Write** (`--install`) | `--install` | Ya | Tidak | `0` ok, `2` git err | Seragam (`schemaVersion: 1`, `stderrBytes: 0`). |
| `upgrade` | **Read-only** (default preview) | `--apply`, `--force` | Ya | Ya | `0` ok, `1` conflict/err, `2` arg err | Seragam (`--dry-run` eksplisit di help, `schemaVersion: 1`, `stderrBytes: 0`). |
| `release-prep` | **Read-only** (`stdout`, tanpa `--stage`) / **Write** (`--stage` atau `--write`) | `--stage`, `--write`, `--out`, `--out-dir`, `--force` | Ya | Ya (`--stage`) | `0` ok, `result.exitCode`, `2` arg err | **Gap:** mode `--stage` default menulis ke `release/` kecuali `--dry-run` diberikan. |
| `mcp` | **Server** (stdio) | — | N/A | N/A | Proses panjang | Transport JSON-RPC stdio. |

*(Catatan: `scripts/ske.mjs` memiliki 26 nama subcommand di `HELP_TEXT.main`: 3 Core + 23 Advanced; tabel di atas merangkum seluruh 26 subcommand tersebut ditambah `help`/`--version`/`--help`.)*

### 4.2 Aturan Baku CLI SKE (Target Kontrak `USULAN / TARGET`)

1. **Default *Read-Only*:** Semua perintah inspeksi/analitik (`adopt`, `audit`, `detect`, `secret-scan`, `check`, `list`, `review`, `next`, `preflight`, `guard`, `impact`, `capabilities`, `task list/summary/status`) wajib *zero-write*. Mutasi hanya lewat flag opt-in (`--persist`, `--write`, `--apply`, `--install`, `--output`) atau kata kerja aksi (`init`, `sync`, `add`, `remove`, `ci`, `task create/claim/start/...`).
2. **Kontrak `--json` Ketat:** `stdout` wajib berupa **tepat 1 dokumen JSON valid**; `stderrBytes: 0` untuk warning/info terstruktur; sertakan `schemaVersion: 1`, `ok`, `warnings[]`, `errors[]`, dan metadata mode (`readOnly`, `engine`, `staleSnapshotDetected`, `cacheWritten` bila relevan).
3. **Kontrak Exit Code Baku:**
   - `0`: Lulus / bersih / tidak ada error (warning boleh di `warnings[]`).
   - `1`: Gagal validasi, *finding* terdeteksi (`secret-scan`, `guard`, `preflight`, `check`, `audit --strict`), atau kondisi *fail-closed* / konflik.
   - `2`: Error penggunaan / argumen / flag tidak dikenal / direktori atau JSON input tidak valid.
4. **Kontrak Output Teks Manusia:** Ringkas dengan awalan `OK` / `WARN` / `ERROR`, selalu menyertakan satu aksi perbaikan konkret, tanpa *stack trace* untuk error pengguna, dan selalu menyensor nilai secret (`maskSecret`).
5. **Graceful Degradation Lintas OS:** Pada Windows PowerShell tanpa `sh.exe`, `hooks` memberi peringatan untuk memakai `scripts/commands/pre-commit-runner.mjs` (`scripts/commands/hooks.mjs:31-35`); tanpa `gitleaks`, `secret-scan` turun ke `node-regex-fallback` (batas >512 KB & tanpa binary); tanpa Git, `secret-scan` fallback ke file walk atau mengembalikan exit `2` bila `--staged` diminta.

---

## 5. Workflow SKE di Dalam Dirinya Sendiri (Execution Flow & Self-Governance)

### 5.1 Alur Eksekusi Internal & Self-Governance

```mermaid
flowchart LR
    subgraph Exec["1. Alur Eksekusi Perintah (Contoh)"]
        E1["secret-scan --json"] --> E2["Probe gitleaks -> JSON / fallback regex"] --> E3["Mask preview + stdout JSON (stderr=0)"]
        A1["audit / adopt"] --> A2["Baca .ske/ atau in-memory scan"] --> A3["Zero-write kecuali adopt --persist"]
        S1["sync --dry-run"] --> S2["Render templates/core-instructions.json"] --> S3["Hash check .agents/skills/ -> .claude/skills/"]
        T1["task claim/ready/integrate"] --> T2["Atomic .lock (wx) + UUID token"] --> T3["Worktree diff check + merge lock"]
    end

    subgraph Dogfood["2. Alur Self-Governance / Dogfooding Repo SKE"]
        D1["Edit kode/dok"] --> D2["ske sync --dry-run"]
        D2 --> D3["ske check (<=1200 tok)"]
        D3 --> D4["npm test (53 file + parity test)"]
        D4 --> D5["ske secret-scan . --json"]
        D5 --> D6["ske audit . --summary --json"]
        D6 --> D7["PR -> CI Ubuntu/Windows (Node 18/20/22) + gitleaks + npm pack smoke"]
    end
```

### 5.2 Tabel Kepemilikan File & Siklus Hidup State

| Kategori | File / Direktori | Tracked di Git? | Mutator Resmi | Kondisi Aktual Repo Saat Audit |
| :--- | :--- | :---: | :--- | :--- |
| **Source of Truth (SSOT)** | `templates/core-instructions.json`, `docs/registry/*.json`, `docs/schemas/*.json`, `scripts/**` | Ya | Human / PR | Bersih & sinkron dengan parity test. |
| **Generated Artifacts** | `AGENTS.md`, `GEMINI.md`, `CLAUDE.md`, `.claude/skills/.ske-generated.json` | Ya | `ske sync` | Bersih (`sync --dry-run`: 0 written, 0 conflicts). |
| **Ephemeral Cache** | `.ske/` | Tidak (ignored/excluded) | `ske scan`, `ske adopt --persist` | **Stale** (`missing extractor metadata`, expected `0.4.1`). |
| **Session State** | `.handoff/STATE.md` | Ya (di template repo ini) / Ignored (di `mode=team`) | Human / agent saat handoff | **Basi** (masih menunjuk PR #71 / Batch 1). |
| **Per-Task State** | `.handoff/tasks/<TASK-ID>/` (`task.json`, `state.json`, `lease.json`, `evidence.json`) | Opsional (`mode=team`) | `ske task` | Tidak ada tugas paralel aktif saat audit (`active_task: null`). |

---

## 6. Arsitektur Loop AI Agent (Single-Agent & Multi-Agent)

### 6.1 Siklus Hidup End-to-End & Jalur Recovery

```mermaid
stateDiagram-v2
    [*] --> PreFlight: Human Intent
    PreFlight --> ContextLoad: ske next + ske preflight PASS
    PreFlight --> Blocked: Open HIGH in DISCOVERY.md
    ContextLoad --> TaskClaim: Load always-loaded + lazy profile
    TaskClaim --> WorktreeStart: ske task claim (atomic lease + path check)
    TaskClaim --> ConflictWait: SHARED_PATH_CONFLICT / TASK_LOCKED
    WorktreeStart --> ScopedEdit: ske task start (isolated git worktree)
    ScopedEdit --> SelfVerify: Edit inside allowedPaths
    SelfVerify --> ReadyForReview: ske check + npm test + secret-scan + task ready PASS
    SelfVerify --> ScopedEdit: Fix (retry <= cap)
    SelfVerify --> Blocked: Retry cap exceeded / timeout
    ReadyForReview --> IndependentReview: ske review --diff (builder != reviewer)
    IndependentReview --> SerialIntegrate: Approved + commit-bound evidence
    IndependentReview --> ScopedEdit: Changes requested
    SerialIntegrate --> HumanMerge: ske task integrate (integration.lock)
    SerialIntegrate --> ScopedEdit: Merge conflict / verify-cmd FAIL
    HumanMerge --> Teardown: Human merges PR
    Teardown --> [*]: Cleanup worktree & release lease
    Blocked --> [*]
```

### 6.2 Tabel Penegakan Loop (`ENFORCED_BY_CODE` vs `PARTIAL` vs `DOC_CONVENTION_ONLY`)

| Tahap Loop | Mekanisme | Status Penegakan | Bukti (`file:line`) & Celah Konkret |
| :--- | :--- | :--- | :--- |
| **1. Orientasi & Pre-Flight** | `ske next` + `ske preflight` blokir item `HIGH` terbuka. | `ENFORCED_BY_CODE` (bila dipanggil) | `scripts/ske.mjs:2292`, `scripts/preflight.mjs` — SKE tidak bisa memaksa agent memanggilnya tanpa instruksi harness. |
| **2. Tiered Context Load** | Budget token *always-loaded* + lazy-load profiles. | `PARTIAL` | `scripts/ske.mjs:503-533` membatasi ukuran file *always-loaded*, tetapi tidak bisa mengontrol apa yang dimasukkan LLM harness ke *prompt window*. |
| **3. Klaim & Lease Atomik** | `openSync(..., "wx")` + UUID `leaseToken` + deteksi overlap `allowedPaths`/`sharedPaths`. | `ENFORCED_BY_CODE` | `scripts/task-isolation.mjs:391-415`, `scripts/task-isolation.mjs:594-627`. |
| **4. Isolasi Worktree** | `git worktree add` di `.handoff/worktrees/<TASK-ID>` + auto-exclude. | `ENFORCED_BY_CODE` | `scripts/task-isolation.mjs:935-947`. |
| **5. Scoped Edit & Path Guard** | Cek `allowedPaths`, `forbiddenPaths`, `sharedPaths` (`contractLock`), Tier C/D. | `ENFORCED_BY_CODE` (saat `guard`/`ready`/`integrate`) | `scripts/governance.mjs`, `scripts/task-isolation.mjs:1033-1052`, `scripts/task-isolation.mjs:1318-1337`. Edit bebas sebelum tool dipanggil tidak terblokir otomatis. |
| **6. Self-Verify & Secret Scan** | `hooks/pre-commit`, `ske secret-scan`, `ske check`, `npm test`. | `ENFORCED_BY_CODE` (dengan catatan `audit --strict`) | `hooks/pre-commit`, `scripts/commands/pre-commit-runner.mjs`, dan internal `scanFilesForSecrets` di `integrateTask` (`--no-verify` telah dihapus di Phase A). `ske audit` tetap default exit `0` tanpa `--strict`. |
| **7. Independent Review** | `ske review --diff` (read-only bundle) + cek `builder != reviewer`. | `PARTIAL` | `scripts/commands/review.mjs:89-160` benar-benar deterministik; namun cek `builder != reviewer` (`scripts/task-isolation.mjs:1265-1280`) hanya membandingkan string CLI tanpa bukti identitas harness. |
| **8. Evidence & Handoff** | `evidence.json` terikat SHA + `ske task summary` (*read-only*). | `ENFORCED_BY_CODE` | `scripts/task-isolation.mjs:1067-1075`, `scripts/task-isolation.mjs:1299-1305`, `scripts/task-isolation.mjs:1622`. `.handoff/STATE.md` tunggal masih manual sehingga mudah basi. |
| **9. Reclaim / Failure Recovery** | TTL lease expiry + `ske task reclaim` + abort merge bila `--verify-cmd` atau secret scan gagal. | `ENFORCED_BY_CODE` | Abort merge bersih dan `reclaimTask` menolak PID hidup (`LEASE_HOLDER_ALIVE`) kecuali `--force-reclaim` opt-in diberikan. |
| **10. Retry Cap & Stop Condition** | Field opsional `maxAttempts` pada task manifest + stop condition. | `ENFORCED_BY_CODE` (bila `maxAttempts` diset) | `enforceMaxAttempts` di `scripts/task-isolation.mjs` otomatis transisi ke `BLOCKED` dengan `MAX_ATTEMPTS_EXCEEDED` saat `attempts >= maxAttempts`. |
| **11. Merge PR & Teardown** | Branch protection GitHub (`GH006`) + larangan agent merge/push `main`. | `PARTIAL` | Di remote GitHub ditegakkan branch protection; di lokal ditegakkan konvensi `AGENTS.md:30` dan `ske guard` (bila dijalankan). |

**Batas Tegas:** SKE hanya bisa menegakkan aturan **di titik eksekusi CLI, git hook, dan CI**. Kepatuhan model AI di antara pemanggilan tool (seperti tidak berhalusinasi, mematuhi batas retry, tidak memalsukan string `--reviewer`, dan menjalankan `ske next` lebih dulu) harus dijaga oleh **orchestrator/harness dan gate manusia**.

---

## 7. Gap Matrix & Rencana Penyelarasan (`v0.4.x` -> `v0.5.0`)

| Prioritas | ID Gap | Cakupan Batch / Milestone | Aksi yang Direkomendasikan |
| :--- | :--- | :--- | :--- |
| **P0 Blocker** | **G-01** | **SELESAI** (`fix/loop-hardening-and-mcp-audit`) | `--no-verify` dihapus dari `integrateTask`; internal `scanFilesForSecrets` memblokir merge *fail-closed* dan meng-abort merge secara bersih. |
| **P1 High** | **G-02** | **SELESAI** (`fix/loop-hardening-and-mcp-audit`) | `reclaimTask` fail-closed saat `isPidAlive(holderPid) === true` (`LEASE_HOLDER_ALIVE`) dengan opt-in `--force-reclaim`. |
| **P1 High** | **G-04** | **SELESAI** (`fix/loop-hardening-and-mcp-audit`) | `.handoff/STATE.md` disegarkan ke kondisi `main` pasca Batch 4 + PR #76 (`ffe2ac1`, `0.4.1`). |
| **P1 High** | **G-10** | **SELESAI** (`fix/loop-hardening-and-mcp-audit`) | Rujukan `tests/local-team-mode.test.mjs` di `docs/TEAM_WORKFLOW.md:5` diganti ke `tests/exclude-and-mode.test.mjs`. |
| **P2 Medium** | **G-06** | **SELESAI** (`refactor/system-design-cli-contract`) | Seluruh `SKIP_DIRS` diturunkan dari `BASE_SKIP_DIRS`/`BUILD_OUTPUT_DIRS`/`CACHE_SKIP_DIRS` di `scripts/fs-safe.mjs`. |
| **P2 Medium** | **G-07** | **SELESAI** (`refactor/system-design-cli-contract`) | `scripts/cli-output.mjs` (`emitJsonResult`/`emitJsonError`), `--json` pada `sync`/`hooks`/`upgrade`, `--dry-run` di help `upgrade`, dan `stderrBytes: 0` pada error `--json`. |
| **P2 Medium** | **G-09** | **SELESAI** (`refactor/system-design-cli-contract`) | SHA-256 `integrity` & `trustLevel: "first-party-verified"` untuk 4 pack *first-party*; `superpowers`/`ecc` tetap `external-unverified` & `integrity: null`. |
| **P2 Medium** | **G-11** | **SELESAI** (`ci-macos.yml` Run `52909914116`) | 4 job macOS (Node 18/20/22 + `example-cli-todo-macos`) seluruhnya `completed / success` pada `7498dae`. |
| **P3 Low** | **G-08** | **SELESAI** (`refactor/system-design-cli-contract`) | `TASK_ID_RE` di `scripts/benchmark-runner.mjs` diganti nama menjadi `BENCHMARK_TASK_ID_RE`. |
| **P3 Low** | **G-05, G-12, G-13** | `v0.5.0` / `v1.0` | Refresh `.ske/` lokal, rencanakan depresiasi legacy `profile`/`preset`, dan dokumentasikan `--strict` pada `audit`. |
| **Deferred** | **G-03** | Enterprise / Eksternal Harness | Attestasi identitas kriptografis `builder != reviewer` membutuhkan integrasi runner/harness di luar cakupan SKE *zero-dep single-host*. |

### Decision Checklist & Pertanyaan Terbuka (Maks 5 Poin)

1. **`integrateTask` tanpa `--no-verify`:** Apakah commit merge `ske task integrate` wajib melewati `hooks/pre-commit` penuh, atau cukup memanggil `runSecretScan` internal agar tetap berjalan di lingkungan tanpa `sh`?
2. **`reclaimTask` & PID liveness:** Apakah reclaim lease kedaluwarsa dengan `holderPid` masih hidup harus **diblokir mutlak** atau diizinkan dengan flag eksplisit `--force-reclaim`?
3. **Kontrak `--json` Error di `v0.5.0`:** Apakah disetujui menjadikan `stderrBytes: 0` + JSON `{ ok: false, schemaVersion: 1, errorCode, error }` wajib di seluruh 26 subcommand?
4. **Trust Metadata `skill-packs.json`:** Apakah 4 pack lokal *first-party* (`unslop`, `karpathy-engineering`, `security-audit`, `founder-product`) harus memiliki `trustLevel` tersendiri (bukan `"external-unverified"`) untuk membedakannya dari panduan eksternal?
5. **Batas `maxAttempts` di `ske task`:** Apakah penegakan *retry cap* sebaiknya ditambahkan ke `scripts/task-isolation.mjs` (`BLOCKED` otomatis setelah N gagal) atau tetap diserahkan ke orchestrator/harness eksternal?
