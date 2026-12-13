/**
 * Saída de carga (T-250 fatia 4a, DECISÃO-78). Listas do módulo dono (SEC-5 item 5);
 * o CHECK da migration 0138 tem teste de paridade (lib/__tests__/saida_paridade_sql.test.ts).
 * Sentido e faixa usam as listas do trecho (`lib/trecho/status`).
 */
import type { StatusBadgeStatus } from "@/lib/domain/types";

export const SAIDA_STATUS = ["emitida", "retida", "cancelada"] as const;
export type SaidaStatus = (typeof SAIDA_STATUS)[number];

export const SAIDA_STATUS_LABEL: Readonly<Record<SaidaStatus, string>> = Object.freeze({
  emitida: "Emitida",
  retida: "Retida",
  cancelada: "Cancelada",
});

export const SAIDA_STATUS_BADGE: Readonly<Record<SaidaStatus, StatusBadgeStatus>> = Object.freeze({
  emitida: "valido",
  retida: "bloqueado",
  cancelada: "rascunho",
});

/** Destino da massa retida: única opção (DECISÃO-78). */
export const RETENCAO_DESTINOS = ["retorno_usina"] as const;
export type RetencaoDestino = (typeof RETENCAO_DESTINOS)[number];
export const RETENCAO_DESTINO_LABEL: Readonly<Record<RetencaoDestino, string>> = Object.freeze({
  retorno_usina: "Retorno à usina",
});

export const AVISO_RETIDA = "Carga retida — não liberada para transporte nem descarga.";

/** Candidatos de código enviados ao banco (o 1º livre vale; DECISÃO-69: até 5 sorteios). */
export const CANDIDATOS_CODIGO = 5;

export function isSaidaStatus(v: string): v is SaidaStatus {
  return (SAIDA_STATUS as readonly string[]).includes(v);
}

/**
 * Localização da emissão (T-250 fatia 4b, DECISÃO-74). O banco calcula (migration 0139, paridade em
 * `lib/__tests__/saida_gps_paridade_sql.test.ts`): `fora` = mais de 500 m da usina; `sem_gps` = celular
 * sem localização (negada, sem sinal, parcial); `usina_sem_coordenada`. Nulo = saída anterior à 4b.
 */
export const LOCALIZACAO_STATUS = ["conforme", "fora", "sem_gps", "usina_sem_coordenada"] as const;
export type LocalizacaoStatus = (typeof LOCALIZACAO_STATUS)[number];
export const LOCALIZACAO_RAIO_M = 500;
/** Precisão pior que isto: selo "localização imprecisa" (sozinho não abre NC). */
export const LOCALIZACAO_PRECISAO_MAX_M = 100;
/** Precisão aceita na gravação (acima disto a leitura é lixo: recusada no app e no banco). */
export const GPS_PRECISAO_ACEITA_MAX_M = 1_000_000;

export function isLocalizacaoStatus(v: unknown): v is LocalizacaoStatus {
  return typeof v === "string" && (LOCALIZACAO_STATUS as readonly string[]).includes(v);
}

/**
 * Saída sem internet (T-250 fatia 5, DECISÃO-83, L38). Origem da gravação; o banco (migration 0141) tem
 * o CHECK (paridade em `lib/__tests__/saida_offline_paridade_sql.test.ts`).
 */
export const SAIDA_ORIGENS = ["online", "offline"] as const;
export type SaidaOrigem = (typeof SAIDA_ORIGENS)[number];

/**
 * Motivos de "pendência de conferência": conflitos que o celular sem internet não podia conferir. O
 * servidor ACEITA a saída (a carga já saiu), marca o(s) motivo(s) e o gestor resolve. Temperatura fora
 * da faixa NÃO é motivo: continua carga retida, como online.
 */
export const CONFERENCIA_MOTIVOS = [
  "lote_fechado",
  "ticket_repetido",
  "termometro_invalido",
  "caminhao_invalido",
  "motorista_invalido",
  "obra_nao_atendida",
  "rodovia_fora_da_obra",
  "justificativa_ausente",
  "codigo_repetido",
  "hora_futura",
  "copia_desatualizada",
] as const;
export type ConferenciaMotivo = (typeof CONFERENCIA_MOTIVOS)[number];

export const CONFERENCIA_MOTIVO_LABEL: Readonly<Record<ConferenciaMotivo, string>> = Object.freeze({
  lote_fechado: "Lote já estava fechado",
  ticket_repetido: "Ticket da balança repetido nesta usina",
  termometro_invalido: "Termômetro sem calibração vigente",
  caminhao_invalido: "Caminhão inativo ou sem as 3 fotos",
  motorista_invalido: "Motorista ausente ou inválido",
  obra_nao_atendida: "Obra de destino não atendida pela usina",
  rodovia_fora_da_obra: "Rodovia não é de um trecho da obra",
  justificativa_ausente: "Justificativa exigida não informada",
  codigo_repetido: "Código da carga repetido",
  hora_futura: "Hora do celular no futuro (gravada a hora do servidor)",
  copia_desatualizada: "Dados do celular com mais de 24 h sem atualizar",
});

/** Situação da conferência: nulo = sem pendência. */
export const CONFERENCIA_STATUS = ["pendente", "aceita", "cancelada"] as const;
export type ConferenciaStatus = (typeof CONFERENCIA_STATUS)[number];
export const CONFERENCIA_STATUS_LABEL: Readonly<Record<ConferenciaStatus, string>> = Object.freeze({
  pendente: "Pendência de conferência",
  aceita: "Conferida e aceita",
  cancelada: "Conferida e cancelada",
});

/** Decisão do gestor sobre a pendência (aceita com justificativa ou cancela). */
export const CONFERENCIA_DECISOES = ["aceitar", "cancelar"] as const;
export type ConferenciaDecisao = (typeof CONFERENCIA_DECISOES)[number];

/** Cópia local da tela de saída: mais velha que isto → aviso "dados desatualizados" e pendência (DECISÃO-83). */
export const COPIA_LOCAL_VALIDADE_MS = 24 * 60 * 60 * 1000;

export function isConferenciaMotivo(v: unknown): v is ConferenciaMotivo {
  return typeof v === "string" && (CONFERENCIA_MOTIVOS as readonly string[]).includes(v);
}
export function isConferenciaStatus(v: unknown): v is ConferenciaStatus {
  return typeof v === "string" && (CONFERENCIA_STATUS as readonly string[]).includes(v);
}

export type SeloLocalizacao ={ chave: "fora" | "sem_localizacao" | "imprecisa"; texto: string; inconforme: boolean };

/** Selos do ticket e da saída: inconformidade (fora), sem localização (sem GPS/usina sem coordenada), imprecisa. */
export function selosLocalizacao(localizacao: LocalizacaoStatus | null, imprecisa: boolean): SeloLocalizacao[] {
  const selos: SeloLocalizacao[] = [];
  if (localizacao === "fora") selos.push({ chave: "fora", texto: "Inconformidade de localização", inconforme: true });
  if (localizacao === "sem_gps") selos.push({ chave: "sem_localizacao", texto: "Sem localização", inconforme: true });
  // A falha é do cadastro da usina, não do celular (passe visual 4b, D2).
  if (localizacao === "usina_sem_coordenada") {
    selos.push({ chave: "sem_localizacao", texto: "Usina sem coordenada cadastrada", inconforme: true });
  }
  if (imprecisa) selos.push({ chave: "imprecisa", texto: "Localização imprecisa", inconforme: false });
  return selos;
}
