/**
 * R2.3 read-aloud: device TTS only (expo-speech, bundled in Expo Go
 * SDK 58 — verified against expo's bundledNativeModules), fully
 * offline, pt-BR/en-US following the UI locale, speed control,
 * pause/resume/stop. Callers own answer safety: question statements
 * pre-attempt, explanations/commentary only post-answer, summary
 * text without flashcard backs. Math is spoken in school form via
 * refinement2c-logic.spokenText.
 */
import * as Speech from "expo-speech";
import { useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";

import type { Question } from "@study-platform/core";

import {
  chunkSpokenText,
  nextReadAloudRate,
  spokenQuestionText,
  spokenText,
} from "../../refinement/refinement2c-logic";
import { loadReadAloudRate, saveReadAloudRate } from "../../refinement/refinement2c-service";
import { richTextPlain } from "../../services/rich-text-logic";
import { useUiStore } from "../../store/ui-store";
import { useTheme, useTypography } from "../../theme-context";
import { Chip } from "../chip";

/**
 * Pre-attempt statement read-aloud: prompt + labeled options.
 * Never receives the answer/explanation (see spokenQuestionText).
 */
export function QuestionReadAloud({ question }: { question: Question }) {
  const locale = useUiStore((state) => state.locale);
  // Slice 7 "ler para mim" preset: the statement (never the answer)
  // is read aloud as soon as the question opens.
  const readForMe = useUiStore((state) => state.readForMe);
  return (
    <ReadAloudButton
      text={spokenQuestionText(question, locale)}
      title={richTextPlain(question.prompt) || question.prompt}
      autoStart={readForMe}
    />
  );
}

/** Only one voice at a time: starting one stops any other. */
const stoppers = new Set<() => void>();
let speechOwner: object | null = null;

type ReadState = "idle" | "speaking" | "paused" | "unavailable";

export function ReadAloudButton({
  text,
  title,
  autoStart = false,
}: {
  /** Raw text to speak (markup stripped, math spoken). */
  text: string;
  /** Short label for accessibility, e.g. the question/section. */
  title: string;
  /** Slice 7 ler para mim: start speaking when the text appears. */
  autoStart?: boolean;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const typography = useTypography();
  const locale = useUiStore((state) => state.locale);
  const [state, setState] = useState<ReadState>("idle");
  const [rate, setRate] = useState(1);
  const chunksRef = useRef<string[]>([]);
  const indexRef = useRef(0);
  const generationRef = useRef(0);
  const ownerRef = useRef<object>({});

  useEffect(() => {
    let alive = true;
    loadReadAloudRate()
      .then((loaded) => {
        if (alive) setRate(loaded);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const stop = () => {
    generationRef.current += 1;
    if (speechOwner === ownerRef.current) speechOwner = null;
    void Speech.stop().catch(() => undefined);
    setState("idle");
  };

  // New text (next question reusing this component) must not keep
  // speaking the previous question.
  const textRef = useRef(text);
  useEffect(() => {
    if (textRef.current === text) return;
    textRef.current = text;
    generationRef.current += 1;
    if (speechOwner === ownerRef.current) {
      speechOwner = null;
      void Speech.stop().catch(() => undefined);
    }
    setState("idle");
  }, [text]);

  useEffect(() => {
    const stopper = () => {
      generationRef.current += 1;
      setState("idle");
    };
    stoppers.add(stopper);
    return () => {
      stoppers.delete(stopper);
      generationRef.current += 1;
      // Only silence speech this instance owns; unmounting an idle
      // button must not stop another button's reading.
      if (speechOwner === ownerRef.current) {
        speechOwner = null;
        void Speech.stop().catch(() => undefined);
      }
    };
  }, []);

  const speakFrom = (index: number, generation: number, speechRate: number) => {
    const chunk = chunksRef.current[index];
    if (chunk === undefined) {
      if (generationRef.current === generation) setState("idle");
      return;
    }
    indexRef.current = index;
    Speech.speak(chunk, {
      language: locale,
      rate: speechRate,
      onDone: () => {
        if (generationRef.current === generation) speakFrom(index + 1, generation, speechRate);
      },
      onStopped: () => undefined,
      onError: () => {
        if (generationRef.current === generation) setState("unavailable");
      },
    });
  };

  const start = () => {
    const spoken = spokenText(text, locale);
    const chunks = chunkSpokenText(spoken);
    if (chunks.length === 0) {
      setState("unavailable");
      return;
    }
    // Silence any other read-aloud instance first.
    stoppers.forEach((stopper) => stopper());
    speechOwner = ownerRef.current;
    void Speech.stop().catch(() => undefined);
    chunksRef.current = chunks;
    generationRef.current += 1;
    setState("speaking");
    speakFrom(0, generationRef.current, rate);
  };

  const autoStartedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!autoStart || autoStartedFor.current === text) return;
    autoStartedFor.current = text;
    start();
    // start reads current state; auto-start once per distinct text.
  }, [autoStart, text]);

  const pause = () => {
    if (Platform.OS === "android") {
      // Android TTS has no pause: stop and resume re-speaks the
      // current chunk from its start (honest, no lost content).
      generationRef.current += 1;
      void Speech.stop().catch(() => undefined);
    } else {
      void Speech.pause().catch(() => undefined);
    }
    setState("paused");
  };

  const resume = () => {
    setState("speaking");
    if (Platform.OS === "android") {
      generationRef.current += 1;
      speakFrom(indexRef.current, generationRef.current, rate);
    } else {
      void Speech.resume().catch(() => undefined);
    }
  };

  const cycleRate = () => {
    const next = nextReadAloudRate(rate);
    setRate(next);
    void saveReadAloudRate(next).catch(() => undefined);
    if (state === "speaking") {
      generationRef.current += 1;
      void Speech.stop().catch(() => undefined);
      speakFrom(indexRef.current, generationRef.current, next);
    }
  };

  const styles = StyleSheet.create({
    row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: theme.spacing.sm },
    note: {
      color: theme.colors.onSurfaceMuted,
      fontSize: typography.label,
      lineHeight: typography.label * typography.lineHeightMultiplier,
    },
  });

  if (!spokenText(text, locale)) return null;

  return (
    <View style={styles.row} accessibilityLabel={t("refinement2c.readAloudLabel", { title })}>
      {state === "idle" || state === "unavailable" ? (
        <Chip label={t("refinement2c.readAloud")} icon="volume-high" onPress={start} />
      ) : null}
      {state === "speaking" ? (
        <>
          <Chip label={t("refinement2c.readAloudPause")} icon="pause" onPress={pause} />
          <Chip label={t("refinement2c.readAloudStop")} icon="stop" onPress={stop} />
        </>
      ) : null}
      {state === "paused" ? (
        <>
          <Chip label={t("refinement2c.readAloudResume")} icon="play" onPress={resume} />
          <Chip label={t("refinement2c.readAloudStop")} icon="stop" onPress={stop} />
        </>
      ) : null}
      {/* Package 2D: speed is a rare adjustment — it only joins
          pause/stop while reading, never a permanent second pill. */}
      {state === "speaking" || state === "paused" ? (
        <Chip
          label={t("refinement2c.readAloudSpeed", {
            rate: rate.toLocaleString(locale, { maximumFractionDigits: 2 }),
          })}
          icon="speedometer"
          onPress={cycleRate}
        />
      ) : null}
      {state === "unavailable" ? (
        <Text style={styles.note} accessibilityLiveRegion="polite">
          {t("refinement2c.readAloudUnavailable")}
        </Text>
      ) : null}
    </View>
  );
}
