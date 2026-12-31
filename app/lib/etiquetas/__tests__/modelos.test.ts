import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { MODELOS_ETIQUETA, modeloEtiqueta } from "../modelos";

describe("catálogo de etiquetas", () => {
  it("são cinco modelos, sem repetir", () => {
    expect(MODELOS_ETIQUETA.map((m) => m.id)).toEqual(["testemunho", "concreto", "amostra", "equipamento", "jazida"]);
  });

  it("cada modelo diz onde colar, quem imprime, em que tela e o que o QR abre, e a página de impressão existe", () => {
    for (const m of MODELOS_ETIQUETA) {
      for (const texto of [m.nome, m.colar, m.imprime, m.tela.nome, m.qr]) expect(texto.length, m.id).toBeGreaterThan(5);
      expect(existsSync(resolve(__dirname, "../../../app/etiquetas", m.id, "page.tsx")), m.id).toBe(true);
    }
  });

  it("modelo desconhecido não existe", () => {
    expect(modeloEtiqueta("ticket")).toBeNull();
    expect(modeloEtiqueta(undefined)).toBeNull();
    expect(modeloEtiqueta("jazida")?.id).toBe("jazida");
  });
});
