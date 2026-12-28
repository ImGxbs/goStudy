/** Descobrir aulas A+B+C: generic entry opens the B grade (search
 * only, no chip rows before results, top-3 pre-selected, duplicates
 * "já tem", fixed summary bar); context entry opens the ready
 * drawer (hero, recommended, watch/add in one tap, ver mais keeps
 * selection); watching unsaved never saves. */
import { act, screen, userEvent } from "@testing-library/react-native";
import { useState } from "react";
import { Linking } from "react-native";

import type { Lesson, Subject, Topic } from "@study-platform/core";
import type { LessonCandidate } from "@study-platform/discovery";

import * as discoveryService from "../../services/discovery-service";
import { sectionStateStore } from "../../store/section-state-logic";
import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { LessonDiscoverySection } from "./discovery-sections";

jest.useFakeTimers();

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/study",
    useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
    useLocalSearchParams: () =>
      (globalThis as { __discoverParams?: Record<string, string> }).__discoverParams ?? {},
    Link: () => null,
  };
});

jest.mock("../../services/discovery-service", () => ({
  getYouTubeKeyStatus: jest.fn(async () => ({ configured: false })),
  getLessonSearchSource: jest.fn(async () => "keyless"),
  setLessonSearchSource: jest.fn(async () => undefined),
  saveLessonCandidates: jest.fn(async (list: unknown[]) => list.length),
  saveQuestionCandidates: jest.fn(async () => 0),
  searchLessonsOnline: jest.fn(),
  searchQuestionsOnline: jest.fn(),
}));

const subjects = [{ id: "mat", name: "Matemática" }] as unknown as Subject[];
const topics = [{ id: "funcoes", subjectId: "mat", name: "Funções" }] as unknown as Topic[];

function candidate(index: number): LessonCandidate {
  return {
    providerId: "youtube",
    externalId: `video-${index}`,
    title: `Aula de funções ${index}`,
    description: null,
    channelTitle: "Canal Aula",
    url: `https://www.youtube.com/watch?v=video-${index}`,
    thumbnailUrl: null,
    durationSeconds: 600,
    publishedAt: null,
    attribution: "YouTube",
  };
}

const candidates = [0, 1, 2, 3, 4].map(candidate);
const savedDuplicate = {
  id: "lesson-dup",
  provider: "youtube",
  providerRef: "video-1",
  url: "https://www.youtube.com/watch?v=video-1",
  title: "Aula de funções 1",
} as Lesson;

function setParams(params: Record<string, string>) {
  (globalThis as { __discoverParams?: Record<string, string> }).__discoverParams = params;
}

beforeEach(() => {
  jest.clearAllMocks();
  sectionStateStore.clear();
  useUiStore.getState().setQuestionChrome(null);
  setParams({});
  jest.mocked(discoveryService.searchLessonsOnline).mockResolvedValue({
    providerId: "youtube",
    candidates,
    nextPageToken: null,
  });
  jest
    .mocked(discoveryService.saveLessonCandidates)
    .mockImplementation(async (list) => list.length);
});

afterEach(() => {
  useUiStore.getState().setQuestionChrome(null);
});

describe("LessonDiscoverySection grade (generic entry)", () => {
  it("asks only search first, then grid with top-3 pre-selected and summary bar", async () => {
    const onOpenLesson = jest.fn();
    function Harness() {
      const [lessons, setLessons] = useState<Lesson[]>([savedDuplicate]);
      return (
        <LessonDiscoverySection
          subjects={subjects}
          topics={topics}
          playlists={[]}
          lessons={lessons}
          onSaved={() =>
            setLessons([
              savedDuplicate,
              {
                id: "lesson-new",
                provider: "youtube",
                providerRef: "video-0",
                url: "https://www.youtube.com/watch?v=video-0",
                title: "Aula de funções 0",
              } as Lesson,
            ])
          }
          onOpenLesson={onOpenLesson}
        />
      );
    }
    await renderWithProviders(<Harness />);
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });

    // No chip rows before results; source/key never in the main flow.
    expect(screen.queryByText("Revisão")).toBeNull();
    expect(screen.queryByText(/sem chave|chave/i)).toBeNull();
    expect(useUiStore.getState().questionChrome?.footer ?? null).toBeNull();

    await user.type(screen.getByTestId("discover-search"), "funções");
    await user.press(screen.getByText("Buscar aulas"));

    expect(await screen.findByTestId("discover-card-0")).toBeOnTheScreen();
    expect(screen.getByText("já tem")).toBeOnTheScreen();
    // Intent chips appear only with results.
    expect(screen.getByText("Revisão")).toBeOnTheScreen();
    expect(screen.getByText("Exercícios")).toBeOnTheScreen();
    // Top-3 non-duplicates pre-selected (duplicate video-1 skipped).
    const footer = useUiStore.getState().questionChrome?.footer;
    expect(useUiStore.getState().questionChrome?.pathname).toBe("/study");
    expect(footer?.summaryTitle).toBe("3 selecionadas");
    expect(footer?.actionLabel).toBe("Adicionar");

    // Toggling a fourth card updates the bar; adding saves exactly
    // the selected, marks them new and offers Assistir a primeira.
    await user.press(screen.getByTestId("discover-card-4"));
    expect(useUiStore.getState().questionChrome?.footer?.summaryTitle).toBe("4 selecionadas");
    await act(async () => {
      useUiStore.getState().questionChrome?.footer?.onPress();
    });
    expect(discoveryService.saveLessonCandidates).toHaveBeenCalledTimes(1);
    const savedList = jest.mocked(discoveryService.saveLessonCandidates).mock.calls[0]![0];
    expect(savedList.map((entry) => entry.externalId)).toEqual([
      "video-0",
      "video-2",
      "video-3",
      "video-4",
    ]);
    expect(await screen.findByText(/4 aulas salvas/)).toBeOnTheScreen();
    expect(screen.getAllByText("nova").length).toBeGreaterThan(0);
    await user.press(await screen.findByTestId("discover-watch-first"));
    expect(onOpenLesson).toHaveBeenCalledWith(expect.objectContaining({ id: "lesson-new" }));
  });
});

describe("LessonDiscoverySection drawer (context entry)", () => {
  it("auto-opens the sheet, auto-searches keyless once, ver mais keeps selection", async () => {
    setParams({
      catalogQuery: "Matemática Funções",
      catalogSubject: "Matemática",
      catalogTopic: "Funções",
    });
    const openUrl = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined as never);
    const onOpenLesson = jest.fn();
    await renderWithProviders(
      <LessonDiscoverySection
        subjects={subjects}
        topics={topics}
        playlists={[]}
        lessons={[savedDuplicate]}
        onSaved={jest.fn()}
        onOpenLesson={onOpenLesson}
      />,
    );
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });

    // Hero in the drawer (the grade page behind it carries the same
    // context heading, so match all and rely on sheet testIDs).
    expect((await screen.findAllByText("Para Funções")).length).toBeGreaterThanOrEqual(1);
    expect(discoveryService.searchLessonsOnline).toHaveBeenCalledTimes(1);
    expect(discoveryService.searchLessonsOnline).toHaveBeenCalledWith(
      "Matemática Funções",
      expect.anything(),
      10,
      null,
      expect.anything(),
      "keyless",
    );
    // Recommended hero (first non-duplicate) + one-tap actions.
    expect(await screen.findByTestId("discover-watch-now")).toBeOnTheScreen();
    expect(screen.getByTestId("discover-add-recommended")).toBeOnTheScreen();
    expect(screen.getByText("Recomendada para agora")).toBeOnTheScreen();
    // No summary bar while the drawer is open.
    expect(useUiStore.getState().questionChrome?.footer ?? null).toBeNull();

    // Watch unsaved: external YouTube, nothing saved, player not fed
    // a transient lesson.
    await user.press(screen.getByTestId("discover-watch-now"));
    expect(openUrl).toHaveBeenCalledWith("https://www.youtube.com/watch?v=video-0");
    expect(onOpenLesson).not.toHaveBeenCalled();
    expect(discoveryService.saveLessonCandidates).not.toHaveBeenCalled();

    // Ver mais expands to the grade preserving query/selection; the
    // summary bar appears with the inferred destination.
    await user.press(screen.getByTestId("discover-see-more"));
    const footer = useUiStore.getState().questionChrome?.footer;
    expect(footer?.summaryTitle).toBe("3 selecionadas");
    expect(footer?.summarySubtitle).toBe("vão para Matemática · Funções");
    expect(screen.getByTestId("discover-search").props.value).toBe("Matemática Funções");
    openUrl.mockRestore();
  });
});
