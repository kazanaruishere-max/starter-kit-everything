---
derived_from: README.md
lang: ar
synced_rev: 4d15146
---

# Starter Kit Everything (SKE) — ملخص بالعربية

> هذه ترجمة مشتقة من `README.md` (الإنجليزية). عند أي تعارض، النسخة الإنجليزية هي المرجع. سياسة اللغات: `docs/i18n/README.md`.

SKE هي حزمة بداية محايدة تجاه الـ harness تحوّل فكرة المشغّل إلى مشروع منضبط وقابل للتنفيذ: intent → steering → plan → task packet → build → verify → دمج بشري.

## حلقة واحدة: Operator ⇄ Harness → SKE → Operator
- **Operator (إنسان):** يشرح الفكرة باللغة الطبيعية، يسأل، ويتباحث.
- **Harness (أي وكيل CLI):** جسر المحادثة، مثل OpenCode أو Claude Code أو Codex أو Antigravity أو omp أو generic.
- **SKE:** يحوّل الأجوبة إلى SSOT منظم (requirements، architecture، invariants، task packets، gates) ثم يؤكد المشغّل الفهم.
لا يُفرض أي harness: `AGENTS.md` + `docs/` هما النواة المحايدة، والمهارات القياسية في `.agents/skills/`؛ ولا يُضاف محوّل خاص إلا إذا أكدت الوثائق الرسمية أنه مطلوب.

## عمقان: MVP و Production
- **MVP (مستوى الفكرة):** `/steer` أو `/steer --quick` — ماذا نبني، لمن تقريباً، معيار النجاح، حتى 5 ميزات أساسية، القيود، المكدس الافتراضي، تعريف الإنجاز. المخرجات: `REQ-MVP-*`، وطبقة preset، و`VERIFY.md`، وحزم مهام أولية.
- **Production (المنظور الطويل):** `/promote` بعد نجاح MVP (أو عندما يكون profile الإنتاج): المستخدم/الشخصية المستهدفة بدقة، الحجم، SLO، الأمن/الامتثال/حساسية البيانات، النشر والتشغيل، التكلفة، الفشل والرجوع، الملكية. المخرجات: جدول الفجوات، مصفوفة اختيار المكدس، نموذج التهديد، blueprints المبررة، وقائمة الإصدار.
الإعداد في `ste.config.json`؛ جدول البوابات في `docs/PROFILES.md`. الافتراضي MVP، والترقية صريحة وبموافقة بشرية.

## الـ harness المدعومة
مُتحقق منها رسمياً (2026-12-19): OpenCode، Claude Code، Codex CLI، Antigravity، omp، generic. غيرها مدعوم عبر الأساس العام `AGENTS.md` + إجراءات الملفات العادية. لا يُضاف محوّل أصلي إلا لـ harness لا يقرأ `AGENTS.md`، وبالاعتماد على الوثائق الرسمية فقط. التفاصيل: `docs/harnesses.md`.

## MCP
لا يُشغَّل أي MCP server افتراضياً. يشرح `docs/mcp.md` كيفية تمكين server مثبّت الإصدار اختيارياً (Context7 `@upstash/context7-mcp@4.9.15`) داخل harness الخاص بك، مع قواعد تدقيق أمني. `mcp.example.json` قالب معطّل يتحقق منه `ste check`.

## مكمّل لـ ECC
SKE مكمّل لـ [ECC](https://github.com/affaan-m/ECC): يحسّن ECC الـ harness (skills، instincts، memory، security)، بينما ينظم SKE المشروع من الفكرة إلى MVP/Production (contract، steering، presets، SSOT، مهام محددة النطاق، وبوابات التحقق).

## البدء السريع
`Use this template` → clone → افتحه في agent CLI → `/steer` (أو قل: "Follow `.agents/skills/steer/SKILL.md`"). ثم `/plan` → `/task` → build → `/verify` → `/handoff`. الدمج يتم بشرياً فقط.

سلامة القالب: `node scripts/ste.mjs check` (وبعد تعديل skill: `node scripts/ste.mjs sync`). Node ≥18 لأدوات SKE فقط، وليس اعتماداً زمن تشغيل لمشروعك.
