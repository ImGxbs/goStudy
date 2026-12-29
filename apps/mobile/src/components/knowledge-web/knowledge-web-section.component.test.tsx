/** Teia B+: guided map without hero — suggestion chip, peek bar
 * chrome, sheets for search/filters, first visit never empty. */
import { act, screen, userEvent } from "@testing-library/react-native";

import { useUiStore } from "../../store/ui-store";
import { renderWithProviders } from "../../test-utils/render";
import { GlassSheetHostProvider } from "../glass-sheet";
import { KnowledgeWebSection } from "./knowledge-web-section";

jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    usePathname: () => "/study",
    useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), back: jest.fn() }),
  };
});
jest.mock("../../knowledge-web/knowledge-service", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { INITIAL_KNOWLEDGE_PACKAGE } = require("../../knowledge-web/knowledge-data");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { emptyPersonalState } = require("../../knowledge-web/knowledge-logic");
  return {
    buildKnowledgeEvidence: jest.fn(() => new Map()),
    installStagedKnowledgePackage: jest.fn(async () => INITIAL_KNOWLEDGE_PACKAGE),
    loadActiveKnowledgePackage: jest.fn(async () => INITIAL_KNOWLEDGE_PACKAGE),
    loadKnowledgePersonal: jest.fn(async () => emptyPersonalState()),
    rollbackKnowledgePackage: jest.fn(async () => INITIAL_KNOWLEDGE_PACKAGE),
    saveKnowledgePersonal: jest.fn(async () => undefined),
    stageKnowledgePackageText: jest.fn(async () => ({ pkg: null, errors: ["x"] })),
  };
});
jest.mock("../../refinement/refinement-service", () => ({
  loadRefinementData: jest.fn(async () => ({ goalTrackId: "enem", topics: [] })),
}));
jest.mock("../../catalog/catalog-service", () => ({
  addCatalogSelection: jest.fn(async () => ({ subjectIds: new Map() })),
}));
jest.mock("../../services/content-service", () => ({
  loadStudyData: jest.fn(async () => null),
}));

async function renderSection() {
  return renderWithProviders(
    <GlassSheetHostProvider>
      <KnowledgeWebSection subjects={[]} onOpenSubject={jest.fn()} />
    </GlassSheetHostProvider>,
  );
}

describe("KnowledgeWebSection (B+)", () => {
  beforeEach(() => {
    useUiStore.setState({ questionChrome: null });
  });

  it("first visit: track chip, segmented, peek bar with Aulas/Praticar 10, no hero/search field", async () => {
    await renderSection();
    expect(await screen.findByText(/Comece pela sua trilha/)).toBeTruthy();
    expect(screen.getByTestId("knowledge-scope-track")).toBeTruthy();
    expect(screen.getByTestId("knowledge-scope-all")).toBeTruthy();
    expect(screen.getByTestId("knowledge-open-search")).toBeTruthy();
    expect(screen.getByTestId("knowledge-open-filters")).toBeTruthy();
    expect(screen.queryByPlaceholderText(/Buscar matéria/)).toBeNull();
    const chrome = useUiStore.getState().questionChrome;
    expect(chrome?.pathname).toBe("/study");
    expect(chrome?.footer?.summaryTitle).toContain("Matemática");
    expect(chrome?.footer?.summaryTitle).toContain("da sua trilha");
    expect(chrome?.footer?.actionLabel).toBe("Praticar 10");
    expect(chrome?.footer?.secondary?.actionLabel).toBe("Aulas");
    expect(chrome?.footer?.onSummaryPress).toBeTruthy();
  });

  it("peek expands into node detail with lessons/practice; search empty has an action", async () => {
    const user = userEvent.setup();
    await renderSection();
    await screen.findByText(/Comece pela sua trilha/);
    await act(async () => {
      useUiStore.getState().questionChrome?.footer?.onSummaryPress?.();
    });
    expect(await screen.findByText("Abrir aulas")).toBeTruthy();
    expect(screen.getByText("Praticar 10")).toBeTruthy();
    await user.press(screen.getByTestId("knowledge-open-search"));
    const field = await screen.findByPlaceholderText(/Buscar matéria/);
    await user.type(field, "xyzzy-nada");
    expect(await screen.findByText(/Nada encontrado offline/)).toBeTruthy();
    expect(screen.getByText("Ver tudo")).toBeTruthy();
  });

  it("dismissing the suggestion hides the chip for the session", async () => {
    const user = userEvent.setup();
    await renderSection();
    await screen.findByText(/Comece pela sua trilha/);
    await user.press(screen.getByTestId("knowledge-suggestion-dismiss"));
    expect(screen.queryByText(/Comece pela sua trilha/)).toBeNull();
  });
});
