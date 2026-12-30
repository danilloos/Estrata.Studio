/**
 * Amostra que viaja da coleta ao laudo (migration 0254): listas, limites e regras puras, sem banco e sem tela.
 *
 * As listas são as do banco (paridade em `lib/__tests__/amostra_paridade_sql.test.ts`). Não confundir com a amostra da jazida
 * (0001) nem com o testemunho da pista, que tem envio próprio (0244).
 */
import { dataHora } from "@/lib/domain/testemunho/extracao";

export const MATERIAIS_AMOSTRA = ["mistura", "ligante", "solo_agregado"] as const;
export type MaterialAmostra = (typeof MATERIAIS_AMOSTRA)[number];

export const MATERIAL_ROTULO: Record<MaterialAmostra, string> = {
  mistura: "Mistura asfáltica",
  ligante: "Ligante",
  solo_agregado: "Solo ou agregado",
};

export const ORIGENS_DO_MATERIAL = {
  mistura: ["usina_caminhao", "pista", "outro"],
  ligante: ["usina_carreta", "usina_tanque", "outro"],
  solo_agregado: ["pista", "pilha", "jazida", "outro"],
} as const satisfies Record<MaterialAmostra, readonly string[]>;
export type OrigemAmostra = (typeof ORIGENS_DO_MATERIAL)[MaterialAmostra][number];

const ORIGEM_ROTULO: Record<OrigemAmostra, string> = {
  usina_caminhao: "Usina, no caminhão",
  usina_carreta: "Usina, na descarga da carreta",
  usina_tanque: "Usina, no tanque",
  pista: "Pista",
  pilha: "Pilha da usina",
  jazida: "Jazida",
  outro: "Outro local",
};

export function rotuloOrigem(material: MaterialAmostra, origem: OrigemAmostra): string {
  return material === "mistura" && origem === "pista" ? "Pista, atrás da vibroacabadora" : ORIGEM_ROTULO[origem];
}

/** Fichas de cada material, na ordem em que a tela oferece. */
export const ENSAIOS_DO_MATERIAL: Record<MaterialAmostra, readonly string[]> = {
  mistura: ["FE20", "FE34", "FE19"],
  ligante: ["FE17", "FE15", "FE14"],
  solo_agregado: ["FE02", "FE09", "FE06", "FE12", "FE36"],
};

/** Nome curto: o catálogo inteiro de fichas é pesado para a tela do celular. */
export const ENSAIO_ROTULO: Record<string, string> = {
  FE20: "Teor de ligante, granulometria e Marshall",
  FE34: "Densidade máxima (Rice)",
  FE19: "Dano por umidade induzida",
  FE17: "CAP 50/70",
  FE15: "CAP polímero 60/85",
  FE14: "Asfalto-borracha",
  FE02: "Compactação, ISC e expansão",
  FE09: "Granulometria de agregados",
  FE06: "Equivalente de areia",
  FE12: "Índice de forma",
  FE36: "Umidade",
};

/** Material que serve ao ensaio; nulo: o ensaio não usa amostra colhida. */
export function materialDaFicha(fe: string): MaterialAmostra | null {
  return MATERIAIS_AMOSTRA.find((m) => ENSAIOS_DO_MATERIAL[m].includes(fe)) ?? null;
}

/** A umidade é medida logo depois da coleta: aceita amostra, mas não exige. */
export function exigeAmostra(fe: string): boolean {
  return materialDaFicha(fe) !== null && fe !== "FE36";
}

export const CHEGADAS = ["em_ordem", "embalagem_aberta", "quantidade_insuficiente", "contaminada", "outra"] as const;
export type Chegada = (typeof CHEGADAS)[number];

export const CHEGADA_ROTULO: Record<Chegada, string> = {
  em_ordem: "Em ordem",
  embalagem_aberta: "Embalagem aberta",
  quantidade_insuficiente: "Quantidade insuficiente",
  contaminada: "Contaminada",
  outra: "Outro problema",
};

export function rotuloChegada(chegada: Chegada, outra: string | null): string {
  return chegada === "outra" && outra ? outra : CHEGADA_ROTULO[chegada];
}

export function exigeFoto(chegada: Chegada): boolean {
  return chegada !== "em_ordem";
}

export const DECISOES_AMOSTRA = ["ensaiar", "nova_amostra"] as const;
export type DecisaoAmostra = (typeof DECISOES_AMOSTRA)[number];

export const DECISAO_AMOSTRA_ROTULO: Record<DecisaoAmostra, string> = {
  ensaiar: "Ensaiar assim mesmo",
  nova_amostra: "Pedir nova amostra",
};

/** Na ordem do caminho da amostra. */
export const SITUACOES_AMOSTRA = ["registrada", "enviada", "aguarda_decisao", "recebida", "nova_amostra", "cancelada"] as const;
export type SituacaoAmostra = (typeof SITUACOES_AMOSTRA)[number];

export const SITUACAO_AMOSTRA_ROTULO: Record<SituacaoAmostra, string> = {
  registrada: "Registrada",
  enviada: "Enviada",
  aguarda_decisao: "Espera decisão do gestor",
  recebida: "Recebida",
  nova_amostra: "Nova amostra pedida",
  cancelada: "Cancelada",
};

export const CURTO_MAX = 120;
export const LONGO_MAX = 500;
export const MASSA_MAX_KG = 1000;
export const AMOSTRAS_POR_ENVIO = 200;

/** O QR da etiqueta traz só o código. Texto que não é código de amostra: null. */
export function codigoDoQr(texto: string): string | null {
  const lido = texto.trim().toUpperCase();
  return /^AM-\d{6,9}$/.test(lido) ? lido : null;
}

/** A linha "Amostra" do laudo em PDF e da planilha. */
export function textoDoLaudo(a: { codigo: string; origem: string; local: string; colhidaEm: string; tardio: boolean }): string {
  return `${a.codigo}, colhida em ${dataHora(a.colhidaEm)}. ${a.origem}: ${a.local}${a.tardio ? ". Amostra registrada depois de aberta a ficha" : ""}`;
}

/** A amostra foi registrada depois de a ficha ser aberta: o laudo mostra. */
export function registroTardio(amostraCriadaEm: string, fichaCriadaEm: string): boolean {
  return Date.parse(amostraCriadaEm) > Date.parse(fichaCriadaEm);
}
