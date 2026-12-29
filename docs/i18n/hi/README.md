---
derived_from: README.md
lang: hi
synced_rev: 06e5512
---

<div align="center">

<img src="../../../docs/assets/ske-logo.png" alt="Starter Kit Everything (SKE) Logo" width="132" />

<h1>Starter Kit Everything (SKE)</h1>

<p>
  <strong>AI-सहायता प्राप्त सॉफ्टवेयर विकास के लिए इंजीनियरिंग आधार।</strong><br />
  एक local-first इंजीनियरिंग आधार जो डेवलपर्स और AI एजेंट्स को संरचित वर्कफ़्लो, स्पष्ट सीमाओं और सत्यापन योग्य परिणामों के साथ सॉफ्टवेयर प्रोजेक्ट्स को समझने, योजना बनाने और उन पर काम करने में मदद करता है।
</p>

<p><em>किसी भी codebase को समझें। संरचना के साथ निर्माण करें। नियंत्रण के साथ निष्पादित करें। हर बदलाव को सत्यापित करें।</em></p>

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

> **व्युत्पन्न अनुवाद सूचना:** यह दस्तावेज़ अंग्रेजी मूल [`README.md`](../../../README.md) का व्युत्पन्न अनुवाद है। किसी भी अंतर की स्थिति में अंग्रेजी संस्करण मान्य होगा। भाषा नीति: [`docs/i18n/README.md`](../README.md)।
>
> **प्री-रिलीज़ सूचना:** `package.json` वर्तमान में `"private": true` (`version: 0.1.0`) है, और अभी तक कोई release tag प्रकाशित नहीं हुआ है। कृपया SKE का उपयोग स्थानीय क्लोन या स्थानीय tarball (`npm pack`) से करें।

---

## समस्या — SKE क्यों मौजूद है

AI कोडिंग एजेंट्स तेज़ी से कोड लिख सकते हैं, लेकिन जब आसपास की इंजीनियरिंग संरचना अनुपस्थित होती है तब सॉफ्टवेयर प्रोजेक्ट्स फिर भी विफल हो जाते हैं:

1. **बिखरा हुआ प्रोजेक्ट संदर्भ** — निर्णय, आर्किटेक्चर सीमाएँ और परंपराएँ चैट, इश्यूज़ और अस्थायी नोट्स में फैली रहती हैं।
2. **असंरचित योजना** — स्पष्ट स्कोप, non-goals या अवरोधक प्रश्नों के समाधान के बिना सीधे प्रॉम्प्ट से काम शुरू हो जाता है।
3. **असंगत निष्पादन** — अलग-अलग harness और सेशन अलग वर्कफ़्लो अपनाते हैं, जिससे एक ही रिपॉजिटरी में असमान परिणाम मिलते हैं।
4. **कमज़ोर इंजीनियरिंग सीमाएँ** — स्पष्ट अनुमत पथ और जोखिम स्तर के बिना, एजेंट अनजाने में असंबंधित फ़ाइलों या संवेदनशील क्षेत्रों को बदल सकते हैं।
5. **असत्यापित परिणाम** — प्राकृतिक भाषा के सारांश ("टेस्ट पास हो गए") निश्चित जाँच, exit code और जाँचने योग्य साक्ष्य की जगह ले लेते हैं।
6. **विकास की निरंतरता की कमी** — सेशन के बीच संदर्भ खो जाता है, जिससे इंसानों और एजेंट्स के बीच हैंडऑफ़ कमज़ोर हो जाता है।

> **समस्या केवल यह नहीं है कि AI एजेंट्स को अधिक skills की आवश्यकता है। उन्हें काम करने के लिए एक विश्वसनीय इंजीनियरिंग आधार की आवश्यकता है।**

---

## SKE क्या है?

**Starter Kit Everything (SKE)** AI-सहायता प्राप्त सॉफ्टवेयर विकास के लिए एक local-first, harness-neutral इंजीनियरिंग आधार है। यह रिपॉजिटरी संदर्भ, योजना कलाकृतियों, स्कोप सीमाओं और निश्चित सत्यापन गेट्स को आपके प्रोजेक्ट के अंदर साधारण फ़ाइलों में व्यवस्थित करता है।

SKE स्वायत्त AI कोडिंग एजेंट्स का **विकल्प नहीं** है। यह प्रोजेक्ट-स्तरीय संरचना, गार्डरेल्स और सत्यापन उपकरण प्रदान करता है जिनके भीतर डेवलपर्स और AI एजेंट काम करते हैं।

| सिद्धांत | अर्थ |
| :--- | :--- |
| **Local-first** | मुख्य वर्कफ़्लो स्थानीय रूप से साधारण Markdown/JSON फ़ाइलों और Node.js अंतर्निर्मित मॉड्यूल का उपयोग करके चलते हैं। किसी होस्टेड बैकएंड या वेक्टर डेटाबेस की आवश्यकता नहीं है। |
| **Harness-neutral** | `AGENTS.md`, `docs/`, और `.agents/skills/` तटस्थ कोर के रूप में कार्य करते हैं ताकि प्रोजेक्ट नियम दोबारा लिखे बिना AI कोडिंग CLI बदले या मिलाए जा सकें। |
| **Contract-driven** | परिवर्तन स्पष्ट खोज निर्णयों (`.handoff/DISCOVERY.md`), टास्क पैकेट्स (`allowedPaths`, `riskTier`) और रिपॉजिटरी नियमों से बंधे होते हैं। |
| **Verification-oriented** | स्वीकृति असत्यापित एजेंट दावों के बजाय निश्चित कमांड, exit codes और दर्ज किए गए साक्ष्य पर निर्भर करती है। |

---

## इंजीनियरिंग आधार क्यों महत्वपूर्ण है & पूरक इकोसिस्टम

> **बेहतर एजेंट्स और बेहतर skills बेहतर इंजीनियरिंग आधार की आवश्यकता को समाप्त नहीं करते।**

विभिन्न उपकरण AI-सहायता प्राप्त विकास की अलग-अलग परतों को हल करते हैं। SKE को एजेंट फ्रेमवर्क, skill लाइब्रेरी या कोडिंग harness के विकल्प के बजाय **पूरक (complementary)** बनाया गया है:

| परत | उदाहरण | भूमिका |
| :--- | :--- | :--- |
| **Workflow & Agent Toolkits** | [Everything Claude Code (ECC)](https://github.com/affaan-m/ECC), Superpowers | एजेंट के काम करने के तरीके को अनुकूलित करते हैं: पुन: प्रयोज्य वर्कफ़्लो, skills, परंपराएँ और उत्पादकता पैटर्न। |
| **Agent Skills** | `.agents/skills/*/SKILL.md` | दोहराई जा सकने वाली प्रक्रियाओं और डोमेन मार्गदर्शन को पैकेज करते हैं जिनका एजेंट पालन करते हैं। |
| **MCP (Model Context Protocol)** | बाहरी या स्थानीय MCP सर्वर | एजेंट्स को बाहरी टूल्स, दस्तावेज़ीकरण या स्थानीय निश्चित उपयोगिताओं से जोड़ते हैं (SKE `scripts/mcp-server.mjs` में वैकल्पिक स्थानीय stdio MCP सर्वर प्रदान करता है)। |
| **AI Coding Harness** | OpenCode, Claude Code, Codex CLI, Antigravity, omp | डेवलपर वातावरण के भीतर प्रॉम्प्ट चलाता है, संदर्भ पढ़ता है, फ़ाइलें संपादित करता है और कमांड चलाता है। |
| **Project-Level Engineering Foundation** | **SKE** | रिपॉजिटरी के भीतर प्रोजेक्ट-स्तरीय सत्य स्रोत, डिस्कवरी गेट्स, स्कोप-लॉक्ड टास्क कॉन्ट्रैक्ट्स, जोखिम स्तर और निश्चित सत्यापन जाँच निर्धारित करता है। |

---

## मुख्य क्षमताएँ

स्थिति लेबल [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md) में दर्ज वास्तविक रिपॉजिटरी स्थिति के अनुरूप हैं:

| सबसिस्टम | क्या प्रदान करता है | स्थिति |
| :--- | :--- | :--- |
| **Project Intelligence** | `.ske/` में स्थानीय रूप से संग्रहीत निश्चित regex-आधारित इंडेक्सिंग (`scan`), बजटयुक्त पुनर्प्राप्ति (`context`), रिवर्स-डिपेंडेंसी प्रभाव (`impact`) और ब्राउनफील्ड निरीक्षण (`adopt`)। भाषा एडेप्टर JS/TS, Python, Go, Rust, C/C++ और जेनेरिक फ़ाइलों को कवर करते हैं (पूर्ण AST पार्सर नहीं)। | `Implemented` (मल्टी-लैंग्वेज एडेप्टर्स और robotics पैक आंशिक) |
| **Context Engineering** | तटस्थ कैनोनिकल एंट्रीपॉइंट (`AGENTS.md`), बजटयुक्त कोर फ़ाइलें, क्रॉस-सेशन स्थिति `.handoff/STATE.md`, और `ske sync` द्वारा सिंक होने वाला कैनोनिकल स्किल होम `.agents/skills/`। | `Implemented` |
| **Planning & Contracts** | प्री-फ्लाइट डिस्कवरी गेट (`ske preflight` द्वारा `.handoff/DISCOVERY.md`), टास्क पैकेट स्कीमा (`docs/schemas/task-packet.schema.json`), और ड्राफ्ट-ओनली रिलीज़ नोट्स (`ske release-prep`)। | `Implemented` |
| **Governance & Safety** | स्कोप प्रवर्तन, संरक्षित ब्रांच जाँच, जोखिम स्तर `A`/`B`/`C`/`D` (`ske guard`), सीक्रेट स्कैनिंग (`ske secret-scan`), और CLI पार्सर्स पर प्रॉम्प्ट-इंजेक्शन सुरक्षा। | `Implemented` |
| **Execution Control** | चयनात्मक स्टार्टर इंस्टॉलर (`ske init`), `ske sync`/`ske upgrade` सुरक्षा जाँच, पृथक git worktree टेस्ट रनर (`ske e2e`), और स्थानीय stdio MCP सर्वर (`ske mcp`, 6 टूल्स)। | `Implemented` |
| **Verification & Evidence** | टेम्पलेट/प्रोजेक्ट वैलिडेटर (`ske check`), स्टैटिक हाइजीन ऑडिट (`ske audit` — आंशिक, regex-आधारित उम्मीदवार), क्रॉस-harness अनुरूपता सूट, और वास्तविक एजेंट बेंचमार्क प्रोटोकॉल (`docs/benchmarks/wave5b-protocol.md`)। | `Implemented` (audit आंशिक; वास्तविक LLM बेंचमार्क `Unverified`; सार्वजनिक npm रिलीज़ `Planned`) |

> नोट: फीचर-स्तरीय वर्गीकरण में `Implemented`, `Experimental`, `Unverified`, और `Planned` शामिल हैं (विस्तृत तालिका और सीमाओं के लिए [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md) देखें)।

---

## SKE कैसे काम करता है

```mermaid
flowchart LR
    A["Project Understanding<br/>(scan, context, DISCOVERY.md)"] --> B["Planning & Task Contract<br/>(preflight, TaskPacket)"]
    B --> C["Controlled Execution<br/>(AI Agent inside Harness)"]
    C --> D["Deterministic Verification & Evidence<br/>(guard, secret-scan, audit, e2e)"]
    D --> E["Human Decision<br/>(Review, Merge, or Iterate)"]
```

- **AI एजेंट्स** आपके चुने हुए harness के अंदर तर्क, अन्वेषण और कोड लेखन करते रहते हैं।
- **SKE** उस कार्य के चारों ओर संरचित प्रोजेक्ट स्थिति, टास्क सीमाएँ और निश्चित CLI गेट्स प्रदान करता है।
- **इंसान** डिस्कवरी निर्णयों, पुल रिक्वेस्ट्स, मर्ज और रिलीज़ पर अंतिम स्वीकृति रखते हैं। SKE पूर्ण स्वायत्त डिलीवरी का दावा नहीं करता।

---

## प्रोजेक्ट जीवनचक्र (लक्ष्य वर्कफ़्लो)

SKE निम्नलिखित लक्ष्य वर्कफ़्लो के लिए **डिज़ाइन किया गया है**:

| चरण | लक्ष्य वर्कफ़्लो | मुख्य SKE कलाकृतियाँ / कमांड |
| :--- | :--- | :--- |
| **Greenfield** | कोडिंग शुरू करने से पहले एक नए विचार को संरचित स्टार्टर रिपॉजिटरी में बदलें। | `ske init --preset minimal\|standard\|robotics`, `.handoff/DISCOVERY.md`, `ske preflight` |
| **MVP to Production** | प्रोटोटाइप के परिपक्व होने पर सख्त कॉन्ट्रैक्ट्स, सीक्रेट स्कैनिंग, ऑडिट, पृथक E2E जाँच और ड्राफ्ट रिलीज़ तैयारी जोड़ें। | `TaskPacket`, `ske guard`, `ske secret-scan`, `ske audit`, `ske e2e`, `ske release-prep` |
| **Brownfield / Existing Production** | मौजूदा codebase में क्रमिक रूप से संरचित इंडेक्सिंग और तत्परता जाँच अपनाएँ। | `ske adopt`, `ske scan`, `ske context`, `ske impact` |

ये लक्ष्य वर्कफ़्लो हैं, न कि यह गारंटी कि हर प्रोडक्शन वातावरण अपने-आप पूरी तरह कवर है।

---

## प्लेटफॉर्म और रनटाइम संगतता

- **रनटाइम:** Node.js `>= 18`
- **मॉड्यूल सिस्टम:** शुद्ध ESM (`"type": "module"`)
- **निर्भरताएँ:** शून्य रनटाइम और शून्य dev निर्भरताएँ

नीचे दी गई OS CI स्थिति नवीनतम `main` वर्कफ़्लो रन ([`52354396665`](https://github.com/kazanaruishere-max/starter-kit-everything/actions/runs/52354396665), commit `06e5512`) को दर्शाती है:

| OS | `ske-check` | `fresh-install-smoke` | `example-cli-todo` | स्थिति |
| :--- | :--- | :--- | :--- | :--- |
| **Linux / Ubuntu** (`ubuntu-latest`) | Pass | Pass | Pass | `Verified CI` |
| **Windows** (`windows-latest`) | Pass | Pass | Pass | `Verified CI` |
| **macOS** (`macos-latest`) | Runner not acquired (15m capacity timeout) | Runner not acquired (15m capacity timeout) | Pass | `Pending final CI confirmation` |

---

## AI Harness संगतता

[`tests/harness-conformance.test.mjs`](../../../tests/harness-conformance.test.mjs), [`docs/harnesses.md`](../../../docs/harnesses.md), और [`docs/harnesses/capability-matrix.md`](../../../docs/harnesses/capability-matrix.md) पर आधारित:

| Harness | एंट्री फ़ाइल | संगतता स्थिति |
| :--- | :--- | :--- |
| **OpenCode** | `AGENTS.md` + `opencode.json` | `Structural conformance` |
| **Claude Code** | `CLAUDE.md` -> `AGENTS.md` | `Structural conformance` |
| **Codex CLI** | `AGENTS.md` | `Structural conformance` |
| **omp** | `AGENTS.md` / `CLAUDE.md` | `Structural conformance` |
| **Antigravity** | `AGENTS.md` / `GEMINI.md` | `Limited live-tested (6/6 MCP tools)` |
| **Generic** | `AGENTS.md` | `Fallback conformance` |

> **महत्वपूर्ण:** *संरचनात्मक अनुरूपता (Structural conformance) का अर्थ पूर्ण लाइव रनटाइम संगतता या नेटिव अनुमति प्रवर्तन नहीं है।* लाइव MCP क्लाइंट परीक्षण केवल Antigravity CLI पर दर्ज किया गया है (`ske-mcp_ske`, 6/6 टूल्स; `approveTierC: true` अस्वीकृत)। [`docs/benchmarks/e2e-validation-plan.md`](../../../docs/benchmarks/e2e-validation-plan.md) देखें।

---

## त्वरित शुरुआत और पहला रन अनुभव

### पूर्वपेक्षाएँ

- **Node.js >= 18**
- **git**
- वैकल्पिक: **gitleaks** (व्यापक सीक्रेट-स्कैनिंग कवरेज के लिए अनुशंसित; अन्यथा `ske secret-scan` अंतर्निर्मित Node regex नियमों का उपयोग करता है)

### स्थानीय इंस्टॉलेशन / उपयोग (`"private": true`)

चूँकि `package.json` वर्तमान में `"private": true` है, SKE अभी सार्वजनिक npm पैकेज के रूप में प्रकाशित **नहीं** है। इसे स्थानीय क्लोन या `npm pack` से बने स्थानीय tarball से उपयोग करें:

```bash
git clone https://github.com/kazanaruishere-max/starter-kit-everything.git
cd starter-kit-everything

# वैकल्पिक: स्थानीय tarball की जाँच करें
npm pack --dry-run
```

### मुख्य CLI वर्कफ़्लो

```bash
# 1. लक्ष्य प्रोजेक्ट में स्टार्टर फ़ाइलें इनिशियलाइज़ करें (प्रीसेट: minimal | standard | robotics)
node scripts/ske.mjs init ../my-app --preset standard

# 2. रिपॉजिटरी संरचना सत्यापित करें (mode=project या mode=template स्वतः पहचान)
node scripts/ske.mjs check ../my-app

# 3. प्री-फ्लाइट डिस्कवरी गेट जाँचें
node scripts/ske.mjs preflight --root ../my-app

# 4. TaskPacket स्कोप, ब्रांच सुरक्षा और जोखिम स्तर लागू करें (camelCase स्कीमा)
node scripts/ske.mjs guard --packet ./task-packet.json --root ../my-app

# 5. सीक्रेट स्कैन करें और read-only हाइजीन ऑडिट चलाएँ
node scripts/ske.mjs secret-scan --root ../my-app
node scripts/ske.mjs audit --root ../my-app

# 6. ड्राफ्ट-ओनली, डिफ़ॉल्ट रूप से read-only रिलीज़ नोट्स जनरेटर
node scripts/ske.mjs release-prep --tag v0.1.0-beta.1
```

पहले रन के महत्वपूर्ण नोट्स:
- **नए इनिशियलाइज़ किए गए प्रोजेक्ट पर `ske preflight` जानबूझकर `BLOCKED` के साथ बाहर निकलता है।** स्टार्टर `.handoff/DISCOVERY.md` में तीन `HIGH`-प्रभाव वाले प्रश्न (`D-001`–`D-003`) `open` / `TBD` के रूप में होते हैं। कार्यान्वयन शुरू करने से पहले उन्हें ठोस निर्णयों के साथ उत्तर दें।
- **`ske guard` को `camelCase` कुंजियों वाला JSON `TaskPacket` चाहिए** (`id`, `objective`, `baseCommit`, `status`, `dependencies`, `allowedPaths`, `forbiddenPaths`, `riskTier`, `acceptanceCriteria`, `verificationCommands`) जैसा कि [`docs/schemas/task-packet.schema.json`](../../../docs/schemas/task-packet.schema.json) में परिभाषित है। Markdown पैकेट वर्कफ़्लो के लिए [`docs/project/task-packet-template.md`](../../../docs/project/task-packet-template.md) देखें।
- **`ske audit` केवल पढ़ने योग्य (read-only) है** और स्टैटिक regex-आधारित `candidate` निष्कर्ष रिपोर्ट करता है (पूर्ण dead-code निर्णय नहीं)।
- **`ske release-prep` ड्राफ्ट-ओनली और डिफ़ॉल्ट रूप से read-only है।** यह कभी भी `git tag`, `git commit`, `git push`, या `npm publish` नहीं चलाता।

---

## उदाहरण / डेमो

CI में Linux, Windows और macOS पर सत्यापित एक चलाने योग्य Python CLI उदाहरण के लिए [`examples/cli-todo`](../../../examples/cli-todo) देखें।

---

## सुरक्षा, विश्वसनीयता और इंजीनियरिंग गुणवत्ता

इस रिपॉजिटरी में लागू और परीक्षित सुरक्षाएँ:

- **पाथ नियंत्रण और symlink सुरक्षा:** लक्ष्य/रूट निर्देशिकाओं के बाहर path traversal और symlink/junction पलायन से बचाव (`init`, `preflight`, `guard`, `secret-scan`, `scan`)।
- **CLI पार्सर्स पर प्रॉम्प्ट-इंजेक्शन सुरक्षा:** `preflight` HTML टिप्पणियाँ हटाता है और इंजेक्ट किए गए टेक्स्ट के बीच टेबल हेडर सुरक्षित रखता है; `guard` traversal या पूर्ण पथ वाले `allowedPaths` को अस्वीकार करता है।
- **परमाणु लेखन (atomic writes) और सुरक्षित अपडेट:** `writeFileAtomic` (अस्थायी फ़ाइल + rename), dirty-state/खराब कैश सहनशीलता, और सुरक्षित `ske sync`/`ske upgrade` जो `--force` के बिना स्थानीय संशोधनों को सुरक्षित रखते हैं।
- **Read-only ऑडिट और ड्राफ्ट-ओनली रिलीज़ तैयारी:** `audit` उपयोगकर्ता स्रोत फ़ाइलों को नहीं बदलता; `release-prep` डिफ़ॉल्ट रूप से stdout पूर्वावलोकन देता है और `--force` के बिना ओवरराइट नहीं करता।
- **सप्लाई-चेन और CI स्वच्छता:** `package.json` में शून्य रनटाइम/dev निर्भरताएँ; CI में `permissions: contents: read`, SHA-pinned Actions, fail-closed `gitleaks` SHA-256 चेकसम सत्यापन और क्रॉस-OS fresh-install स्मोक जाँच।

**स्पष्ट सीमाएँ:**
- ये नियंत्रण निश्चित CLI गेट्स और विशिष्ट इनपुट सीमाओं को कवर करते हैं।
- ये CLI गेट्स के बाहर दुर्भावनापूर्ण LLM तर्क, समझौता किए गए डेवलपर वातावरण, फ़ाइलसिस्टम रेस कंडीशन (TOCTOU) या पावर-लॉस टिकाऊपन के विरुद्ध पूर्ण सुरक्षा की गारंटी **नहीं** देते।
- सुरक्षा कमजोरियों की रिपोर्ट [`SECURITY.md`](../../../SECURITY.md) के अनुसार करें।

---

## बेंचमार्क और साक्ष्य

- प्रोटोकॉल: [`docs/benchmarks/wave5b-protocol.md`](../../../docs/benchmarks/wave5b-protocol.md)
- परिणाम: [`docs/benchmarks/wave5b-results.md`](../../../docs/benchmarks/wave5b-results.md)

वास्तविक फ्रेश-कॉन्टेक्स्ट LLM बेंचमार्क रन (Group A vs Group C) वर्तमान में **`UNVERIFIED` / `PENDING`** हैं। जब तक कच्चे सेशन ट्रांसक्रिप्ट `wave5b-results.md` में दर्ज नहीं हो जाते, तब तक टोकन बचत प्रतिशत या हैलुसिनेशन में कमी का कोई दावा नहीं किया जाता।

---

## रोडमैप

| चरण | फोकस | स्थिति |
| :--- | :--- | :--- |
| **`v0.1.0-beta.1`** | बीटा दस्तावेज़ीकरण, क्रॉस-OS CI स्थिरता (macOS रनर पुष्टि सहित), Wave 5B वास्तविक एजेंट बेंचमार्क निष्पादन और मैनुअल लाइव harness जाँच। | तैयारी में (टैग अभी प्रकाशित नहीं) |
| **`v0.2+`** | अतिरिक्त harnesses पर लाइव सत्यापन, भाषा एडेप्टर की सटीकता में सुधार और `AGENTS.md` न पढ़ने वाले harnesses के लिए वैकल्पिक सत्यापित एडेप्टर्स। | `Planned` |
| **`v1.0.0`** | स्थिर CLI/स्कीमा कॉन्ट्रैक्ट्स, सत्यापित वास्तविक एजेंट बेंचमार्क और मेंटेनर-अनुमोदित सार्वजनिक रिलीज़ वर्कफ़्लो। | `Planned` |

प्रत्येक फीचर की विस्तृत स्थिति: [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md)।

---

## दस्तावेज़ीकरण, योगदान, लाइसेंस और श्रेय

### मुख्य दस्तावेज़

- [`docs/project/architecture.md`](../../../docs/project/architecture.md) — सिस्टम आर्किटेक्चर अवलोकन
- [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md) — प्रति फीचर ईमानदार स्थिति और सीमाएँ
- [`docs/harnesses.md`](../../../docs/harnesses.md) & [`docs/harnesses/capability-matrix.md`](../../../docs/harnesses/capability-matrix.md) — harness मैट्रिक्स और अनुमति स्थिति
- [`docs/mcp.md`](../../../docs/mcp.md) — ऑप्ट-इन MCP सर्वर सेटअप और सुरक्षा नियम
- [`docs/project/discovery-template.md`](../../../docs/project/discovery-template.md) — प्री-फ्लाइट डिस्कवरी टेम्पलेट
- [`docs/project/task-packet-template.md`](../../../docs/project/task-packet-template.md) — टास्क पैकेट टेम्पलेट
- [`docs/benchmarks/wave5b-protocol.md`](../../../docs/benchmarks/wave5b-protocol.md) — मिनी बेंचमार्क प्रोटोकॉल
- [`docs/i18n/README.md`](../README.md) — i18n नीति (अंग्रेजी मुख्य मानक है)
- [`CONTRIBUTING.md`](../../../CONTRIBUTING.md) — योगदान दिशानिर्देश
- [`CHANGELOG.md`](../../../CHANGELOG.md) — रिपॉजिटरी चेंजलॉग
- [`SECURITY.md`](../../../SECURITY.md) — सुरक्षा रिपोर्टिंग नीति

### लाइसेंस और श्रेय

Starter Kit Everything (SKE) `kazanaru` (`kazanaruishere-max`) द्वारा अनुरक्षित एक first-party प्रोजेक्ट है, जो **MIT License** के अंतर्गत जारी किया गया है। स्वामित्व और स्रोत विवरण के लिए [`LICENSE`](../../../LICENSE) और [`NOTICE.md`](../../../NOTICE.md) देखें।
