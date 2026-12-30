/**
 * Schema da descarga pela carga (T-250 fatia 6, DECISÃO-90). Autoridade: migration 0143
 * (`registrar_descarga`, `fn_sync_descarga`, recusa e pendência). Mesmos limites da saída.
 */
import { z } from "@/lib/zod";
import { optionalString } from "@/lib/form/optional-string";
import { MOTIVOS_APLICACAO, TRECHO_FAIXAS } from "@/lib/trecho/status";
import { faixaDaLista } from "@/lib/trecho/faixa_schema";
import {
  CODIGO_CARGA_REGEX,
  GPS_SCHEMA,
  KM_MAX,
  TEMPERATURA_C_MAX,
  campoNumero as numero,
  campoUuid as uuid,
} from "@/lib/carga/schema";
import { CONFERENCIA_DECISOES, PENDENTE_DECISOES, type DescargaLocalizacao, type DescargaStatus } from "./status";
export const ESPESSURA_MM_MAX = 500;

/**
 * Aplicação do dia: a aberta (só `aplicacao_id`) ou uma nova (id gerado no celular + trecho, motivo,
 * espessura). Offline, todas as descargas que apontam a nova levam os dados dela (a 1ª que chegar cria).
 */
export const REGISTRAR_DESCARGA_SCHEMA = z
  .object({
    descarga_id: uuid("Descarga sem identificador"),
    obra_id: uuid("Obra não identificada"),
    codigo: z.string().trim().regex(CODIGO_CARGA_REGEX, "Código da carga inválido"),
    rodovia: z.string().trim().min(1, "Informe a rodovia").max(40).transform((v) => v.toUpperCase()),
    km: numero("o km", 0, KM_MAX),
    faixa: faixaDaLista("Escolha a faixa"),
    temperatura_c: numero("a temperatura na chegada", 0, TEMPERATURA_C_MAX, true),
    termometro_id: uuid("Escolha o termômetro"),
    aplicacao_id: uuid("Escolha ou crie a aplicação do dia"),
    aplicacao_nova: z
      .object({
        trecho_id: uuid("Escolha o trecho da aplicação"),
        motivo: z.enum(MOTIVOS_APLICACAO as [string, ...string[]], { error: "Escolha o motivo da aplicação" }),
        espessura_mm: numero("a espessura (mm)", 0, ESPESSURA_MM_MAX, true),
        /** T-272 F8: só quando o mês tem 2+ períodos; nulo = o banco decide (0175). */
        periodo_medicao_id: uuid("Período de medição inválido").optional(),
        /** Fatia 3: faixas que a aplicação cobre. Ausente (fila antiga) = só a faixa da descarga; o servidor sempre une as duas. */
        faixas: z.array(faixaDaLista("Escolha as faixas da aplicação")).max(TRECHO_FAIXAS.length).optional(),
      })
      .nullable(),
    justificativa_obra: optionalString(500),
    justificativa_km: optionalString(500),
    /** Hora da descarga (sugerida = agora, editável); vazio = hora do servidor. O banco recusa hora no futuro. */
    data_hora: z.string().datetime({ offset: true }).optional(),
  });
export type RegistrarDescargaValues = z.infer<typeof REGISTRAR_DESCARGA_SCHEMA>;
export type RegistrarDescargaDados = z.input<typeof REGISTRAR_DESCARGA_SCHEMA>;

/** Descarga feita SEM INTERNET: os mesmos campos + hora do aparelho e GPS (as fotos sobem depois). */
export const DESCARGA_OFFLINE_SCHEMA = REGISTRAR_DESCARGA_SCHEMA.extend({
  data_hora: z.string().datetime({ offset: true }),
  gps: GPS_SCHEMA.nullable(),
});
export type DescargaOfflineValues = z.infer<typeof DESCARGA_OFFLINE_SCHEMA>;
export type DescargaOfflineDados = z.input<typeof DESCARGA_OFFLINE_SCHEMA>;

export const RESOLVER_DESCARGA_SCHEMA = z.object({
  descarga_id: uuid("Descarga não identificada"),
  decisao: z.enum(CONFERENCIA_DECISOES, { error: "Escolha aceitar ou cancelar" }),
  justificativa: z.string().trim().min(1, "Informe a justificativa").max(500),
});

export const CANCELAR_DESCARGA_SCHEMA = z.object({
  descarga_id: uuid("Descarga não identificada"),
  motivo: z.string().trim().min(1, "Informe o motivo do cancelamento").max(500),
});

export const DESTINO_RECUSADA_SCHEMA = z.object({
  descarga_id: uuid("Descarga não identificada"),
  observacao: z.string().trim().min(1, "Informe a observação").max(500),
});

/** 6b: fechar a aplicação do dia — área (m²) ou comprimento × largura (m). */
export const AREA_M2_MAX = 1_000_000;
export const FECHAR_APLICACAO_SCHEMA = z.object({
  aplicacao_id: uuid("Aplicação não identificada"),
  area_m2: numero("a área (m²)", 0, AREA_M2_MAX, true),
});

/** 0204 (P5): reabrir a aplicação fechada — justificativa obrigatória (o banco repete a regra e grava na trilha). */
export const REABRIR_APLICACAO_SCHEMA = z.object({
  aplicacao_id: uuid("Aplicação não identificada"),
  justificativa: z.string().trim().min(1, "Informe a justificativa da reabertura").max(500),
});

/** 0204 (fatia 6): o gestor aceita ou descarta o cadastro manual que veio de quem não pode cadastrar direto. */
export const RESOLVER_PENDENTE_SCHEMA = z.object({
  pendente_id: uuid("Cadastro pendente não identificado"),
  decisao: z.enum(PENDENTE_DECISOES, { error: "Escolha aceitar ou descartar" }),
  justificativa: z.string().trim().min(1, "Informe a justificativa").max(500),
});

export const LIGAR_CARGA_SCHEMA = z.object({
  descarga_id: uuid("Descarga não identificada"),
  codigo: z.string().trim().min(1, "Informe o código da carga certa").max(20),
});

export const ENCERRAR_RECUSA_SCHEMA = z.object({
  descarga_id: uuid("Descarga não identificada"),
  observacao: optionalString(500),
});

/** Carga consultada pelo apontador (`carga_para_descarga`, sem motorista e sem dado pessoal). */
export interface CargaParaDescarga {
  saidaId: string;
  codigo: string;
  status: string;
  dataHora: string;
  placa: string;
  pesoT: number;
  temperaturaSaidaC: number;
  lote: string;
  usina: string;
  traco: string;
  obraId: string;
  obra: string;
  rodovia: string;
  km: number;
  sentido: string;
  faixa: string;
  outraObra: boolean;
  jaDescarregada: boolean;
  faixaChegada: { min: number; max: number };
}

/** Linha da lista de descargas (dia / pendências) em `/descarga`. */
export interface DescargaRow {
  id: string;
  codigo: string;
  status: DescargaStatus;
  dataHora: string;
  rodovia: string;
  km: number;
  faixa: string;
  temperaturaC: number;
  localizacao: DescargaLocalizacao | null;
  outraObra: boolean;
  kmForaTrecho: boolean;
  aplicacaoId: string | null;
  conferenciaMotivos: string[];
  conferenciaStatus: "pendente" | "aceita" | "cancelada" | null;
  fotosPendentes: boolean;
  recusaDestino: string | null;
  recusaEncerrada: boolean;
}

/** Aplicação por descarga ainda aberta na obra (de hoje ou de outro dia). */
export interface AplicacaoAberta {
  id: string;
  trechoId: string;
  trecho: string;
  motivo: string;
  espessuraMm: number;
  quantidadeT: number;
  /** Data da aplicação (`data_aplicacao`: o dia da abertura; não muda quando outra descarga soma depois). Fatia 4: sempre vem do servidor. */
  data?: string;
  /** Fatia 4: momento exato da abertura (`criado_em`, ISO) — base da regra de 12 horas (`lib/domain/carga/aplicacao_aberta`). */
  abertaEm?: string;
  /** Fatia 3: faixas que a aplicação cobre; vazio = aplicação antiga (anterior à regra), que aceita qualquer faixa. */
  faixas?: string[];
  /** Fatia 2: camada do pavimento, quando informada (nulo = não informada). */
  camada?: string | null;
  /** Fatia 2: quem abriu a aplicação (`criado_por`); a "aberta dele" é a que ele mesmo abriu. */
  criadoPor?: string | null;
  /** 0204 (P6): `podeFecharAplicacao` desta aplicação, decidido pela página (a mesma função da action). `false` esconde o botão; ausente = mostra. */
  podeFechar?: boolean;
}

/** Fatia 2: o que o apontador usou na última aplicação que abriu pela descarga (sugestão ao abrir outra). */
export interface UltimoUsoAplicacao {
  trechoId: string;
  motivo: string;
  espessuraMm: number;
}

export interface TrechoOpcao {
  id: string;
  rotulo: string;
  rodovia: string;
  kmInicial: number;
  kmFinal: number | null;
}
