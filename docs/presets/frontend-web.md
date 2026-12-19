# Preset: frontend-web

- **Use when:** deliverable is browser-only UI: SPA, marketing site, dashboard, static site.
- **Default stack (preference; confirm with operator):** TypeScript + React/Vite or Next.js static export; alternatives: Vue/Nuxt, Svelte/SvelteKit, Astro, plain HTML/CSS/JS. Testing: Vitest + Testing Library + Playwright; lint: ESLint (or Biome).
- **Verify commands (confirm existence first):**
  ```powershell
  <pm> run lint
  npx tsc --noEmit
  <pm> run test -- --run
  <pm> run build
  npx playwright test   # only if e2e is configured
  git diff --check
  ```
- **Lint/typecheck:** strict TS; accessibility lint rules (e.g. eslint-plugin-jsx-a11y) where the stack allows.
- **Conventions:** components in `src/components`, pages/routes in `src/pages` or `src/app`, shared state in `src/state`, API clients in `src/api`. No secrets in client code or build-time public env. Keep logic pure and testable outside components.
- **Add to invariants:** keyboard/focus accessibility for interactive controls; Core Web Vitals budget if given during intake; deterministic component tests; no live network calls in unit tests.
- **Ownership seeds:** `src/components/**`, `src/app/**` or `src/pages/**`, `src/api/**`, `src/state/**`, `tests/**`.
- **Notes:** visual baseline tests (screenshots) only if the operator wants them; otherwise functional assertions over pixel tests.
