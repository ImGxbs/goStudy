/** Modo escola A · Pacote pronto: pacote já composto ao abrir
 * (sem Preparar, sem vazio falso, sem Widget), CTA honesto p/
 * cartões vencidos, tiles p/ cada fluxo, silêncio com dias reais
 * + silenciados da agenda, drawer com turnos/dias/steppers,
 * folha com prévia/escolha, primeira vez útil, barra com relógio. */
import { screen, userEvent } from "@testing-library/react-native";
import * as Sharing from "expo-sharing";

import {
  loadSchoolAgendaReminderTimes,
  loadSlice7Data,
  saveSlice7Settings,
  type Slice7Data,
} from "../../product/slice7-service";
import { syncAllReminders } from "../../services/planning-service";
import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { SchoolSection } from "./school-section";

const mockNavigate = jest.fn();
const mockFileWrite = jest.fn(async (content: string) => {
  void content;
});

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/practice",
    useRouter: () => ({ navigate: mockNavigate, push: jest.fn(), back: jest.fn() }),
  };
});

jest.mock("expo-file-system", () => ({
  Paths: { cache: "/cache" },
  File: class {
    exists = false;
    uri = "file:///cache/gostudy-folha-do-dia.html";
    create() {}
    delete() {}
    write = mockFileWrite;
  },
}));

jest.mock("expo-sharing", () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => undefined),
}));

jest.mock("../../product/slice7-service", () => ({
  loadSlice7Data: jest.fn(),
  loadSchoolAgendaReminderTimes: jest.fn(async () => []),
  saveSlice7Settings: jest.fn(async (settings: unknown) => settings),
}));

jest.mock("../../services/planning-service", () => ({
  syncAllReminders: jest.fn(async () => undefined),
}));

const PAST = new Date(Date.now() - 3_600_000).toISOString();

function packData(patch: Partial<Slice7Data> = {}): Slice7Data {
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  return {
    profileId: "p1",
    subjects: [{ id: "bio", name: "Biologia" }],
    topics: [],
    lessons: [
      {
        id: "l1",
        subjectId: "bio",
        title: "Fotossíntese",
        sortOrder: 1,
        completedAt: null,
        deletedAt: null,
      },
    ],
    notes: [1, 2, 3, 4].map((n) => ({
      id: `n${n}`,
      subjectId: "bio",
      topicId: null,
      title: `Resumo ${n}`,
      body: `Conteúdo ${n}`,
      updatedAt: new Date(Date.now() - n * 60_000).toISOString(),
      deletedAt: null,
    })),
    questions: [{ id: "q1", subjectId: "bio", topicId: null }],
    attempts: [
      {
        id: "a1",
        questionId: "q1",
        isCorrect: false,
        answeredAt: PAST,
        deletedAt: null,
      },
    ],
    flashcards: [1, 2].map((n) => ({
      id: `c${n}`,
      subjectId: "bio",
      topicId: null,
      front: `Pergunta ${n}`,
      back: `Resposta secreta ${n}`,
      dueAt: PAST,
      deletedAt: null,
    })),
    settings: {
      filterPresets: [],
      hoursPerDay: null,
      accessibility: {
        easyReading: false,
        highContrast: false,
        readForMe: false,
        extraTimePercent: 0,
      },
      schoolHours: {
        enabled: true,
        // Window covering now, every day: clock assertions stay
        // true whatever time the suite runs.
        startMinutes: Math.max(0, nowMinutes - 60),
        endMinutes: Math.min(23 * 60 + 59, nowMinutes + 60),
        weekdays: [0, 1, 2, 3, 4, 5, 6],
      },
    },
    ...patch,
  } as unknown as Slice7Data;
}

function emptyData(): Slice7Data {
  const data = packData();
  return {
    ...data,
    lessons: [],
    notes: [],
    questions: [],
    attempts: [],
    flashcards: [],
    settings: {
      ...data.settings,
      schoolHours: {
        enabled: false,
        startMinutes: 420,
        endMinutes: 750,
        weekdays: [1, 2, 3, 4, 5],
      },
    },
  } as Slice7Data;
}

jest.useFakeTimers();

describe("SchoolSection (A · Pacote pronto)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(loadSlice7Data).mockResolvedValue(packData());
    jest.mocked(loadSchoolAgendaReminderTimes).mockResolvedValue([]);
    useUiStore.setState({ questionChrome: null });
  });

  it("pack already composed on open: real counts, no Preparar, no widget, no answers", async () => {
    await renderWithProviders(<SchoolSection />);

    expect(await screen.findByText("4 itens p/ hoje")).toBeTruthy();
    expect(
      screen.getByText(
        "2 cartões vencidos · 1 erro p/ rever · 1 aula na sequência · sem respostas à vista",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Revisar cartões vencidos")).toBeTruthy();
    expect(screen.queryByText("Preparar pacote do dia")).toBeNull();
    expect(screen.queryByText(/widget/i)).toBeNull();
    expect(screen.queryByText(/Resposta secreta/)).toBeNull();
    // Title once: the shell owns "Modo escola", the section does not repeat it.
    expect(screen.queryByText("Modo escola")).toBeNull();
  });

  it("hero CTA opens due-card review; tiles open their own flows", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderWithProviders(<SchoolSection />);
    await screen.findByText("4 itens p/ hoje");

    await user.press(screen.getByTestId("school-hero"));
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: "/practice",
      params: expect.objectContaining({ section: "flashcards", start: "1" }),
    });

    await user.press(screen.getByTestId("school-tile-errors"));
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: "/practice",
      params: { section: "errors" },
    });

    await user.press(screen.getByTestId("school-tile-lesson"));
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: "/study",
      params: { subjectId: "bio", lessonId: "l1" },
    });

    await user.press(screen.getByTestId("school-reminders"));
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: "/progress",
      params: { section: "reminders" },
    });
  });

  it("silence line: real days, silenced agenda count, toggle resyncs", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    jest.mocked(loadSchoolAgendaReminderTimes).mockResolvedValue([Date.now() + 10 * 60_000]);
    await renderWithProviders(<SchoolSection />);
    await screen.findByText("4 itens p/ hoje");

    expect(screen.getByText(/todos os dias · 1 lembrete da agenda de hoje não toca/)).toBeTruthy();
    expect(screen.getByText(/não toca nem vira cobrança depois/)).toBeTruthy();

    await user.press(screen.getByTestId("school-toggle"));
    expect(saveSlice7Settings).toHaveBeenCalledWith(
      expect.objectContaining({
        schoolHours: expect.objectContaining({ enabled: false }),
      }),
    );
    expect(syncAllReminders).toHaveBeenCalled();
  });

  it("custom days read as the real list, never fixed seg a sex", async () => {
    const data = packData();
    data.settings.schoolHours.weekdays = [6];
    jest.mocked(loadSlice7Data).mockResolvedValue(data);
    await renderWithProviders(<SchoolSection />);
    await screen.findByText("4 itens p/ hoje");

    expect(screen.getByText(/^sáb/)).toBeTruthy();
    expect(screen.queryByText(/seg a sex/)).toBeNull();
  });

  it("edit drawer: named shifts, weekdays, custom steppers", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const data = packData();
    const startBefore = data.settings.schoolHours.startMinutes;
    jest.mocked(loadSlice7Data).mockResolvedValue(data);
    await renderWithProviders(<SchoolSection />);
    await screen.findByText("4 itens p/ hoje");

    await user.press(screen.getByTestId("school-edit"));
    expect(await screen.findByText(/Manhã · 07:00–12:30/)).toBeTruthy();
    expect(screen.getByText(/Tarde · 13:00–18:00/)).toBeTruthy();
    expect(screen.getByText(/Integral · 07:00–17:00/)).toBeTruthy();
    expect(screen.getByText("Horário próprio")).toBeTruthy();
    expect(screen.getByText("Começa às")).toBeTruthy();
    expect(screen.getByText("Termina às")).toBeTruthy();

    await user.press(screen.getByTestId("school-stepper-start-plus"));
    expect(saveSlice7Settings).toHaveBeenCalledWith(
      expect.objectContaining({
        schoolHours: expect.objectContaining({ startMinutes: startBefore + 15 }),
      }),
    );
  });

  it("sheet drawer: preview + choose summaries before sharing, no answers", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderWithProviders(<SchoolSection />);
    await screen.findByText("4 itens p/ hoje");

    await user.press(screen.getByTestId("school-tile-sheet"));
    expect(await screen.findByText("Resumos na folha (até 3)")).toBeTruthy();
    expect(screen.getByText("3 de 3 resumos")).toBeTruthy();
    // Pack preview lines, counts only.
    expect(screen.getByText(/2 flashcards para revisar/)).toBeTruthy();

    // Unchoose the newest summary; the sheet then carries 2.
    await user.press(screen.getByTestId("school-summary-n1"));
    expect(screen.getByText("2 de 3 resumos")).toBeTruthy();

    await user.press(screen.getByText("Compartilhar folha"));
    expect(Sharing.shareAsync).toHaveBeenCalledWith("file:///cache/gostudy-folha-do-dia.html", {
      mimeType: "text/html",
    });
    const html = String(mockFileWrite.mock.calls[0]?.[0] ?? "");
    expect(html).toContain("Resumo 2");
    expect(html).not.toContain("Resumo 1");
    expect(html).not.toContain("Resposta secreta");
  });

  it("fixed bar: clock state + Revisar, focus-owned on /practice", async () => {
    await renderWithProviders(<SchoolSection />);
    await screen.findByText("4 itens p/ hoje");

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/practice");
    expect(chrome?.footer?.testID).toBe("school-bar");
    expect(chrome?.footer?.actionLabel).toBe("Revisar");
    expect(chrome?.footer?.summaryTitle).toMatch(/^Silêncio até /);
    expect(chrome?.footer?.summarySubtitle).toMatch(/pacote já pronto/);
  });

  it("first time: light day with doors, 1-tap window chips enable", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    jest.mocked(loadSlice7Data).mockResolvedValue(emptyData());
    await renderWithProviders(<SchoolSection />);

    expect(await screen.findByText("Dia leve por aqui")).toBeTruthy();
    expect(screen.getByText("Praticar 5 questões")).toBeTruthy();
    expect(screen.getByText("07:00–12:30")).toBeTruthy();
    expect(screen.getByText(/Escolher a janela já liga o silêncio, seg a sex/)).toBeTruthy();
    expect(screen.getByText("Criar flashcard")).toBeTruthy();

    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.summaryTitle).toBe("Modo escola desligado");
    expect(chrome?.footer?.actionLabel).toBe("Ligar 07:00");

    await user.press(screen.getByText("13:00–18:00"));
    expect(saveSlice7Settings).toHaveBeenCalledWith(
      expect.objectContaining({
        schoolHours: expect.objectContaining({
          enabled: true,
          startMinutes: 780,
          endMinutes: 1080,
        }),
      }),
    );
  });

  it("loading is a skeleton, never blank", async () => {
    jest.mocked(loadSlice7Data).mockReturnValue(new Promise(() => undefined));
    await renderWithProviders(<SchoolSection />);
    expect(screen.getByTestId("school-loading")).toBeTruthy();
  });
});
