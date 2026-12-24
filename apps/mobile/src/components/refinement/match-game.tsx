/**
 * R2.15 Quizlet-style match game from flashcard decks (a deck is a
 * subject). Timed by default with a persisted best time per deck;
 * untimed accessibility mode never touches best times. Wrong pairs
 * return to review sooner (graded "again" once at the end, due in
 * ~10 min). Reduced motion is respected: no shake/pop animation is
 * applied by this component at all — state changes are icon + text
 * + selection state, and the shared Chip/AppButton motion already
 * settles instantly under reduced motion.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import type { Flashcard, Subject } from "@study-platform/core";

import { finishMatchRound, loadMatchBestTimes } from "../../refinement/refinement2b-service";
import {
  buildMatchRound,
  EMPTY_MATCH_STATE,
  matchComplete,
  matchDecks,
  matchTap,
  MATCH_MIN_PAIRS,
  type MatchBestTimes,
  type MatchGameState,
  type MatchRound,
} from "../../refinement/refinement2b-logic";
import { formatClock } from "../../services/learning-logic";
import { BACK_PRIORITY } from "../../navigation/back-registry";
import { useBackHandler } from "../../navigation/use-back-handler";
import { usePreservedState } from "../../store/use-preserved-state";
import { clozeFilledText, parseCloze } from "../../product/slice7-logic";
import { richTextPlain } from "../../services/rich-text-logic";
import { useTheme, useTypography } from "../../theme-context";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { Icon } from "../icon";
import { ChipRow, Notice, useLearningStyles } from "../learning/shared";
import { RichText } from "../rich-text";
import { ProgressBar } from "../progress-bar";
import { SectionHeader } from "../section-header";
import { peakEndClosing } from "../../retention/honest-milestones-logic";
import { PeakEndClosingCard } from "../retention/honest-milestones";
import { profileSubjectIcon } from "../../knowledge-web/knowledge-icons";

const PUZZLE_ICON = "puzzle-outline" as const;

export function MatchGame({
  flashcards,
  subjects,
  onChanged,
}: {
  flashcards: readonly Flashcard[];
  subjects: readonly Subject[];
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const theme = useTheme();
  const typography = useTypography();
  const decks = useMemo(() => matchDecks(flashcards), [flashcards]);
  const [deckKey, setDeckKey] = usePreservedState<string | null>("match:deckKey", null);
  const [timedChoice, setTimedChoice] = usePreservedState("match:timed", "timed");
  const [bestTimes, setBestTimes] = useState<MatchBestTimes>({});
  const [round, setRound] = useState<MatchRound | null>(null);
  const [state, setState] = useState<MatchGameState>(EMPTY_MATCH_STATE);
  const [elapsed, setElapsed] = useState(0);
  const [finished, setFinished] = useState<{
    seconds: number;
    isNewBest: boolean;
    wrongCount: number;
  } | null>(null);
  const startedAtRef = useRef<number | null>(null);
  const finishingRef = useRef(false);

  const reloadBest = useCallback(async () => {
    setBestTimes(await loadMatchBestTimes().catch(() => ({})));
  }, []);
  useEffect(() => {
    reloadBest().catch(() => undefined);
  }, [reloadBest]);

  const deck = decks.find((entry) => entry.deckKey === deckKey) ?? decks[0] ?? null;
  const subjectName = (id: string) => subjects.find((subject) => subject.id === id)?.name ?? id;
  const timed = timedChoice === "timed";
  const best = deck ? bestTimes[deck.deckKey] : undefined;

  // Elapsed timer (display only in untimed mode; no pressure copy).
  useEffect(() => {
    if (!round || finished) return;
    const timer = setInterval(() => {
      if (startedAtRef.current !== null) {
        setElapsed(Math.floor((Date.now() - startedAtRef.current) / 1000));
      }
    }, 500);
    return () => clearInterval(timer);
  }, [round, finished]);

  // Android back ends an active round before the section pops.
  useBackHandler(
    BACK_PRIORITY.session,
    () => {
      setRound(null);
      setFinished(null);
      return true;
    },
    { enabled: round !== null },
  );

  const start = () => {
    if (!deck) return;
    const next = buildMatchRound(
      deck.cards,
      `match:${deck.deckKey}:${Date.now()}`,
      new Date().toISOString(),
    );
    setRound(next);
    setState(EMPTY_MATCH_STATE);
    setFinished(null);
    setElapsed(0);
    finishingRef.current = false;
    startedAtRef.current = Date.now();
  };

  const tap = (tileId: string) => {
    if (!round || finished) return;
    const next = matchTap(state, round.tiles, tileId);
    setState(next);
    if (matchComplete(next, round.cards.length) && !finishingRef.current) {
      finishingRef.current = true;
      const seconds =
        startedAtRef.current !== null ? (Date.now() - startedAtRef.current) / 1000 : elapsed;
      void (async () => {
        try {
          const result = await finishMatchRound({
            deckKey: deck?.deckKey ?? "",
            seconds,
            pairs: round.cards.length,
            timed,
            wrongCardIds: next.wrongCardIds,
          });
          setBestTimes(result.bestTimes);
          setFinished({
            seconds: Math.round(seconds),
            isNewBest: result.isNewBest,
            wrongCount: next.wrongCardIds.length,
          });
          onChanged();
        } catch {
          Alert.alert(t("practice.errorGeneric"));
          setFinished({ seconds: Math.round(seconds), isNewBest: false, wrongCount: 0 });
        }
      })();
    }
  };

  // Tiles are reading surfaces, not buttons: flashcard text can be a
  // full sentence with markdown/cloze markup. Rendering it through
  // AppButton showed raw markup in centered bold body type with
  // 24dp side padding (giant tiles, cloze answers visible). Tiles
  // render RichText left-aligned at alternative size; cloze fronts
  // stay blanked so the answer never shows before pairing.
  const tileStyles = StyleSheet.create({
    tile: {
      minHeight: 56,
      flexDirection: "row",
      alignItems: "center",
      gap: theme.spacing.sm,
      paddingHorizontal: theme.spacing.md,
      paddingVertical: theme.spacing.sm,
      borderRadius: theme.shape.large,
      borderWidth: 1,
    },
    tileText: {
      flex: 1,
      minWidth: 0,
      fontSize: typography.questionAlternative,
      lineHeight: typography.questionAlternative * typography.readingLineHeightMultiplier,
      fontWeight: "600",
    },
  });
  const tilePalette = (matched: boolean, selected: boolean) =>
    selected
      ? {
          bg: theme.colors.filledButton,
          fg: theme.colors.onFilledButton,
          border: theme.colors.filledButton,
        }
      : matched
        ? {
            bg: theme.colors.tonalButton,
            fg: theme.colors.onTonalButton,
            border: theme.colors.tonalButton,
          }
        : {
            bg: theme.colors.outlinedButtonSurface,
            fg: theme.colors.onOutlinedButton,
            border: theme.colors.outlinedButtonBorder,
          };

  if (decks.length === 0) {
    return (
      <Card>
        <SectionHeader
          title={t("refinement2b.matchTitle")}
          icon={PUZZLE_ICON}
          subtitle={t("refinement2b.matchBody")}
        />
        <Notice
          tone="primary"
          icon="information-outline"
          text={t("refinement2b.matchNeedCards", { count: MATCH_MIN_PAIRS })}
        />
      </Card>
    );
  }

  return (
    <View style={styles.sections}>
      <Card>
        <SectionHeader
          title={t("refinement2b.matchTitle")}
          icon={PUZZLE_ICON}
          subtitle={t("refinement2b.matchBody")}
        />
        <ChipRow
          label={t("refinement2b.matchPickDeck")}
          options={decks.map((entry) => ({
            value: entry.deckKey,
            label: `${subjectName(entry.subjectId)} · ${t("refinement2b.matchDeckMeta", {
              count: entry.cards.length,
            })}`,
            icon: profileSubjectIcon({ name: subjectName(entry.subjectId) }),
          }))}
          selected={deck?.deckKey ?? null}
          onSelect={(value) => {
            setDeckKey(value);
            setRound(null);
            setFinished(null);
          }}
        />
        <ChipRow
          label={t("refinement2b.matchTitle")}
          options={[
            { value: "timed", label: t("refinement2b.matchTimed") },
            { value: "untimed", label: t("refinement2b.matchUntimed") },
          ]}
          selected={timedChoice}
          onSelect={setTimedChoice}
        />
        {best ? (
          <Chip
            label={t("refinement2b.matchBest", {
              time: formatClock(Math.round(best.seconds)),
              pairs: best.pairs,
            })}
            icon="timer-outline"
            tone="success"
          />
        ) : null}
        {!round ? (
          <AppButton
            label={t("refinement2b.matchStart")}
            icon="play"
            variant="primary"
            onPress={start}
          />
        ) : null}
      </Card>

      {round ? (
        <Card>
          <View style={styles.rowActions}>
            <Chip
              label={t("refinement2b.matchPairsProgress", {
                matched: state.matchedCardIds.length,
                total: round.cards.length,
              })}
              icon={PUZZLE_ICON}
              tone="primary"
            />
            {timed ? (
              <Chip
                label={t("practice.modes.timeLeft", { time: formatClock(elapsed) })}
                icon="timer-outline"
              />
            ) : null}
            <Chip
              label={t("refinement2b.matchMistakes", { count: state.mistakes })}
              icon="alert-circle-outline"
              tone={state.mistakes > 0 ? "warning" : "neutral"}
            />
          </View>
          <ProgressBar
            value={round.cards.length > 0 ? state.matchedCardIds.length / round.cards.length : 0}
            accessibilityLabel={t("refinement2b.matchPairsProgress", {
              matched: state.matchedCardIds.length,
              total: round.cards.length,
            })}
            color={theme.areas.practice.accent}
          />
          {finished ? (
            /* Theory slice 8: peak-end closing; celebration only on
               a real new best time. */
            <PeakEndClosingCard
              closing={peakEndClosing({
                correct: round.cards.length,
                total: round.cards.length + state.mistakes,
                milestone: finished.isNewBest,
              })}
              headlineText={finished.isNewBest ? t("refinement2b.matchNewBest") : undefined}
              summaryText={
                timed
                  ? t("refinement2b.matchDone", {
                      pairsText: t("refinement2b.matchPairs", {
                        count: round.cards.length,
                      }),
                      time: formatClock(finished.seconds),
                      mistakes: state.mistakes,
                      count: state.mistakes,
                    })
                  : t("refinement2b.matchDoneUntimed", {
                      pairsText: t("refinement2b.matchPairs", {
                        count: round.cards.length,
                      }),
                      mistakes: state.mistakes,
                      count: state.mistakes,
                    })
              }
              nextText={
                finished.wrongCount > 0
                  ? t("refinement2b.matchWrongReturn", { count: finished.wrongCount })
                  : t("honestMilestones.nextTomorrow")
              }
              nextLabel={t("refinement2b.matchPlayAgain")}
              onNext={start}
            />
          ) : (
            <View style={styles.actions}>
              {round.tiles.map((tile) => {
                const matched = state.matchedCardIds.includes(tile.cardId);
                const selected = state.selectedTileId === tile.tileId;
                const palette = tilePalette(matched, selected);
                const displayText =
                  tile.side === "front"
                    ? (parseCloze(tile.text)?.blankedText ?? tile.text)
                    : clozeFilledText(tile.text);
                return (
                  <Pressable
                    key={tile.tileId}
                    disabled={matched}
                    onPress={() => tap(tile.tileId)}
                    accessibilityRole="button"
                    accessibilityLabel={t(
                      tile.side === "front"
                        ? "refinement2b.matchTileFront"
                        : "refinement2b.matchTileBack",
                      { text: richTextPlain(displayText) || displayText },
                    )}
                    accessibilityState={{ selected, disabled: matched }}
                    style={[
                      tileStyles.tile,
                      { backgroundColor: palette.bg, borderColor: palette.border },
                    ]}
                  >
                    <Icon
                      name={
                        matched
                          ? "check"
                          : tile.side === "front"
                            ? "help-circle-outline"
                            : "key-variant"
                      }
                      size={20}
                      color={palette.fg}
                    />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <RichText
                        text={displayText}
                        style={[tileStyles.tileText, { color: palette.fg }]}
                      />
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}
        </Card>
      ) : null}
    </View>
  );
}
