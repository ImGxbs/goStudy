/**
 * Live keyless-chain distractor check (2026-12-23). Build-time
 * evidence tool, not a unit test: only runs with
 * LIVE_DISTRACTORS=1, generates real pt-BR questions through the
 * shipped keyless chain and prints option sets + gate scores.
 *
 *   LIVE_DISTRACTORS=1 pnpm --filter @study-platform/ai exec \
 *     vitest run test/live-distractors.live.test.ts
 */
import { describe, expect, it } from "vitest";

import { generateQuestions, keylessChainProvider } from "../src/index";

const live = process.env.LIVE_DISTRACTORS === "1";

describe.skipIf(!live)("live keyless distractor generation", () => {
  it("generates pt-BR MC questions with named-error distractors", async () => {
    const outcome = await generateQuestions(
      keylessChainProvider,
      {
        kind: "questions",
        subjectName: process.env.LIVE_SUBJECT ?? "Matemática",
        topicName: process.env.LIVE_TOPIC ?? "Porcentagem",
        difficulty: "medium",
        count: 2,
        questionTypes: ["multiple_choice"],
        locale: "pt-BR",
        moduleContext: {
          level: "fundamental",
          subtopics: ["porcentagem de um valor", "aumento e desconto percentual"],
        },
      },
      { apiKey: "", model: "", totalTimeoutMs: 240_000 },
    );
    console.log(`provider=${outcome.providerId} model=${outcome.model}`);
    for (const draft of outcome.result.valid) {
      console.log(`\nQ: ${draft.prompt}`);
      const payload = draft.payload;
      if ("options" in payload && "correctIndex" in payload) {
        payload.options.forEach((option, index) => {
          const note = payload.distractorNotes?.find((entry) => entry.optionIndex === index);
          console.log(
            `  ${index === payload.correctIndex ? "*" : " "} ${option}` +
              (note ? `  [${note.errorType}: ${note.rationale}]` : ""),
          );
        });
      }
      console.log(
        `  gate score=${draft.distractorQuality?.score} issues=${draft.distractorQuality?.issues.join(",") || "none"}`,
      );
    }
    console.log(
      `\ninvalid: ${outcome.result.invalid.map((item) => `${item.reason}(${item.detail})`).join("; ") || "none"}`,
    );
    expect(outcome.result.valid.length).toBeGreaterThan(0);
    for (const draft of outcome.result.valid) {
      expect(draft.distractorQuality?.passed).toBe(true);
    }
  }, 300_000);
});
