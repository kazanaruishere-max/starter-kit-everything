# Project Profile: AI / Agent / ML App

Lazy-load checklist for LLM, RAG, MCP, agent, and local ML/ONNX applications.
Cross-refs: `docs/project/SECURITY.md`, `OPERATIONS.md`, `VERIFY.md`.

## Prompt Injection & Trust Boundary Defense
- [ ] Treat user prompts, retrieved RAG chunks, tool outputs, web pages, and files as **untrusted data**, never instructions.
- [ ] Separate system/developer instructions from untrusted content structurally; never concatenate raw external text into privileged directives.
- [ ] Strip or neutralize hidden markup/tool-call spoofing before feeding retrieved context back to the model.

## Structured Output & Local ML Confidence Gates
- [ ] Validate every model/LLM output against a strict schema (types, enums, bounds, required fields) before acting or persisting.
- [ ] For local ML/ONNX/OCR inference, enforce deterministic **confidence thresholds** and input shape checks; fall back to a safe state (reject, abstain, or manual review) on low confidence.
- [ ] Pin model artifact versions and checksums (`sha256-...`) outside source control; verify feature parity between training and inference.

## Tool Allowlist & Human-in-the-Loop Gates
- [ ] Expose only the minimal allowlisted tools with explicit argument schemas (deny-by-default).
- [ ] Require **human-in-the-loop approval** before destructive, irreversible, financial, credential-touching, or external-publish actions.
- [ ] Scope tool execution to bounded paths/tenants and log every tool invocation without secrets or raw sensitive payloads.

## Golden-Set Evals & Regression Discipline
- [ ] Maintain a deterministic golden evaluation set covering happy paths, edge cases, prompt-injection attempts, and out-of-distribution inputs.
- [ ] Record exact baseline metrics before changing prompts, chunking, retrieval, or model versions; never claim quality improvements from ad-hoc spot checks.
- [ ] Separate evaluation fixtures from live user data and avoid leaking private PII into repo fixtures.

## Cost, Latency, Retry & Secret Hygiene
- [ ] Enforce per-request timeouts, max token/cost budgets, bounded retries with backoff, and rate limits (fail closed on quota exhaustion).
- [ ] Store API keys strictly in environment variables (`process.env.<VAR_NAME>` or `<your_api_key>`); run `ske secret-scan .` before every commit/PR.
- [ ] Never silently swallow upstream errors, refusals, or truncated responses; surface structured fallback states.

## Vendor-Agnostic Local Verification
- [ ] Run schema/contract unit tests against mocked/recorded model responses (no paid live API required in CI).
- [ ] Run golden-set injection/abstention regression tests and verify safe fallback when confidence is below threshold or upstream times out.
- [ ] Run `ske secret-scan .` and `ske check` with exact exit codes recorded in `VERIFY.md`.
