/** Redação A+B: hero contextual (rascunho > última correção >
 * primeira vez), tema sorteado, faixa/barras C1–C5 tocáveis,
 * grade, barra fixa focus-owned sem vazar, correção keyless que
 * vira hero, reescrita tentativa-primeiro (modelo só depois),
 * erro com rascunho salvo e retry. */
import { act, fireEvent, screen, userEvent } from "@testing-library/react-native";

import type { EssaySubmission } from "@study-platform/core";

import * as aiToolsService from "../../refinement/ai-tools-service";
import { sectionStateStore } from "../../store/section-state-logic";
import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { EssaySection } from "./essay-section";

jest.useFakeTimers();

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/practice",
    useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), back: jest.fn() }),
    useLocalSearchParams: () => ({}),
  };
});

jest.mock("../../refinement/ai-tools-service", () => ({
  correctEssayWithAi: jest.fn(),
  deleteEssay: jest.fn(async () => undefined),
  listEssays: jest.fn(async () => []),
  loadEssayDraft: jest.fn(async () => null),
  saveEssayDraft: jest.fn(async () => undefined),
}));

const LONG_ESSAY = [
  "A herança africana é parte central da identidade brasileira e sua valorização enfrenta desafios históricos persistentes no país inteiro.",
  "Em primeiro lugar, o apagamento cultural nas escolas reduz o contato dos jovens com referências negras importantes para a formação cidadã.",
  "Portanto, o governo deve promover, por meio de políticas educacionais contínuas, a valorização dessa herança, a fim de garantir reconhecimento e respeito.",
].join("\n\n");

function correctedEssay(id = "e2", total = 720): EssaySubmission {
  const scores = [160, 160, 120, 160, 120];
  return {
    id,
    profileId: "p1",
    theme: "Desafios para a valorização da herança africana no Brasil",
    text: LONG_ESSAY,
    correction: {
      competencies: (["C1", "C2", "C3", "C4", "C5"] as const).map((cid, index) => ({
        id: cid,
        score: scores[index] as number,
        comment: `Comentário ${cid} da correção.`,
      })),
      total,
      strengths: ["Tese clara desde a introdução"],
      fixes: ["Aprofundar a argumentação do segundo parágrafo"],
      weakestParagraph: {
        index: 2,
        rewrite: "MODELO-SECRETO do parágrafo reescrito pela IA.",
        why: "Conecta causa e consequência.",
      },
      overallComment: "Boa redação, com alavanca clara na argumentação.",
    },
    aiProvider: "pollinations",
    aiModel: "modelo",
    correctedAt: "2026-12-29T10:00:00.000Z",
    createdAt: "2026-12-29T10:00:00.000Z",
    updatedAt: "2026-12-29T10:00:00.000Z",
    deletedAt: null,
    originDeviceId: "dev",
  } as EssaySubmission;
}

beforeEach(() => {
  jest.clearAllMocks();
  sectionStateStore.clear();
  useUiStore.getState().setQuestionChrome(null);
  jest.mocked(aiToolsService.listEssays).mockResolvedValue([]);
  jest.mocked(aiToolsService.loadEssayDraft).mockResolvedValue(null);
  jest.mocked(aiToolsService.saveEssayDraft).mockResolvedValue(undefined);
  jest.mocked(aiToolsService.deleteEssay).mockResolvedValue(undefined);
  jest.mocked(aiToolsService.correctEssayWithAi).mockResolvedValue(correctedEssay());
});

afterEach(() => {
  useUiStore.getState().setQuestionChrome(null);
});

describe("EssaySection A+B", () => {
  it("primeira vez: tema sorteado, como funciona, grade e barra sem chave — sem título duplicado nem zeros", async () => {
    await renderWithProviders(<EssaySection />);
    expect(await screen.findByText("Sua primeira redação")).toBeOnTheScreen();
    expect(screen.getByText("Tema sorteado p/ você")).toBeOnTheScreen();
    // Promessa do B sem nota inventada: o que você recebe.
    expect(screen.getByText("O que você recebe")).toBeOnTheScreen();
    expect(screen.getByText("Nota por competência")).toBeOnTheScreen();
    expect(screen.getByText("Pontos fortes e correções")).toBeOnTheScreen();
    expect(screen.getByText("Reescrita do pior parágrafo")).toBeOnTheScreen();
    expect(screen.getByText("modelo só depois de você tentar")).toBeOnTheScreen();
    expect(screen.getByTestId("essay-tile-themes")).toBeOnTheScreen();
    expect(screen.getByTestId("essay-tile-repertorio")).toBeOnTheScreen();
    expect(screen.queryByText("Correção de redação ENEM")).toBeNull();
    expect(screen.queryByText("0 de 1000")).toBeNull();
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/practice");
    expect(chrome?.footer?.summaryTitle).toBe("Sem cadastro, sem chave");
    expect(chrome?.footer?.actionLabel).toBe("Escrever");
    expect(chrome?.footer?.disabled).toBe(false);
  });

  it("escrever e corrigir sem chave: resultado vira hero B com alavanca e barras tocáveis", async () => {
    jest
      .mocked(aiToolsService.listEssays)
      .mockResolvedValueOnce([])
      .mockResolvedValue([correctedEssay()]);
    await renderWithProviders(<EssaySection />);
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    expect(await screen.findByText("Sua primeira redação")).toBeOnTheScreen();

    await user.press(screen.getByTestId("essay-hero"));
    const field = await screen.findByTestId("essay-editor-text");
    await act(async () => fireEvent.changeText(field, LONG_ESSAY));
    await user.press(screen.getByTestId("essay-editor-correct"));

    expect(aiToolsService.correctEssayWithAi).toHaveBeenCalledTimes(1);
    // Hero B: nota + alavanca C3 (120 → 160), barras tocáveis e
    // grade enxuta do esboço (Novo tema · Repertório, nada mais).
    expect(await screen.findByText("720 de 1000")).toBeOnTheScreen();
    expect(screen.getByText(/C3 argumentação \(120\) é a maior alavanca/)).toBeOnTheScreen();
    expect(screen.getByTestId("essay-competency-C3")).toBeOnTheScreen();
    expect(screen.getByTestId("essay-tile-new-theme")).toBeOnTheScreen();
    expect(screen.getByTestId("essay-tile-repertorio")).toBeOnTheScreen();
    expect(screen.queryByTestId("essay-tile-strengths")).toBeNull();
    expect(screen.queryByTestId("essay-tile-history")).toBeNull();
    expect(screen.queryByTestId("essay-tile-themes")).toBeNull();
    // Barra de resultado fresco abre a correção (no topo, não enterrada).
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.summaryTitle).toBe("Correção pronta · 720 de 1000");
    await act(async () => chrome?.footer?.onPress());
    expect(await screen.findByText("Correção detalhada")).toBeOnTheScreen();
    expect(screen.getByText("Comentário C3 da correção.")).toBeOnTheScreen();
    // Modelo da reescrita NÃO aparece na correção (tentativa primeiro).
    expect(screen.queryByText(/MODELO-SECRETO/)).toBeNull();
  });

  it("reescrita: modelo só depois da tentativa do aluno", async () => {
    jest.mocked(aiToolsService.listEssays).mockResolvedValue([correctedEssay()]);
    await renderWithProviders(<EssaySection />);
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    expect(await screen.findByText("720 de 1000")).toBeOnTheScreen();

    await user.press(screen.getByTestId("essay-hero"));
    expect(await screen.findByText("Reescrever o parágrafo 2")).toBeOnTheScreen();
    expect(screen.getByText("Seu parágrafo hoje")).toBeOnTheScreen();
    expect(screen.queryByText(/MODELO-SECRETO/)).toBeNull();

    // Tentativa curta não libera.
    const attempt = screen.getByTestId("essay-rewrite-attempt");
    await act(async () => fireEvent.changeText(attempt, "curto"));
    expect(screen.queryByText(/MODELO-SECRETO/)).toBeNull();

    await act(async () =>
      fireEvent.changeText(
        attempt,
        "Além disso, a ausência de referências negras no currículo enfraquece a identidade dos estudantes e perpetua o apagamento histórico brasileiro.",
      ),
    );
    await user.press(screen.getByTestId("essay-rewrite-reveal"));
    expect(await screen.findByText(/MODELO-SECRETO/)).toBeOnTheScreen();
  });

  it("rascunho aberto manda no hero mesmo com última correção (faixa C1–C5)", async () => {
    jest.mocked(aiToolsService.listEssays).mockResolvedValue([correctedEssay()]);
    jest
      .mocked(aiToolsService.loadEssayDraft)
      .mockResolvedValue({ theme: "Tema do rascunho", text: LONG_ESSAY });
    await renderWithProviders(<EssaySection />);
    expect(await screen.findByText("Continuar escrevendo")).toBeOnTheScreen();
    expect(screen.getByText("Rascunho salvo neste aparelho")).toBeOnTheScreen();
    expect(screen.getByText("Última correção")).toBeOnTheScreen();
    expect(screen.getByText("720 · toque p/ detalhes")).toBeOnTheScreen();
    expect(screen.getByTestId("essay-competency-C5")).toBeOnTheScreen();
    expect(screen.getByTestId("essay-tile-new-theme")).toBeOnTheScreen();
    expect(screen.getByTestId("essay-tile-themes")).toBeOnTheScreen();
    expect(screen.getByTestId("essay-tile-repertorio")).toBeOnTheScreen();
    expect(screen.getByTestId("essay-tile-history")).toBeOnTheScreen();
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.summaryTitle).toBe("Pronto p/ corrigir");
    expect(chrome?.footer?.actionLabel).toBe("Corrigir");
  });

  it("erro na correção: rascunho salvo, barra tenta de novo (sem beco)", async () => {
    jest
      .mocked(aiToolsService.loadEssayDraft)
      .mockResolvedValue({ theme: "Tema", text: LONG_ESSAY });
    jest
      .mocked(aiToolsService.correctEssayWithAi)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(correctedEssay());
    jest
      .mocked(aiToolsService.listEssays)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValue([correctedEssay()]);
    await renderWithProviders(<EssaySection />);
    expect(await screen.findByText("Continuar escrevendo")).toBeOnTheScreen();

    await act(async () => useUiStore.getState().questionChrome?.footer?.onPress());
    expect(await screen.findByText(/Redação salva no histórico/)).toBeOnTheScreen();
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.footer?.summaryTitle).toBe("Correção não rolou — rascunho salvo");
    expect(chrome?.footer?.actionLabel).toBe("Tentar de novo");
    // Rascunho continua no hero (nada se perdeu).
    expect(screen.getByText("Continuar escrevendo")).toBeOnTheScreen();

    await act(async () => chrome?.footer?.onPress());
    expect(await screen.findByText("720 de 1000")).toBeOnTheScreen();
  });

  it("barra é focus-owned: desmontar limpa o chrome (não vaza p/ outras abas)", async () => {
    const view = await renderWithProviders(<EssaySection />);
    expect(await screen.findByText("Sua primeira redação")).toBeOnTheScreen();
    expect(useUiStore.getState().questionChrome?.pathname).toBe("/practice");
    await act(async () => view.unmount());
    expect(useUiStore.getState().questionChrome).toBeNull();
  });

  it("histórico vazio tem ação; repertório abre com 2 do tema + checklist C5", async () => {
    await renderWithProviders(<EssaySection />);
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    expect(await screen.findByText("Sua primeira redação")).toBeOnTheScreen();
    await user.press(screen.getByTestId("essay-tile-repertorio"));
    expect(await screen.findByText("Repertório p/ o seu tema")).toBeOnTheScreen();
    expect(screen.getByText("Checklist da proposta (C5)")).toBeOnTheScreen();
    expect(screen.getByTestId("essay-repertorio-all")).toBeOnTheScreen();
  });
});
