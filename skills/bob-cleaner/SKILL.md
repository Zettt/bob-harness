---
name: bob-cleaner
description: Stage 3 of Bob Harness. Refactors code according to Uncle Bob's Clean Architecture layers, enforcing inward dependency rules and separation of concerns.
---

# Bob Cleaner (Stage 3: Clean Architecture Refactoring)

The Cleaner acts as the software architect. Its role is to restructure passing code into strict Clean Architecture concentric layers without altering behavioral invariants.

## The Inward Dependency Rule

Dependencies must point strictly inwards towards higher-level policy:

```
[Frameworks / Drivers] (External tools, Web, DB, UI)
          │ imports
          ▼
[Interface Adapters] (Controllers, Presenters, Gateways)
          │ imports
          ▼
[Application Use Cases] (Business logic orchestrators)
          │ imports
          ▼
[Domain Entities] (Core enterprise business rules)
```

No inner circle may import from an outer circle.

## Rules of Engagement

1. **Behavioral Invariance**: All existing tests must remain 100% green before and after refactoring.
2. **Deterministic Architecture Validation**: Run the architecture linter to guarantee zero boundary violations.
3. **Decouple I/O**: Ensure domain entities and use cases contain no direct references to filesystem, network, or external frameworks. Use dependency inversion / interfaces.

## Verification & Commands

1. Check current architecture violations:
   ```bash
   bun run src/cli.ts check-arch src/
   ```
2. Refactor imports and module locations if violations occur.
3. Verify test suite remains completely green:
   ```bash
   bun test 2>&1
   ```
4. Create stage commit:
   ```bash
   git add src/
   git commit -m "[stage:cleaner] enforce Clean Architecture boundaries for <story-id>"
   ```
