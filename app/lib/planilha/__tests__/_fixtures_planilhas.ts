import type { FichaDetalheRow } from "@/lib/ficha/schema";
import type { Campo, FichaSpec } from "@/lib/domain/ficha_catalogo/_types";
import { getSpec } from "@/lib/domain/ficha_catalogo/_helpers";
import type { MarcoPlanilha } from "@/lib/domain/malha/planilha";
import type { OrigemDestinoExportRow } from "@/lib/jazida/queries";

/**
 * Dados fixos e fictícios dos testes de retrato. Tudo determinístico: nenhum relógio, nenhum acaso.
 * Mudar qualquer valor aqui muda o retrato guardado (é a prova de que o teste olha o arquivo).
 */

/** Corpo sintético de uma ficha: cada número é distinto, para achar cada valor no arquivo gerado. */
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
      } else if (c.tipo === "table_log_rows" && c.logRowsConfig) {
        // Duas linhas de registro, uma em cada passada, com valores distintos por coluna.
        out[c.name] = [0, 1].map((k) =>
          Object.fromEntries(
            c.logRowsConfig!.colunas
              .filter((col) => !col.formula_expr)
              .map((col) => [
                col.name,
                col.tipo === "number" ? proximo() : col.tipo === "time" ? `0${8 + k}:30` : col.tipo === "date" ? "2026-12-01" : `${col.name} ${k + 1}`,
              ])
          )
        );
      }
    }
    return out;
  };
  return { atributos: preencher(spec.atributos), bruto: preencher(spec.resultado_bruto) };
}

export function fichaFixa(fe: string, variante: string | null = null, over: Partial<FichaDetalheRow> = {}): FichaDetalheRow {
  const spec = getSpec(fe, variante ?? undefined);
  if (!spec) throw new Error(`FE ${fe} sem spec`);
  const { atributos, bruto } = corpo(spec);
  return {
    id: "f1", unique_id: `${fe}-2026-000001`, codigo_exibicao: "PCS-000042", fe_code: fe, familia: spec.familia,
    variante, unidade: "Unidade A", obra: "Obra Teste", rodovia: "BR-116", pista: null, registro_num: "R-1",
    estaca_km: "km 10+200", faixa: null, posicao: null, hora_ensaio: null, contrato: "C-1",
    data_coleta: "2026-12-01", data_ensaio: "2026-12-02", atributos, resultado_bruto: bruto, resultado_calc: null,
    inconsistencias: null, status: "rascunho", parecer: null, versao: 1, motivo_reprovacao: null, coletado_por: null,
    ...over,
  } as unknown as FichaDetalheRow;
}

export const MARCOS_FIXOS: MarcoPlanilha[] = [
  {
    rodovia: "BR-000/XX", uf: "XX", km: 422.5, rodovia_coincidente: null, km_coincidente: null,
    lon: -38.9652694832, lat: -12.2229857134,
    atributos: { km_snv: 422.871, acostamento_atual: true, zona: "Rural" },
    extras: { "Situação (SNV)": "Divergente (>100 m ou >150 m)", "Anotação livre": "texto com espaço  duplo" },
  },
  {
    rodovia: "BR-000/XX", uf: "XX", km: 422.6, rodovia_coincidente: "BR-999/XX", km_coincidente: 12.25,
    lon: -38.965, lat: -12.224,
    atributos: { zona: "Urbana" },
    extras: {},
  },
  {
    rodovia: "BR-111/YY", uf: "YY", km: 0, rodovia_coincidente: null, km_coincidente: null,
    lon: -40.5, lat: -10.5,
    atributos: { acostamento_atual: false },
    extras: { "Anotação livre": "=1+1" },
  },
];

export const ORIGENS_FIXAS: OrigemDestinoExportRow[] = [
  {
    ID: "00000000-0000-4000-8000-000000000001", Nome: "J-001", Tipo: "JAZIDA", Municipio: "Município Alfa", UF: "XX",
    "Km ref": "428", Latitude: "-19.008038", Longitude: "-41.987104",
    "Google Maps URL": "https://www.google.com/maps?q=-19.008038,-41.987104",
    Observacao: "Reforço do subleito; Volume aproveitável: 20165.519 m³; Confiança loc.: alta",
  },
  {
    ID: "00000000-0000-4000-8000-000000000002", Nome: "P-002", Tipo: "PEDREIRA", Municipio: "Município Beta", UF: "YY",
    "Km ref": "", Latitude: "", Longitude: "", "Google Maps URL": "", Observacao: "Confiança loc.: baixa",
  },
  {
    ID: "00000000-0000-4000-8000-000000000003", Nome: "E-003", Tipo: "EMPRESTIMO", Municipio: "Município Gama", UF: "XX",
    "Km ref": "10,5", Latitude: "-12.5", Longitude: "-38.5", "Google Maps URL": "https://exemplo.invalid/mapa", Observacao: "",
  },
];
