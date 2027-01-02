/**
 * QA médio regression (Liquid Glass hero): openBoard measures
 * the tapped card asynchronously, so a double tap must open the
 * LAST board tapped and a back press during the measure must
 * not resurrect the board page. The capture is a controllable
 * deferred; everything else is the real component.
 */
import { act, cleanup, fireEvent, screen } from "@testing-library/react-native";

import { useUiStore } from "../../store/ui-store";
import { ThemeProvider } from "../../theme-context";
import { renderWithProviders } from "../../test-utils/render";
import { captureSheetOrigin } from "../glass-sheet";
import { loadPastExamCatalog } from "../../practice/past-exams-service";
import { PastExamsSection } from "./past-exams";

jest.mock("../../practice/past-exams-service", () => ({
  loadPastExamCatalog: jest.fn(),
  preparePastExam: jest.fn(),
}));
jest.mock("../../practice/content-pack-service", () => ({
  loadContentPackSnapshot: () => ({ version: 1 }),
  subscribeContentPacks: () => () => undefined,
}));
jest.mock("../../refinement/resume-store", () => ({
  loadResumeStateRaw: () => Promise.resolve(null),
}));
jest.mock("../glass-sheet", () => {
  const actual = jest.requireActual("../glass-sheet");
  return { ...actual, captureSheetOrigin: jest.fn() };
});

const entry = (id: string, bancaNome: string) => ({
  id,
  bancaNome,
  year: 2025,
  editionLabel: "2025",
  title: `${bancaNome} 2025`,
  slots: [],
  available: 50,
  expected: 50,
  firstNumber: 1,
  missingNumbers: [],
  annulledNumbers: [],
  complete: true,
  coverage: 1,
  durationMinutes: 180,
  sourceUrl: null,
  licenseAttribution: null,
  boardOrder: null,
  level: null,
});

/** Deferred captures, resolved by hand in tap order. */
let captures: Array<(rect: { x: number; y: number; width: number; height: number }) => void> = [];

beforeEach(() => {
  captures = [];
  useUiStore.setState({ themeId: "liquid-glass", reduceMotion: false, lowEndMode: "auto" });
  (loadPastExamCatalog as jest.Mock).mockResolvedValue([
    entry("etec-2025", "ETEC"),
    entry("enem-2025", "ENEM"),
  ]);
  (captureSheetOrigin as jest.Mock).mockImplementation(
    () =>
      new Promise((resolve) => {
        captures.push(resolve);
      }),
  );
});

afterEach(async () => {
  cleanup();
  await act(async () => {
    useUiStore.setState({ themeId: "initial-dark", reduceMotion: false, lowEndMode: "auto" });
  });
});

async function renderSection(onBack = jest.fn()) {
  await renderWithProviders(
    <ThemeProvider>
      <PastExamsSection
        data={{ exams: [] } as never}
        onBack={onBack}
        onStart={async () => undefined}
      />
    </ThemeProvider>,
  );
  // Catalog loaded: both complete boards are tappable cards.
  expect(await screen.findByRole("button", { name: "ETEC" })).toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "ENEM" })).toBeOnTheScreen();
  return onBack;
}

describe("past exams hero open generation guard (QA médio)", () => {
  it("double tap: the stale first capture opens nothing, the last board wins", async () => {
    await renderSection();
    await fireEvent.press(screen.getByRole("button", { name: "ETEC" }));
    await fireEvent.press(screen.getByRole("button", { name: "ENEM" }));
    expect(captures).toHaveLength(2);
    // The first (stale) measure resolves late: still on entry.
    await act(async () => captures[0]?.({ x: 24, y: 400, width: 170, height: 88 }));
    expect(screen.queryByRole("header", { name: "ETEC" })).toBeNull();
    expect(screen.queryByRole("header", { name: "ENEM" })).toBeNull();
    // The current measure resolves: ENEM page, not ETEC.
    await act(async () => captures[1]?.({ x: 200, y: 400, width: 170, height: 88 }));
    expect(screen.getByRole("header", { name: "ENEM" })).toBeOnTheScreen();
    expect(screen.queryByRole("header", { name: "ETEC" })).toBeNull();
  });

  it("back during the measure: the resolution does not resurrect the board", async () => {
    const onBack = await renderSection();
    await fireEvent.press(screen.getByRole("button", { name: "ETEC" }));
    expect(captures).toHaveLength(1);
    await fireEvent.press(screen.getByRole("button", { name: "Voltar ao Praticar" }));
    expect(onBack).toHaveBeenCalledTimes(1);
    await act(async () => captures[0]?.({ x: 24, y: 400, width: 170, height: 88 }));
    expect(screen.queryByRole("header", { name: "ETEC" })).toBeNull();
    // Still on the entry screen.
    expect(screen.getByRole("button", { name: "ENEM" })).toBeOnTheScreen();
  });
});
