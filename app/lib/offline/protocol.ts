/**
 * Protocolo do sync offline (T-60) — tipos + metadados compartilhados
 * client (fila IndexedDB) ↔ server (/api/sync). Módulo PURO (sem I/O),
 * importável nos dois lados (ADR-002 D2).
 */

import { z } from "@/lib/zod";
import { SAIDA_OFFLINE_SCHEMA, type SaidaOfflineDados, type TicketCargaDados } from "@/lib/carga/schema";
import { DESCARGA_OFFLINE_SCHEMA, type DescargaOfflineDados } from "@/lib/descarga/schema";
import {
  LOTE_TRANSICOES,
  exigeJustificativa,
  type LoteStatus,
} from "@/lib/lote/status";
import {
  PERIODO_MEDICAO_STATUS_LABEL,
  PERIODO_TRANSICOES,
  exigeJustificativaPeriodo,
  type PeriodoMedicaoStatus,
} from "@/lib/trecho/status";

// ----------------------------------------------------------------------------
// Kinds de operação enfileiráveis
// ----------------------------------------------------------------------------

export const OFFLINE_OP_KINDS = [
  "ensaio_campo_create",
  "aplicacao_create",
  "lote_status_update",
  "periodo_status_update",
  "ponto_coleta_create",
  // T-250 fatia 5 (DECISÃO-83, emenda ao ADR-002 D1): saída de carga sem internet.
  "saida_create",
  // T-250 fatia 6 (DECISÃO-90): descarga pela carga sem internet (apontador).
  "descarga_create",
] as const;

export type OfflineOpKind = (typeof OFFLINE_OP_KINDS)[number];

/**
 * Kinds em DUAS etapas no drain (T-250 5/6): os dados (JSON em `/api/sync`) e, depois, as fotos (multipart
 * na rota própria). Entre as duas a op guarda `sincronizada`.
 */
export const OFFLINE_KINDS_COM_FOTOS = ["saida_create", "descarga_create"] as const satisfies readonly OfflineOpKind[];
export type OfflineKindComFotos = (typeof OFFLINE_KINDS_COM_FOTOS)[number];
export function temFotosDepois(kind: OfflineOpKind): kind is OfflineKindComFotos {
  return (OFFLINE_KINDS_COM_FOTOS as readonly OfflineOpKind[]).includes(kind);
}

/**
 * T-250.5b: kinds cuja origem é o USUÁRIO, não a obra ativa (T-214 B-01 vale só para o usuário). A saída
 * de carga é da usina; a obra ativa do momento não muda nada nela.
 */
export const OFFLINE_KINDS_ORIGEM_USUARIO: readonly OfflineOpKind[] = ["saida_create"];
export function origemPorUsuario(kind: OfflineOpKind): boolean {
  return OFFLINE_KINDS_ORIGEM_USUARIO.includes(kind);
}

// ----------------------------------------------------------------------------
// Item da fila (client → IndexedDB)
// ----------------------------------------------------------------------------

export type OfflineOpStatus = "pending" | "syncing" | "error";

export interface EnsaioCampoCreatePayload {
  /** entries do FormData (chaves únicas, convenção cp[N][campo]). */
  entries: Record<string, string>;
  trechoId: string;
  ensaioCampoId: string;
  /** 1 UUID por CP, na ordem dos índices cp[N] ordenados. */
  cpIds: string[];
}

export interface AplicacaoCreatePayload {
  entries: Record<string, string>;
  trechoId: string;
  aplicacaoId: string;
}

export interface LoteStatusUpdatePayload {
  loteId: string;
  novoStatus: LoteStatus;
  justificativa: string;
}

export interface PeriodoStatusUpdatePayload {
  periodoId: string;
  novoStatus: PeriodoMedicaoStatus;
  justificativa: string;
}

/** Uma camada do ponto de coleta (T-125). */
export interface PontoColetaCamadaSyncInput {
  id: string;
  ordem: number;
  cotaInicialM: string;
  cotaFinalM: string;
  espessuraM: string;
  horizonteAproveitavel: boolean;
  descricao: string;
}

/** Um item da matriz de evidências ambientais marcado na ficha (T-125). */
export interface EvidenciaAmbientalInput {
  itemKey: string;
  status: string;
}

/**
 * Ficha de campo Etapa 1 (T-125) — cria `ponto_coleta` + camadas + marca os
 * 6 itens ambientais da matriz de evidências num único envio mobile.
 * Diferente dos outros 3 payloads de create: não vem de `FormData` bruto
 * (a ficha é um wizard de estado React, não um `<form action>` tradicional)
 * — os campos já chegam tipados do componente.
 */
export interface PontoColetaCreatePayload {
  pontoColetaId: string;
  jazidaId: string;
  codigo: string;
  dataColeta: string;
  etapa: string;
  campanha: string;
  tipoPonto: string;
  latitude: string;
  longitude: string;
  profundidadeM: string;
  nivelAguaM: string;
  observacao: string;
  capturadoLat: number | null;
  capturadoLng: number | null;
  camadas: PontoColetaCamadaSyncInput[];
  evidenciasAmbientais: EvidenciaAmbientalInput[];
}

/**
 * Saída de carga feita sem internet (T-250 fatia 5, DECISÃO-83/L27). `dados` vai no JSON do `/api/sync`
 * (mesmo schema da saída online + id, código e hora do celular); as 2 fotos (termômetro e caminhão ESTAMPADA)
 * ficam no IndexedDB (Blob) e sobem DEPOIS da saída, em `/api/sync/saida-fotos`. `ticket` é o que a tela do
 * fiscal mostra enquanto a saída não sincroniza.
 */
export interface SaidaCreatePayload {
  dados: SaidaOfflineDados;
  usinaId: string;
  /**
   * `caminhaoOriginal` só existe em op gravada antes da T-260 (DECISÃO-87 D14: a original sem estampa não é
   * mais guardada). O envio ignora; some da fila quando a op sincroniza.
   */
  fotos: { termometro: Blob; caminhao: Blob; caminhaoOriginal?: Blob };
  ticket: TicketCargaDados;
  /** WhatsApp do motorista para o "Enviar ao motorista" (wa.me) quando houver sinal. */
  motoristaWhatsapp: string | null;
  /** 1ª etapa feita: a saída já está no servidor; falta subir as fotos. */
  sincronizada?: boolean;
  /** O fiscal pediu "Enviar ao motorista" sem sinal: a tela oferece de novo quando a conexão voltar. */
  envioMotoristaPendente?: boolean;
}

/**
 * Descarga feita sem internet (T-250 fatia 6, DECISÃO-90). `dados` vai no JSON do `/api/sync` (mesmo
 * schema da descarga online + hora do aparelho e GPS); as 2 fotos (termômetro e descarga ESTAMPADA, sem
 * original — DECISÃO-87 D14) ficam no IndexedDB e sobem depois em `/api/sync/descarga-fotos`.
 */
export interface DescargaCreatePayload {
  dados: DescargaOfflineDados;
  fotos: { termometro: Blob; descarga: Blob };
  /** Para a lista do celular (a carga não foi conferida no servidor). */
  resumo: { placa: string | null; obra: string };
  /** 1ª etapa feita: a descarga já está no servidor; falta subir as fotos. */
  sincronizada?: boolean;
}

export type OfflineOpPayload =
  | EnsaioCampoCreatePayload
  | AplicacaoCreatePayload
  | LoteStatusUpdatePayload
  | PeriodoStatusUpdatePayload
  | PontoColetaCreatePayload
  | SaidaCreatePayload
  | DescargaCreatePayload;

export interface OfflineOp {
  /** UUID da operação (= client_op_id no LWW do server). */
  id: string;
  kind: OfflineOpKind;
  payload: OfflineOpPayload;
  /** ISO timestamp do momento do ENQUEUE (= client_updated_at no LWW). */
  createdAt: string;
  status: OfflineOpStatus;
  attempts: number;
  /** Último erro permanente (ex.: conflito) — exibido no portal. */
  lastError?: string;
  lastErrorCode?: SyncErrorCode;
  /** Resumo curto p/ lista de pendências (montado no enqueue). */
  summary: string;
  /**
   * T-214 B-01: obra e usuário em que a operação foi feita (carimbados no
   * enqueue). Sem isso o `/api/sync` gravava na obra ativa do momento do
   * ENVIO. Opcional só para ops enfileiradas antes da correção.
   */
  origem?: OrigemOffline;
}

/** Obra e usuário do contexto em que a operação offline foi registrada. */
export interface OrigemOffline {
  obraId: string;
  userId: string;
}

// ----------------------------------------------------------------------------
// Request/response do POST /api/sync (1 operação por request)
// ----------------------------------------------------------------------------

export interface SyncRequest {
  id: string;
  kind: OfflineOpKind;
  // creates:
  entries?: Record<string, string>;
  trechoId?: string;
  entidadeId?: string; // ensaioCampoId | aplicacaoId
  cpIds?: string[];
  // updates:
  targetId?: string; // loteId | periodoId
  novoStatus?: string;
  justificativa?: string;
  clientUpdatedAt?: string; // ISO
  // ponto_coleta_create (T-125): payload já estruturado, não fragmentado
  // nos campos genéricos acima — não tem equivalente 1:1 (camadas/
  // evidências são arrays de objeto, `entries` só cobre string plana).
  pontoColeta?: PontoColetaCreatePayload;
  // T-214 B-01: origem da operação (ausente em op antiga).
  origemObraId?: string;
  origemUserId?: string;
  // saida_create (T-250 fatia 5): os dados da saída (sem as fotos, que sobem depois).
  saida?: SaidaOfflineDados;
  // descarga_create (T-250 fatia 6): os dados da descarga (sem as fotos, que sobem depois).
  descarga?: DescargaOfflineDados;
}

/**
 * T-158 (c): tetos de tamanho do corpo de `POST /api/sync`.
 *
 * O rate limit do handler (120/min) governa FREQUÊNCIA, não VOLUME por
 * request — sem `.max()` um usuário autenticado manda UMA operação com
 * centenas de milhares de camadas. Os campos do *ponto* ainda são revalidados
 * adiante pelo `PONTO_COLETA_FORM_SCHEMA` (codigo 40 / campanha 120 /
 * observacao 500, os limites de negócio de verdade); os tetos daqui são a
 * barreira de TAMANHO, deliberadamente mais frouxa, e para os ARRAYS
 * (`camadas`, `evidenciasAmbientais`) são o ÚNICO portão que existe — nenhum
 * schema adiante os olha.
 *
 * Calibrados com folga sobre o uso real: sondagem de jazida não passa de
 * algumas dezenas de camadas; a matriz de evidências do T-119 tem 6 itens.
 */
export const SYNC_LIMITS = {
  camadas: 200,
  evidencias: 50,
  corposProva: 200,
  entriesCampos: 300,
  textoCurto: 200,
  textoLongo: 2_000,
} as const;

export const SYNC_BODY_SCHEMA = z.object({
  id: z.string().guid(),
  kind: z.enum(OFFLINE_OP_KINDS),
  entries: z
    .record(z.string(), z.string().max(SYNC_LIMITS.textoLongo))
    .refine(
      (o) => Object.keys(o).length <= SYNC_LIMITS.entriesCampos,
      `Máximo ${SYNC_LIMITS.entriesCampos} campos por operação.`
    )
    .optional(),
  trechoId: z.string().guid().optional(),
  entidadeId: z.string().guid().optional(),
  cpIds: z.array(z.string().guid()).max(SYNC_LIMITS.corposProva).optional(),
  targetId: z.string().guid().optional(),
  novoStatus: z.string().max(SYNC_LIMITS.textoCurto).optional(),
  justificativa: z.string().max(SYNC_LIMITS.textoLongo).optional(),
  // T-224 F3 (B-12): last-write-wins — data no futuro (além de 5 min de folga de relógio) venceria tudo.
  clientUpdatedAt: z
    .string()
    .datetime()
    .refine((s) => Date.parse(s) <= Date.now() + 5 * 60_000, "Data no futuro.")
    .optional(),
  origemObraId: z.string().guid().optional(),
  origemUserId: z.string().guid().optional(),
  pontoColeta: z
    .object({
      pontoColetaId: z.string().guid(),
      jazidaId: z.string().guid(),
      codigo: z.string().max(SYNC_LIMITS.textoCurto),
      dataColeta: z.string().max(SYNC_LIMITS.textoCurto),
      etapa: z.string().max(SYNC_LIMITS.textoCurto),
      campanha: z.string().max(SYNC_LIMITS.textoCurto),
      tipoPonto: z.string().max(SYNC_LIMITS.textoCurto),
      latitude: z.string().max(SYNC_LIMITS.textoCurto),
      longitude: z.string().max(SYNC_LIMITS.textoCurto),
      profundidadeM: z.string().max(SYNC_LIMITS.textoCurto),
      nivelAguaM: z.string().max(SYNC_LIMITS.textoCurto),
      observacao: z.string().max(SYNC_LIMITS.textoLongo),
      capturadoLat: z.number().nullable(),
      capturadoLng: z.number().nullable(),
      camadas: z
        .array(
          z.object({
            id: z.string().guid(),
            ordem: z.number().int(),
            cotaInicialM: z.string().max(SYNC_LIMITS.textoCurto),
            cotaFinalM: z.string().max(SYNC_LIMITS.textoCurto),
            espessuraM: z.string().max(SYNC_LIMITS.textoCurto),
            horizonteAproveitavel: z.boolean(),
            descricao: z.string().max(SYNC_LIMITS.textoLongo),
          })
        )
        .max(
          SYNC_LIMITS.camadas,
          `Máximo ${SYNC_LIMITS.camadas} camadas por ponto de coleta.`
        ),
      evidenciasAmbientais: z
        .array(
          z.object({
            itemKey: z.string().max(SYNC_LIMITS.textoCurto),
            status: z.string().max(SYNC_LIMITS.textoCurto),
          })
        )
        .max(
          SYNC_LIMITS.evidencias,
          `Máximo ${SYNC_LIMITS.evidencias} evidências ambientais.`
        ),
    })
    .optional(),
  // T-250 fatia 5: o schema da saída já limita cada campo (mesmo da saída online).
  saida: SAIDA_OFFLINE_SCHEMA.optional(),
  // T-250 fatia 6: o schema da descarga já limita cada campo (mesmo da descarga online).
  descarga: DESCARGA_OFFLINE_SCHEMA.optional(),
});

export type SyncBody = z.infer<typeof SYNC_BODY_SCHEMA>;

export type SyncErrorCode =
  | "validation"
  | "bad_request"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "stale"
  | "transition_invalid"
  // T-214 B-01: op de outra obra/usuário (ex.: outra aba trocou a obra).
  // NÃO permanente: a op fica pendente até a pessoa voltar ao contexto dela.
  | "origem_divergente"
  // T-250 6c: descarga esperando a carga chegar ao servidor (caso normal, até 24 h). NÃO permanente e NÃO
  // para o drain: só esta op espera a próxima tentativa.
  | "aguardando"
  | "server_error";

export interface SyncOkResponse {
  ok: true;
  /** creates: false quando o replay detectou operação já aplicada. */
  inserted?: boolean;
  /** updates: false NUNCA ocorre em ok:true (conflitos viram ok:false). */
  applied?: boolean;
  replay?: boolean;
  ensaioCampoId?: string;
  aplicacaoId?: string;
  pontoColetaId?: string;
  /** saida_create: id, código guardado e motivos da pendência de conferência (vazio = sem pendência). */
  saidaId?: string;
  codigo?: string;
  conferencia?: string[];
  previousStatus?: string;
  currentStatus?: string;
  valorAcumulado?: number | null;
  /**
   * T-61.1 (LWW hardening): relógio do server na resposta — o client
   * persiste o offset e usa hora corrigida no enqueue (ver clock.ts).
   */
  serverNow?: string;
}

export interface SyncErrorResponse {
  ok: false;
  code: SyncErrorCode;
  error: string;
  fieldErrors?: Record<string, string>;
  currentStatus?: string;
  /** T-61.1: âncora de relógio também em erros (drain captura sempre). */
  serverNow?: string;
}

export type SyncResponse = SyncOkResponse | SyncErrorResponse;

/** Classificação client-side: erro permanente remove da fila? Não — marca. */
export function isPermanentErrorCode(code: SyncErrorCode): boolean {
  return (
    code === "validation" ||
    code === "bad_request" ||
    code === "forbidden" ||
    code === "not_found" ||
    code === "stale" ||
    code === "transition_invalid"
  );
}

// ----------------------------------------------------------------------------
// Mapas inversos de transição — from-statuses por DESTINO
// ----------------------------------------------------------------------------

/**
 * Inverte uma máquina de transição: para cada destino, todos os status de
 * ORIGEM que podem chegar nele.
 *
 * T-116 (2026-09-04): as duas constantes abaixo eram IIFEs quase idênticas,
 * cada uma reencarnando este loop e **repetindo à mão a lista de status**
 * (que já existe como `Object.keys(transicoes)`). Derivar os destinos das
 * próprias chaves elimina a lista duplicada: um status novo na máquina passa
 * a aparecer no mapa inverso automaticamente, sem edição em dois lugares.
 */
function inverterTransicoes<S extends string>(
  transicoes: Readonly<Record<S, readonly S[]>>,
  excluir?: (origem: S, destino: S) => boolean
): Readonly<Record<S, readonly S[]>> {
  const origens = Object.keys(transicoes) as S[];
  const map = {} as Record<S, S[]>;
  for (const destino of origens) {
    map[destino] = origens.filter(
      (origem) => transicoes[origem].includes(destino) && !excluir?.(origem, destino)
    );
  }
  return map;
}

/**
 * Todos os status de ORIGEM que podem transitar para `destino` (máquina
 * LOTE_TRANSICOES invertida). O /api/sync passa esta lista à RPC: o estado
 * atual do server precisa estar nela para a operação offline aplicar
 * (o client pode ter visto um estado defasado — ADR-002 D3).
 */
export const LOTE_FROM_STATUSES: Readonly<
  Record<LoteStatus, readonly LoteStatus[]>
> = inverterTransicoes(LOTE_TRANSICOES);

/**
 * T-272 F7 (DECISÃO-109: "só pela tela online, não pelo envio offline"): transições do período que existem
 * online e NUNCA offline. A tela não enfileira e o mapa inverso abaixo não as lista como origem; a função
 * SQL `fn_sync_status_update` (0163) também recusa (`transition_invalid`).
 */
export const PERIODO_TRANSICOES_SO_ONLINE: ReadonlyArray<
  readonly [PeriodoMedicaoStatus, PeriodoMedicaoStatus]
> = [["fechado", "aberto"]];

export function periodoTransicaoSoOnline(
  de: PeriodoMedicaoStatus,
  para: PeriodoMedicaoStatus
): boolean {
  return PERIODO_TRANSICOES_SO_ONLINE.some(([o, d]) => o === de && d === para);
}

/** Mesmo mapa inverso para período de medição (PERIODO_TRANSICOES), sem as transições só online. */
export const PERIODO_FROM_STATUSES: Readonly<
  Record<PeriodoMedicaoStatus, readonly PeriodoMedicaoStatus[]>
> = inverterTransicoes(PERIODO_TRANSICOES, periodoTransicaoSoOnline);

// ----------------------------------------------------------------------------
// Justificativa obrigatória por DESTINO (offline)
// ----------------------------------------------------------------------------

/**
 * No fluxo online a exigência depende do status ATUAL visto pelo client
 * (exigeJustificativa/exigeJustificativaPeriodo). No replay offline o
 * from-status real pode diferir — adotamos a regra por destino: exige quando
 * EXISTE origem na máquina que exige (lote: bloqueado/liberado sempre exigem;
 * período: cancelado/aberto/fechado sempre exigem). Mais restritiva nunca —
 * alinhada à intenção do usuário (ADR-002 D3). `fechado` entrou em
 * 2026-08-29 espelhando `exigeJustificativaPeriodo` (DS §6.3 ação
 * irreversível).
 */
export function updateExigeJustificativa(
  kind: "lote_status_update" | "periodo_status_update",
  novoStatus: string
): boolean {
  // Derivado das máquinas de `lote/status` e `trecho/status` — a regra por
  // destino acompanha a online sem lista paralela aqui.
  if (kind === "lote_status_update") {
    const para = novoStatus as LoteStatus;
    return (LOTE_FROM_STATUSES[para] ?? []).some((de) =>
      exigeJustificativa(de, para)
    );
  }
  const destino = novoStatus as PeriodoMedicaoStatus;
  return (PERIODO_FROM_STATUSES[destino] ?? []).some((atual) =>
    exigeJustificativaPeriodo(atual, destino)
  );
}

// ----------------------------------------------------------------------------
// Rótulos (UI do portal de conectividade)
// ----------------------------------------------------------------------------

export const OFFLINE_KIND_LABEL: Readonly<Record<OfflineOpKind, string>> = {
  ensaio_campo_create: "Ensaio de campo",
  aplicacao_create: "Aplicação CBUQ",
  lote_status_update: "Status de lote",
  periodo_status_update: "Status de período",
  ponto_coleta_create: "Ponto de coleta (Etapa 1)",
  saida_create: "Saída de carga",
  descarga_create: "Descarga de carga",
};

export const LOTE_STATUS_LABEL: Readonly<Record<LoteStatus, string>> = {
  rascunho: "Rascunho",
  valido: "Válido",
  bloqueado: "Bloqueado",
  liberado: "Liberado",
};

export const PERIODO_STATUS_LABEL = PERIODO_MEDICAO_STATUS_LABEL;
