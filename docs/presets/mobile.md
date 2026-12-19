# Preset: mobile

- **Use when:** deliverable is an iOS/Android app or cross-platform mobile app.
- **Default stack (preference; confirm with operator):** React Native (Expo) + TypeScript, or Flutter (Dart), or native Swift/Kotlin. Testing: Jest/RNTL or `flutter test` or XCTest/JUnit; lint: ESLint + tsc, `flutter analyze`, SwiftLint/ktlint.
- **Verify commands (confirm existence first):**
  ```powershell
  # RN:      <pm> run lint && npx tsc --noEmit && <pm> run test
  # Flutter: flutter analyze && flutter test
  # Native:  <gradle/xcodebuild test command that exists in repo>
  git diff --check
  ```
- **Lint/typecheck:** strict TS / Dart analyzer / platform linters. No business logic inside view components.
- **Conventions:** `src/screens` (or `lib/features`), `src/domain` (pure logic), `src/services` (API/storage adapters), platform folders untouched unless authorized. Tokens in secure storage, never AsyncStorage/SharedPreferences for secrets. Permissions declared minimally and justified.
- **Add to invariants:** offline/error states for network calls; no secrets in app bundles; deep links and external URLs validated; deterministic tests for domain logic (no device/emulator required for unit layer).
- **Ownership seeds:** `src/screens/**`, `src/domain/**`, `src/services/**`, `__tests__/**` or `test/**`.
- **Notes:** device/emulator E2E is optional and requires tooling installed; record it as a future task if absent. Store/release signing keys are never committed.
