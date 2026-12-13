/**
 * Saída de carga feita SEM INTERNET (T-250 fatia 5, DECISÃO-83, L17/L38) — montagem no celular, antes de
 * enfileirar: id da saída e código da carga gerados aqui (o servidor confere e guarda), hora do aparelho
 * (corrigida pela âncora do servidor, `lib/offline/clock`), GPS com o horário da leitura, troca de
 * motorista feita offline e a marca de cópia local velha. Valida com o MESMO schema da saída online.
 * Sem I/O: o ticket local (código, placa, QR) sai daqui para a tela do fiscal.
 */
import { fieldErrorsOf } from "@/lib/form/field-errors";
import { gerarCodigoCarga } from "@/lib/domain/carga/codigo";
import { uuid } from "@/lib/offline/queue";
import type { LeituraGps } from "./gps";
import { SAIDA_OFFLINE_SCHEMA, type SaidaOfflineDados, type TicketCargaDados } from "./schema";

export interface MontarSaidaOfflineInput {
  /** Campos do formulário (strings, como na saída online). */
  campos: Record<string, string>;
  agoraIso: string;
  gps: LeituraGps | null;
  motorista: { nome: string; whatsapp: string } | null;
  copiaDesatualizada: boolean;
  /** Faixa de temperatura da obra de destino na cópia local (sem ela, o ticket local não prevê retenção). */
  faixa: { minC: number; maxC: number } | null;
  contexto: { placa: string; lote: string; usina: string; traco: string; obra: string };
  /** 5b: chave e código já mandados ao envio online (a rede caiu depois): a fila reusa os mesmos. */
  chave?: { saidaId: string; codigo: string };
}

export type SaidaOfflineMontada =
  | { ok: true; dados: SaidaOfflineDados; ticket: TicketCargaDados }
  | { ok: false; fieldErrors: Record<string, string> };

export function montarSaidaOffline(i: MontarSaidaOfflineInput): SaidaOfflineMontada {
  const gps = i.gps?.ok
    ? { lat: i.gps.lat, lng: i.gps.lng, precisaoM: i.gps.precisaoM, ...(i.gps.lidoEm != null ? { lidoEm: new Date(i.gps.lidoEm).toISOString() } : {}) }
    : null;
  const dados: SaidaOfflineDados = {
    ...(i.campos as unknown as SaidaOfflineDados),
    saida_id: i.chave?.saidaId ?? uuid(),
    codigo: i.chave?.codigo ?? gerarCodigoCarga(),
    data_hora: i.agoraIso,
    motorista_nome: i.motorista?.nome ?? "",
    motorista_whatsapp: i.motorista?.whatsapp ?? "",
    gps,
    copia_desatualizada: i.copiaDesatualizada,
  };
  const p = SAIDA_OFFLINE_SCHEMA.safeParse(dados);
  if (!p.success) return { ok: false, fieldErrors: fieldErrorsOf(p.error) };
  const v = p.data;
  const retida = !!i.faixa && (v.temperatura_c < i.faixa.minC || v.temperatura_c > i.faixa.maxC);
  return {
    ok: true,
    dados,
    ticket: {
      codigo: v.codigo, status: retida ? "retida" : "emitida", dataHora: v.data_hora, placa: i.contexto.placa,
      pesoT: v.peso_t, temperaturaC: v.temperatura_c, ticketBalanca: v.ticket_balanca, lote: i.contexto.lote,
      usina: i.contexto.usina, traco: i.contexto.traco, cliente: "", obra: i.contexto.obra, rodovia: v.rodovia,
      km: v.km, sentido: v.sentido, faixa: v.faixa, retencaoDestino: null, retencaoEncerrada: false,
      localizacao: null, localizacaoImprecisa: false, fotosPendentes: true,
    },
  };
}
