import type { ObraEscolha } from "@/lib/domain/obra/escolha";
import type { NiveisEscolha } from "@/lib/domain/obra/hierarquia";

const ml = (...pts: [number, number][][]): GeoJSON.MultiLineString => ({ type: "MultiLineString", coordinates: pts });

/** 1 concessão, 2 lotes ("Zona"), 3 THs; mesma forma do teste de domínio. */
export const NIVEIS: NiveisEscolha = {
  projetos: [{ id: "p1", rotulo_lote: "Zona" }],
  lotes: [
    { id: "L2", codigo: "Z02", descricao: "Sul", projeto_id: "p1" },
    { id: "L1", codigo: "Z01", descricao: "Norte", projeto_id: "p1" },
  ],
  ths: [
    { id: "t1", codigo: "TH01", projeto_id: "p1", lote_concessao_id: "L1", ordem: 1, extensao_km: 10,
      linha: ml([[-40, -12], [-40, -11]]), faixas: [{ rodovia: "BR-116/BA", km_inicial: 0, km_final: 10 }] },
    { id: "t2", codigo: "TH02", projeto_id: "p1", lote_concessao_id: "L1", ordem: 2, extensao_km: 10,
      linha: ml([[-40, -11], [-40, -10]]), faixas: [{ rodovia: "BR-116/BA", km_inicial: 10, km_final: 20 }] },
    { id: "t3", codigo: "TH03", projeto_id: "p1", lote_concessao_id: "L2", ordem: 3, extensao_km: 10,
      linha: ml([[-39, -10], [-39, -9]]), faixas: [{ rodovia: "BR-116/BA", km_inicial: 20, km_final: 30 }] },
  ],
};

export function obraN(p: Partial<ObraEscolha> & { id: string }): ObraEscolha {
  return {
    nome: `Obra ${p.id}`, codigo: null, role: "operador", situacao: "ativo",
    projeto_id: "p1", projeto_nome: "Concessão Exemplo", ponto: null, faixas: [], tipo_rotulo: null, tipo_chave: "duplicacao",
    lote_id: null, th_id: null, principal_id: null, lado_pista_nova: null, ...p,
  };
}
export const fx = (a: number, b: number) => ({ id: `f${a}`, rodovia: "BR-116/BA", km_inicial: a, km_final: b, sentido: null, linha: null });

export const OBRAS_N: ObraEscolha[] = [
  obraN({ id: "o1", th_id: "t1", lote_id: "L1", faixas: [fx(1, 5)] }),
  obraN({ id: "o2", th_id: "t1", lote_id: "L1", situacao: "pausado", faixas: [fx(5, 9)] }),
  obraN({ id: "ac1", th_id: "t1", lote_id: "L1", tipo_chave: "acessos", principal_id: "o1", faixas: [fx(2, 3)] }),
  obraN({ id: "o3", th_id: "t2", lote_id: "L1", faixas: [fx(11, 15)] }),
  obraN({ id: "o4", th_id: "t3", lote_id: "L2", faixas: [fx(21, 25)] }),
  // sem TH, atravessa 3 THs: grupo "Toda a concessão"
  obraN({ id: "o7", th_id: null, lote_id: null, tipo_chave: null, faixas: [fx(0, 30)] }),
];

// ---- T-282: pacote de acessos (acesso sem obra principal, com trecho homogêneo) ----

/** NIVEIS mais a zona Z09 com dois trechos que só têm acessos (caso ZN09 de produção). */
export const NIVEIS_P: NiveisEscolha = {
  ...NIVEIS,
  lotes: [...NIVEIS.lotes, { id: "L9", codigo: "Z09", descricao: null, projeto_id: "p1" }],
  ths: [
    ...NIVEIS.ths,
    { id: "t40", codigo: "TH40", projeto_id: "p1", lote_concessao_id: "L9", ordem: 40, extensao_km: 5,
      linha: ml([[-38, -8], [-38, -7]]), faixas: [{ rodovia: "BR-116/BA", km_inicial: 400, km_final: 405 }] },
    { id: "t41", codigo: "TH41", projeto_id: "p1", lote_concessao_id: "L9", ordem: 41, extensao_km: 5,
      linha: ml([[-38, -7], [-38, -6]]), faixas: [{ rodovia: "BR-116/BA", km_inicial: 405, km_final: 410 }] },
  ],
};

const acessoPacote = (id: string, th: string, lote: string, loc: "provisoria" | "confirmada", km: number) =>
  obraN({
    id, th_id: th, lote_id: lote, tipo_chave: "acessos", principal_id: null, localizacao: loc,
    faixas: [{ ...fx(km, km + 1), linha: [[-39 + km / 1000, -10], [-39 + km / 1000, -9.9]] as [number, number][] }],
  });

export const OBRAS_P: ObraEscolha[] = [
  ...OBRAS_N,
  acessoPacote("pk1", "t2", "L1", "provisoria", 12),
  acessoPacote("pk2", "t2", "L1", "confirmada", 14),
  acessoPacote("z40", "t40", "L9", "provisoria", 401),
  acessoPacote("z41", "t41", "L9", "provisoria", 406),
];
