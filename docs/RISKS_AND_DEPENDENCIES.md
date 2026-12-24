# Risks and Dependencies

External dependencies are the main threat to the independence principle. Each risk below names the stage where it must be addressed and the mitigation/fallback.

## R1 — EAS Build external dependency (Stages 1, 9)

Confirmed tech includes Expo EAS Build for APKs. EAS is a hosted service: requires an Expo account, network, and acceptance of its terms/limits; free-tier build queues/limits change over time.

- Mitigation: keep the project buildable locally (`expo prebuild` + Gradle) as a documented alternative; prove a local release build at Stage 9 even if EAS is the primary path. Decision D13.
- Signing keystore custody is the user's; losing it blocks updates. Document backup procedure in Stage 9.

## R2 — Expo / React Native SDK churn (all stages)

Expo SDK releases roughly quarterly; libraries (SQLite, SecureStore, notifications) evolve with it. Staying behind accumulates upgrade pain; upgrading mid-stage destabilizes work.

- Mitigation: pin SDK per stage; upgrade only between stages, with the full test suite + device smoke test as the gate. Prefer Expo-maintained modules over community ones where the planning already points that way.

## R3 — YouTube Data API quotas and terms (Stage 4)

Search quota is limited and key-bound; terms restrict data storage/display in ways that must be checked (e.g. metadata refresh/deletion obligations). An embedded key is prohibited by the no-shared-key principle and would be abused/exhausted.

- Mitigation: manual link registration is the baseline that always works; discovery search is optional BYOK (D10). Cache only permitted metadata; re-check current terms at Stage 4 start.

## R4 — AI provider free-tier and terms changes (Stage 6)

Gemini/OpenRouter free tiers, models, and rate limits change without notice. A first version depending on one provider's free tier is fragile.

- Mitigation: provider abstraction with at least the path to a second adapter; BYOK means the user's quota, not ours; the app is complete without AI. Evaluate current terms at Stage 6 start (D12); never promise specific free models in UI copy.

## R5 — Android notifications and background limits (Stage 7)

Pomodoro timers, reminders, and agenda notifications face Android battery optimization, exact-alarm permissions (Android 12+), and OEM killing behavior (Samsung included).

- Mitigation: design timers to be correct from timestamps, not from a running process (recompute on foreground); notifications are best-effort reminders, never the source of truth for session records; test on the Galaxy S24+ with battery optimization on.

## R6 — Local AI device capability (Stage 11)

On-device models compete for RAM/thermals; quality for pt-BR exercise generation on a phone is uncertain; model files are large.

- Mitigation: capability-gated features; evaluate LAN-server inference (user's PC with LM Studio/Ollama) alongside on-device; Stage 11 is explicitly after a stable v1, so failure here cannot sink the platform.

## R7 — Profile merge complexity (Stage 2, revisited every stage)

Merge correctness (tombstones, clock skew, append-only history, preference conflicts) is the easiest place to silently lose user data. Every new entity in later stages must join the format correctly.

- Mitigation: merge rules and format frozen in Stage 0/2 design; property-style tests (merge idempotence, commutativity where expected, tombstone behavior); preview + replace safeguard snapshot; new entities require format/test updates in the same stage that introduces them.

## R8 — Encryption portability (Stage 2)

AES-GCM + Argon2id/scrypt must run acceptably in Hermes (pure JS or native module) and identically in Tauri/Rust. A wrong choice makes encrypted backups Android-only or unusably slow.

- Mitigation: device benchmark on Galaxy S24+ before freezing format v1 encryption (D8); parameters stored in file header for future strengthening.

## R9 — Scope size (all stages)

The full plan is a large product (organization, learning, AI, productivity, statistics, gamification, themes, two platforms). The risk is breadth without depth — many half-finished modules.

- Mitigation: strict stage gates with acceptance criteria ([ROADMAP.md](ROADMAP.md)); each stage ships real, tested functionality; no future-stage implementation; Stage 9 defines a coherent v1 before themes/local-AI/Windows expansion.

## R10 — Single-device validation (Stages 1, 9)

Primary test device is the user's Galaxy S24+. Other Android versions/OEMs may behave differently (SQLite, notifications, file pickers, sharing).

- Mitigation: emulator matrix for Android versions at Stage 9; defensive coding around file/share intents; keep min Android version decision explicit in Stage 1 (D15).

## R11 — Dependency supply chain (all stages)

npm ecosystem risk: abandoned or compromised packages, especially small RN libraries.

- Mitigation: minimize dependencies; prefer Expo/React-maintained and widely used libraries; lockfile committed (when Git is authorized); audit on stage boundaries; every new dependency justified in its stage notes.

## Dependency summary

| Dependency | Confirmed/Proposed | Stage | Fallback |
|---|---|---|---|
| Expo / React Native / TypeScript | Confirmed | 1 | — (foundation choice) |
| Expo SQLite, SecureStore, Zod | Confirmed | 1–2 | — |
| EAS Build | Confirmed (alternative proposed) | 1, 9 | Local Gradle build |
| Tauri 2 + React (Windows) | Confirmed | 12 | — |
| pnpm + Turborepo | Proposed (D1) | 1 | npm workspaces |
| Navigation/state/styling libs | Proposed (D2–D4) | 1, 3 | In-house minimal |
| i18next | Proposed (D11) | 1 | Hand-rolled (rejected unless needed) |
| ZIP/crypto JS libs | Proposed (D7/D8) | 2 | Single-JSON format; native modules |
| Gemini / OpenRouter | Candidates (D12) | 6 | Each other; no-AI mode |
| YouTube Data API | Open model (D10) | 4 | Manual links |
