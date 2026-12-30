/**
 * Descarga pela carga (T-250 fatia 6, DECISÃO-90, SPECS §Lote-Usina L39). Listas do módulo dono (SEC-5
 * item 5); o CHECK da migration 0143 tem teste de paridade (`lib/__tests__/descarga_paridade_sql.test.ts`).
 * Faixa da pista usa a lista do trecho (`FAIXAS` em `lib/trecho/status`).
 */
export const DESCARGA_STATUS = ["registrada", "recusada_pista", "cancelada"] as const;
export type DescargaStatus = (typeof DESCARGA_STATUS)[number];

export const DESCARGA_STATUS_LABEL: Readonly<Record<DescargaStatus, string>> = Object.freeze({
  registrada: "Descarregada",
  recusada_pista: "Recusada na pista",
  cancelada: "Cancelada",
});

export function isDescargaStatus(v: unknown): v is DescargaStatus {
  return typeof v === "string" && (DESCARGA_STATUS as readonly string[]).includes(v);
}

/** Destino da carga recusada na pista: única opção, como a retida (DECISÃO-78/90). */
export const RECUSA_DESTINOS = ["retorno_usina"] as const;
export type RecusaDestino = (typeof RECUSA_DESTINOS)[number];

/**
 * Localização da descarga (o banco calcula): `fora` = mais de 500 m do ponto do km na malha da obra;
 * `sem_gps`; `sem_malha` = trecho sem malha (só grava o ponto, sem NC).
 */
export const DESCARGA_LOCALIZACAO = ["conforme", "fora", "sem_gps", "sem_malha"] as const;
export type DescargaLocalizacao = (typeof DESCARGA_LOCALIZACAO)[number];
export const DESCARGA_RAIO_M = 500;

export function isDescargaLocalizacao(v: unknown): v is DescargaLocalizacao {
  return typeof v === "string" && (DESCARGA_LOCALIZACAO as readonly string[]).includes(v);
}

export const DESCARGA_LOCALIZACAO_LABEL: Readonly<Record<DescargaLocalizacao, string>> = Object.freeze({
  conforme: "Local conferido (até 500 m do km)",
  fora: "Inconformidade de localização (mais de 500 m do km)",
  sem_gps: "Sem localização",
  sem_malha: "Trecho sem malha: ponto só gravado",
});

/**
 * Pendência de conferência (descarga feita sem internet, DECISÃO-90/83): o servidor ACEITA e marca o motivo;
 * o gestor resolve. Temperatura fora NÃO é motivo: continua recusada na pista, como online.
 */
export const DESCARGA_CONFERENCIA_MOTIVOS = [
  "carga_retida",
  "carga_cancelada",
  "ja_descarregada",
  "termometro_invalido",
  "hora_futura",
  "justificativa_ausente",
  "aplicacao_invalida",
  // 6b (DECISÃO-91): código que não chegou ao servidor em 24 h; o gestor liga à carga certa ou cancela.
  "carga_nao_encontrada",
  // T-272 F8 (0175): descarga offline cuja aplicação está em período de medição não aberto.
  "periodo_fechado",
] as const;

/** 6b: horas na fila do celular até a descarga sem carga virar pendência "carga não encontrada". */
export const DESCARGA_JANELA_CARGA_NAO_ENCONTRADA_H = 24;
export type DescargaConferenciaMotivo = (typeof DESCARGA_CONFERENCIA_MOTIVOS)[number];

/** Motivos que impedem a descarga de virar aplicação: o gestor só pode cancelar. */
export const DESCARGA_MOTIVOS_BLOQUEIO: readonly DescargaConferenciaMotivo[] = ["carga_retida", "carga_cancelada", "ja_descarregada"];

export const DESCARGA_CONFERENCIA_MOTIVO_LABEL: Readonly<Record<DescargaConferenciaMotivo, string>> = Object.freeze({
  carga_retida: "Carga retida na usina",
  carga_cancelada: "Carga cancelada pela usina",
  ja_descarregada: "Carga já descarregada",
  termometro_invalido: "Termômetro sem calibração vigente",
  hora_futura: "Hora do celular no futuro (gravada a do servidor)",
  justificativa_ausente: "Justificativa ausente (outra obra ou km fora)",
  aplicacao_invalida: "Aplicação não estava mais aberta",
  carga_nao_encontrada: "Carga não encontrada (ligar à carga certa ou cancelar)",
  periodo_fechado: "Período de medição fechado (reabra o período ou cancele a descarga)",
});

export function isDescargaConferenciaMotivo(v: unknown): v is DescargaConferenciaMotivo {
  return typeof v === "string" && (DESCARGA_CONFERENCIA_MOTIVOS as readonly string[]).includes(v);
}

/** A pendência pode ser aceita? Bloqueio = só cancelar; carga não encontrada = ligar ou cancelar. */
export function podeAceitarPendencia(motivos: readonly string[]): boolean {
  return !motivos.some((m) => (DESCARGA_MOTIVOS_BLOQUEIO as readonly string[]).includes(m) || m === "carga_nao_encontrada");
}

/** T-272 F8 (D7): texto da pendência por período fechado; vale para quem lê (apontador ou gestor). */
export const MSG_PERIODO_FECHADO_CONFERENCIA = "Reabra o período de medição em Produção, ou cancele a descarga.";

/** T-272 F8 (D7): "Aceitar" sempre falha enquanto o período não está aberto. */
export function aceitarDependeDoPeriodo(motivos: readonly string[]): boolean {
  return motivos.includes("periodo_fechado");
}

/** 6b: a descarga espera o gestor ligá-la à carga certa. */
export function precisaLigarCarga(motivos: readonly string[]): boolean {
  return motivos.includes("carga_nao_encontrada");
}
export const CONFERENCIA_DECISOES = ["aceitar", "cancelar"] as const;
export type DescargaConferenciaDecisao = (typeof CONFERENCIA_DECISOES)[number];
/** 0204: o gestor decide o cadastro manual enviado por quem não pode cadastrar direto (`resolver_aplicacao_pendente`). */
export const PENDENTE_DECISOES = ["aceitar", "descartar"] as const;
export type AplicacaoPendenteDecisao = (typeof PENDENTE_DECISOES)[number];

/** Selo do menu lateral: 0 = sem selo; acima de 99 mostra "99+". `nome` é o que o leitor de tela lê (número exato). */
export function seloPendentes(n: number): { texto: string; nome: string } | null {
  if (!(n > 0)) return null;
  return { texto: n > 99 ? "99+" : String(n), nome: `${n} ${n === 1 ? "aplicação pendente" : "aplicações pendentes"} de decisão` };
}
