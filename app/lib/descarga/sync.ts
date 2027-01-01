import "server-only";

import { logger } from "@/lib/logger";
import { classificarErroBanco, OBRA_PARADA_FILA, type ErroBancoEntrada } from "@/lib/db/erro";
import { createServerClient } from "@/lib/supabase-server";
import { podeApontar } from "@/lib/auth";
import { agendarAvisosNc } from "@/lib/carga/avisos";
import { apagarFoto, subirFotosEm } from "@/lib/carga/queries";
import type { RespostaSync } from "@/lib/carga/sync";
import type { SyncErrorResponse } from "@/lib/offline/protocol";
import { avisosDaDescarga } from "./avisos";
import { argsDescarga, obraDaDescarga, resultadoDaLinha, type FotosDescarga, type LinhaDescarga } from "./queries";
import type { DescargaOfflineValues } from "./schema";

/**
 * Descarga feita SEM INTERNET (T-250 fatia 6, DECISÃO-90). Chamado pelo `/api/sync` (kind `descarga_create`)
 * e por `/api/sync/descarga-fotos`. Permissão pela obra com a MESMA função do botão (`podeApontar`, SEC-5
 * item 4); o banco (`fn_sync_descarga`, 0143) repete a regra e transforma os conflitos (carga retida,
 * cancelada, já descarregada…) em pendência de conferência. Erros pelo SQLSTATE.
 *
 * Contrato do `/api/sync`: 200 resolvido; 400 permanente; 401 sessão; 403 permanente; 5xx transiente.
 */

const erro = (status: number, code: SyncErrorResponse["code"], error: string): RespostaSync => ({
  status,
  body: { ok: false, code, error },
});

const SEM_PERMISSAO = "Sem permissão para registrar descarga nesta obra (apontador, gestor ou administrador).";

/** SQLSTATE → contrato do sync. 40001 (carga ainda não sincronizada pela usina, ou corrida) é transiente. */
function erroDoBanco(e: ErroBancoEntrada): RespostaSync {
  switch (classificarErroBanco(e)) {
    case "rls":
      return erro(403, "forbidden", SEM_PERMISSAO);
    case "sessao":
      return erro(401, "unauthorized", "Sessão expirada. Entre de novo para enviar.");
    case "referencia":
      return erro(400, "validation", "Termômetro ou obra não existe mais no cadastro. Confira online e descarte a pendência.");
    // T-272 F8: a fn_sync_descarga vira pendência em vez de lançar; se lançar, é recusa permanente com frase clara.
    case "periodo_nao_aberto":
      return erro(400, "validation", "O período de medição deste mês não está aberto. Peça ao gestor para reabrir e envie de novo.");
    case "periodo_a_escolher":
      return erro(400, "validation", "Este mês tem mais de um período de medição. Registre a descarga online e escolha o período da nova aplicação.");
    case "obra_parada":
      return erro(400, "validation", OBRA_PARADA_FILA);
    case "checagem":
    case "duplicado":
      return erro(400, "validation", "Descarga recusada pelo servidor (dado inválido). Confira online e descarte a pendência.");
    case "repetir":
      // 6c: caso normal (a usina ainda não sincronizou a saída); só esta op espera, o drain segue.
      return erro(503, "aguardando", "Esperando a carga chegar ao servidor. A descarga continua na fila (até 24 h; depois vira pendência).");
    default:
      return erro(503, "server_error", "Falha ao gravar a descarga. Ela continua na fila e será enviada de novo.");
  }
}

/** `enfileiradaEm`: horário em que a op entrou na fila do celular (6b: 24 h sem a carga = "carga não encontrada"). */
export async function sincronizarDescargaOffline(d: DescargaOfflineValues | undefined, enfileiradaEm?: string): Promise<RespostaSync> {
  if (!d) return erro(400, "bad_request", "Payload incompleto para descarga_create.");
  if (!(await podeApontar(d.obra_id))) return erro(403, "forbidden", SEM_PERMISSAO);

  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("fn_sync_descarga", {
    ...argsDescarga(d, d.gps),
    p_data_hora: d.data_hora,
    p_enfileirada_em: enfileiradaEm ?? null,
  });
  const r = resultadoDaLinha((Array.isArray(data) ? data[0] : data) as LinhaDescarga | null);
  if (error || !r) {
    if (error) logger.warn({ err: error, descargaId: d.descarga_id }, "[descarga.sincronizarOffline]");
    return error ? erroDoBanco(error) : erro(503, "server_error", "Resposta vazia do servidor.");
  }
  if (!r.replay) agendarAvisosNc(avisosDaDescarga(r));
  return { status: 200, body: { ok: true, inserted: !r.replay, conferencia: r.conferencia } };
}

/** Fotos da descarga offline: sobem depois; replay (já anexadas) apaga as recém-subidas e responde ok. */
export async function anexarFotosDescargaOffline(descargaId: string, fotos: FotosDescarga): Promise<RespostaSync> {
  const obra = await obraDaDescarga(descargaId);
  if (!obra || !(await podeApontar(obra))) return erro(403, "forbidden", SEM_PERMISSAO);
  const up = await subirFotosEm("descarga", [
    ["termometro", fotos.termometro],
    ["descarga-estampa", fotos.descarga],
  ]);
  if (!up.keys) return erro(503, "server_error", "Falha no envio das fotos. Elas continuam no celular e serão enviadas de novo.");
  const [termometro, descarga] = up.keys;
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("anexar_fotos_descarga", {
    p_descarga: descargaId,
    p_foto_termometro_key: termometro,
    p_foto_termometro_mime: fotos.termometro.mime,
    p_foto_descarga_key: descarga,
    p_foto_descarga_mime: fotos.descarga.mime,
  });
  if (error || data !== true) {
    await apagarFoto(...up.keys);
    if (error) {
      logger.warn({ err: error, descargaId }, "[descarga.anexarFotosOffline]");
      return erroDoBanco(error);
    }
    return { status: 200, body: { ok: true, inserted: false } };
  }
  return { status: 200, body: { ok: true, inserted: true } };
}
