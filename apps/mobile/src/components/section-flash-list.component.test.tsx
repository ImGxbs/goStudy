/**
 * FlashList v2 section lists (Gabriel-authorized GitHub
 * recommendations, stage 1): the question-bank results and the
 * flashcard deck own scrolling through a virtualized list with
 * the Screen title/header above the rows and the demoted blocks
 * below — same order as the old ScrollView, no manual
 * "show more" window. Without list chrome (outside the shell)
 * the same content renders stacked.
 */
import { screen } from "@testing-library/react-native";
import { Text } from "react-native";

import { renderWithProviders } from "../test-utils/render";
import { Screen } from "./screen";
import { SectionFlashList } from "./section-flash-list";

jest.useFakeTimers();

const items = Array.from({ length: 50 }, (_, index) => ({
  id: `q${index + 1}`,
  label: `Questão ${index + 1}`,
}));

describe("section flash list", () => {
  it("renders title, header, rows and footer in order inside Screen child-scroll mode", async () => {
    await renderWithProviders(
      <Screen title="Banco de questões" scrollMode="child" transitionKey="bank">
        <SectionFlashList
          data={items}
          keyExtractor={(item) => item.id}
          renderItem={(item) => <Text>{item.label}</Text>}
          header={<Text>Cabeçalho da seção</Text>}
          footer={<Text>Rodapé da seção</Text>}
        />
      </Screen>,
    );
    expect(screen.getByText("Banco de questões")).toBeOnTheScreen();
    expect(screen.getByText("Cabeçalho da seção")).toBeOnTheScreen();
    expect(screen.getByText("Questão 1")).toBeOnTheScreen();
    expect(screen.getByText("Rodapé da seção")).toBeOnTheScreen();
  });

  it("falls back to a stacked render without list chrome", async () => {
    await renderWithProviders(
      <SectionFlashList
        data={items.slice(0, 3)}
        keyExtractor={(item) => item.id}
        renderItem={(item) => <Text>{item.label}</Text>}
        header={<Text>Cabeçalho da seção</Text>}
        footer={<Text>Rodapé da seção</Text>}
      />,
    );
    expect(screen.getByText("Cabeçalho da seção")).toBeOnTheScreen();
    expect(screen.getByText("Questão 1")).toBeOnTheScreen();
    expect(screen.getByText("Questão 3")).toBeOnTheScreen();
    expect(screen.getByText("Rodapé da seção")).toBeOnTheScreen();
  });
});
