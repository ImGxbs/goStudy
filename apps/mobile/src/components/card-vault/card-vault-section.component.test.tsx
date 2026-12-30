/** Anki e cloze C · Cofre dos cartões: estado real primeiro
 * (total/vencidos/lacunas), maiores baralhos tocáveis p/
 * Flashcards escopado, grade importar/exportar/lacuna/sem
 * duplicar em folhas, resultado sempre com próximo passo,
 * primeira vez sem parede de zeros, erro com retry, barra
 * fixa sem vazar. Termo da lacuna nunca na prévia. */
import { screen, userEvent, waitFor } from "@testing-library/react-native";
import * as DocumentPicker from "expo-document-picker";

import { importApkgFromUri, shareApkgExport } from "../../anki/anki-service";
import { importAnkiCards, loadSlice7Data, type Slice7Data } from "../../product/slice7-service";
import { createFlashcard } from "../../services/learning-service";
import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { CardVaultSection } from "./card-vault-section";

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/practice",
    useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), back: jest.fn() }),
  };
});

jest.mock("expo-document-picker", () => ({
  getDocumentAsync: jest.fn(async () => ({ canceled: true, assets: [] })),
}));

jest.mock("expo-file-system", () => ({
  Paths: { cache: "/cache" },
  File: class {
    exists = false;
    uri = "file:///cache/gostudy-anki.txt";
    create() {}
    delete() {}
    write = jest.fn(async () => undefined);
    text = jest.fn(async () => "Frente\tVerso\nOutra\tResposta");
  },
}));

jest.mock("expo-sharing", () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => undefined),
}));

jest.mock("../../product/slice7-service", () => ({
  loadSlice7Data: jest.fn(),
  importAnkiCards: jest.fn(async () => ({ imported: 2, duplicates: 0 })),
}));

jest.mock("../../anki/anki-service", () => ({
  importApkgFromUri: jest.fn(async () => ({
    imported: 3,
    duplicates: 1,
    skippedInvalid: 0,
    skippedOverLimit: 0,
    mediaRefs: 0,
    suspended: 0,
  })),
  shareApkgExport: jest.fn(async () => ({ shared: true, cards: 5 })),
}));

jest.mock("../../services/learning-service", () => ({
  createFlashcard: jest.fn(async () => ({})),
}));

const loadMock = loadSlice7Data as jest.MockedFunction<typeof loadSlice7Data>;
const pickerMock = DocumentPicker.getDocumentAsync as jest.MockedFunction<
  typeof DocumentPicker.getDocumentAsync
>;
const apkgImportMock = importApkgFromUri as jest.MockedFunction<typeof importApkgFromUri>;
const apkgExportMock = shareApkgExport as jest.MockedFunction<typeof shareApkgExport>;
const textImportMock = importAnkiCards as jest.MockedFunction<typeof importAnkiCards>;
const createMock = createFlashcard as jest.MockedFunction<typeof createFlashcard>;

const PAST = new Date(Date.now() - 3_600_000).toISOString();
const FUTURE = new Date(Date.now() + 86_400_000).toISOString();

function vaultData(patch: Partial<Slice7Data> = {}): Slice7Data {
  return {
    profileId: "p1",
    subjects: [
      { id: "bio", name: "Biologia" },
      { id: "his", name: "História" },
    ],
    topics: [],
    lessons: [],
    notes: [],
    questions: [],
    attempts: [],
    flashcards: [
      {
        id: "c1",
        subjectId: "bio",
        front: "O que é mitose?",
        back: "Divisão",
        dueAt: PAST,
        deletedAt: null,
      },
      {
        id: "c2",
        subjectId: "bio",
        front: "A {{c1::fotossíntese}} usa a luz",
        back: "fotossíntese",
        dueAt: PAST,
        deletedAt: null,
      },
      {
        id: "c3",
        subjectId: "bio",
        front: "Organela?",
        back: "Mitocôndria",
        dueAt: FUTURE,
        deletedAt: null,
      },
      {
        id: "c4",
        subjectId: "his",
        front: "Capital?",
        back: "Brasília",
        dueAt: FUTURE,
        deletedAt: null,
      },
      { id: "c5", subjectId: "his", front: "Ano?", back: "1500", dueAt: FUTURE, deletedAt: null },
    ],
    settings: {},
    ...patch,
  } as Slice7Data;
}

function renderVault() {
  const onOpenFlashcards = jest.fn();
  const onOpenSubjects = jest.fn();
  const onChanged = jest.fn();
  return {
    onOpenFlashcards,
    onOpenSubjects,
    onChanged,
    render: () =>
      renderWithProviders(
        <CardVaultSection
          onChanged={onChanged}
          onOpenFlashcards={onOpenFlashcards}
          onOpenSubjects={onOpenSubjects}
        />,
      ),
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  useUiStore.setState({ questionChrome: null });
  loadMock.mockResolvedValue(vaultData());
  pickerMock.mockResolvedValue({ canceled: true, assets: [] } as never);
});

describe("Cofre dos cartões C", () => {
  it("hero mostra o estado real e a barra fixa é Revisar vencidos", async () => {
    const vault = renderVault();
    await vault.render();
    expect(await screen.findByText("5 cartões")).toBeTruthy();
    expect(screen.getByText(/2 vencidos · 1 lacuna · nada preso aqui dentro/)).toBeTruthy();
    expect(screen.getByText("Maiores baralhos")).toBeTruthy();
    expect(screen.getByText("3 cartões · 2 vencidos")).toBeTruthy();
    expect(screen.getByText("2 cartões · em dia")).toBeTruthy();
    expect(screen.getByText("Ponte do cofre")).toBeTruthy();
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/practice");
    expect(chrome?.footer?.summaryTitle).toBe("2 vencidos esperando");
    // Visible pill stays short; the full sentence is the
    // accessibility label only (device screenshot regression:
    // the long text wrapped inside the pill and hid the summary).
    expect(chrome?.footer?.actionLabel).toBe("Revisar");
    expect(chrome?.footer?.label).toBe("Revisar 2 cartões vencidos nos Flashcards");
    chrome?.footer?.onPress();
    expect(vault.onOpenFlashcards).toHaveBeenCalledWith(null, true);
  });

  it("baralho tocado cai nos Flashcards da matéria, revisando os vencidos", async () => {
    const user = userEvent.setup();
    const vault = renderVault();
    await vault.render();
    await user.press(await screen.findByTestId("card-vault-deck-bio"));
    expect(vault.onOpenFlashcards).toHaveBeenCalledWith("bio", true);
    await user.press(screen.getByTestId("card-vault-deck-his"));
    expect(vault.onOpenFlashcards).toHaveBeenCalledWith("his", false);
  });

  it("importar .apkg termina em resultado com Revisar agora", async () => {
    const user = userEvent.setup();
    pickerMock.mockResolvedValue({
      canceled: false,
      assets: [{ uri: "file:///cache/baralho.apkg" }],
    } as never);
    const vault = renderVault();
    await vault.render();
    await user.press(await screen.findByTestId("card-vault-tile-import"));
    expect(await screen.findByText(/o .apkg ignora e mapeia sozinho/)).toBeTruthy();
    await user.press(screen.getByTestId("card-vault-import-apkg"));
    expect(await screen.findByText(/3 cartões importados do .apkg/)).toBeTruthy();
    expect(apkgImportMock).toHaveBeenCalled();
    await user.press(screen.getByTestId("card-vault-result-primary"));
    expect(vault.onOpenFlashcards).toHaveBeenCalledWith(null, true);
  });

  it("importar .txt entra na matéria que o app escolheu (maior baralho)", async () => {
    const user = userEvent.setup();
    pickerMock.mockResolvedValue({
      canceled: false,
      assets: [{ uri: "file:///cache/cartoes.txt" }],
    } as never);
    const vault = renderVault();
    await vault.render();
    await user.press(await screen.findByTestId("card-vault-tile-import"));
    await user.press(await screen.findByTestId("card-vault-import-txt"));
    expect(await screen.findByText(/2 cartões importados/)).toBeTruthy();
    expect(textImportMock).toHaveBeenCalledWith(expect.objectContaining({ subjectId: "bio" }));
  });

  it("lacuna: prévia sem o termo, erro antes do toque, resultado com revisão", async () => {
    const user = userEvent.setup();
    const vault = renderVault();
    await vault.render();
    await user.press(await screen.findByTestId("card-vault-tile-cloze"));
    await user.type(
      await screen.findByTestId("card-vault-cloze-sentence"),
      "O coração bombeia o sangue",
    );
    await user.type(screen.getByTestId("card-vault-cloze-term"), "fígado");
    expect(
      await screen.findByText("O termo precisa aparecer na frase, do jeitinho que você escreveu."),
    ).toBeTruthy();
    await user.clear(screen.getByTestId("card-vault-cloze-term"));
    await user.type(screen.getByTestId("card-vault-cloze-term"), "coração");
    const preview = await screen.findByText(/bombeia o sangue/);
    expect(preview.props.children).not.toContain("coração");
    await user.press(screen.getByTestId("card-vault-cloze-create"));
    expect(await screen.findByText("Lacuna guardada")).toBeTruthy();
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({
        subjectId: "bio",
        front: "O {{c1::coração}} bombeia o sangue",
      }),
    );
    await user.press(screen.getByTestId("card-vault-result-primary"));
    expect(vault.onOpenFlashcards).toHaveBeenCalledWith("bio", true);
  });

  it("exportar .apkg e sem-duplicar têm próximo passo, sem beco", async () => {
    const user = userEvent.setup();
    const vault = renderVault();
    await vault.render();
    await user.press(await screen.findByTestId("card-vault-tile-export"));
    await user.press(await screen.findByTestId("card-vault-export-apkg"));
    expect(await screen.findByText(/5 cartões exportados em .apkg/)).toBeTruthy();
    expect(apkgExportMock).toHaveBeenCalled();
    await user.press(screen.getByTestId("card-vault-result-secondary"));
    await user.press(await screen.findByTestId("card-vault-tile-dedupe"));
    expect(await screen.findByText("Sem duplicar, sem apagar")).toBeTruthy();
    await user.press(screen.getByTestId("card-vault-dedupe-import"));
    expect(await screen.findByTestId("card-vault-import-apkg")).toBeTruthy();
  });

  it("primeira vez: três jeitos de encher, sem parede de zeros", async () => {
    loadMock.mockResolvedValue(vaultData({ flashcards: [] }));
    const user = userEvent.setup();
    const vault = renderVault();
    await vault.render();
    expect(await screen.findByText("Guarde seus cartões")).toBeTruthy();
    expect(screen.getByText("Três jeitos de encher")).toBeTruthy();
    expect(screen.queryByText(/0 cartões/)).toBeNull();
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.summaryTitle).toBe("Comece por onde quiser");
    expect(chrome?.footer?.actionLabel).toBe("Importar");
    expect(chrome?.footer?.label).toBe("Importar do Anki");
    await user.press(screen.getByTestId("card-vault-way-lessons"));
    expect(vault.onOpenSubjects).toHaveBeenCalled();
  });

  it("falha de carga mostra erro com retry, nunca tela em branco", async () => {
    loadMock.mockRejectedValueOnce(new Error("db"));
    const user = userEvent.setup();
    const vault = renderVault();
    await vault.render();
    expect(await screen.findByText("Não consegui abrir o cofre")).toBeTruthy();
    await user.press(screen.getByText("Tentar de novo"));
    expect(await screen.findByText("5 cartões")).toBeTruthy();
    await waitFor(() =>
      expect(useUiStore.getState().questionChrome?.footer?.testID).toBe("card-vault-bar-review"),
    );
  });
});
