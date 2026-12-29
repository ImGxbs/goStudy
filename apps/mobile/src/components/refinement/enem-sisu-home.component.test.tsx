/** ENEM/SISU A: hero estimativa+faixa+alavanca, hero contextual
 * com simulado aberto/dia 2, grade 4 tiles, áreas tocáveis, SISU
 * gap visível sem redigitar + Ajustar em sheet com
 * pré-preenchimento, primeira vez sem beco, barra fixa escopada. */
import { act, screen, userEvent } from "@testing-library/react-native";

import type {
  EnemMockRecord,
  SisuSimulation,
  TriEstimate,
} from "../../refinement/refinement2b-logic";
import { sectionStateStore } from "../../store/section-state-logic";
import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { GlassSheetHostProvider } from "../glass-sheet";
import { EnemSisuHome, type EnemSisuHomeProps } from "./enem-sisu-home";

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/practice",
    useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), back: jest.fn() }),
  };
});

const mockLoadSisu = jest.fn<Promise<SisuSimulation[]>, []>();
const mockSaveSisu = jest.fn<Promise<SisuSimulation[]>, [unknown]>();
jest.mock("../../refinement/refinement2b-service", () => ({
  loadSisuSimulations: () => mockLoadSisu(),
  saveSisuSimulation: (simulation: unknown) => mockSaveSisu(simulation),
  deleteSisuSimulation: jest.fn(async () => []),
}));

jest.useFakeTimers();

const result: TriEstimate = {
  areas: [
    { area: "linguagens", correct: 34, total: 45, estimate: 655, low: 631, high: 679 },
    { area: "ciencias-humanas", correct: 31, total: 45, estimate: 630, low: 606, high: 654 },
    { area: "ciencias-natureza", correct: 27, total: 45, estimate: 598, low: 574, high: 622 },
    { area: "matematica", correct: 25, total: 45, estimate: 585, low: 561, high: 609 },
  ],
  overall: 642,
  overallLow: 618,
  overallHigh: 666,
  essayScore: 720,
  overallWithEssay: 651,
};

function mockRecord(patch: Partial<EnemMockRecord> = {}): EnemMockRecord {
  return {
    id: "mock-1",
    kind: "full",
    structure: "two-day",
    status: "finished",
    examIds: { day1: "e1", day2: "e2", single: null },
    questionIds: { day1: [], day2: [], single: [] },
    areaByQuestionId: {},
    coverage: [
      { area: "linguagens", have: 45, target: 45, partial: false },
      { area: "ciencias-humanas", have: 45, target: 45, partial: false },
      { area: "ciencias-natureza", have: 45, target: 45, partial: false },
      { area: "matematica", have: 45, target: 45, partial: false },
    ],
    partial: false,
    startedAt: "2026-12-28T10:00:00.000Z",
    finishedAt: "2026-12-29T10:00:00.000Z",
    essaySubmissionId: null,
    essayScore: 720,
    result,
    ...patch,
  };
}

const savedSisu: SisuSimulation = {
  id: "sisu-1",
  courseName: "Ciências Biológicas",
  institutionName: "",
  cutoffScore: 668,
  weights: {
    linguagens: 1,
    "ciencias-humanas": 1,
    "ciencias-natureza": 2,
    matematica: 1,
    essay: 1,
  },
  scores: {
    linguagens: 655,
    "ciencias-humanas": 630,
    "ciencias-natureza": 598,
    matematica: 585,
    essay: 720,
  },
  createdAt: "2026-12-29T10:00:00.000Z",
};

function props(patch: Partial<EnemSisuHomeProps> = {}): EnemSisuHomeProps {
  return {
    active: null,
    latest: mockRecord(),
    history: [mockRecord()],
    linkedEssayScore: 720,
    structure: "two-day",
    onStructureChange: jest.fn(),
    busy: false,
    expiredNotice: false,
    onStartQuick: jest.fn(),
    onStartFull: jest.fn(),
    onContinueActive: jest.fn(),
    onAbandonActive: jest.fn(),
    onOpenEssay: jest.fn(),
    onOpenResult: jest.fn(),
    onTrainArea: jest.fn(),
    trainingSubjectName: (area) =>
      area === "ciencias-natureza"
        ? "Física"
        : area === "matematica"
          ? "Matemática"
          : area === "linguagens"
            ? "Português"
            : "História",
    ...patch,
  };
}

async function renderHome(p: EnemSisuHomeProps) {
  const rendered = await renderWithProviders(
    <GlassSheetHostProvider>
      <EnemSisuHome {...p} />
    </GlassSheetHostProvider>,
  );
  // Let the saved-simulations load land (seed + gap).
  await act(async () => undefined);
  return rendered;
}

beforeEach(() => {
  sectionStateStore.clear();
  useUiStore.setState({ questionChrome: null });
  mockLoadSisu.mockReset().mockResolvedValue([]);
  mockSaveSisu.mockReset().mockResolvedValue([]);
});

describe("EnemSisuHome (A)", () => {
  it("estimate hero: range + leverage by SISU weight, areas train, grade 4, gap bar", async () => {
    mockLoadSisu.mockResolvedValue([savedSisu]);
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderHome(p);

    expect(screen.getByText("Estimativa honesta, sem fingir nota oficial")).toBeTruthy();
    expect(screen.getByText("642 · faixa 618–666")).toBeTruthy();
    // Natureza 598 × peso 2 beats Matemática 585 as leverage.
    expect(
      screen.getByText("Natureza 598 é onde mais dá pra subir · peso 2 no seu SISU"),
    ).toBeTruthy();
    expect(screen.getByText("Treinar Natureza")).toBeTruthy();
    // Areas with real estimates, tappable.
    expect(screen.getByText("Linguagens")).toBeTruthy();
    expect(screen.getByText("655")).toBeTruthy();
    expect(screen.getByText("598")).toBeTruthy();
    // Grade Rápido/Completo/Redação/SISU with real metas.
    expect(screen.getByText("15 questões · ~30 min")).toBeTruthy();
    expect(screen.getByText("180 · 2 dias ou 1")).toBeTruthy();
    expect(screen.getByText("720 vinculada ✓")).toBeTruthy();
    // Weighted average is honestly 631 (sketch 651 was unweighted).
    expect(screen.getByText("faltam 37 pontos")).toBeTruthy();
    // No SISU form open on the home scroll.
    expect(screen.queryByText("Curso")).toBeNull();

    // Fixed bar: gap visible without retyping, scoped to /practice.
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/practice");
    expect(chrome?.footer?.summaryTitle).toBe("Ciências Biológicas");
    expect(chrome?.footer?.summarySubtitle).toBe(
      "média 631 · corte 668 informado por você · faltam 37",
    );
    expect(chrome?.footer?.actionLabel).toBe("Ver SISU");

    // Hero trains the leverage area; area row trains its own.
    await user.press(screen.getByTestId("enem-sisu-hero"));
    expect(p.onTrainArea).toHaveBeenCalledWith("ciencias-natureza");
    await user.press(screen.getByTestId("enem-sisu-area-matematica"));
    expect(p.onTrainArea).toHaveBeenCalledWith("matematica");

    // SISU tile opens Ajustar already filled from the saved
    // simulation — nothing to retype.
    await user.press(screen.getByTestId("enem-sisu-tile-sisu"));
    expect(await screen.findByText("Ajustar SISU")).toBeTruthy();
    expect(screen.getByDisplayValue("Ciências Biológicas")).toBeTruthy();
    expect(screen.getByDisplayValue("668")).toBeTruthy();
    expect(screen.getByText("Faltam 37 pontos")).toBeTruthy();
  });

  it("prefill from the latest mock is said in Ajustar when nothing saved", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderHome(p);

    // Bar invites informing course/cutoff (no dead end).
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.summaryTitle).toBe("SISU sem curso ainda");
    expect(chrome?.footer?.actionLabel).toBe("Informar");

    await user.press(screen.getByTestId("enem-sisu-tile-sisu"));
    expect(await screen.findByText("Ajustar SISU")).toBeTruthy();
    expect(
      screen.getByText(
        "Notas preenchidas com a estimativa do seu último simulado ENEM. Você pode ajustar.",
      ),
    ).toBeTruthy();
    expect(screen.getByDisplayValue("598")).toBeTruthy();
    expect(screen.getByDisplayValue("720")).toBeTruthy();
  });

  it("open mock: contextual hero starts day 2, grade locked, bar continues", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const active = mockRecord({
      status: "awaiting_day2",
      result: null,
      examIds: { day1: "e1", day2: null, single: null },
    });
    const p = props({ active, history: [mockRecord()] });
    await renderHome(p);

    expect(screen.getByText("Como a prova real, no seu ritmo")).toBeTruthy();
    expect(screen.getByText("Dia 1 feito ✓")).toBeTruthy();
    expect(screen.getByText("Redação 720 vinculada · dia 2 espera você")).toBeTruthy();
    expect(screen.getByText("Começar dia 2")).toBeTruthy();
    // Prova rows + honest coverage.
    expect(screen.getByText("90 questões + redação · 5h30")).toBeTruthy();
    expect(screen.getByText("cobertura 180/180 conferida")).toBeTruthy();
    // Starting another mock while one is open is locked, said so.
    expect(screen.getAllByText("simulado aberto")).toHaveLength(2);
    expect(screen.getByTestId("enem-sisu-tile-quick").props.accessibilityState.disabled).toBe(true);

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/practice");
    expect(chrome?.footer?.actionLabel).toBe("Começar dia 2");
    expect(chrome?.footer?.summaryTitle).toBe("Dia 1 feito ✓");

    await user.press(screen.getByTestId("enem-sisu-hero"));
    expect(p.onContinueActive).toHaveBeenCalledTimes(1);
    await act(async () => chrome?.footer?.onPress());
    expect(p.onContinueActive).toHaveBeenCalledTimes(2);
  });

  it("first time: invitation hero, what-happens rows, Redação/SISU grade, start bar", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props({ latest: null, history: [], linkedEssayScore: null });
    await renderHome(p);

    expect(screen.getByText("Comece curto ou como a prova real")).toBeTruthy();
    expect(screen.getByText("Descubra sua faixa")).toBeTruthy();
    expect(screen.getByText("15 questões oficiais já dão uma estimativa")).toBeTruthy();
    expect(screen.getByText("gabarito só no fim")).toBeTruthy();
    expect(screen.getByText("faixa honesta, não nota oficial")).toBeTruthy();
    expect(screen.getByText("vale no dia 1")).toBeTruthy();
    expect(screen.getByText("informar curso/corte")).toBeTruthy();
    // Sketch A first time: hero carries Rápido/Completo.
    expect(screen.queryByTestId("enem-sisu-tile-quick")).toBeNull();
    expect(screen.queryByTestId("enem-sisu-tile-full")).toBeNull();
    expect(screen.getByTestId("enem-sisu-tile-essay")).toBeTruthy();
    expect(screen.getByTestId("enem-sisu-tile-sisu")).toBeTruthy();
    // No wall of zeros, no form as the door.
    expect(screen.queryByText("Curso")).toBeNull();

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.summaryTitle).toBe("Nenhum simulado ainda");
    expect(chrome?.footer?.actionLabel).toBe("Começar");
    await act(async () => chrome?.footer?.onPress());
    expect(p.onStartQuick).toHaveBeenCalledTimes(1);

    // SISU without a course is a clear door, invalid save is an
    // inline notice (never a generic Alert).
    await user.press(screen.getByTestId("enem-sisu-tile-sisu"));
    expect(await screen.findByText("Ajustar SISU")).toBeTruthy();
    await user.press(screen.getByText("Simular e salvar"));
    expect(
      await screen.findByText(/Confira os valores: notas e corte entre 0 e 1000/),
    ).toBeTruthy();
    expect(mockSaveSisu).not.toHaveBeenCalled();
  });

  it("Completo tile opens the structure sheet before starting", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const p = props();
    await renderHome(p);

    await user.press(screen.getByTestId("enem-sisu-tile-full"));
    expect(await screen.findByText("Simulado completo")).toBeTruthy();
    expect(screen.getByText("Em 2 dias, como a prova real")).toBeTruthy();
    expect(screen.getByText("Tudo de uma vez (180 questões)")).toBeTruthy();
    expect(p.onStartFull).not.toHaveBeenCalled();

    await user.press(screen.getByText("Começar simulado completo"));
    expect(p.onStartFull).toHaveBeenCalledTimes(1);
  });

  it("bar does not leak: unmounting the home clears the chrome", async () => {
    const p = props();
    const rendered = await renderHome(p);
    expect(useUiStore.getState().questionChrome?.pathname).toBe("/practice");
    await act(async () => rendered.unmount());
    expect(useUiStore.getState().questionChrome).toBeNull();
  });
});
