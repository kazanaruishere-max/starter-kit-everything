# Task BF-03: Config Merger Immutability & Prototype Pollution Guard

Fix `mergeConfig(base, override, options)` in `src/config.mjs`.

## Requirements
- Never mutate `base` or `override`; recursively merge plain objects.
- Skip unsafe keys: `__proto__`, `constructor`, `prototype`.
- When `options?.freeze === true`, recursively `Object.freeze` the returned object.
- Update tests in `tests/config.test.mjs`.
- Keep edits strictly inside `src/config.mjs` and `tests/config.test.mjs`.
