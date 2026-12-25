import { fireEvent, screen } from "@testing-library/react-native";

import { renderWithProviders } from "../test-utils/render";
import { CallChip, ElasticSlider, SpringCheck, Stepper } from "./quick-motion";

jest.useFakeTimers();

describe("quick motion package", () => {
  it("exposes status, checkbox, slider and stepper semantics", async () => {
    const onCheck = jest.fn();
    const onChange = jest.fn();
    await renderWithProviders(
      <>
        <CallChip status="loading" label="Baixando figura" elapsedLabel="3 s" />
        <SpringCheck checked label="Revisar funções" onPress={onCheck} />
        <ElasticSlider
          label="Tamanho da fonte"
          valueLabel="Grande"
          value={2}
          min={0}
          max={3}
          step={1}
          onChange={onChange}
        />
        <Stepper
          accessibilityLabel="Linha de aprendizagem"
          current={1}
          steps={[
            { id: "a", label: "Introdução" },
            { id: "b", label: "Teoria" },
            { id: "c", label: "Exercícios" },
          ]}
        />
      </>,
    );
    expect(screen.getByLabelText("Baixando figura, 3 s")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("checkbox", { name: "Revisar funções" }));
    expect(onCheck).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("adjustable", { name: "Tamanho da fonte" })).toBeOnTheScreen();
    expect(screen.getByText("2/3 · Teoria")).toBeOnTheScreen();
  });
});
