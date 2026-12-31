# Contributing Guide (Engineering & Scientific Standards)

This guide complements the root [CONTRIBUTING.md](../CONTRIBUTING.md) with module-level conventions for ChromAI contributors.

## Code Organization Rules

1. **Keep Scientific Math Pure (`src/engine/`)**: Never import React, DOM APIs, `fetch`, or PostgreSQL inside `src/engine/*`. Every mathematical transformation must be deterministic and testable under Node.js (`tsx --test`).
2. **Preserve Raw Analytical Data**: Never mutate `raw.times` or `raw.signals`. Store smoothed traces, baselines, corrected signals, and manual overrides in derived structures.
3. **Use Design System Primitives (`src/components/ui/DesignSystem.tsx`)**: Prefer `MetricTile`, `EmptyStateCard`, `DataSkeleton`, and `ConfirmDialog` for consistent spacing, WCAG AA contrast, and keyboard accessibility across Light/Dark and EN/AR views.
4. **Honest Metrics Only**: Never hardcode fabricated revenue, fake customer counts, or simulated API responses in production/owner views. Distinguish Safe Synthetic Demo Mode (`isDemoMode`) clearly from live PostgreSQL data.

## Pull Request Checklist

- Add or update unit tests in `src/engine/engine.test.ts` or `src/engine/processingEngine.test.ts` for any algorithm change.
- Update relevant documentation in `docs/*.md` and JSDoc headers when adding endpoints, tables, or formulas.
- Run `npm run lint`, `npm run test:all-engine`, and `npm run build` before submitting.
- Verify no credentials, `.env` values, or proprietary lab files are staged.
