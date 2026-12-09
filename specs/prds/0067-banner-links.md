---
id: PRD-0067
title: Bannerlänkar
status: completed
locked: true
created: 2026-12-09
related_adrs:
  - ADR-0083
---

# Bannerlänkar

## Requirements

- En banner kan länka till en intern sida eller extern adress genom det befintliga länkverktyget.
- Länken kan ändras och tas bort i Edit BannerWidget efter Background image och via en kedjeikon efter bildknappen i bannerns verktygsrad.
- Samma sparade länk gäller båda bannerlägena och fungerar vid publicering.
- Befintliga banners utan länk behåller sitt beteende. Redigering ska inte navigera bort från editorn.

## Implementation Notes

- Lokal batch på befintlig gren `codex/fix-richcontent-lists`; inga brancher eller PR:er skapade.
- Delat JSON-kontrakt, länkverktyg, React-rendering och kompatibilitetsmall uppdateras tillsammans. Inga datamigreringar.
- Övriga pågående ändringar i arbetskatalogen bevaras.

## Linked ADRs

- [ADR-0083](../adrs/active/0083-banner-link-contract.md)

## Completion Evidence

- `npm run test:run -- src/widgets/easy-widgets/__tests__/CanonicalWidgetUpdates.test.jsx src/rendering/__tests__/PageRenderer.test.tsx src/rendering/__tests__/registryParity.test.ts`: 241 tester passerar.
- `node --test backend/widget_contracts/tests/contracts.test.mjs`: 10 tester passerar; genererat render-manifest är aktuellt.
- `manage.py test easy_widgets.tests.test_banner_widget` i befintlig backend-image med sanerad källkopia, syntetiska testinställningar och avstängt nätverk: 12 tester passerar.
- Publicerarens riktade `resolves banner picker links`-test passerar. Det täcker tenantkontext, samma sajt, annan sajt, opublicerat mål och extern URL.
- Två riktade Playwright-scenarier passerar: verklig LinkPicker, verktygsrad och sidopanel, spara/ladda om och borttagning; klickyta, textlänkar och tangentbordsfokus vid 1440 och 375 px. Sidopanelens skärmbild granskad.
- Frontendens produktionsbygge, riktad ESLint, publicerarens typkontroll och specs-validering passerar. Inga breda sviter eller extern CI körda; ingen PR, push eller deploy ingår i denna batch.

## Review and merge evidence

- Banner-only changes are isolated from the unrelated dirty checkout in a temporary Git index based on main; the source checkout and its other work remain in place.
- Review found a missing frozen contract revision: exactly 12 expected link/schema/UI/catalog differences were captured through the actual offline Django adapter and checked against Node. The known Headline alias issue and the 51 input cases remain unchanged.
- Import sorting was corrected with the same Black 25.11.0 / isort / flake8 checks used by CI.
- Independent P0–P3 review found no runtime defects. The isolated rendering/editor gate passed 426 tests, and all 43 publisher model tests, publisher lint/typecheck and frontend build/lint passed. Full CI is required for shared widget changes.
