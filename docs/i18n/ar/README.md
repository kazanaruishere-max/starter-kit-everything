---
derived_from: README.md
lang: ar
synced_rev: v0.2.0
---

# Starter Kit Everything (SKE) — العربية

> **Status: Outdated stub (`v0.2.0`).** This file has not been updated past `v0.2.0`. For current documentation, read [`README.md`](../../../README.md) (English) or [`docs/i18n/id/README.md`](../id/README.md) (Indonesian).

> **ملاحظة:** هذه الوثيقة ملخص مشتق للإصدار `v0.2.0`. المرجع الكامل والرسمي هو [`README.md`](../../../README.md) باللغة الإنجليزية. سياسة الترجمة: [`docs/i18n/README.md`](../README.md).
> **التوزيع:** ملف `package.json` ما زال `"private": true` (`version: 0.2.0`). ثبّت SKE محلياً من نسخة واحدة (`npm link`) أو حزمة `.tgz`.

SKE هو إطار هندسي خفيف على مستوى المشروع يربط بين **Developer ↔ SKE ↔ AI Agent** لتنظيم المشاريع الجديدة (greenfield) والقائمة (brownfield) والتحقق منها.

## البدء السريع (3 خطوات)

1. **ثبّت SKE مرة واحدة في مجلد مركزي:** `git clone https://github.com/kazanaruishere-max/starter-kit-everything.git ~/Tools/starter-kit-everything && cd ~/Tools/starter-kit-everything && npm link`
2. **هيّئ مشروعك:** `ske init --mode local --profile standard` (`--mode local` يحفظ الملفات في `.git/info/exclude`؛ `--mode team` لمشاركة القواعد مع الفريق).
3. **تحدث مع وكيل الذكاء الاصطناعي:** في المشاريع القائمة يشغّل الوكيل `ske scan` / `ske adopt` قبل طرح خيارات A/B/C؛ وفي المشاريع الجديدة يقترح خيارات A/B/C وملف المجال المناسب ثم ينتظر موافقتك.

## أبرز ميزات `v0.2.0`

- **ملفات النطاق:** `hackathon` و`standard` و`robotics`.
- **الكتالوج الاختياري (`ske list` / `add` / `remove`):** 6 حزم `skill-pack` و8 ملفات `project-profile` (`web-app`، `mobile-app`، `backend-api`، `deploy-*`، `custom-domain`، `auth-better-auth`).
- **القوالب:** `docs/project/adr-stack-template.md` و`docs/project/diagram-template.md` و`docs/project/token-log-template.md`.
- **CI/CD وإعداد الإصدار:** `ske ci` (CI افتراضي + CD اختياري يدوي/بالوسم) و`ske release-prep --stage mvp|beta|production` (مسودات فقط).
- **حدود صريحة:** لا يمكن لملفات Markdown قفل إعدادات auto-approve قسراً، وتسجيل التوكنات يدوي، وتبقى `gitleaks` اختيارية مع بديل regex محدود.
