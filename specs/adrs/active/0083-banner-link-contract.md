---
id: ADR-0083
title: Återanvänd bannerlänkens befintliga länkkontrakt
status: accepted
date: 2026-12-09
related_prds:
  - PRD-0067
supersedes: []
superseded_by: []
---

# Återanvänd bannerlänkens befintliga länkkontrakt

## Decision

Lagra ett valfritt `link`-objekt i BannerConfig med det befintliga LinkField/LinkPicker-formatet. Sidopanelen använder LinkInput utan separat textetikett eller aktiv-reglage; verktygsradens kedjeikon öppnar LinkPicker med samma sid- och sajtkontext. Befintligt val att öppna i ny flik bevaras när målet ändras.

Rendera en separat, utsträckt ankarlänk över bannern. Länkar i riktext behåller sina mål och ligger över bannerlänken; inga ankarlänkar nästlas. Anpassad komponentmarkup får motsvarande länk runt sitt innehåll. Editorn visar inga navigerande bannerlänkar. Förhandsvisning följer den befintliga navigeringsspärren.

Publiceraren återanvänder sin tenant-avgränsade upplösning av sidreferenser, inklusive andra sajter och opublicerade mål. Den avstängda Django-renderingen uppdateras endast för kontraktskompatibilitet. Osäkra URL-scheman ger ingen klickbar banner.

## Links

- [PRD-0067](../../prds/0067-banner-links.md)
