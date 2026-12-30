/**
 * Reserva de códigos de testemunho (migration 0231): regras puras, sem banco e sem tela.
 *
 * O escritório reserva um bloco de códigos e imprime as etiquetas antes da ida a campo (DECISÃO-365). Os três números abaixo
 * são do coordenador, mostrados ao dono na pergunta (sem norma por trás): 50 por vez, 30 dias sem uso, motivo até 500
 * caracteres. Os de 50 e 500 também são do banco (teste de paridade em `lib/__tests__/auth_testemunho_reserva.test.ts`);
 * os 30 dias são só do aplicativo (uma consulta).
 */

export const MAX_RESERVA_POR_VEZ = 50;
export const DIAS_SEM_USO = 30;
export const MOTIVO_ANULACAO_MAX = 500;

export const SENTIDO_ROTULO: Readonly<Record<string, string>> = {
  crescente: "Crescente",
  decrescente: "Decrescente",
};

export const FAIXA_ROTULO: Readonly<Record<string, string>> = {
  faixa_1: "Faixa 1",
  faixa_2: "Faixa 2",
  faixa_3: "Faixa 3",
  acostamento: "Acostamento",
};

/** O QR da etiqueta leva só o código: nenhum dado pessoal, da obra ou endereço. */
export function valorQr(codigo: string): string {
  return codigo.trim();
}

/** Instante (ISO) até o qual um código reservado e não usado entra na lista de "sem uso" do gestor. */
export function inicioSemUso(agora: Date, dias: number = DIAS_SEM_USO): string {
  return new Date(agora.getTime() - dias * 86_400_000).toISOString();
}

export interface ReservaLinha {
  id: string;
  numero: number;
  codigo: string;
  lote_id: string;
  reservado_em: string;
  sondagem_id: string | null;
  anulado_em: string | null;
}

export type SituacaoReserva = "livre" | "usada" | "anulada";

export function situacaoDaReserva(l: Pick<ReservaLinha, "sondagem_id" | "anulado_em">): SituacaoReserva {
  if (l.anulado_em) return "anulada";
  return l.sondagem_id ? "usada" : "livre";
}

export interface LoteReserva {
  loteId: string;
  reservadoEm: string;
  de: string;
  ate: string;
  total: number;
  livres: number;
  usados: number;
  anulados: number;
}

/** Junta as reservas por chamada (lote), do mais novo para o mais antigo. */
export function agruparLotes(linhas: readonly ReservaLinha[]): LoteReserva[] {
  const porLote = new Map<string, ReservaLinha[]>();
  for (const l of linhas) porLote.set(l.lote_id, [...(porLote.get(l.lote_id) ?? []), l]);
  return [...porLote.entries()]
    .map(([loteId, itens]) => {
      const ordenadas = [...itens].sort((a, b) => a.numero - b.numero);
      const situacoes = ordenadas.map(situacaoDaReserva);
      return {
        loteId,
        reservadoEm: ordenadas[0].reservado_em,
        de: ordenadas[0].codigo,
        ate: ordenadas[ordenadas.length - 1].codigo,
        total: ordenadas.length,
        livres: situacoes.filter((s) => s === "livre").length,
        usados: situacoes.filter((s) => s === "usada").length,
        anulados: situacoes.filter((s) => s === "anulada").length,
      };
    })
    .sort((a, b) => (a.reservadoEm < b.reservadoEm ? 1 : a.reservadoEm > b.reservadoEm ? -1 : b.de.localeCompare(a.de)));
}
