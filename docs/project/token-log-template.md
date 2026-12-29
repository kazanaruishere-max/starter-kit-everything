# Session Token Log Template

Manual tracking template for comparing token usage across build sessions. The local SKE CLI does **not** read IDE/harness billing telemetry, so record figures copied from your harness UI, provider dashboard, or session log.

## Recording Rules

- Copy exact counts when available; mark unavailable metrics as `N/A` (never estimate or fabricate).
- Compare `baseline` (without SKE) vs `ske` sessions using similar task scope and model tier.
- Record every retry or rollback honestly so friction shows up in the comparison.

## Session Log

| Date | Project / Task | Mode (`baseline` \| `ske`) | Model Tier (`reasoning` \| `fast`) | Input Tokens | Output Tokens | Cached Tokens | Turns | Retries / Rollbacks | Gate Status (`PASS` \| `FAIL`) | Friction Notes |
| :--- | :--- | :--- | :--- | ---: | ---: | ---: | ---: | ---: | :--- | :--- |
| YYYY-MM-DD | `repo / task-id` | `ske` | `reasoning` | N/A | N/A | N/A | N/A | 0 | `PASS` | Example: clarify `HIGH` option upfront |
| YYYY-MM-DD | `repo / task-id` | `ske` | `fast` | N/A | N/A | N/A | N/A | 0 | `PASS` | Example: clean single-pass `TaskPacket` |
| YYYY-MM-DD | `repo / task-id` | `baseline` | `fast` | N/A | N/A | N/A | N/A | 0 | `FAIL` | Example: missed test command |

## Summary Notes

- **Total comparable sessions:** 0
- **Billing source used:** `<harness UI / provider dashboard / log file>`
- **Key takeaway:** `<short factual observation>`
