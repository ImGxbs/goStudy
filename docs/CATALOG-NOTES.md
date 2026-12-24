# Catalog notes — curated subjects/modules + automation-first setup

Pre-Stage 8 step (2026-12-21), at Gabriel's direction: the app
provides subjects already separated into modules, like course
platforms (Descomplica / Estratégia style organization), so the
user picks a track/subject and gets a ready module structure
instead of creating everything manually. Gabriel reinforced:
avoid the user doing everything manually; tabs should become
useful immediately after adding from the catalog.

## Inventory (catalog version 1, in code, no server)

- **5 tracks**: ENEM (14 subjects), Vestibulares (13), Concursos
  (10), Ensino Médio (13), Ensino Fundamental — anos finais (7).
- **29 unique subjects, 125 modules**, each module with 1–4
  subtopics, ordered as a learning path.
- School subjects: Matemática, Física, Química, Biologia,
  Português, Literatura, Redação, História, Geografia, Filosofia,
  Sociologia, Inglês, Espanhol, Artes.
- Concursos adds: Direito Constitucional, Direito Administrativo,
  Direito Penal, Direito Civil, Raciocínio Lógico, Informática,
  Atualidades, Administração, Contabilidade.
- Ensino Fundamental has level-appropriate variants (Português,
  Matemática, Ciências, História, Geografia, Inglês, Artes).

## Curriculum basis / originality

Module structure follows the Brazilian national curriculum areas
(BNCC) and the ENEM reference matrix areas (Linguagens, Ciências
Humanas, Ciências da Natureza, Matemática + Redação); concursos
subjects reflect the most common subjects in public-exam notices
(editais). Topic names are factual curriculum structure written
for this app — no proprietary syllabus text, sequencing copy, or
branding from Descomplica, Estratégia, or any course platform.
Catalog names are bilingual data (pt-BR primary, en-US), parity
tested; UI copy goes through i18n as usual.

## UX flow

- **Estudar hub → "Catálogo de matérias"** card + **Home shortcut**
  (first shortcut; featured rotation includes catalog and
  prioritizes it when the profile has no subjects).
- Browse track cards → subject cards (added/partial state shown)
  → module list preview with subtopics; diacritics-insensitive
  catalog search across tracks/subjects/modules/subtopics.
- Add whole track, one subject, or selected modules only.
- Empty profile: Home featured + Study empty state point to the
  catalog first.

## Add / merge behavior

- Adding copies structure into normal Subject/Topic entities in
  the active profile (names in the active UI locale, module order
  as sortOrder), in **one transaction**. Catalog itself is app
  content: not exported; added subjects/topics travel in
  `.studyprofile` like any user data. No schema/format change.
- **Dedup/merge**: existing subject matched by normalized name in
  either locale is reused; modules already present as root topics
  are skipped (missing subtopics still added); nothing duplicates
  silently — the result message reports created counts, or that
  everything already existed.

## Automation-first ("Montar meu estudo")

After any catalog add, an optional setup card offers one-tap
steps, each skippable, none flooding the profile:

1. **Descobrir aulas dos primeiros módulos** — deep-links to
   keyless lesson discovery prefilled with subject + first module
   (query, subject and topic preselected when present);
   preview/confirm before saving stays mandatory.
2. **Buscar questões do ENEM** — question discovery prefilled
   (ENEM source, discipline mapped from the subject, keyword =
   module, subject preselected); preview-before-save unchanged.
3. **Gerar flashcards com IA** — AI screen prefilled (free-text
   subject/topic, flashcards kind, keyless provider default);
   validation + preview unchanged.
4. **Criar plano de estudos inicial** — starter agenda tasks from
   module order (round-robin across subjects, one 50-min session
   per day at 19:00 starting tomorrow, capped at 14, dedup by
   title) plus a weekly 300-minute goal if none exists. This is
   the only step that writes immediately, and only on explicit
   tap; tasks/goal are normal planning entities (editable/deletable).

Rate limits are respected by design: automation never fires bulk
network requests — each network step opens its existing flow for
one user-confirmed search/generation at a time.

## Tabs useful immediately

- **Estudar**: catalog card first in hub; each root topic/module
  in a subject has "Descobrir aulas deste módulo" prefilled.
- **Praticar**: "Sugerido para suas matérias" card (next module =
  first subject, first module in order) with prefilled ENEM
  questions + AI flashcards actions. Hidden when no subjects/topics.
- **Planejamento**: same suggestion card with starter-plan and
  lesson-discovery actions.
- **Home**: catalog shortcut first; featured prioritizes catalog
  when subjects = 0; rotation includes catalog otherwise.
- Module rows in the catalog itself deep-link to lessons /
  questions / AI prefilled with subject + module.
- Catalog subjects carry ENEM discipline mapping for question
  import (also derived by name in the discovery flow).

## Verification

- Typecheck 8/8, lint 8/8 (incl. no-hardcoded-strings), **230
  tests green** (220 previous + 10 catalog: integrity/unique ids,
  i18n parity, inventory, diacritics search, add plan fresh/merge/
  selected/track, added state, starter-plan round-robin, first
  modules). Note: profile package tests flaked once under full
  parallel turbo load (Argon2 timing) and pass standalone and in
  the normal suite run.
- `expo config` SDK 58.0.0 / `app.studyplatform`;
  `expo export --platform android` succeeded (5.2 MB Hermes).

## Limits

- Not device-verified yet.
- Catalog is structure only (no bundled lessons/questions);
  content comes from discovery/AI/import flows.
- Subject identity is by name: adding Ensino Fundamental
  "Matemática" and ENEM "Matemática" merges into one subject
  (modules combined, deduped) — by design, documented here.
- Next-module suggestion is order-based (first module), not
  progress-aware; Stage 8 intelligence may refine it.
- Starter plan times are a sensible default (19:00, 50 min),
  editable in Planejamento; no reminders are set automatically.

## Device checklist (S24+, Expo Go)

1. Home: catalog shortcut first; featured rotates including
   catalog. Estudar → Catálogo: 5 track cards; search "funcoes"
   (no accent) finds Matemática — Funções.
2. ENEM track → add whole track: subjects/modules appear in
   Estudar → Disciplinas with topic trees; adding again reports
   nothing duplicated.
3. "Montar meu estudo" appears: discover lessons (prefilled,
   keyless), ENEM questions (discipline/keyword prefilled), AI
   flashcards (prefilled), create starter plan → agenda tasks +
   weekly goal in Planejamento; tapping plan again adds nothing.
4. Concursos → Direito Constitucional → select 2 modules → add
   selected only; module row actions open prefilled flows.
5. Praticar and Planejamento hubs show the next-module suggestion;
   English locale shows catalog names in English; export
   `.studyprofile` and confirm subjects/topics travel.
