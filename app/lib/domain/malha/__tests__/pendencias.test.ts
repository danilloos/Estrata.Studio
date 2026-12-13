import { describe, it, expect } from "vitest";
import {
  contarFaixasForaDoLote,
  descreverPendencia,
  pendenciasDaConcessao,
  pendenciasDasObras,
  type FaixaKm,
  type LoteParaPendencia,
  type ObraParaPendencia,
  type Pendencia,
} from "@/lib/domain/malha/pendencias";
import type { MarcoEndereco } from "@/lib/domain/malha/particao";

/** Marcos a cada 100 m de `de` até `ate` (km), numa rodovia. */
function marcosDe(rodovia: string, de: number, ate: number): MarcoEndereco[] {
  const n = Math.round((ate - de) * 10);
  return Array.from({ length: n + 1 }, (_, i) => ({
    rodovia,
    km: Math.round((de + i / 10) * 1000) / 1000,
    rodovia_coincidente: null,
    km_coincidente: null,
  }));
}

const faixa = (rodovia: string, km_inicial: number, km_final: number): FaixaKm => ({
  rodovia,
  km_inicial,
  km_final,
});

const lote = (id: string, codigo: string, faixas: FaixaKm[]): LoteParaPendencia => ({ id, codigo, faixas });

const obra = (over: Partial<ObraParaPendencia> & Pick<ObraParaPendencia, "id" | "nome">): ObraParaPendencia => ({
  lote_concessao_id: null,
  faixas: [],
  trechos: [],
  ...over,
});

// Malha: BR-116/BA 0–2 e BR-324/BA 10–11, totalmente coberta por L1 + L2.
const MARCOS = [...marcosDe("BR-116/BA", 0, 2), ...marcosDe("BR-324/BA", 10, 11)];
const L1 = lote("l1", "L001", [faixa("BR-116/BA", 0, 1)]);
const L2 = lote("l2", "L002", [faixa("BR-116/BA", 1, 2), faixa("BR-324/BA", 10, 11)]);
const OBRA_OK = obra({
  id: "o1",
  nome: "Duplicação A",
  lote_concessao_id: "l1",
  faixas: [faixa("BR-116/BA", 0.2, 0.8)],
  trechos: [{ rodovia: "BR-116/BA", km_inicial: 0.3, km_final: 0.5 }],
});

describe("T-168b pendenciasDaConcessao", () => {
  it("sem malha curto-circuita: só sem_malha, mesmo com lotes e obras inválidos", () => {
    const r = pendenciasDaConcessao({
      marcos: [],
      lotes: [lote("l9", "L009", [])],
      obras: [obra({ id: "o9", nome: "Solta" })],
    });
    expect(r).toEqual([{ tipo: "sem_malha", etapa: "malha" }]);
  });

  it("concessão limpa não tem pendências", () => {
    expect(pendenciasDaConcessao({ marcos: MARCOS, lotes: [L1, L2], obras: [OBRA_OK] })).toEqual([]);
  });

  it("malha_descoberta traz cobertura e número de lacunas", () => {
    const r = pendenciasDaConcessao({ marcos: MARCOS, lotes: [L1], obras: [OBRA_OK] });
    const p = r.find((x) => x.tipo === "malha_descoberta");
    expect(p).toMatchObject({ tipo: "malha_descoberta", etapa: "lotes", lacunas: 2 });
    // 10 de 32 marcos (BR-116 km 0–0,9) cobertos por L1
    expect(p && p.tipo === "malha_descoberta" ? p.coberturaPct : 0).toBeCloseTo((10 / 32) * 100, 5);
  });

  it("lote_sem_faixa lista os códigos na ordem de entrada", () => {
    const r = pendenciasDaConcessao({
      marcos: MARCOS,
      lotes: [L1, L2, lote("l3", "L003", []), lote("l4", "L004", [])],
      obras: [OBRA_OK],
    });
    expect(r).toEqual([{ tipo: "lote_sem_faixa", etapa: "lotes", lotes: ["L003", "L004"] }]);
  });

  it("sem_obras quando não há nenhuma obra", () => {
    expect(pendenciasDaConcessao({ marcos: MARCOS, lotes: [L1, L2], obras: [] })).toEqual([
      { tipo: "sem_obras", etapa: "obras" },
    ]);
  });

  it("ordem dos tipos: malha, lotes, obras, segmentos", () => {
    const r = pendenciasDaConcessao({
      marcos: MARCOS,
      lotes: [L1, lote("l3", "L003", [])],
      obras: [
        obra({ id: "o1", nome: "Sem lote" }),
        obra({
          id: "o2",
          nome: "Fora",
          lote_concessao_id: "l1",
          faixas: [faixa("BR-116/BA", 1.2, 1.5)],
          trechos: [{ rodovia: "BR-116/BA", km_inicial: 0.1, km_final: 0.2 }],
        }),
        obra({ id: "o3", nome: "Sem segmento", lote_concessao_id: "l1" }),
      ],
    });
    expect(r.map((p) => p.tipo)).toEqual([
      "malha_descoberta",
      "lote_sem_faixa",
      "obra_sem_lote",
      "faixa_fora_do_lote",
      "segmento_fora_da_obra",
      "obra_sem_segmento",
    ]);
  });
});

describe("T-168b pendenciasDasObras / contarFaixasForaDoLote", () => {
  it("obra_sem_lote lista os nomes das obras sem lote", () => {
    const r = pendenciasDasObras([L1], [OBRA_OK, obra({ id: "o2", nome: "Órfã" }), obra({ id: "o3", nome: "Órfã 2" })]);
    expect(r).toContainEqual({ tipo: "obra_sem_lote", etapa: "obras", obras: ["Órfã", "Órfã 2"] });
  });

  it("faixa_fora_do_lote conta faixas que o lote da obra não cobre", () => {
    const o = obra({
      id: "o2",
      nome: "Atravessa",
      lote_concessao_id: "l1",
      faixas: [faixa("BR-116/BA", 0.2, 0.8), faixa("BR-116/BA", 0.5, 1.5), faixa("BR-324/BA", 10, 10.5)],
      trechos: [{ rodovia: "BR-116/BA", km_inicial: 0.2, km_final: 0.3 }],
    });
    expect(contarFaixasForaDoLote([L1], [o])).toBe(2);
    expect(pendenciasDasObras([L1], [o])).toEqual([{ tipo: "faixa_fora_do_lote", etapa: "obras", faixas: 2 }]);
  });

  it("obra com lote inexistente (ou sem lote) não conta faixa fora do lote", () => {
    const fantasma = obra({
      id: "o2",
      nome: "Lote fantasma",
      lote_concessao_id: "nao-existe",
      faixas: [faixa("BR-116/BA", 5, 6)],
    });
    const semLote = obra({ id: "o3", nome: "Sem lote", faixas: [faixa("BR-116/BA", 5, 6)] });
    expect(contarFaixasForaDoLote([L1], [fantasma, semLote])).toBe(0);
  });

  it("obra_sem_segmento lista os nomes das obras sem trechos", () => {
    const r = pendenciasDasObras([L1], [OBRA_OK, obra({ id: "o2", nome: "Vazia", lote_concessao_id: "l1" })]);
    expect(r).toEqual([{ tipo: "obra_sem_segmento", etapa: "segmentos", obras: ["Vazia"] }]);
  });

  it("segmento_fora_da_obra soma os trechos fora das faixas da própria obra", () => {
    const o1 = obra({
      id: "o1",
      nome: "A",
      lote_concessao_id: "l1",
      faixas: [faixa("BR-116/BA", 0.2, 0.6)],
      trechos: [
        { rodovia: "BR-116/BA", km_inicial: 0.3, km_final: 0.4 },
        { rodovia: "BR-116/BA", km_inicial: 0.7, km_final: 0.8 },
        { rodovia: "BR-116/BA", km_inicial: 0.9, km_final: null },
      ],
    });
    const o2 = obra({
      id: "o2",
      nome: "B",
      lote_concessao_id: "l1",
      faixas: [faixa("BR-116/BA", 0.1, 0.2)],
      trechos: [{ rodovia: "BR-116/BA", km_inicial: 0.5, km_final: 0.55 }],
    });
    expect(pendenciasDasObras([L1], [o1, o2])).toEqual([
      { tipo: "segmento_fora_da_obra", etapa: "segmentos", segmentos: 3 },
    ]);
  });

  it("ordem fixa da Revisão: obra_sem_lote, faixa_fora_do_lote, segmento_fora_da_obra, obra_sem_segmento", () => {
    const r = pendenciasDasObras(
      [L1],
      [
        obra({ id: "o1", nome: "Sem lote" }),
        obra({
          id: "o2",
          nome: "Fora",
          lote_concessao_id: "l1",
          faixas: [faixa("BR-116/BA", 1.2, 1.5)],
          trechos: [{ rodovia: "BR-116/BA", km_inicial: 0.1, km_final: 0.2 }],
        }),
        obra({ id: "o3", nome: "Vazia", lote_concessao_id: "l1" }),
      ]
    );
    expect(r.map((p) => p.tipo)).toEqual([
      "obra_sem_lote",
      "faixa_fora_do_lote",
      "segmento_fora_da_obra",
      "obra_sem_segmento",
    ]);
  });
});

describe("T-168b descreverPendencia", () => {
  const casos: [string, Pendencia, string][] = [
    ["sem_malha", { tipo: "sem_malha", etapa: "malha" }, "Malha rodoviária não importada."],
    [
      "malha_descoberta (1 lacuna, pt-BR)",
      { tipo: "malha_descoberta", etapa: "lotes", coberturaPct: 87.5, lacunas: 1 },
      "Lotes cobrem 87,5% da malha — 1 lacuna.",
    ],
    [
      "malha_descoberta (N lacunas)",
      { tipo: "malha_descoberta", etapa: "lotes", coberturaPct: 33.333333, lacunas: 3 },
      "Lotes cobrem 33,3% da malha — 3 lacunas.",
    ],
    ["lote_sem_faixa singular", { tipo: "lote_sem_faixa", etapa: "lotes", lotes: ["L001"] }, "1 lote sem faixa de malha."],
    [
      "lote_sem_faixa plural",
      { tipo: "lote_sem_faixa", etapa: "lotes", lotes: ["L001", "L002"] },
      "2 lotes sem faixa de malha.",
    ],
    ["sem_obras", { tipo: "sem_obras", etapa: "obras" }, "Nenhuma obra cadastrada."],
    ["obra_sem_lote singular", { tipo: "obra_sem_lote", etapa: "obras", obras: ["A"] }, "1 obra sem lote."],
    ["obra_sem_lote plural", { tipo: "obra_sem_lote", etapa: "obras", obras: ["A", "B", "C"] }, "3 obras sem lote."],
    [
      "faixa_fora_do_lote singular",
      { tipo: "faixa_fora_do_lote", etapa: "obras", faixas: 1 },
      "1 faixa de obra fora das fatias do lote da obra (§6.3).",
    ],
    [
      "faixa_fora_do_lote plural",
      { tipo: "faixa_fora_do_lote", etapa: "obras", faixas: 4 },
      "4 faixas de obra fora das fatias dos seus lotes (§6.3).",
    ],
    ["obra_sem_segmento singular", { tipo: "obra_sem_segmento", etapa: "segmentos", obras: ["A"] }, "1 obra sem segmento."],
    [
      "obra_sem_segmento plural",
      { tipo: "obra_sem_segmento", etapa: "segmentos", obras: ["A", "B"] },
      "2 obras sem segmento.",
    ],
    [
      "segmento_fora_da_obra singular",
      { tipo: "segmento_fora_da_obra", etapa: "segmentos", segmentos: 1 },
      "1 segmento fora das faixas da sua obra (§6.3).",
    ],
    [
      "segmento_fora_da_obra plural",
      { tipo: "segmento_fora_da_obra", etapa: "segmentos", segmentos: 5 },
      "5 segmentos fora das faixas das suas obras (§6.3).",
    ],
  ];

  it.each(casos)("%s", (_nome, p, texto) => {
    expect(descreverPendencia(p)).toBe(texto);
  });

  it("malha_descoberta trunca (não arredonda para cima): 99,96% não vira 100% com lacuna", () => {
    expect(
      descreverPendencia({ tipo: "malha_descoberta", etapa: "lotes", coberturaPct: 99.96, lacunas: 1 })
    ).toBe("Lotes cobrem 99,9% da malha — 1 lacuna.");
  });
});
