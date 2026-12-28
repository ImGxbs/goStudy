/**
 * Slice 6 content surfaces: the lei-seca Direito pack
 * (deterministic cloze/true-false/matching, answers revealed only
 * after the attempt, Planalto attribution). The official calendar
 * moved to calendar-section.tsx (sketch A, 2026-12-28) and is
 * re-exported here for the Practice tab import.
 */
export { CalendarSection } from "./calendar-section";
import { useMemo, useState } from "react";
import { Linking, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import { leiSecaCoverage, leiSecaSession, type LeiSecaArea } from "../../content/slice6-logic";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { Notice, useLearningStyles } from "../learning/shared";
import { SectionHeader } from "../section-header";
import { peakEndClosing } from "../../retention/honest-milestones-logic";
import { PeakEndClosingCard } from "../retention/honest-milestones";

const AREAS: { id: LeiSecaArea | "all"; labelKey: string }[] = [
  { id: "all", labelKey: "content.leiSecaAll" },
  { id: "constitucional", labelKey: "content.leiSecaConstitucional" },
  { id: "administrativo", labelKey: "content.leiSecaAdministrativo" },
  { id: "penal", labelKey: "content.leiSecaPenal" },
  { id: "civil", labelKey: "content.leiSecaCivil" },
];

export function LeiSecaSection() {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const [area, setArea] = useState<LeiSecaArea | "all">("all");
  const [seed, setSeed] = useState(() => `leiseca:${Date.now()}`);
  const [index, setIndex] = useState(0);
  const [chosen, setChosen] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const coverage = leiSecaCoverage();
  const exercises = useMemo(
    () => leiSecaSession(seed, area === "all" ? undefined : area, 10),
    [seed, area],
  );
  const exercise = exercises[index];
  const finished = index >= exercises.length;

  const restart = (nextArea: LeiSecaArea | "all") => {
    setArea(nextArea);
    setSeed(`leiseca:${Date.now()}`);
    setIndex(0);
    setChosen(null);
    setScore(0);
  };

  return (
    <View style={styles.sections}>
      <SectionHeader
        title={t("content.leiSecaTitle")}
        icon="scale-balance"
        subtitle={t("content.leiSecaSubtitle", {
          constitucional: coverage.constitucional,
          administrativo: coverage.administrativo,
          penal: coverage.penal,
          civil: coverage.civil,
        })}
      />
      <View style={styles.rowActions}>
        {AREAS.map((entry) => (
          <Chip
            key={entry.id}
            label={t(entry.labelKey)}
            selected={area === entry.id}
            onPress={() => restart(entry.id)}
          />
        ))}
      </View>
      {finished || !exercise ? (
        /* Theory slice 8: peak-end closing on the real score. */
        <PeakEndClosingCard
          closing={peakEndClosing({ correct: score, total: exercises.length })}
          summaryText={t("content.leiSecaDone", { score, total: exercises.length })}
          nextText={t("honestMilestones.nextTomorrow")}
          nextLabel={t("content.leiSecaAgain")}
          onNext={() => restart(area)}
        />
      ) : (
        <Card>
          <View style={styles.actions}>
            <Text style={styles.caption}>
              {t("content.leiSecaProgress", { current: index + 1, total: exercises.length })}
            </Text>
            <Text style={styles.body}>{exercise.prompt}</Text>
            {exercise.options.map((option, optionIndex) => (
              <AppButton
                key={exercise.id + optionIndex}
                label={option}
                variant={
                  chosen === null
                    ? "tonal"
                    : optionIndex === exercise.correctIndex
                      ? "primary"
                      : optionIndex === chosen
                        ? "danger"
                        : "tonal"
                }
                disabled={chosen !== null}
                onPress={() => {
                  setChosen(optionIndex);
                  if (optionIndex === exercise.correctIndex) setScore((value) => value + 1);
                }}
              />
            ))}
            {chosen !== null ? (
              <>
                <Notice
                  tone={chosen === exercise.correctIndex ? "success" : "warning"}
                  icon={
                    chosen === exercise.correctIndex
                      ? "check-circle-outline"
                      : "information-outline"
                  }
                  text={exercise.explanation}
                />
                <Text style={styles.caption}>{exercise.attribution}</Text>
                <AppButton
                  label={t("content.leiSecaOpenSource")}
                  icon="open-in-new"
                  variant="tonal"
                  onPress={() => void Linking.openURL(exercise.sourceUrl)}
                />
                <AppButton
                  label={t("content.leiSecaNext")}
                  icon="arrow-right"
                  variant="primary"
                  onPress={() => {
                    setIndex((value) => value + 1);
                    setChosen(null);
                  }}
                />
              </>
            ) : null}
          </View>
        </Card>
      )}
    </View>
  );
}
