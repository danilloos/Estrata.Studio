/**
 * Fase 2 (troca de nome), fatia C: o laudo PDF mostra e grava o nome novo do produto
 * (rodapé e metadados), lido de `lib/brand`, e o nome antigo não aparece em lugar nenhum.
 * Percorre a árvore do documento (sem renderizar o binário).
 */
import { describe, it, expect } from "vitest";
import { FichaPdfDocument } from "../FichaPdfDocument";
import { getSpec } from "@/lib/domain/ficha_catalogo/_helpers";
import { NOME_PRODUTO } from "@/lib/brand";
import type { FichaDetalheRow } from "@/lib/ficha/schema";

function textoDe(no: unknown): string {
  if (typeof no === "string" || typeof no === "number") return String(no);
  if (Array.isArray(no)) return no.map(textoDe).join("");
  if (no && typeof no === "object") return textoDe((no as { props?: { children?: unknown } }).props?.children);
  return "";
}

/** Todas as strings da árvore: texto filho e valores de props (title, author...). */
function strings(no: unknown, out: string[] = []): string[] {
  if (typeof no === "string" || typeof no === "number") out.push(String(no));
  else if (Array.isArray(no)) no.forEach((n) => strings(n, out));
  else if (no && typeof no === "object") {
    const props = (no as { props?: Record<string, unknown> }).props ?? {};
    for (const [k, v] of Object.entries(props)) {
      if (k === "children") strings(v, out);
      else if (typeof v === "string") out.push(v);
    }
  }
  return out;
}

function ficha(): FichaDetalheRow {
  return {
    id: "f1", unique_id: "FE17-2026-000001", codigo_exibicao: "PCS-1", fe_code: "FE17", familia: "ligantes", variante: null,
    unidade: "U", obra: "O", rodovia: "BR", pista: null, registro_num: null, estaca_km: "km 1", faixa: null, posicao: null,
    hora_ensaio: null, contrato: "C", data_coleta: "2026-12-01", data_ensaio: "2026-12-02", atributos: {}, resultado_bruto: {},
    resultado_calc: {}, inconsistencias: null, status: "validado", parecer: null, versao: 1, motivo_reprovacao: null,
  } as unknown as FichaDetalheRow;
}

describe("FichaPdfDocument: nome do produto (fase 2)", () => {
  const arvore = FichaPdfDocument({ tenantNome: "Concessionária Exemplo", spec: getSpec("FE17")!, ficha: ficha() });

  it("metadado do autor e rodapé trazem o nome novo", () => {
    expect((arvore as { props: { author: string } }).props.author).toBe(NOME_PRODUTO);
    expect(textoDe(arvore)).toContain(`${NOME_PRODUTO} · PCS-1`);
  });

  it("o nome antigo não aparece em texto nem em metadado", () => {
    expect(strings(arvore).filter((s) => /pavicycle/i.test(s))).toEqual([]);
  });
});
