/**
 * Fila offline (T-60) — operações sobre o store + builders de ops com UUIDs
 * client-generated (estáveis entre retries — requisito da idempotência
 * server-side, ADR-002 D2).
 *
 * Builders extraem as entries do FormData NO ENQUEUE (foto do form no
 * momento do submit). Os UUIDs (op, trecho, entidade, CPs) são gerados aqui
 * e NUNCA mudam — o server faz upsert por eles.
 */

import type {
  AplicacaoCreatePayload,
  EnsaioCampoCreatePayload,
  EvidenciaAmbientalInput,
  LoteStatusUpdatePayload,
  OfflineOp,
  OfflineOpKind,
  OfflineOpPayload,
  PeriodoStatusUpdatePayload,
  PontoColetaCamadaSyncInput,
  PontoColetaCreatePayload,
  SaidaCreatePayload,
  DescargaCreatePayload,
} from "./protocol";
import { LOTE_STATUS_LABEL, PERIODO_STATUS_LABEL, temFotosDepois } from "./protocol";
import type { OfflineStore } from "./db";
import { getCorrectedNowIso } from "./clock";
import { envioIdOuNada } from "@/lib/envio";
import { origemOffline } from "./origem";
import type { LoteStatus } from "@/lib/lote/status";
import type { PeriodoMedicaoStatus } from "@/lib/trecho/status";

// ----------------------------------------------------------------------------
// UUID v4 (crypto.randomUUID com fallback — secure contexts + testes jsdom)
// ----------------------------------------------------------------------------

export function uuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // Fallback RFC4122 v4 via getRandomValues (jsdom/contexts antigos).
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex
    .slice(6, 8)
    .join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10, 16).join("")}`;
}

// ----------------------------------------------------------------------------
// FormData → entries record (chaves únicas pela convenção cp[N][campo])
// ----------------------------------------------------------------------------

export function formDataEntries(formData: FormData): Record<string, string> {
  const entries: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") entries[key] = value;
    // Files não são enfileiráveis no v1 (fotos de campo são Módulo 4).
  }
  return entries;
}

// ----------------------------------------------------------------------------
// Builders — geram op completa com UUIDs estáveis
// ----------------------------------------------------------------------------

function baseOp(kind: OfflineOpKind, payload: OfflineOpPayload, summary: string): OfflineOp {
  return {
    id: uuid(),
    kind,
    payload,
    // T-61.1: hora CORRIGIDA pela âncora do server (LWW hardening) — sem
    // âncora ainda (1º uso offline) cai no relógio local cru.
    createdAt: getCorrectedNowIso(),
    status: "pending",
    attempts: 0,
    summary,
  };
}

function fmtKm(km: string | undefined): string {
  if (!km) return "—";
  const n = Number(km.replace(",", "."));
  return Number.isFinite(n) ? n.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : km;
}

export function buildEnsaioCampoOp(formData: FormData): OfflineOp {
  const entries = formDataEntries(formData);
  // CPs na mesma ordem do server (índices cp[N] ordenados).
  const indices = new Set<number>();
  for (const key of Object.keys(entries)) {
    const match = /^cp\[(\d+)\]/.exec(key);
    if (match) indices.add(Number(match[1]));
  }
  const cpIds = [...indices].sort((a, b) => a - b).map(() => uuid());

  const payload: EnsaioCampoCreatePayload = {
    entries,
    trechoId: uuid(),
    ensaioCampoId: uuid(),
    cpIds,
  };
  const rodovia = entries.rodovia || "—";
  const summary = `${rodovia} ${fmtKm(entries.km_inicial)}–${fmtKm(entries.km_final)} km${
    cpIds.length ? ` · ${cpIds.length} CP` : ""
  }`;
  return baseOp("ensaio_campo_create", payload, summary);
}

export function buildAplicacaoOp(formData: FormData): OfflineOp {
  const entries = formDataEntries(formData);
  const payload: AplicacaoCreatePayload = {
    entries,
    trechoId: uuid(),
    // 0199: o identificador do envio (gerado no aparelho) é o id da aplicação; o banco absorve o reenvio.
    aplicacaoId: envioIdOuNada(entries.envio_id) ?? uuid(),
  };
  const rodovia = entries.rodovia || "—";
  const summary = `${rodovia} ${fmtKm(entries.km_inicial)}–${fmtKm(entries.km_final)} km`;
  return baseOp("aplicacao_create", payload, summary);
}

export interface PontoColetaOpInput {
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
  /** `id`/`ordem` são recalculados aqui (client-generated + índice 1-based)
   * — o caller não precisa (nem deve) informá-los. */
  camadas: Omit<PontoColetaCamadaSyncInput, "id" | "ordem">[];
  evidenciasAmbientais: EvidenciaAmbientalInput[];
}

/**
 * Ficha de campo Etapa 1 (T-125). Diferente de `buildEnsaioCampoOp`/
 * `buildAplicacaoOp`: não parte de `FormData` — a ficha é um wizard de
 * estado React (steps: dados → GPS → camadas → ambiental), então o
 * componente já monta o input tipado antes de enfileirar.
 */
export function buildPontoColetaOp(input: PontoColetaOpInput): OfflineOp {
  const payload: PontoColetaCreatePayload = {
    pontoColetaId: uuid(),
    jazidaId: input.jazidaId,
    codigo: input.codigo,
    dataColeta: input.dataColeta,
    etapa: input.etapa,
    campanha: input.campanha,
    tipoPonto: input.tipoPonto,
    latitude: input.latitude,
    longitude: input.longitude,
    profundidadeM: input.profundidadeM,
    nivelAguaM: input.nivelAguaM,
    observacao: input.observacao,
    capturadoLat: input.capturadoLat,
    capturadoLng: input.capturadoLng,
    camadas: input.camadas.map((c, i) => ({ ...c, id: uuid(), ordem: i + 1 })),
    evidenciasAmbientais: input.evidenciasAmbientais,
  };
  const summary = `${input.codigo || "Ponto"} · ${input.camadas.length} camada(s)`;
  return baseOp("ponto_coleta_create", payload, summary);
}

/**
 * Saída de carga sem internet (T-250 fatia 5). O id da saída e o código da carga já vêm do celular em
 * `dados` (nunca mudam entre tentativas: idempotência no `fn_sync_saida`).
 */
export function buildSaidaOp(
  input: Omit<SaidaCreatePayload, "sincronizada" | "envioMotoristaPendente">
): OfflineOp {
  const summary = `${input.ticket.codigo} · ${input.ticket.placa} · ${input.ticket.lote}`;
  return baseOp("saida_create", { ...input }, summary);
}

/**
 * Descarga sem internet (T-250 fatia 6). O id da descarga (e o da aplicação nova, se houver) já vêm do
 * celular em `dados` (idempotência no `fn_sync_descarga`).
 */
export function buildDescargaOp(input: Omit<DescargaCreatePayload, "sincronizada">): OfflineOp {
  const summary = [input.dados.codigo, input.resumo.placa, input.resumo.obra].filter(Boolean).join(" · ");
  return baseOp("descarga_create", { ...input }, summary);
}

/** Atualiza (cópia) o payload de uma op de saída ou descarga na fila. */
async function atualizarComFotos<P extends SaidaCreatePayload | DescargaCreatePayload>(
  store: OfflineStore,
  id: string,
  patch: Partial<P>,
  kinds: readonly OfflineOpKind[] = ["saida_create", "descarga_create"]
): Promise<void> {
  const op = await getOp(store, id);
  if (!op || !kinds.includes(op.kind)) return;
  await store.put({ ...op, payload: { ...(op.payload as P), ...patch } });
  notifyQueueChanged();
}

function atualizarSaida(store: OfflineStore, id: string, patch: Partial<SaidaCreatePayload>): Promise<void> {
  return atualizarComFotos<SaidaCreatePayload>(store, id, patch, ["saida_create"]);
}

/**
 * 5b/6: descartar a saída ou a descarga que JÁ está no servidor apaga as fotos (só existem neste celular).
 * Devolve o aviso para a confirmação explícita; `null` = descarte sem perda de foto.
 */
export function avisoDescarte(op: OfflineOp): string | null {
  if (!temFotosDepois(op.kind) || !(op.payload as SaidaCreatePayload | DescargaCreatePayload).sincronizada) return null;
  const oque = op.kind === "saida_create" ? "A saída" : "A descarga";
  return `${oque} já está no servidor, mas as fotos estão só neste celular. Descartar apaga as fotos para sempre (ficam perdidas). Descartar mesmo assim?`;
}

/** 1ª etapa feita: a saída (ou descarga) está no servidor; falta subir as fotos. */
export function marcarSaidaSincronizada(store: OfflineStore, id: string): Promise<void> {
  return atualizarComFotos(store, id, { sincronizada: true });
}

/** "Enviar ao motorista" pedido sem sinal (DECISÃO-83): a tela oferece de novo quando houver conexão. */
export function marcarEnvioMotorista(store: OfflineStore, id: string, pendente: boolean): Promise<void> {
  return atualizarSaida(store, id, { envioMotoristaPendente: pendente });
}

export function buildLoteStatusOp(
  loteId: string,
  ticket: string,
  novoStatus: LoteStatus,
  justificativa: string
): OfflineOp {
  const payload: LoteStatusUpdatePayload = { loteId, novoStatus, justificativa };
  const summary = `${ticket || loteId.slice(0, 8)} → ${LOTE_STATUS_LABEL[novoStatus]}`;
  return baseOp("lote_status_update", payload, summary);
}

export function buildPeriodoStatusOp(
  periodoId: string,
  mesReferencia: string,
  novoStatus: PeriodoMedicaoStatus,
  justificativa: string
): OfflineOp {
  const payload: PeriodoStatusUpdatePayload = { periodoId, novoStatus, justificativa };
  const summary = `${mesReferencia || periodoId.slice(0, 8)} → ${PERIODO_STATUS_LABEL[novoStatus]}`;
  return baseOp("periodo_status_update", payload, summary);
}

// ----------------------------------------------------------------------------
// Operações de store (storage injetável — testes com createMemoryStore)
// ----------------------------------------------------------------------------

export async function enqueueOp(store: OfflineStore, op: OfflineOp): Promise<void> {
  // T-214 B-01: carimba obra + usuário do contexto atual (não troca origem já posta).
  const origem = op.origem ?? origemOffline() ?? undefined;
  await store.put(origem ? { ...op, origem } : op);
  notifyQueueChanged();
}

export async function listOps(store: OfflineStore): Promise<OfflineOp[]> {
  const all = await store.all();
  // FIFO por createdAt; empate desempata por id (estabilidade).
  return all.sort((a, b) =>
    a.createdAt === b.createdAt
      ? a.id.localeCompare(b.id)
      : a.createdAt.localeCompare(b.createdAt)
  );
}

export async function markSyncing(store: OfflineStore, id: string): Promise<void> {
  const op = await getOp(store, id);
  if (!op) return;
  await store.put({ ...op, status: "syncing" });
  notifyQueueChanged();
}

export async function markAttempt(store: OfflineStore, id: string): Promise<number> {
  const op = await getOp(store, id);
  if (!op) return 0;
  const attempts = op.attempts + 1;
  await store.put({ ...op, attempts, status: "pending" });
  notifyQueueChanged();
  return attempts;
}

export async function markError(
  store: OfflineStore,
  id: string,
  code: string,
  message: string
): Promise<void> {
  const op = await getOp(store, id);
  if (!op) return;
  await store.put({
    ...op,
    status: "error",
    lastError: message,
    lastErrorCode: code as OfflineOp["lastErrorCode"],
    attempts: op.attempts + 1,
  });
  notifyQueueChanged();
}

/** Retry manual de um erro permanente (portal) — volta para pending. */
export async function retryOp(store: OfflineStore, id: string): Promise<void> {
  const op = await getOp(store, id);
  if (!op || op.status !== "error") return;
  await store.put({ ...op, status: "pending", lastError: undefined, lastErrorCode: undefined });
  notifyQueueChanged();
}

/** Descarta um erro permanente (decisão do usuário — server venceu). */
export async function dismissOp(store: OfflineStore, id: string): Promise<void> {
  await store.delete(id);
  notifyQueueChanged();
}

async function getOp(store: OfflineStore, id: string): Promise<OfflineOp | undefined> {
  const all = await store.all();
  return all.find((op) => op.id === id);
}

// ----------------------------------------------------------------------------
// Evento de mudança — form panels enfileiram; portal/hook reage
// ----------------------------------------------------------------------------

const QUEUE_CHANGED_EVENT = "pavicycle:queue-changed";

function notifyQueueChanged() {
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent(QUEUE_CHANGED_EVENT));
  }
}

export function onQueueChanged(listener: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(QUEUE_CHANGED_EVENT, listener);
  return () => window.removeEventListener(QUEUE_CHANGED_EVENT, listener);
}
