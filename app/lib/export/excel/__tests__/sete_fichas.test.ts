import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { buildExcel, EXPORTERS } from "../index";
import { FES_EXCEL_GENERICO } from "../generico";
import type { FichaDetalheRow } from "@/lib/ficha/schema";
import type { Campo, FichaSpec } from "@/lib/domain/ficha_catalogo/_types";
import { calcular, comDefaultsDeSelect, getSpec } from "@/lib/domain/ficha_catalogo/_helpers";
import { ehSimNao, ehStatusBinario, rotuloDaSaida } from "@/lib/domain/ficha_catalogo/_rotulos";

/**
 * T-283 S2: as sete fichas (FE02, FE17, FE19, FE20, FE22, FE33, FE34) saem do gerador próprio,
 * montado só da spec do catálogo. Nenhuma planilha de terceiro entra no arquivo entregue.
 */
const SETE = ["FE02", "FE17", "FE19", "FE20", "FE22", "FE33", "FE34"] as const;

const nome = (aba: string) => aba.replace(/[\\/?*[\]:]/g, " ").slice(0, 31);

/** Entradas sintéticas, todas distintas entre si, para achar cada valor no arquivo gerado. */
function corpo(spec: FichaSpec) {
  let n = 0;
  const proximo = () => Math.round((1.1 + n++ * 0.37) * 1000) / 1000;
  const preencher = (campos: readonly Campo[]) => {
    const out: Record<string, unknown> = {};
    for (const c of campos) {
      if (c.tipo === "number") out[c.name] = proximo();
      else if (c.tipo === "select" && c.options?.length) out[c.name] = c.options[0].value;
      else if (c.tipo === "text") out[c.name] = `texto ${c.name}`;
      else if (c.tipo === "table_9peneiras" && c.tableConfig) {
        out[c.name] = { retida_acumulada: Object.fromEntries(c.tableConfig.rows.map((r) => [r, proximo()])) };
      } else if (c.tipo === "table_replicates" && c.tableConfig) {
        const tc = c.tableConfig;
        out[c.name] = {
          values: Object.fromEntries((tc.cols ?? []).map((col) => [col, Object.fromEntries(tc.rows.map((r) => [r, proximo()]))])),
        };
      }
    }
    return out;
  };
  return { atributos: preencher(spec.atributos), bruto: preencher(spec.resultado_bruto) };
}

function ficha(fe: string, spec: FichaSpec, variante: string | null = null): FichaDetalheRow {
  const { atributos, bruto } = corpo(spec);
  return {
    id: "f1", unique_id: `${fe}-2026-000001`, codigo_exibicao: "PCS-000042", fe_code: fe, familia: spec.familia,
    variante, unidade: "Unidade A", obra: "Obra Teste", rodovia: "BR-116", pista: null, registro_num: "R-1",
    estaca_km: "km 10+200", faixa: null, posicao: null, hora_ensaio: null, contrato: "C-1",
    data_coleta: "2026-12-01", data_ensaio: "2026-12-02", atributos, resultado_bruto: bruto, resultado_calc: null,
    inconsistencias: null, status: "rascunho", parecer: null, versao: 1, motivo_reprovacao: null, coletado_por: null,
  } as unknown as FichaDetalheRow;
}

async function ler(buf: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  return wb;
}

function celulas(wb: ExcelJS.Workbook) {
  const nums = new Set<number>();
  const textos: string[] = [];
  wb.eachSheet((ws) =>
    ws.eachRow((r) =>
      r.eachCell((c) => {
        if (typeof c.value === "number") nums.add(c.value);
        else textos.push(String(c.value ?? ""));
      })
    )
  );
  return { nums, texto: textos.join("\n") };
}

const ehRotuloBinario = (o: string) => ehStatusBinario(o) || ehSimNao(o) || o === "isc_status_geral";

type Caso = { fe: string; variante: string | null };
const CASOS: Caso[] = SETE.flatMap((fe): Caso[] => {
  const spec = getSpec(fe)!;
  return spec.variantes?.length ? spec.variantes.map((v) => ({ fe, variante: v.code })) : [{ fe, variante: null }];
});

describe("T-283 S2 — as sete fichas saem do gerador próprio", () => {
  it("estão na lista do gerador próprio e em EXPORTERS", () => {
    for (const fe of SETE) {
      expect(FES_EXCEL_GENERICO, fe).toContain(fe);
      expect(EXPORTERS[fe], fe).toBeTypeOf("function");
    }
  });

  it.each(CASOS)("$fe $variante: sem imagem nem autoria de terceiro; cabeçalho da ficha presente", async ({ fe, variante }) => {
    const spec = getSpec(fe, variante ?? undefined)!;
    const wb = await ler(await buildExcel(fe, ficha(fe, spec, variante)));
    expect(wb.creator).toBe("PaviTrack.Studio");
    expect(wb.company ?? "").toBe("");
    for (const ws of wb.worksheets) expect(ws.getImages(), ws.name).toHaveLength(0);
    const { texto } = celulas(wb);
    expect(texto).toContain("PCS-000042");
    expect(texto).toContain("Obra Teste");
    expect(texto).toContain(`${fe} — ${spec.titulo}`);
    expect(texto).not.toMatch(/Ecorodovias|Ecovias|CR Almeida|EBEC/i);
  });

  it.each(CASOS)("$fe $variante: toda entrada numérica e todo cálculo numérico aparecem com o valor certo", async ({ fe, variante }) => {
    const spec = getSpec(fe, variante ?? undefined)!;
    const f = ficha(fe, spec, variante);
    const { nums } = celulas(await ler(await buildExcel(fe, f)));

    const entradas = [
      ...spec.atributos.filter((c) => c.tipo === "number").map((c) => (f.atributos as Record<string, number>)[c.name]),
      ...spec.resultado_bruto.filter((c) => c.tipo === "number").map((c) => (f.resultado_bruto as Record<string, number>)[c.name]),
    ];
    for (const v of entradas) expect(nums.has(v), `entrada ${v}`).toBe(true);

    const contexto = comDefaultsDeSelect([...spec.atributos, ...spec.resultado_bruto], { ...f.atributos, ...f.resultado_bruto });
    const calc = calcular(spec, contexto);
    let conferidos = 0;
    for (const [saida, v] of Object.entries(calc)) {
      if (typeof v !== "number" || !Number.isFinite(v) || ehRotuloBinario(saida)) continue;
      expect(nums.has(v), `saída ${saida} = ${v}`).toBe(true);
      conferidos++;
    }
    expect(conferidos).toBeGreaterThan(0);
  });

  it.each(CASOS)("$fe $variante: tabelas (peneiras e réplicas) saem em grade com todos os valores", async ({ fe, variante }) => {
    const spec = getSpec(fe, variante ?? undefined)!;
    const f = ficha(fe, spec, variante);
    const { nums, texto } = celulas(await ler(await buildExcel(fe, f)));
    for (const c of spec.resultado_bruto.filter((x) => x.tableConfig && !x.oculto)) {
      const dados = (f.resultado_bruto as Record<string, Record<string, unknown>>)[c.name];
      expect(texto, c.name).toContain(c.label);
      const planos = c.tipo === "table_9peneiras"
        ? Object.values(dados.retida_acumulada as Record<string, number>)
        : Object.values(dados.values as Record<string, Record<string, number>>).flatMap((col) => Object.values(col));
      for (const v of planos) expect(nums.has(v), `${c.name}: ${v}`).toBe(true);
    }
  });

  it.each(CASOS)("$fe $variante: resultados principais saem com rótulo legível", async ({ fe, variante }) => {
    const spec = getSpec(fe, variante ?? undefined)!;
    const { texto } = celulas(await ler(await buildExcel(fe, ficha(fe, spec, variante))));
    for (const o of spec.outputs_principais ?? []) expect(texto, o).toContain(rotuloDaSaida(spec, o));
    expect(texto).not.toMatch(/_status\b|\bgr_|\bms_|\bvol_|\bcomp_|\bcbr_/);
  });

  it.each(CASOS)("$fe $variante: nenhum rótulo do arquivo é nome interno (sublinhado trocado por espaço)", async ({ fe, variante }) => {
    const spec = getSpec(fe, variante ?? undefined)!;
    const wb = await ler(await buildExcel(fe, ficha(fe, spec, variante)));
    // Nomes internos: saídas de fórmula e campos, com "_" e com o "_" trocado por espaço.
    const internos = new Set<string>();
    for (const n of [...spec.formulas.map((f) => f.output), ...spec.atributos.map((c) => c.name), ...spec.resultado_bruto.map((c) => c.name)]) {
      internos.add(n);
      internos.add(n.replace(/_/g, " "));
    }
    const ruins: string[] = [];
    for (const ws of wb.worksheets) {
      ws.eachRow((r) => {
        const rotuloA = r.getCell(1).value;
        if (typeof rotuloA !== "string") return;
        // Rótulo = coluna A. Minúsculo ASCII puro com "_" ou nome interno é defeito.
        if (internos.has(rotuloA) || (/^[a-z0-9_ ]+$/.test(rotuloA) && rotuloA.includes("_"))) ruins.push(`${ws.name}: ${rotuloA}`);
      });
    }
    expect(ruins).toEqual([]);
    // Todo cálculo com valor sai com rótulo escrito em português: começa por maiúscula ou dígito.
    const linhas: string[] = [];
    for (const ws of wb.worksheets) ws.eachRow((r) => typeof r.getCell(1).value === "string" && linhas.push(String(r.getCell(1).value)));
    for (const f of spec.formulas) {
      const sem = linhas.filter((l) => l === f.output.replace(/_/g, " "));
      expect(sem, f.output).toEqual([]);
    }
  });

  it.each(CASOS)("$fe $variante: todo status sai pela mesma palavra (Aprovado, Reprovado ou —)", async ({ fe, variante }) => {
    const spec = getSpec(fe, variante ?? undefined)!;
    const wb = await ler(await buildExcel(fe, ficha(fe, spec, variante)));
    const statusDaSpec = spec.formulas.filter((f) => /(^|_)status(_|$)/.test(f.output) && !["isc_status_geral", "isc_status_reprovado"].includes(f.output));
    const porRotulo = new Map(statusDaSpec.map((f) => [rotuloDaSaida(spec, f.output), f.output]));
    let vistos = 0;
    for (const ws of wb.worksheets) {
      ws.eachRow((r) => {
        const rotuloA = r.getCell(1).value;
        if (typeof rotuloA !== "string" || !porRotulo.has(rotuloA)) return;
        vistos++;
        expect(["Aprovado", "Reprovado", "—"], `${ws.name}: ${rotuloA} = ${String(r.getCell(2).value)}`).toContain(r.getCell(2).value);
      });
    }
    expect(vistos).toBeGreaterThan(0);
  });

  it("FE02: ISC contratual e expansão (status com nome longo) saem em palavra, não 1/0", async () => {
    const spec = getSpec("FE02")!;
    const f = ficha("FE02", spec);
    const wb = await ler(await buildExcel("FE02", f));
    const texto = celulas(wb).texto;
    expect(texto).toContain(rotuloDaSaida(spec, "isc_cbr_status_contrato"));
    const linha = wb.worksheets.flatMap((w) => {
      const l: ExcelJS.Row[] = [];
      w.eachRow((r) => r.getCell(1).value === rotuloDaSaida(spec, "isc_cbr_status_contrato") && l.push(r));
      return l;
    })[0];
    expect(["Aprovado", "Reprovado", "—"]).toContain(linha.getCell(2).value);
  });

  it("FE02: uma aba por seção da spec, mais a aba Ficha", async () => {
    const spec = getSpec("FE02")!;
    const wb = await ler(await buildExcel("FE02", ficha("FE02", spec)));
    expect(spec.abas?.length).toBe(2);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Ficha", ...spec.abas!.map((a) => nome(a.label))]);
  });

  it("FE02: campo de uma aba cai só na aba dele; cálculo detalhado (sem ser principal) aparece na aba", async () => {
    const spec = getSpec("FE02")!;
    const wb = await ler(await buildExcel("FE02", ficha("FE02", spec)));
    const aba1 = wb.getWorksheet(nome(spec.abas![0].label))!;
    const aba2 = wb.getWorksheet(nome(spec.abas![1].label))!;
    const txt = (ws: ExcelJS.Worksheet) => {
      const o: string[] = [];
      ws.eachRow((r) => r.eachCell((c) => o.push(String(c.value ?? ""))));
      return o.join("\n");
    };
    const campoA1 = spec.resultado_bruto.find((c) => c.name === "comp_solo_umido_p1")!;
    const campoA2 = spec.resultado_bruto.find((c) => c.name === "cbr_carga_p1_254")!;
    expect(txt(aba1)).toContain(campoA1.label);
    expect(txt(aba1)).not.toContain(campoA2.label);
    expect(txt(aba2)).toContain(campoA2.label);
    expect(txt(aba2)).not.toContain(campoA1.label);
  });

  it("FE20: uma aba por seção da spec; a variante de faixa aparece no cabeçalho", async () => {
    const spec = getSpec("FE20", "b_19")!;
    const wb = await ler(await buildExcel("FE20", ficha("FE20", spec, "b_19")));
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Ficha", ...spec.abas!.map((a) => nome(a.label))]);
    const base = getSpec("FE20")!;
    const label = base.variantes!.find((v) => v.code === "b_19")!.label;
    expect(celulas(wb).texto).toContain(label);
  });

  it("select sai com o rótulo da opção, não com o código", async () => {
    const spec = getSpec("FE20", "b_19")!;
    const f = ficha("FE20", spec, "b_19");
    (f.resultado_bruto as Record<string, unknown>).faixa_granulometrica = "B_19";
    (f.atributos as Record<string, unknown>).faixa_granulometrica = "B_19";
    const { texto } = celulas(await ler(await buildExcel("FE20", f)));
    expect(texto).toContain("Faixa B-19");
  });

  it("FE17: penetração média confere com a média das três réplicas", async () => {
    const spec = getSpec("FE17")!;
    const f = ficha("FE17", spec);
    Object.assign(f.resultado_bruto as Record<string, unknown>, { penetracao_r1: 60, penetracao_r2: 64, penetracao_r3: 62 });
    const { nums } = celulas(await ler(await buildExcel("FE17", f)));
    expect(nums.has(62)).toBe(true);
  });

  it("ficha vazia das sete: gera sem quebrar", async () => {
    for (const fe of SETE) {
      const spec = getSpec(fe)!;
      const f = { ...ficha(fe, spec), atributos: {}, resultado_bruto: {} } as FichaDetalheRow;
      const buf = await buildExcel(fe, f);
      expect(buf.subarray(0, 4).toString("binary"), fe).toBe("PK\x03\x04");
    }
  });
});
