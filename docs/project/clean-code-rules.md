# Clean Code & Refactor Standard

Quantitative code quality standards and behavior-preserving refactoring rules. All builders must comply; `verifier` must reject violations.

---

## 1. Hard Quantitative Limits

1. **Function Length**: Maximum **50 lines** per function. Split longer logic into single-purpose helpers.
2. **File Length**: Typically **200–400 lines**, hard maximum **800 lines**.
3. **Nesting Depth**: Maximum **4 indentation levels**. Use early returns / guard clauses.
4. **Zero Dead Code**: No unused functions, variables, or imports.

---

## 2. Language & Linter Standards

Numeric limits in §1 are fixed. Stack-specific linter/type rules are added by `/steer` from the selected `docs/presets/<preset>.md`; until then the baseline below applies:
- **Lint & Format**: Must pass 100% with zero warnings (`ruff`, `eslint`, `clippy -D warnings`, `gofmt`/`go vet`).
- **Strict Typing**: Explicit type annotations on all public functions and interfaces.
- **Immutability**: Prefer immutable DTOs/records (`@dataclass(frozen=True)`, `readonly`, etc.).
- **Zero Silent Error Swallowing**: Never use empty catch blocks (`except: pass`, `_ = err`, production `.unwrap()`). Log or propagate errors explicitly.

---

## 3. Behavior-Preserving Refactor Protocol

1. **Characterization Tests First**: Lock existing behavior with tests before modifying structure.
2. **Parity Check**: All existing tests must pass 100% without weakening assertions.
3. **Commit Separation**: Never mix `refactor:` commits with `feat:` commits.
4. **Scope Isolation**: No drive-by refactoring outside `allowed_paths`. Log out-of-scope improvements as new task packets.

---

## 4. Module Ownership Header

New source files should include a brief top-level responsibility header:

```text
Module: <module.path>
Responsibility: <One-sentence single responsibility>
Owner: <agent-role-or-team>
Tier: A | B | C
```
