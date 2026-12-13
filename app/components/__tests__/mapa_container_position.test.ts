import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Regressão transversal — container de mapa NUNCA posiciona por classe.
 *
 * O bug (3 reincidências: MapasConsolidado PR #44 · Jazida/PilhaMapPanel
 * PR #45 · Home/Usina/Heatmap aqui): o CSS do próprio maplibregl
 * (`.maplibregl-map { position: relative }`) é injetado depois do bundle do
 * Tailwind. Empatando em especificidade, a ordem de carga decide — `relative`
 * vence a classe `absolute`, o container perde o `inset:0` como referência de
 * altura e colapsa para ~1.6px. O mapa "não carrega" sem nenhum erro.
 *
 * Por que este teste lê o FONTE em vez de renderizar: jsdom não carrega o CSS
 * do maplibregl, então nenhum teste de render reproduz a colisão de cascata —
 * é exatamente por isso que as 156 asserções de render destes componentes
 * ficaram verdes durante as três reincidências. A única defesa mecânica é
 * garantir que `position` saia inline, onde ordem de carga não alcança.
 */

const RAIZ = join(__dirname, "..", "..");

const COMPONENTES_DE_MAPA = [
  "app/(operacao)/mapas/MapasConsolidado.tsx",
  "app/(operacao)/jazidas/JazidaMapPanel.tsx",
  "app/(operacao)/jazidas/JazidasMapaGerencial.tsx",
  "app/(operacao)/rap/PilhaMapPanel.tsx",
  "app/(operacao)/usinas/UsinaMapPanel.tsx",
  "components/home/HomeMap.tsx",
  "components/ui/MapLibreHeatmapLayer.tsx",
  "components/mapas/MapaCamadas.tsx",
  "app/(operacao)/sondagens/SondagensMapa.tsx",
] as const;

/** Trecho da tag que recebe `ref={containerRef}` — onde o maplibregl monta. */
function tagDoContainer(fonte: string): string {
  const idx = fonte.indexOf("ref={containerRef}");
  expect(idx, "componente sem ref={containerRef}").toBeGreaterThan(-1);
  const abertura = fonte.lastIndexOf("<div", idx);
  const fechamento = fonte.indexOf(">", idx);
  return fonte.slice(abertura, fechamento + 1);
}

describe("regressão — position do container de mapa é inline", () => {
  for (const caminho of COMPONENTES_DE_MAPA) {
    it(`${caminho} declara position inline no container`, () => {
      // Arrange
      const fonte = readFileSync(join(RAIZ, caminho), "utf8");

      // Act
      const tag = tagDoContainer(fonte);

      // Assert
      expect(tag).toMatch(/style=\{\{[^}]*position:\s*["']absolute["']/);
    });

    it(`${caminho} não posiciona o container por classe Tailwind`, () => {
      // Arrange
      const fonte = readFileSync(join(RAIZ, caminho), "utf8");

      // Act
      const tag = tagDoContainer(fonte);
      const classe = /className="([^"]*)"/.exec(tag)?.[1] ?? "";

      // Assert — `absolute`/`relative`/`fixed` na classe perdem pro CSS do lib
      expect(classe).not.toMatch(/\b(absolute|relative|fixed)\b/);
    });
  }
});
