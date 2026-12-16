import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { Dropzone } from "../Dropzone";

// Anexar foto no campo: o seletor de arquivo nativo funciona antes de a tela carregar, mas o arquivo escolhido
// nesse intervalo se perde (ninguém recebe o `onChange`). Antes de carregar, o seletor fica desligado e a área avisa.
describe("Dropzone: não aceita arquivo antes de a parte interativa carregar", () => {
  it("no HTML do servidor o seletor está desligado e a área avisa que não está pronta", () => {
    const doc = new DOMParser().parseFromString(renderToString(<Dropzone onFiles={vi.fn()} />), "text/html");
    expect(doc.querySelector("input[type=file]")!.hasAttribute("disabled")).toBe(true);
    expect(doc.querySelector("label")!.getAttribute("aria-disabled")).toBe("true");
  });

  it("depois de montar, o seletor liga e entrega o arquivo escolhido", () => {
    const onFiles = vi.fn();
    const { container } = render(<Dropzone onFiles={onFiles} accept="image/*" />);
    const input = container.querySelector<HTMLInputElement>("input[type=file]")!;
    expect(input.disabled).toBe(false);
    expect(container.querySelector("label")!.hasAttribute("aria-disabled")).toBe(false);
    fireEvent.change(input, { target: { files: [new File(["x"], "f.jpg", { type: "image/jpeg" })] } });
    expect(onFiles).toHaveBeenCalledTimes(1);
    expect(screen.getByText("f.jpg")).toBeInTheDocument();
  });
});
