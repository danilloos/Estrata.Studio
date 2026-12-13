/**
 * T-283 F8 (D-C): o Resumo da grade lê toda saída 1/0 por palavra e nunca põe selo de aprovação em
 * "não atende". Percorre TODA saída de TODA ficha do catálogo (todas as variantes).
 */
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { GradeSidebar } from "../GradeSidebar";
import { FICHA_CATALOG } from "@/lib/domain/ficha_catalogo";
import { getSpec } from "@/lib/domain/ficha_catalogo/_helpers";
import type { FichaSpec } from "@/lib/domain/ficha_catalogo/_types";
import { ehStatusBinario, palavraDaSaida } from "@/lib/domain/ficha_catalogo/_rotulos";

vi.mock("@/app/(operacao)/fichas/actions", () => ({
  updateFichaStatusAction: vi.fn(async () => ({ ok: true as const, fichaId: "f" })),
}));

function todasAsSpecs(): { fe: string; variante: string; spec: FichaSpec }[] {
  const out: { fe: string; variante: string; spec: FichaSpec }[] = [];
  for (const fe of Object.keys(FICHA_CATALOG)) {
    const base = FICHA_CATALOG[fe];
    out.push({ fe, variante: "", spec: base });
    for (const v of base.variantes ?? []) out.push({ fe, variante: v.code, spec: getSpec(fe, v.code)! });
  }
  return out;
}

describe("GradeSidebar: leitura das saídas, ficha por ficha", () => {
  for (const { fe, variante, spec } of todasAsSpecs()) {
    it(`${fe} ${variante}`.trim(), () => {
      const saidas = spec.formulas.map((f) => f.output);
      // Valor 0 em toda saída 1/0 ("não atende"); número comum nas demais.
      const calc: Record<string, unknown> = {};
      for (const o of saidas) calc[o] = palavraDaSaida(o, 0) !== null ? 0 : 5;
      const { container } = render(
        <GradeSidebar
          spec={{ ...spec, outputs_principais: saidas }}
          resultadoCalc={calc}
          inconsistencias={[]}
          status="em_ensaio"
          podeValidar={false}
          fichaId="f"
        />
      );
      const defeitos: string[] = [];
      for (const o of saidas) {
        const li = container.querySelector(`[data-output-name="${o}"]`);
        if (!li) continue; // saídas repetidas no spec
        const valor = li.querySelector("[data-output-value]")?.textContent;
        const aprovado = li.querySelector('[data-status="aprovado"]');
        if (palavraDaSaida(o, 0) !== null) {
          if (valor === "0" || valor === "1") defeitos.push(`${o}: número cru ${valor}`);
          if (aprovado) defeitos.push(`${o}: selo Aprovado em "não atende"`);
          if (ehStatusBinario(o) && !li.querySelector('[data-status="reprovado"]')) defeitos.push(`${o}: status 0 sem selo Reprovado`);
        } else if (aprovado) {
          defeitos.push(`${o}: número comum com selo Aprovado`);
        }
      }
      expect(defeitos).toEqual([]);
    });
  }
});
