/**
 * Schema da saída de carga (T-250 fatia 4a, DECISÃO-78). Autoridade: migration 0138
 * (`registrar_saida`, `cancelar_saida`, `indicar_destino_retida`, `encerrar_retencao`).
 */
import { z, msgTipo } from "@/lib/zod";
import { optionalString } from "@/lib/form/optional-string";
import { parseNumeroPtBr } from "@/lib/form/parse-form-value";
import { TRECHO_FAIXAS, TRECHO_SENTIDOS } from "@/lib/trecho/status";
import {
  CONFERENCIA_DECISOES,
  GPS_PRECISAO_ACEITA_MAX_M,
  type ConferenciaMotivo,
  type ConferenciaStatus,
  type LocalizacaoStatus,
  type SaidaOrigem,
  type SaidaStatus,
} from "./status";

const numero = (rotulo: string, min: number, max: number, minExclusivo = false) => {
  // `rotulo` traz o artigo ("o peso", "a temperatura"): a frase de erro vira "Peso inválido." / "Temperatura inválida."
  const [artigo, ...resto] = rotulo.split(" ");
  const nome = resto.join(" ");
  const campo = nome.charAt(0).toUpperCase() + nome.slice(1);
  const invalido = artigo === "a" ? "inválida" : "inválido";
  return z.preprocess(
    (v) => (typeof v === "string" ? parseNumeroPtBr(v) : v),
    z
      .number({ error: msgTipo(`Informe ${rotulo}`, `Informe ${rotulo}`) })
      .refine((n) => (minExclusivo ? n > min : n >= min), `${campo} ${invalido}.`)
      .refine((n) => n <= max, `${campo} acima do limite.`)
  );
};

const uuid = (msg: string) => z.string().trim().guid(msg);

/** Código da carga já formatado `XXXX-XXXX` (alfabeto de 30, L8); o sinal é conferido no banco. */
export const CODIGO_CARGA_REGEX = /^[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}$/;

/** T-250 6c (SEC-2): os campos numéricos pt-BR e de id também valem na descarga (`lib/descarga/schema`). */
export { numero as campoNumero, uuid as campoUuid };

export const PESO_T_MAX = 100;
export const TEMPERATURA_C_MAX = 299;
export const KM_MAX = 9999;

export const REGISTRAR_SAIDA_SCHEMA = z.object({
  lote_id: uuid("Lote não identificado"),
  caminhao_id: uuid("Escolha o caminhão pela placa"),
  obra_id: uuid("Escolha a obra de destino"),
  termometro_id: uuid("Escolha o termômetro"),
  rodovia: z.string().trim().min(1, "Informe a rodovia").max(40).transform((v) => v.toUpperCase()),
  km: numero("o km", 0, KM_MAX),
  sentido: z.enum(TRECHO_SENTIDOS as [string, ...string[]], { error: "Escolha o sentido" }),
  faixa: z.enum(TRECHO_FAIXAS as [string, ...string[]], { error: "Escolha a faixa" }),
  peso_t: numero("o peso", 0, PESO_T_MAX, true),
  temperatura_c: numero("a temperatura", 0, TEMPERATURA_C_MAX, true),
  ticket_balanca: z.string().trim().min(1, "Informe o ticket da balança ou a nota").max(60),
  justificativa_peso: optionalString(500),
  justificativa_empreiteira: optionalString(500),
  // 5b: chave idempotente do cliente + código do celular (a fila reusa os dois se a rede cair depois do
  // commit) e a troca de motorista feita sem sinal (vale para o caminhão).
  saida_id: z.string().trim().guid().optional().or(z.literal("").transform(() => undefined)),
  codigo: z.string().trim().regex(CODIGO_CARGA_REGEX, "Código da carga inválido").optional().or(z.literal("").transform(() => undefined)),
  motorista_nome: optionalString(120),
  motorista_whatsapp: optionalString(30),
});
export type RegistrarSaidaValues = z.infer<typeof REGISTRAR_SAIDA_SCHEMA>;

/**
 * GPS do celular (4b, DECISÃO-74): os três juntos. A distância até a usina é calculada no banco;
 * o app só repassa a leitura.
 */
export const GPS_SCHEMA = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  // O banco arredonda para 0,1 m (piso 0,1) antes de gravar (4b-c).
  precisaoM: z.coerce.number().positive().max(GPS_PRECISAO_ACEITA_MAX_M),
  /** DECISÃO-84: horário da leitura (ISO). Opcional: leitura antiga sem horário grava nulo. */
  lidoEm: z.string().datetime().optional(),
});
export type GpsSaida = z.infer<typeof GPS_SCHEMA>;

/**
 * Saída feita SEM INTERNET (T-250 fatia 5, DECISÃO-83): os mesmos campos da saída online + o que o
 * celular gerou (id, código da carga, hora do aparelho), a troca de motorista feita offline, o GPS e a
 * marca de cópia local velha (> 24 h). Validado no celular (antes de enfileirar) e no `/api/sync`.
 */
export const SAIDA_OFFLINE_SCHEMA = REGISTRAR_SAIDA_SCHEMA.extend({
  saida_id: uuid("Saída sem identificador"),
  codigo: z.string().trim().regex(CODIGO_CARGA_REGEX, "Código da carga inválido"),
  data_hora: z.string().datetime({ offset: true }),
  gps: GPS_SCHEMA.nullable(),
  copia_desatualizada: z.boolean(),
});
export type SaidaOfflineValues = z.infer<typeof SAIDA_OFFLINE_SCHEMA>;
/** Entrada do schema (antes do preprocess): o que o celular guarda na fila. */
export type SaidaOfflineDados = z.input<typeof SAIDA_OFFLINE_SCHEMA>;

export const RESOLVER_CONFERENCIA_SCHEMA = z.object({
  saida_id: uuid("Saída não identificada"),
  decisao: z.enum(CONFERENCIA_DECISOES, { error: "Escolha aceitar ou cancelar" }),
  justificativa: z.string().trim().min(1, "Informe a justificativa").max(500),
});

export const CANCELAR_SAIDA_SCHEMA = z.object({
  saida_id: uuid("Saída não identificada"),
  motivo: z.string().trim().min(1, "Informe o motivo do cancelamento").max(500),
});

export const DESTINO_RETIDA_SCHEMA = z.object({
  saida_id: uuid("Saída não identificada"),
  observacao: z.string().trim().min(1, "Informe a observação").max(500),
});

export const ENCERRAR_RETENCAO_SCHEMA = z.object({
  saida_id: uuid("Saída não identificada"),
  observacao: optionalString(500),
});

/** Linha das saídas do lote em `/saidas`. */
export interface SaidaRow {
  id: string;
  codigo: string;
  status: SaidaStatus;
  dataHora: string;
  placa: string;
  pesoT: number;
  temperaturaC: number;
  ticketBalanca: string;
  obraId: string;
  obraNome: string;
  rodovia: string;
  km: number;
  sentido: string;
  faixa: string;
  termometroId: string;
  kmForaTrecho: boolean;
  pesoAcimaCapacidade: boolean;
  empreiteiraNaoHabilitada: boolean;
  temperaturaMinC: number;
  temperaturaMaxC: number;
  retencaoDestino: string | null;
  retencaoEncerrada: boolean;
  /** 4b: nulo = saída anterior à 4b. */
  localizacao: LocalizacaoStatus | null;
  localizacaoImprecisa: boolean;
  /** Fatia 5: saída feita sem internet e a pendência de conferência (nula = sem pendência). */
  origem: SaidaOrigem;
  conferenciaStatus: ConferenciaStatus | null;
  conferenciaMotivos: ConferenciaMotivo[];
  fotosPendentes: boolean;
}

/** Ticket digital (tela cheia em `/saidas` e público em `/c/<código>`). */
export interface TicketCargaDados {
  codigo: string;
  status: SaidaStatus;
  dataHora: string;
  placa: string;
  pesoT: number;
  temperaturaC: number;
  ticketBalanca: string;
  lote: string;
  usina: string;
  traco: string;
  cliente: string;
  obra: string;
  rodovia: string;
  km: number;
  sentido: string;
  faixa: string;
  retencaoDestino: string | null;
  retencaoEncerrada: boolean;
  /** 4b: selo de localização (o público vê o selo, nunca a coordenada nem a foto). */
  localizacao: LocalizacaoStatus | null;
  localizacaoImprecisa: boolean;
  /** Fatia 5 (L27): fotos da saída feita sem internet ainda no celular ("foto pendente de envio"). */
  fotosPendentes?: boolean;
  /** Fatia 6 (DECISÃO-90): situação da descarga (sem apontador, GPS nem foto); nulo = ainda não descarregada. */
  descarga?: { status: "registrada" | "recusada_pista"; dataHora: string } | null;
}
