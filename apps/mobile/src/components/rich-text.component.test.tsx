/** Markdown tables in rich text: real table, no literal pipes,
 * header bold, cell emphasis/math kept, row-wise TalkBack labels,
 * horizontal scroll for wide tables, preview row cap. */
import { screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { renderWithProviders } from "../test-utils/render";
import { RichText } from "./rich-text";

const STEM =
  "Considere a tabela:\n\n" +
  "| **Planetas** | **Distância (u.a.)** |\n" +
  "| --- | ---: |\n" +
  "| Mercúrio | 0,39 |\n" +
  "| Terra | 1,0 |\n\n" +
  "Qual planeta está mais perto?";

describe("RichText markdown table", () => {
  it("renders header and cells without pipes or the separator row", async () => {
    await renderWithProviders(<RichText text={STEM} style={{ fontSize: 17 }} />);
    expect(screen.getByText("Considere a tabela:")).toBeOnTheScreen();
    expect(screen.getByText("Qual planeta está mais perto?")).toBeOnTheScreen();
    for (const cell of ["Planetas", "Distância (u.a.)", "Mercúrio", "0,39", "Terra", "1,0"]) {
      expect(screen.getByText(cell, { includeHiddenElements: true })).toBeOnTheScreen();
    }
    expect(screen.queryByText(/\|/, { includeHiddenElements: true })).toBeNull();
    expect(screen.queryByText(/---/, { includeHiddenElements: true })).toBeNull();
    // Header is bold (print theme carries weight in the font file).
    const header = screen.getByText("Planetas", { includeHiddenElements: true });
    expect(StyleSheet.flatten(header.props.style)?.fontFamily).toBe("NotoSans-Bold");
  });

  it("speaks one label per row, header summary first", async () => {
    await renderWithProviders(<RichText text={STEM} />);
    expect(
      screen.getByLabelText("Tabela com 2 colunas e 2 linhas. Planetas, Distância (u.a.)"),
    ).toBeOnTheScreen();
    expect(
      screen.getByLabelText("Linha 1: Planetas: Mercúrio; Distância (u.a.): 0,39"),
    ).toBeOnTheScreen();
    expect(
      screen.getByLabelText("Linha 2: Planetas: Terra; Distância (u.a.): 1,0"),
    ).toBeOnTheScreen();
  });

  it("keeps cell italic/bold and school math, scrolls horizontally", async () => {
    const text =
      "| Figura | Duração |\n|---|---|\n| *Semibreve* | $\\frac{1}{2}$ |\n| **Mínima** | 1/4 |";
    await renderWithProviders(<RichText text={text} />);
    const italic = screen.getByText("Semibreve", { includeHiddenElements: true });
    expect(StyleSheet.flatten(italic.props.style)?.fontStyle).toBe("italic");
    // Fraction renders stacked (numerator/denominator as own texts),
    // never the raw LaTeX.
    expect(screen.queryByText(/frac/, { includeHiddenElements: true })).toBeNull();
    // Plain (unmarked) header cells are bold too.
    const plainHeader = screen.getByText("Figura", { includeHiddenElements: true });
    expect(StyleSheet.flatten(plainHeader.props.style)?.fontFamily).toBe("NotoSans-Bold");
    expect(screen.getByTestId("rich-table-scroll").props.horizontal).toBe(true);
    expect(screen.getByTestId("rich-table-scroll").props.scrollEnabled).toBe(true);
  });

  it("preview caps body rows and reports the hidden count", async () => {
    const rows = Array.from({ length: 6 }, (_, i) => `| Item ${i + 1} | ${i + 1} |`).join("\n");
    await renderWithProviders(
      <RichText text={`| Nome | Valor |\n|---|---|\n${rows}`} numberOfLines={3} />,
    );
    expect(screen.getByText("Item 1", { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.queryByText("Item 6", { includeHiddenElements: true })).toBeNull();
    expect(screen.getByText("+4 linhas")).toBeOnTheScreen();
    expect(screen.getByTestId("rich-table-scroll").props.scrollEnabled).toBe(false);
  });

  it("plain prose with math pipes renders unchanged, no table", async () => {
    await renderWithProviders(<RichText text="O conjunto { x ∈ IR | x > 1 } é" />);
    // Math pass splits glyphs; the pipe stays literal in the text.
    expect(screen.getByText(/IR \| x > 1/)).toBeOnTheScreen();
    expect(screen.queryByLabelText(/Tabela com/)).toBeNull();
  });
});
