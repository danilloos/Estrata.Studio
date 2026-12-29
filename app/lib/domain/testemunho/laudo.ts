import { formatDecimal } from "@/lib/domain/format";
import { exigeFoto, type SituacaoPeca } from "./recebimento";

/**
 * Decisão sobre a peça danificada, camada que não será ensaiada e laudo do testemunho (migration 0246): regras puras, sem
 * banco e sem tela. As listas e o limite do motivo são os do banco (paridade em
 * `lib/__tests__/testemunho_laudo_paridade_sql.test.ts`).
 */

export const DECISOES_PECA = ["ensaiar", "nova_extracao"] as const;
export type DecisaoPeca = (typeof DECISOES_PECA)[number];

export const DECISAO_PECA_ROTULO: Record<DecisaoPeca, string> = {
  ensaiar: "Ensaiar assim mesmo",
  nova_extracao: "Pedir nova extração",
};

export const TIPOS_EVENTO = [...DECISOES_PECA, "dispensar", "voltar_a_ensaiar", "profundidade"] as const;
export type TipoEvento = (typeof TIPOS_EVENTO)[number];

export const MOTIVO_EVENTO_MAX = 500;

export interface Intervalo {
  de: number;
  ate: number;
}

export interface EventoTestemunho {
  id: string;
  /** Ordem de gravação no banco. */
  numero: number;
  tipo: TipoEvento;
  sondagemId: string;
  recebimentoId: string | null;
  camadaId: string | null;
  sufixo: string | null;
  motivo: string | null;
  antes: Intervalo | null;
  depois: Intervalo | null;
  por: string | null;
  em: string;
}

/** "0,00 a 0,12 m". */
export function intervaloM(de: number, ate: number): string {
  return `${formatDecimal(de, 2)} a ${formatDecimal(ate, 2)} m`;
}

/** A peça chegou danificada e o gestor ainda não decidiu sobre o registro atual. */
export function pedeDecisao(r: { situacao: SituacaoPeca; decisao: { tipo: DecisaoPeca } | null } | undefined): boolean {
  return r !== undefined && exigeFoto(r.situacao) && r.decisao === null;
}

/** Ensaio com resultado: aprovado ou reprovado, ou sem parecer e com valor. Em curso e a repetir não contam. */
export function ensaioConcluido(e: { parecer: string | null; resultado_valor: number | string | null }): boolean {
  if (e.parecer === null) return e.resultado_valor !== null && String(e.resultado_valor) !== "";
  return e.parecer === "aprovado" || e.parecer === "reprovado";
}

/** Camadas marcadas para não ensaiar: vale a última marca de cada camada. */
export function marcasNaoEnsaiar(eventos: readonly EventoTestemunho[]): Map<string, EventoTestemunho> {
  const marcas = new Map<string, EventoTestemunho>();
  for (const e of [...eventos].sort((a, b) => a.numero - b.numero)) {
    if (!e.camadaId) continue;
    if (e.tipo === "dispensar") marcas.set(e.camadaId, e);
    if (e.tipo === "voltar_a_ensaiar") marcas.delete(e.camadaId);
  }
  return marcas;
}

export interface SituacaoLaudo {
  /** Código do envio em que o testemunho está; null = em nenhum. */
  envio: string | null;
  /** Último registro do laboratório neste envio; undefined = ainda sem registro. */
  situacao: SituacaoPeca | undefined;
  decisao: DecisaoPeca | null;
  camadas: readonly {
    letra: string;
    dispensada: boolean;
    ensaios: readonly { parecer: string | null; resultado_valor: number | string | null }[];
  }[];
}

/** O que falta para o laudo sair, uma frase por item. Lista vazia = pode sair. */
export function faltasDoLaudo(s: SituacaoLaudo): string[] {
  const faltas: string[] = [];
  if (s.envio === null) faltas.push("O testemunho não está em um envio ao laboratório.");
  else if (s.situacao === undefined) faltas.push(`O laboratório ainda não conferiu a peça do envio ${s.envio}.`);
  else if (s.situacao === "nao_chegou") faltas.push(`A peça não chegou ao laboratório no envio ${s.envio}.`);
  else if (s.decisao === "nova_extracao") faltas.push("O gestor pediu nova extração. O laudo sai do novo testemunho.");
  else if (pedeDecisao({ situacao: s.situacao, decisao: s.decisao ? { tipo: s.decisao } : null })) {
    faltas.push(`A peça chegou danificada. O gestor precisa decidir no envio ${s.envio}.`);
  }
  if (s.camadas.length === 0) faltas.push("O testemunho não tem camadas cadastradas.");
  for (const c of s.camadas) {
    if (!c.dispensada && !c.ensaios.some(ensaioConcluido)) {
      faltas.push(`Camada ${c.letra}: falta um ensaio com resultado ou a marca de não ensaiar, com motivo.`);
    }
  }
  return faltas;
}
