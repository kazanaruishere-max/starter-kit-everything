---
derived_from: README.md
lang: hi
synced_rev: v0.2.0
---

# Starter Kit Everything (SKE) — हिन्दी

> **Status: Outdated stub (`v0.2.0`).** This file has not been updated past `v0.2.0`. For current documentation, read [`README.md`](../../../README.md) (English) or [`docs/i18n/id/README.md`](../id/README.md) (Indonesian).

> **नोट:** यह `v0.2.0` का संक्षिप्त व्युत्पन्न सारांश है। पूर्ण और आधिकारिक स्रोत अंग्रेज़ी [`README.md`](../../../README.md) है। अनुवाद नीति: [`docs/i18n/README.md`](../README.md)।
> **वितरण:** `package.json` अभी `"private": true` (`version: 0.2.0`) है। SKE को एक केंद्रीय फ़ोल्डर (`npm link`) या `.tgz` टारबॉल से लोकली इंस्टॉल करें।

SKE एक हल्का प्रोजेक्ट-स्तरीय इंजीनियरिंग हार्नेस है जो **Developer ↔ SKE ↔ AI Agent** को जोड़कर greenfield और brownfield प्रोजेक्ट को संरचित और सत्यापन योग्य रखता है।

## 3 चरणों में त्वरित शुरुआत

1. **SKE एक बार इंस्टॉल करें:** `git clone https://github.com/kazanaruishere-max/starter-kit-everything.git ~/Tools/starter-kit-everything && cd ~/Tools/starter-kit-everything && npm link`
2. **अपना प्रोजेक्ट इनिशियलाइज़ करें:** `ske init --mode local --profile standard` (`--mode local` `.git/info/exclude` का उपयोग करता है; `--mode team` टीम के साथ साझा करने हेतु)।
3. **अपने AI एजेंट से बात करें:** मौजूदा कोडबेस पर एजेंट A/B/C विकल्प से पहले `ske scan` / `ske adopt` चलाता है; नए प्रोजेक्ट में सीधे A/B/C विकल्प और उपयुक्त प्रोफ़ाइल सुझाता है।

## मुख्य `v0.2.0` विशेषताएँ

- **स्केल प्रोफ़ाइल:** `hackathon`, `standard`, `robotics`.
- **ऑप्ट-इन कैटलॉग (`ske list` / `add` / `remove`):** 6 `skill-pack` और 8 `project-profile` (`web-app`, `mobile-app`, `backend-api`, `deploy-*`, `custom-domain`, `auth-better-auth`).
- **टेम्पलेट:** `docs/project/adr-stack-template.md`, `docs/project/diagram-template.md`, `docs/project/token-log-template.md`.
- **CI/CD व रिलीज़ प्रेप:** `ske ci` (डिफ़ॉल्ट CI + वैकल्पिक मैन्युअल/टैग CD) और `ske release-prep --stage mvp|beta|production` (केवल ड्राफ़्ट)।
- **ईमानदार सीमाएँ:** Markdown निर्देश बाहरी IDE की auto-approve सेटिंग को जबरन लॉक नहीं कर सकते, टोकन लॉगिंग मैन्युअल है, और `gitleaks` वैकल्पिक है।
