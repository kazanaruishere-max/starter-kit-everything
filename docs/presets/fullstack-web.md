# Preset: fullstack-web

- **Use when:** deliverable is a web app with UI and server-side logic (SSR/SSG, API routes, database, auth).
- **Default stack (preference; confirm with operator):** TypeScript, Next.js (App Router) or operator's framework, Node runtime, Tailwind CSS, Postgres with Prisma/Drizzle, Vitest + Playwright. Alternatives: Remix/React Router, SvelteKit, Nuxt, Astro + islands.
- **Verify commands (confirm these scripts exist in `package.json` first):**
  ```powershell
  <package-manager> install --frozen-lockfile   # only if a lockfile exists
  <pm> run lint
  npx tsc --noEmit
  <pm> run test -- --run
  <pm> run build
  npx playwright test
  git diff --check
  ```
- **Lint/typecheck:** ESLint + framework TypeScript config (strict). No `any` at API boundaries.
- **Conventions:** UI components in `src/components`; server/domain logic in `src/server` or `src/lib/domain`; route handlers validate request input with a schema (e.g. zod) at the boundary; DB access behind repository modules; secrets only via env vars (never in client bundles).
- **Add to invariants:** request timeout, max request body size, auth/session rules on every non-public route, no secrets in `NEXT_PUBLIC_*`/client code, deterministic tests (mock network/DB).
- **Ownership seeds:** `src/app/**` (UI/router), `src/server/**` (domain/use-cases), `src/lib/db/**` (adapters), `tests/**` (unit/integration), `e2e/**` (Playwright).
- **Notes:** rendering strategy, caching, and auth provider are architecture decisions -> record in stack ADR / `/plan`. Playwright runs only after browser deps exist; otherwise list it as a future task, not an acceptance command.
