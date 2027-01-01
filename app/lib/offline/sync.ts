/**
 * Motor de sync (T-60) — drain FIFO da fila contra `POST /api/sync`.
 *
 * Regras (ADR-002 D2):
 *   • 1 operação por POST — retry/backoff individual.
 *   • Só roda com `navigator.onLine` (gatilhos: evento online, visibility,
 *     load, interval 60s do portal).
 *   • Só processa ops `pending` — erros PERMANENTES (validação/conflito)
 *     ficam visíveis no portal até retry/dismiss manuais.
 *   • 401 interrompe o drain inteiro (sessão expirada — tudo falharia);
 *     5xx/erro de rede também interrompe (backoff — próximo gatilho retoma).
 *
 * Puro/injetável: `fetchImpl` e `isOnline` entram por parâmetro (testes).
 */

import type { DescargaCreatePayload, OfflineOp, OrigemOffline, SaidaCreatePayload } from "./protocol";
import { isPermanentErrorCode, temFotosDepois } from "./protocol";
import type { OfflineStore } from "./db";
import { dismissOp, listOps, markAttempt, markError, markSyncing, marcarSaidaSincronizada } from "./queue";
import { recordServerNow } from "./clock";
import { pertenceAoContexto } from "./origem";

export interface DrainDeps {
  store: OfflineStore;
  fetchImpl?: typeof fetch;
  isOnline?: () => boolean;
  /** T-214 B-01: obra + usuário atuais; ops de outro contexto ficam pendentes. */
  origemAtual?: OrigemOffline | null;
}

export interface DrainResult {
  skipped?: "offline";
  synced: number;
  permanentFailures: number;
  stopped?: "unauthorized" | "transient";
}

function corpoPorTipo(op: OfflineOp) {
  switch (op.kind) {
    case "ensaio_campo_create": {
      const p = op.payload as Extract<
        OfflineOp["payload"],
        { entries: Record<string, string>; ensaioCampoId: string }
      >;
      return {
        id: op.id,
        kind: op.kind,
        entries: p.entries,
        trechoId: p.trechoId,
        entidadeId: p.ensaioCampoId,
        cpIds: p.cpIds,
      };
    }
    case "aplicacao_create": {
      const p = op.payload as Extract<
        OfflineOp["payload"],
        { entries: Record<string, string>; aplicacaoId: string }
      >;
      return {
        id: op.id,
        kind: op.kind,
        entries: p.entries,
        trechoId: p.trechoId,
        entidadeId: p.aplicacaoId,
      };
    }
    case "lote_status_update": {
      const p = op.payload as Extract<OfflineOp["payload"], { loteId: string }>;
      return {
        id: op.id,
        kind: op.kind,
        targetId: p.loteId,
        novoStatus: p.novoStatus,
        justificativa: p.justificativa,
        clientUpdatedAt: op.createdAt,
      };
    }
    case "periodo_status_update": {
      const p = op.payload as Extract<OfflineOp["payload"], { periodoId: string }>;
      return {
        id: op.id,
        kind: op.kind,
        targetId: p.periodoId,
        novoStatus: p.novoStatus,
        justificativa: p.justificativa,
        clientUpdatedAt: op.createdAt,
      };
    }
    case "ponto_coleta_create": {
      const p = op.payload as Extract<OfflineOp["payload"], { pontoColetaId: string }>;
      return {
        id: op.id,
        kind: op.kind,
        pontoColeta: p,
      };
    }
    case "saida_create": {
      // Só os dados: as fotos (Blob) sobem depois, em multipart (enviarFotos).
      const p = op.payload as SaidaCreatePayload;
      return { id: op.id, kind: op.kind, saida: p.dados };
    }
    case "descarga_create": {
      const p = op.payload as DescargaCreatePayload;
      // 6b: horário da fila — 24 h sem a carga chegar = pendência "carga não encontrada" (fn_sync_descarga).
      return { id: op.id, kind: op.kind, descarga: p.dados, clientUpdatedAt: op.createdAt };
    }
  }
}

type Resposta = { ok: boolean; status: number; body: { ok?: boolean; code?: string; error?: string; serverNow?: string } | null };

async function lerResposta(response: Response): Promise<Resposta> {
  const body = (await response.json().catch(() => null)) as Resposta["body"];
  return { ok: response.ok, status: response.status, body };
}

/** Fotos da saída (L27) e da descarga (T-250 6) offline: sobem depois dos dados, numa chamada multipart. */
function enviarFotos(op: OfflineOp, fetchImpl: typeof fetch): Promise<Response> {
  const fd = new FormData();
  if (op.kind === "descarga_create") {
    const d = op.payload as DescargaCreatePayload;
    fd.set("descarga_id", d.dados.descarga_id);
    fd.set("foto_termometro", d.fotos.termometro, "termometro.jpg");
    fd.set("foto_descarga", d.fotos.descarga, "descarga-estampa.jpg");
    return fetchImpl("/api/sync/descarga-fotos", { method: "POST", body: fd });
  }
  const p = op.payload as SaidaCreatePayload;
  fd.set("saida_id", p.dados.saida_id);
  fd.set("foto_termometro", p.fotos.termometro, "termometro.jpg");
  fd.set("foto_caminhao", p.fotos.caminhao, "caminhao-estampa.jpg");
  // T-260 (D14): a original sem estampa (op antiga) não sobe.
  return fetchImpl("/api/sync/saida-fotos", { method: "POST", body: fd });
}

/**
 * Envia uma operação. A saída (T-250 fatia 5) e a descarga (fatia 6) têm duas etapas: os dados e, depois,
 * as fotos; entre elas a op guarda `sincronizada` (a próxima tentativa só manda as fotos).
 */
async function enviar(op: OfflineOp, deps: DrainDeps, fetchImpl: typeof fetch): Promise<Resposta> {
  const enviarDados = () =>
    fetchImpl("/api/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(toSyncRequest(op)),
    }).then(lerResposta);
  if (!temFotosDepois(op.kind)) return enviarDados();
  if (!(op.payload as SaidaCreatePayload | DescargaCreatePayload).sincronizada) {
    const dados = await enviarDados();
    if (!dados.ok) return dados;
    if (dados.body?.serverNow) recordServerNow(dados.body.serverNow);
    await marcarSaidaSincronizada(deps.store, op.id);
  }
  return lerResposta(await enviarFotos(op, fetchImpl));
}

export function toSyncRequest(op: OfflineOp) {
  const corpo = { ...corpoPorTipo(op), registradoEm: op.createdAt };
  // T-214 B-01: o servidor confere a origem contra o cookie e a sessão.
  return op.origem
    ? { ...corpo, origemObraId: op.origem.obraId, origemUserId: op.origem.userId }
    : corpo;
}

/**
 * Drena a fila. Resolve SEMPRE (nunca lança) — falhas ficam registradas
 * nos próprios ops (lastError/attempts) e no DrainResult.
 */
export async function drainQueue(deps: DrainDeps): Promise<DrainResult> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const isOnline = deps.isOnline ?? (() => navigator.onLine);

  const result: DrainResult = { synced: 0, permanentFailures: 0 };
  if (!isOnline()) {
    result.skipped = "offline";
    return result;
  }

  // Ops em "syncing" são órfãs de um drain interrompido (página fechada no
  // meio) — o drain é single-flight, então nenhuma pode estar em andamento
  // agora. Reset para pending antes de filtrar.
  const allOps = await listOps(deps.store);
  for (const orphan of allOps.filter((op) => op.status === "syncing")) {
    await markAttempt(deps.store, orphan.id);
  }

  // T-214 B-01: op feita em outra obra ou por outro usuário fica pendente até
  // a pessoa voltar àquele contexto — nunca é gravada na obra errada.
  const contexto = deps.origemAtual ?? null;
  const ops = (await listOps(deps.store)).filter(
    (op) => op.status === "pending" && pertenceAoContexto(op, contexto)
  );
  for (const op of ops) {
    await markSyncing(deps.store, op.id);
    try {
      // Body lido UMA vez — toda resposta (200 e erro) carrega serverNow
      // (T-61.1: âncora de relógio p/ LWW hardening).
      const response = await enviar(op, deps, fetchImpl);
      const body = response.body;
      if (body?.serverNow) {
        recordServerNow(body.serverNow);
      }

      // ---------------------------------------------------------------- ok:true
      if (response.ok) {
        await dismissOp(deps.store, op.id);
        result.synced += 1;
        continue;
      }

      const code = body?.code ?? "server_error";
      const message = body?.error ?? `Falha HTTP ${response.status}`;

      // ------------------------------------------------------- 401 → para tudo
      if (response.status === 401) {
        await markAttempt(deps.store, op.id);
        result.stopped = "unauthorized";
        return result;
      }

      // T-250 6c: descarga esperando a carga (caso normal, até 24 h): só esta op espera; o drain segue.
      if (code === "aguardando") {
        await markAttempt(deps.store, op.id);
        continue;
      }

      // ------------------------------------------------ 5xx → transiente, para
      if (response.status >= 500) {
        await markAttempt(deps.store, op.id);
        result.stopped = "transient";
        return result;
      }

      // 5b: saída já no servidor e as FOTOS voltaram 4xx — não é recusa (os dados estão gravados e as
      // fotos só existem aqui): fica pendente para a próxima tentativa e o drain segue para as outras ops.
      // T-250 6: vale também para a descarga.
      const fotosDeSaidaJaGravada =
        temFotosDepois(op.kind) &&
        ((await listOps(deps.store)).find((o) => o.id === op.id)?.payload as SaidaCreatePayload | DescargaCreatePayload | undefined)?.sincronizada;
      if (fotosDeSaidaJaGravada) {
        await markAttempt(deps.store, op.id);
        continue;
      }

      // ------------------------------------- 4xx permanente vs transiente
      if (isPermanentErrorCode(code as never)) {
        await markError(deps.store, op.id, code, message);
        result.permanentFailures += 1;
        continue; // próximo op (este está resolvido como erro permanente)
      }
      // 4xx inesperado sem código permanente — trata como transiente.
      await markAttempt(deps.store, op.id);
      result.stopped = "transient";
      return result;
    } catch {
      // Network error (offline no meio do drain) — transiente.
      await markAttempt(deps.store, op.id);
      result.stopped = "transient";
      return result;
    }
  }
  return result;
}
