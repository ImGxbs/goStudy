/**
 * R2.13 commented questions: post-answer commentary with an honest
 * origin label (official source vs AI-generated vs the student's
 * own explanation), plus a pre-attempt coverage chip that reveals
 * only presence/origin, never content.
 *
 * Sources: the explanation attached to the question (official only
 * when an unedited official question shipped one — today's keyless
 * sources ship none, so nothing is fabricated or scraped) and the
 * cached AI tutor explanations from R1.10, which open offline
 * after the first generation. Rendered inside AnswerKeyView, so
 * every post-answer surface (Praticar, simulado review, error
 * notebook, solve) shows the same labeled commentary; answers and
 * commentary stay hidden pre-attempt.
 */
import { useEffect, useState } from "react";
import {
  View,
} from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { Question } from "@study-platform/core";

import type { AiCache } from "../../refinement/ai-tools-logic";
import { loadAiCacheEntries } from "../../refinement/ai-tools-service";
import {
  commentaryCoverage,
  commentaryEntries,
  type CommentaryOrigin,
} from "../../refinement/refinement2b-logic";
import { Chip } from "../chip";
import { MetaLine } from "../meta-line";
import type { IconName } from "../icon";
import { Notice, useLearningStyles } from "../learning/shared";
import { RichText } from "../rich-text";
import { SectionHeader } from "../section-header";
import { ReadAloudButton } from "./read-aloud";

const COMMENTARY_ICON: IconName = "comment-text-outline";

function entryKey(entry: { origin: string }, index: number): string {
  return entry.origin + "-" + index;
}

const ORIGIN_KEYS: Record<CommentaryOrigin, string> = {
  official: "refinement2b.commentaryOfficial",
  unofficial: "refinement2b.commentaryUnofficial",
  "lei-seca": "content.commentaryLeiSeca",
  ai: "refinement2b.commentaryAi",
  user: "refinement2b.commentaryUser",
};
const ORIGIN_ICONS: Record<CommentaryOrigin, IconName> = {
  official: "bank-outline",
  unofficial: "alert-outline",
  "lei-seca": "scale-balance",
  ai: "robot-outline",
  user: "account-edit-outline",
};

/**
 * Load the device-local AI cache (offline-safe). A short-lived
 * shared promise keeps long review lists from re-reading the
 * cache per question; it expires quickly so newly generated tutor
 * explanations appear as commentary on the next mount.
 */
let sharedCache: { at: number; promise: Promise<AiCache> } | null = null;
export function useAiCache(): AiCache {
  const [cache, setCache] = useState<AiCache>({});
  useEffect(() => {
    let alive = true;
    if (!sharedCache || Date.now() - sharedCache.at > 3000) {
      sharedCache = { at: Date.now(), promise: loadAiCacheEntries() };
    }
    sharedCache.promise
      .then((loaded) => {
        if (alive) setCache(loaded);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return cache;
}

/**
 * Pre-attempt coverage indicator: "Com comentário · origem" as a
 * meta caption line (Direction A chip diet; name kept for call
 * sites). Presence only — commentary text never renders here.
 */
export function CommentaryCoverageChip({
  question,
  cache,
}: {
  question: Question;
  cache: AiCache;
}) {
  const { t } = useTranslation();
  const coverage = commentaryCoverage(question, cache);
  if (!coverage.has) return null;
  return (
    <MetaLine
      parts={[
        t("refinement2b.commentaryChip"),
        ...coverage.origins.map((origin) => t(ORIGIN_KEYS[origin])),
      ]}
    />
  );
}

/**
 * Post-answer commentary block. Shows every available entry with
 * its origin label; when none exists, says so honestly and points
 * at the tutor (whose explanation then caches as commentary).
 */
export function CommentaryView({ question }: { question: Question }) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const cache = useAiCache();
  const entries = commentaryEntries(question, cache);

  return (
    <View style={styles.actions}>
      <SectionHeader title={t("refinement2b.commentaryTitle")} icon={COMMENTARY_ICON} />
      {entries.length === 0 ? (
        <Notice tone="primary" icon="information-outline" text={t("refinement2b.commentaryNone")} />
      ) : (
        entries.map((entry, index) => (
          <View key={entryKey(entry, index)} style={styles.subCard}>
            <View style={styles.rowActions}>
              <Chip
                label={t(ORIGIN_KEYS[entry.origin])}
                icon={ORIGIN_ICONS[entry.origin]}
                tone={
                  entry.origin === "official"
                    ? "success"
                    : entry.origin === "unofficial"
                      ? "warning"
                      : "primary"
                }
              />
              {entry.origin === "ai" ? (
                <Chip label={t("aiTools.cachedLabel")} icon="check" tone="success" />
              ) : null}
            </View>
            <RichText text={entry.text} style={styles.alternative} />
            {entry.keyPoints.map((point, pointIndex) => (
              <Text key={pointIndex} style={styles.caption}>
                {point}
              </Text>
            ))}
            {/* R2.3: commentary is post-answer only. */}
            <ReadAloudButton
              text={[entry.text, ...entry.keyPoints].join(". ")}
              title={t("refinement2b.commentaryTitle")}
            />
          </View>
        ))
      )}
    </View>
  );
}
