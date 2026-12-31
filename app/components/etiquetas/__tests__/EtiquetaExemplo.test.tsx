import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MODELOS_ETIQUETA } from "@/lib/etiquetas/modelos";
import { EtiquetaExemplo } from "../EtiquetaExemplo";

describe("EtiquetaExemplo", () => {
  it.each(MODELOS_ETIQUETA.map((m) => m.id))("%s: código de teste, que não se confunde com peça real, e a concessionária", (id) => {
    const { container } = render(<EtiquetaExemplo modelo={id} concessionaria="Concessionária Exemplo" urlBase="https://estrata.exemplo-de-dominio.com.br" />);
    expect(screen.getByTestId("etiqueta-codigo").textContent).toMatch(/TESTE/);
    expect(screen.getByTestId("etiqueta-concessionaria")).toHaveTextContent("Concessionária Exemplo");
    // Mesmo tamanho de QR da etiqueta real, senão o teste de leitura não vale: 21 módulos no código, 41 no endereço.
    const modulos = Number(container.querySelector('[data-testid="qr-code"] svg')!.getAttribute("viewBox")!.split(" ")[2]);
    expect(modulos).toBe(id === "testemunho" || id === "amostra" ? 21 : 41);
  });
});
