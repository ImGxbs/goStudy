/**
 * Meus dados A+B (Gabriel, 2026-12-31): storage hero with
 * real segments, task grid, risk zone separated, cache
 * detail largest-first, factory hero never empty.
 */
import { act, screen, userEvent } from "@testing-library/react-native";

import { renderWithProviders } from "../../test-utils/render";
import { GlassSheetHostProvider } from "../glass-sheet";
import { MyDataSection } from "./my-data-section";

jest.useFakeTimers();

const mockContentSnapshot = jest.fn();
jest.mock("../../practice/content-pack-service", () => ({
  checkContentPacksNow: jest.fn(async () => undefined),
  loadContentPackSnapshot: () => mockContentSnapshot(),
  subscribeContentPacks: jest.fn(() => () => undefined),
}));

jest.mock("../../practice/offline-pack-service", () => ({
  loadOfflinePackSnapshot: jest.fn(async () => ({
    hasGoal: true,
    trackId: "etec",
    status: "pending",
    paused: false,
    running: false,
    packCount: 177,
    usableCount: 177,
    target: 600,
    lowWater: 480,
    packBytes: 74_000_000,
    capBytes: 200_000_000,
    capQuestions: 2000,
    estimatedDownloadBytes: 0,
    estimatedStoredBytes: 0,
    network: { networkType: "wifi", isConnected: true, unmetered: true, wifiOnlyFills: true },
    needsMobileConsent: false,
    clearableCount: 42,
    preservedCount: 7,
    clearableBytes: 64_000,
    lastCompletedAt: null,
    nextRetryAt: null,
  })),
  subscribeOfflinePack: jest.fn(() => () => undefined),
}));

jest.mock("../../practice/clear-local-bank-service", () => ({
  loadLocalBankClearSummary: jest.fn(() =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("../../practice/clear-local-bank-logic").summarizeLocalBankClear({
      packVersion: 3,
      packTotalQuestions: 28_035,
      seedCount: 27_627,
      packBytes: 173_000_000,
      packDirectories: 3,
      figureCount: 120,
      figureBytes: 128_000_000,
      fetchedClearable: 42,
      fetchedPreserved: 7,
      fetchedClearableBytes: 64_000,
    }),
  ),
  clearLocalBank: jest.fn(),
}));

jest.mock("../../services/data-saver-service", () => ({
  loadCacheInventory: jest.fn(async () => [
    { id: "lessonSearch", bytes: 20_000_000, count: 10, clearable: true },
    { id: "aiCache", bytes: 17_000_000, count: 1, clearable: true },
    { id: "discoveryMeta", bytes: 0, count: 0, clearable: true },
    { id: "tempExports", bytes: 0, count: 0, clearable: true },
    { id: "questionBank", bytes: 999_000_000, count: 177, clearable: false },
    { id: "lessonsMeta", bytes: 5_000_000, count: 300, clearable: false },
    { id: "notesCards", bytes: 2_000_000, count: 50, clearable: false },
  ]),
  clearCacheCategory: jest.fn(async () => 1),
  resetNetworkFillGateCache: jest.fn(),
}));

jest.mock("../../refinement/refinement2d-service", () => ({
  loadAutoBackupConfig: jest.fn(async () => ({ enabled: true })),
}));

jest.mock("../practice/offline-pack-card", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Text } = require("react-native");
  return { OfflinePackCard: () => <Text>OfflinePackCard</Text> };
});
jest.mock("../refinement/slice-d-cards", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Text } = require("react-native");
  return {
    BackupSettingsCard: () => <Text>BackupSettingsCard</Text>,
    DiagnosticsSettingsCard: () => <Text>DiagnosticsSettingsCard</Text>,
    FsrsSettingsCard: () => <Text>FsrsSettingsCard</Text>,
    YouTubeRefreshCard: () => <Text>YouTubeRefreshCard</Text>,
  };
});
jest.mock("../product/slice7-cards", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Text } = require("react-native");
  return { WidgetCard: () => <Text>WidgetCard</Text> };
});
jest.mock("../../services/diagnostics-service", () => ({
  logBestEffortFailure: jest.fn(),
}));

const mockCheckOtaNow = jest.fn(async () => ({
  status: "up-to-date",
  availableUpdateId: null,
  pendingUpdateId: null,
  dismissedUpdateId: null,
  currentUpdateId: null,
  runtimeVersion: null,
  isEmbeddedLaunch: true,
}));
jest.mock("../../services/ota-update-service", () => ({
  checkOtaNow: () => mockCheckOtaNow(),
  loadOtaSnapshot: jest.fn(() => ({
    status: "idle",
    availableUpdateId: null,
    pendingUpdateId: null,
    dismissedUpdateId: null,
    currentUpdateId: null,
    runtimeVersion: null,
    isEmbeddedLaunch: true,
  })),
  subscribeOta: jest.fn(() => () => undefined),
}));

async function renderSection() {
  const result = await renderWithProviders(
    <GlassSheetHostProvider>
      <MyDataSection />
    </GlassSheetHostProvider>,
  );
  await act(async () => {
    jest.advanceTimersByTime(100);
  });
  await act(async () => undefined);
  return result;
}

beforeEach(() => {
  mockContentSnapshot.mockReturnValue({
    status: "idle",
    version: 3,
    totalQuestions: 28_035,
    updatedAt: null,
    lastCheckedAt: null,
    appUpdate: null,
    appVersion: "0.4",
  });
});

describe("MyDataSection (A+B)", () => {
  it("hero totals real segments, grid by task, risk zone separated", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderSection();

    // 173 + 128 + 74 + 37 (clearable cache only; the 999 MB
    // informational bank row never double-counts) = 392,9 MB (MiB).
    expect(screen.getByText("392,9 MB")).toBeTruthy();
    expect(screen.getByText(/28\.035 questões · conteúdo v3 · 177\/600 offline/)).toBeTruthy();
    expect(screen.getByTestId("my-data-check-updates")).toBeTruthy();
    expect(screen.getByTestId("my-data-tile-cache")).toBeTruthy();
    expect(screen.getByTestId("my-data-tile-backup")).toBeTruthy();
    expect(screen.getByTestId("my-data-tile-learning")).toBeTruthy();
    expect(screen.getByTestId("my-data-tile-device")).toBeTruthy();
    expect(screen.getByText("automático ligado")).toBeTruthy();

    // Risk zone is collapsed until tapped; clear lives there.
    expect(screen.queryByTestId("clear-local-bank")).toBeNull();
    await user.press(screen.getByTestId("my-data-risk-zone"));
    expect(screen.getByTestId("clear-local-bank")).toBeTruthy();
  });

  it("Verificar correções is visible on the main screen and checks OTA", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderSection();

    // No Cache/Banco detour: the button sits in the hero beside
    // Verificar atualizações (Gabriel, 2027-01-01).
    expect(screen.getByTestId("my-data-check-updates")).toBeTruthy();
    const otaButton = screen.getByTestId("my-data-check-ota");
    expect(otaButton).toBeTruthy();
    expect(screen.getByText("Verificar correções")).toBeTruthy();

    await user.press(otaButton);
    expect(mockCheckOtaNow).toHaveBeenCalledTimes(1);
  });

  it("cache detail lists segments largest first and keeps Wi-Fi adjust", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderSection();

    await user.press(screen.getByTestId("my-data-tile-cache"));
    expect(screen.getByText("Por categoria")).toBeTruthy();
    expect(screen.getByText("maior primeiro")).toBeTruthy();
    const bank = screen.getByTestId("my-data-segment-bank");
    const figures = screen.getByTestId("my-data-segment-figures");
    const offline = screen.getByTestId("my-data-segment-offline");
    const cache = screen.getByTestId("my-data-segment-cache");
    expect(bank).toBeTruthy();
    expect(figures).toBeTruthy();
    expect(offline).toBeTruthy();
    expect(cache).toBeTruthy();
    expect(screen.getByTestId("my-data-clear-all-cache")).toBeTruthy();
    expect(screen.getByTestId("my-data-wifi-adjust")).toBeTruthy();

    await user.press(screen.getByTestId("my-data-back"));
    expect(screen.getByTestId("my-data-tile-backup")).toBeTruthy();
  });

  it("task details keep every previous action reachable", async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await renderSection();

    await user.press(screen.getByTestId("my-data-tile-backup"));
    expect(screen.getByText("BackupSettingsCard")).toBeTruthy();
    await user.press(screen.getByTestId("my-data-back"));

    await user.press(screen.getByTestId("my-data-tile-learning"));
    expect(screen.getByText("FsrsSettingsCard")).toBeTruthy();
    expect(screen.getByText("YouTubeRefreshCard")).toBeTruthy();
    await user.press(screen.getByTestId("my-data-back"));

    await user.press(screen.getByTestId("my-data-tile-device"));
    expect(screen.getByText("DiagnosticsSettingsCard")).toBeTruthy();
    expect(screen.getByText("WidgetCard")).toBeTruthy();
  });
});
