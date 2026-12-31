/**
 * T-283 F8 (D-B): o laudo PDF lê status e perguntas sim/não por palavra, igual à tela e ao Excel.
 * Percorre a árvore do documento e confere o par rótulo/valor de cada linha de resultado.
 */
import { describe, it, expect } from "vitest";
import { FichaPdfDocument } from "../FichaPdfDocument";
import { getSpec } from "@/lib/domain/ficha_catalogo/_helpers";
import { palavraDaSaida, rotuloDaSaida } from "@/lib/domain/ficha_catalogo/_rotulos";
import type { FichaDetalheRow } from "@/lib/ficha/schema";

function textoDe(no: unknown): string {
  if (typeof no === "string" || typeof no === "number") return String(no);
  if (Array.isArray(no)) return no.map(textoDe).join("");
  if (no && typeof no === "object") return textoDe((no as { props?: { children?: unknown } }).props?.children);
  return "";
}

/** Pares [rótulo, valor] de toda View com exatamente dois Text filhos. */
function pares(no: unknown, out: [string, string][] = []): [string, string][] {
  if (Array.isArray(no)) no.forEach((n) => pares(n, out));
  else if (no && typeof no === "object") {
    const filhos = (no as { props?: { children?: unknown } }).props?.children;
    const lista = (Array.isArray(filhos) ? filhos : [filhos]).filter((x) => x && typeof x === "object");
    if (lista.length === 2) out.push([textoDe(lista[0]), textoDe(lista[1])]);
    pares(filhos, out);
  }
  return out;
}

function ficha(calc: Record<string, unknown>): FichaDetalheRow {
  return {
    id: "f1", unique_id: "FE17-2026-000001", codigo_exibicao: "PCS-1", fe_code: "FE17", familia: "ligantes", variante: null,
    unidade: "U", obra: "O", rodovia: "BR", pista: null, registro_num: null, estaca_km: "km 1", faixa: null, posicao: null,
    hora_ensaio: null, contrato: "C", data_coleta: "2026-12-01", data_ensaio: "2026-12-02", atributos: {}, resultado_bruto: {},
    resultado_calc: calc, inconsistencias: null, status: "validado", parecer: null, versao: 1, motivo_reprovacao: null,
  } as unknown as FichaDetalheRow;
}

describe("FichaPdfDocument: status em palavra", () => {
  it("FE17: status 0 sai 'Reprovado', status 1 sai 'Aprovado', sem 0/1 cru", () => {
    const spec = getSpec("FE17")!;
    const status = (spec.outputs_principais ?? []).filter((o) => palavraDaSaida(o, 0) !== null);
    expect(status.length).toBeGreaterThan(0);
    const calc: Record<string, unknown> = {};
    status.forEach((o, i) => (calc[o] = i % 2 === 0 ? 0 : 1));
    const linhas = pares(FichaPdfDocument({ tenantNome: "Concessionária Exemplo", spec, ficha: ficha(calc) }));
    status.forEach((o, i) => {
      const achada = linhas.find(([r]) => r === rotuloDaSaida(spec, o));
      expect(achada, o).toBeDefined();
      expect(achada![1], o).toBe(i % 2 === 0 ? "Reprovado" : "Aprovado");
    });
  });

  it("identificação: pista e faixa saem pelo nome, não pelo código", () => {
    const f = { ...ficha({}), pista: "principal", faixa: "faixa_1" } as FichaDetalheRow;
    const linhas = pares(FichaPdfDocument({ tenantNome: "Concessionária Exemplo", spec: getSpec("FE17")!, ficha: f }));
    expect(linhas).toContainEqual(["Pista", "Pista principal"]);
    expect(linhas).toContainEqual(["Faixa", "Faixa 1"]);
  });

  it("FE07: pergunta sim/não 0 sai 'Não'", () => {
    const spec = getSpec("FE07")!;
    const sn = (spec.outputs_principais ?? []).filter((o) => palavraDaSaida(o, 0) !== null);
    expect(sn.length).toBeGreaterThan(0);
    const calc = Object.fromEntries(sn.map((o) => [o, 0]));
    const linhas = pares(FichaPdfDocument({ tenantNome: "Concessionária Exemplo", spec, ficha: { ...ficha(calc), fe_code: "FE07" } as FichaDetalheRow }));
    for (const o of sn) {
      const v = linhas.find(([r]) => r === rotuloDaSaida(spec, o))?.[1];
      expect(v, o).not.toBe("0");
      expect(["Reprovado", "Não"], o).toContain(v);
    }
  });
});
