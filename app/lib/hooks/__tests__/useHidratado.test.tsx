import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { useHidratado, esperaProps } from "../useHidratado";

function Botao() {
  const pronto = useHidratado();
  return <button type="button" {...esperaProps(pronto)}>Tocar</button>;
}

describe("useHidratado: o controle só aceita toque depois de a parte interativa carregar", () => {
  it("no HTML do servidor o controle avisa que ainda não está pronto", () => {
    const doc = new DOMParser().parseFromString(renderToString(<Botao />), "text/html");
    const b = doc.querySelector("button")!;
    expect(b.getAttribute("aria-disabled")).toBe("true");
    expect(b.getAttribute("data-pronto")).toBe("false");
  });

  it("depois de montar, o aviso sai", () => {
    const { container } = render(<Botao />);
    const b = container.querySelector("button")!;
    expect(b.getAttribute("data-pronto")).toBe("true");
    expect(b.hasAttribute("aria-disabled")).toBe(false);
  });
});
