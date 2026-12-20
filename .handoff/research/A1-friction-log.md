# A1 Friction Log — Claude Code E2E (fresh context)

Tanggal run: 2026-12-19
Harness: Claude Code (bukan OpenCode)
Sandbox A1: salinan STE di `C:\Users\Lenovo\AppData\Local\Temp\ste-a1` (git archive HEAD + git init 84d596a)
Batasan: tidak ada perbaikan STE selama run; friksi dicatat di file ini. `/promote` ditunda sampai P2.

## Status
- **BLOCKED:** Claude Code tidak bisa jalan di mesin ini — saldo kredit habis (`Credit balance is too low`, exit 1). Run steer→mvp→task→build→verify belum terjadi; tidak ada file proyek yang ditulis (sandbox bersih kecuali `a1-run1.log`). Bukti: `a1-run1.log` di sandbox.

## Friction log
- F1 (blocker eksternal): `claude --print` gagal `Credit balance is too low`. Perlu top-up/billing Claude Code sebelum A1 bisa jalan. Cara reproduce: `claude --print` di sandbox.
- F2 (friksi harness): workspace belum trusted → Claude Code mengabaikan `.claude/settings.json` permissions.allow (3 entry). Fresh-clone user akan kena dialog trust pertama; STE tidak mendokumentasikannya di quickstart. Perlu dicatat di README/harnesses sebagai langkah pertama user baru.
- F3 (friksi sandbox): `git archive` tidak membawa `.git`, jadi task packet butuh `base_commit` nyata. User nyata yang clone punya `.git` — A1 menambahkan `git init` + commit awal untuk meniru clone. Ini bukan cacat STE, tapi run harus memakai git yang terinisialisasi.

## Hasil
- (pending — menunggu kredit Claude Code; percobaan ulang 2026-12-20 dengan model Haiku tetap `Credit balance is too low`, exit 1, sandbox tetap bersih)

## A2 (selesai, urutan koreksi operator)
1. PR #3 v2 MERGED (merge commit 0878eed) — CI 6/6.
2. v2: `is_template: true`; branch protection `main` aktif (strict status checks 6 context, no force-push, no deletions, enforce admins).
3. Fork lama berurutan: hapus draft release 489065637 → `is_template: false` → description + README "Moved to v2" (PR #16 merged) → `archived: true`.
4. Langkah release di v2 **DITUNDA**: tidak ada tag/release di v2 sampai A1 lulus; target berikutnya `v1.0.0-beta.1`.
5. Backlog penting yang ditambahkan dari sesi ini: **mode adopt untuk repo existing** (audit repo yang sudah punya kode/CI → petakan ke SSOT STE secara bertahap tanpa menimpa file; masuk v1.1.0 bersama P2/P3).
