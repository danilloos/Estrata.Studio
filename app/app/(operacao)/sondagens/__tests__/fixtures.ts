import type { SondagemDetalhe } from "@/lib/sondagem/schema";

/** Furo SPT conferido, como `getSondagem` devolve (numéricos já number). */
export const DETALHE: SondagemDetalhe = {
  id: "99999999-9999-4999-8999-999999999999",
  projeto_id: "p1",
  codigo: "SP-07",
  tipo: "spt",
  status: "conferida",
  executora: "GeoBahia",
  data_fim: "2026-03-12",
  rodovia: "BR-116/BA",
  km: 56.3,
  lado: "LD",
  prof_final_m: 12.45,
  cota_boca_m: 250.4,
  cota_origem: "levantamento_rn",
  origem_dado: "concessao",
  longitude: -41.5,
  latitude: -12.25,
  dados: {
    codigo: "SP-07", tipo: "spt", status: "conferida", coord_origem: "malha", km_origem: "informado",
    rodovia: "BR-116/BA", km: 56.3, lado: "LD", afastamento_m: 3.5,
    executora: "GeoBahia", finalidade: "Fundação de OAE", laboratorio: null, responsavel_tecnico: "Eng. Ana",
    crea: "12345/BA", art: null, sondador: "João", documento_numero: "BSO-07", documento_revisao: "1",
    os_contrato: null, data_inicio: "2026-03-10", data_fim: "2026-03-12", prof_programada_m: 15,
    prof_final_m: 12.45, criterio_paralisacao: "nspt_limite", paralisacao_obs: null,
    revestimento_diam_mm: 76.2, revestimento_comp_m: 2, amostrador_de_mm: 50.8, amostrador_di_mm: 34.9,
    martelo_kg: 65, queda_cm: 75, sistema: "manual", diametro_trado_pol: null, sondagem_origem_id: null,
    observacao: null, cota_boca_m: 250.4, cota_origem: "levantamento_rn",
  },
  camadas: [
    {
      id: "c1", prof_de_m: 0, prof_ate_m: 1.2, descricao: "Aterro argiloso", cor: "marrom",
      consistencia_compacidade: "mole", origem: "aterro", funcao_pavimento: null, material_pavimento: null,
      unidade_id: "11111111-1111-4111-8111-111111111111", lente: false, amostra_codigo: null,
      hrb: "A-7-6", sucs: "CL", mct: null, umidade_pct: 18.5, observacao: "úmido",
    },
    {
      id: "c2", prof_de_m: 1.2, prof_ate_m: 12.45, descricao: "Argila siltosa", cor: null,
      consistencia_compacidade: "rija", origem: "residual", funcao_pavimento: null, material_pavimento: null,
      unidade_id: null, lente: true, amostra_codigo: "A-2", hrb: null, sucs: null, mct: null, umidade_pct: null, observacao: null,
    },
  ],
  spt: [
    { id: "t1", prof_m: 1, golpes_1: 2, golpes_2: 3, golpes_3: 4, pen_1_cm: 15, pen_2_cm: 15, pen_3_cm: 15, amostra_codigo: "S-1", metodo_avanco: "TC", nspt: 7 },
    { id: "t2", prof_m: 12, golpes_1: 30, golpes_2: null, golpes_3: null, pen_1_cm: 12, pen_2_cm: 0, pen_3_cm: 0, amostra_codigo: null, metodo_avanco: "lavagem", nspt: null },
  ],
  lavagem: [],
  na: [{ id: "n1", tipo: "inicial", data: "2026-03-10", hora: "08:30:00", nao_encontrado: false, prof_na_m: 3.2, prof_furo_m: 4 }],
  manobras: [],
  dcp: [],
  anexos: [],
};
