import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { DetailField } from "../DetailField";

function renderField(props: React.ComponentProps<typeof DetailField>) {
  return render(<dl>{<DetailField {...props} />}</dl>);
}

describe("DetailField", () => {
  it("mostra rótulo e valor", () => {
    renderField({ label: "Ticket", value: "L-1", "data-testid": "f" });
    expect(screen.getByTestId("f")).toBeInTheDocument();
    expect(screen.getByText("Ticket").tagName).toBe("DT");
    expect(screen.getByText("L-1").tagName).toBe("DD");
  });

  it.each([null, "", undefined])("valor %p vira travessão", (v) => {
    renderField({ label: "X", value: v as string | null });
    expect(screen.getByText("—").tagName).toBe("DD");
  });

  it("title vai no <dd>", () => {
    renderField({ label: "X", value: "v", title: "dica" });
    expect(screen.getByText("v")).toHaveAttribute("title", "dica");
  });

  it("multiline aplica quebra de linha", () => {
    renderField({ label: "X", value: "a\nb", multiline: true });
    expect(screen.getByText(/a/)).toHaveClass("whitespace-pre-wrap");
  });

  it("sub aparece abaixo; ausente não renderiza <p>", () => {
    const { container, rerender } = renderField({ label: "X", value: "v", sub: "nota" });
    expect(screen.getByText("nota").tagName).toBe("P");
    rerender(<dl><DetailField label="X" value="v" /></dl>);
    expect(container.querySelector("p")).toBeNull();
  });
});
