/**
 * Slice 6 content surfaces: official calendar (confirmed dates vs
 * recurring windows, always "confira no edital") and the lei-seca
 * Direito pack (deterministic cloze/true-false/matching, answers
 * revealed only after the attempt, Planalto attribution).
 */
import { useMemo, useState } from "react";
import { Linking, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import { localDateKey } from "@study-platform/core";

import {
  calendarView,
  leiSecaCoverage,
  leiSecaSession,
  CALENDAR_VERIFIED_AT,
  type CalendarEntry,
  type CalendarExam,
  type LeiSecaArea,
} from "../../content/slice6-logic";
import { deviceTimeZone } from "../../services/planning-logic";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Chip } from "../chip";
import { ChipRow, Notice, useLearningStyles } from "../learning/shared";
import { SectionHeader } from "../section-header";
import { peakEndClosing } from "../../retention/honest-milestones-logic";
import { PeakEndClosingCard } from "../retention/honest-milestones";

function CalendarEntryCard({ entry, whenLabel }: { entry: CalendarEntry; whenLabel: string }) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  return (
    <Card>
      <View style={styles.actions}>
        <Text style={styles.body} accessibilityRole="header">
          {entry.title}
        </Text>
        <View style={styles.rowActions}>
          <Chip
            icon={entry.status === "confirmed" ? "calendar-check" : "calendar-clock"}
            tone={entry.status === "confirmed" ? "success" : "warning"}
            label={
              entry.status === "confirmed"
                ? t("content.calendarConfirmed")
                : t("content.calendarWindow")
            }
          />
          <Chip icon="clock-outline" label={whenLabel} />
        </View>
        <Text style={styles.body}>{entry.action}</Text>
        <Text style={styles.caption}>
          {t("content.calendarSource", {
            source: entry.sourceName,
            edition: entry.evidenceEdition,
          })}
        </Text>
        <AppButton
          label={t("content.calendarOpenSource")}
          icon="open-in-new"
          variant="tonal"
          onPress={() => void Linking.openURL(entry.sourceUrl)}
        />
      </View>
    </Card>
  );
}

const VESTIBULINHO_EXAMS: CalendarExam[] = [
  "etec",
  "cotuca",
  "cotil",
  "ifsp",
  "pedro-ii",
  "colegio-militar",
  "faetec",
  "epcar",
];
const VESTIBULAR_EXAMS: CalendarExam[] = [
  "enem",
  "sisu",
  "prouni",
  "fies",
  "fuvest",
  "unicamp",
  "unesp",
  "uerj",
  "upe",
];

export function CalendarSection() {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const todayKey = localDateKey(new Date(), deviceTimeZone());
  const [filter, setFilter] = useState<"all" | "vestibular" | "vestibulinho">("all");
  const view = useMemo(
    () =>
      calendarView(
        todayKey,
        filter === "vestibulinho"
          ? VESTIBULINHO_EXAMS
          : filter === "vestibular"
            ? VESTIBULAR_EXAMS
            : undefined,
      ),
    [todayKey, filter],
  );
  return (
    <View style={styles.sections}>
      <SectionHeader
        title={t("content.calendarTitle")}
        icon="calendar-alert"
        subtitle={t("content.calendarSubtitle", { date: CALENDAR_VERIFIED_AT })}
      />
      <Notice
        tone="warning"
        icon="information-outline"
        text={t("content.calendarCheckEdital")}
        origin="static"
      />
      <ChipRow
        options={[
          { value: "all", label: t("vestibulinho.calendarFilterAll") },
          { value: "vestibular", label: t("vestibulinho.calendarFilterVestibular") },
          { value: "vestibulinho", label: t("vestibulinho.calendarFilterVestibulinho") },
        ]}
        selected={filter}
        onSelect={(value) => setFilter(value as typeof filter)}
      />
      {view.confirmedUpcoming.length > 0 ? (
        <>
          <SectionHeader title={t("content.calendarConfirmedTitle")} icon="calendar-check" />
          {view.confirmedUpcoming.map((entry) => (
            <CalendarEntryCard
              key={entry.id}
              entry={entry}
              whenLabel={
                entry.startKey === entry.endKey
                  ? (entry.startKey ?? "")
                  : `${entry.startKey} – ${entry.endKey}`
              }
            />
          ))}
        </>
      ) : null}
      <SectionHeader title={t("content.calendarWindowsTitle")} icon="calendar-clock" />
      {view.windows.map(({ entry }) => (
        <CalendarEntryCard key={entry.id} entry={entry} whenLabel={entry.windowLabel ?? ""} />
      ))}
    </View>
  );
}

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
