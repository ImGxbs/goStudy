# Production Board

Snapshot: 2026-12-31. Process: [PRODUCTION-PROCESS.md](PRODUCTION-PROCESS.md).
Muse is commander; specialist agents report to Muse and advance only after
commander approval. Gabriel remains final authority for product choices and
for push, build and release.

## Current baseline

- Published version: 0.4.
- Latest reported pushed head: `92d35ec` (Meus dados, clear-local-bank,
  CEFET-MG exam-opening and figure-resolver corrections; content pack v4).
- Emergency build/release: judged correct by Gabriel, **not authorized yet**;
  name still open between 0.4.1 and 0.4.0.1.
- No agent may build or release from this board alone.

## Active fronts

| Front | Current gate | Responsible agent | Next decision / evidence |
|---|---|---|---|
| Meus dados + clear local bank + CEFET-MG figures | G6 device verdict | QA and device evidence | Gabriel tests in Expo Go: Meus dados, clear bank, open CEFET-MG exam with figures |
| Emergency release readiness | G1 proposal / G3 Gabriel authorization | Delivery, reviewed by QA | Commander-approved checklist of what only a build fixes; Gabriel authorizes name, build and release separately |
| Meu material redesign | G1 proposal | UX, design and accessibility | Gabriel chooses or merges sketches; merged sketch shown before implementation |
| External ETEC-vestibulinho user retest | G6 device verdict | Product and scope | Confirm Fixação loads/fills, simulados do not repeat, official questions dominate |
| Signing-key and OTA-key backup completion | G0 intake | Architecture and data | Gabriel confirms second backup location; values never enter docs or repository |
| Production-process adoption | G2 commander review | Muse commander | Specialist audits of product, UX, content, architecture, QA and delivery return; Muse consolidates conflicts |

## Blocked / not authorized

- Emergency APK build and release: blocked until Gabriel authorizes.
- New board extraction: one board at a time, only after the current board's
  device approval and Gabriel's choice of the next board.
- Bulk precomputed explanations: deferred to later versions; must not consume
  Gabriel's Muse tokens.
- Any push: only the exact tested scope Gabriel authorizes.

## Gate log

- 2026-12-31 — Gabriel ordered the commander/specialist-agent production
  process adopted for goStudy. Muse recorded the process and board, and
  assigned read-only specialist audits before any new construction.
