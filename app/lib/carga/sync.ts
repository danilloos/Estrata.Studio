import "server-only";

import { logger } from "@/lib/logger";
import { classificarErroBanco, OBRA_PARADA_FILA, type ErroBancoEntrada } from "@/lib/db/erro";
import { createServerClient } from "@/lib/supabase-server";
import { podeRegistrarSaida } from "@/lib/auth";
import type { SyncErrorResponse, SyncOkResponse } from "@/lib/offline/protocol";
import { agendarAvisoConferencia, agendarAvisosNc, avisosDaSaida } from "./avisos";
import { apagarFoto, subirFotos, usinaDe, type FotosSaida } from "./queries";
import type { SaidaOfflineValues } from "./schema";

/**
 * Saída de carga feita SEM INTERNET (T-250 fatia 5, DECISÃO-83, L17/L27/L38). Chamado pelo `/api/sync`
 * (kind `saida_create`) e por `/api/sync/saida-fotos`. Permissão pela usina com a MESMA função do botão
 * (`podeRegistrarSaida`, SEC-5 item 4); o banco (`fn_sync_saida`, 0141) repete a regra e transforma os
 * conflitos que o celular não podia conferir em pendência de conferência. Erros pelo SQLSTATE.
 *
 * Contrato do `/api/sync`: 200 resolvido; 400 permanente; 401 sessão; 403 permanente; 5xx transiente.
 */

export interface RespostaSync {
  status: number;
  body: SyncOkResponse | SyncErrorResponse;
}

const erro = (status: number, code: SyncErrorResponse["code"], error: string): RespostaSync => ({
  status,
  body: { ok: false, code, error },
});

const SEM_PERMISSAO = "Sem permissão para registrar saída nesta usina (fiscal da usina, gestor ou administrador).";

/** SQLSTATE → status do contrato do sync. 40001 (código/ticket em corrida) é transiente: a fila tenta de novo. */
function erroDoBanco(e: ErroBancoEntrada): RespostaSync {
  switch (classificarErroBanco(e)) {
    case "rls":
      return erro(403, "forbidden", SEM_PERMISSAO);
    case "sessao":
      return erro(401, "unauthorized", "Sessão expirada. Entre de novo para enviar.");
    case "referencia":
      return erro(400, "validation", "Lote, caminhão, obra ou termômetro não existe mais no cadastro. Confira online e descarte a pendência.");
    case "obra_parada":
      return erro(400, "validation", OBRA_PARADA_FILA);
    case "checagem":
    case "duplicado":
      return erro(400, "validation", "Saída recusada pelo servidor (dado inválido). Confira online e descarte a pendência.");
    default:
      return erro(503, "server_error", "Falha ao gravar a saída. Ela continua na fila e será enviada de novo.");
  }
}

type LinhaSync = {
  saida_id?: string; saida_codigo?: string; saida_status?: string; saida_nc?: string | null;
  saida_nc_numero?: string | null; saida_nc_localizacao?: string | null; saida_nc_localizacao_numero?: string | null;
  saida_nc_localizacao_nova?: boolean | null; saida_conferencia?: string[] | null; saida_replay?: boolean | null;
};

export async function sincronizarSaidaOffline(d: SaidaOfflineValues | undefined): Promise<RespostaSync> {
  if (!d) return erro(400, "bad_request", "Payload incompleto para saida_create.");
  const usina = await usinaDe("lote_usinagem", d.lote_id);
  if (!usina || !(await podeRegistrarSaida(usina))) return erro(403, "forbidden", SEM_PERMISSAO);

  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("fn_sync_saida", {
    p_id: d.saida_id,
    p_lote: d.lote_id,
    p_caminhao: d.caminhao_id,
    p_obra: d.obra_id,
    p_rodovia: d.rodovia,
    p_km: d.km,
    p_sentido: d.sentido,
    p_faixa: d.faixa,
    p_peso_t: d.peso_t,
    p_temperatura_c: d.temperatura_c,
    p_termometro: d.termometro_id,
    p_ticket_balanca: d.ticket_balanca,
    p_codigo: d.codigo,
    p_data_hora: d.data_hora,
    p_justificativa_peso: d.justificativa_peso ?? null,
    p_justificativa_empreiteira: d.justificativa_empreiteira ?? null,
    p_motorista_nome: d.motorista_nome ?? null,
    p_motorista_whatsapp: d.motorista_whatsapp ?? null,
    p_gps_lat: d.gps?.lat ?? null,
    p_gps_lng: d.gps?.lng ?? null,
    p_gps_precisao_m: d.gps?.precisaoM ?? null,
    p_gps_lido_em: d.gps?.lidoEm ?? null,
    p_copia_desatualizada: d.copia_desatualizada,
  });
  const linha = (Array.isArray(data) ? data[0] : data) as LinhaSync | null | undefined;
  if (error || !linha?.saida_id || !linha.saida_codigo) {
    if (error) logger.warn({ err: error, saidaId: d.saida_id }, "[carga.sincronizarSaidaOffline]");
    return error ? erroDoBanco(error) : erro(503, "server_error", "Resposta vazia do servidor.");
  }
  const replay = linha.saida_replay === true;
  const conferencia = linha.saida_conferencia ?? [];
  if (!replay) {
    agendarAvisosNc(
      avisosDaSaida({
        status: linha.saida_status ?? "",
        ncId: linha.saida_nc,
        ncNumero: linha.saida_nc_numero,
        ncLocalizacao: linha.saida_nc_localizacao
          ? { id: linha.saida_nc_localizacao, numero: linha.saida_nc_localizacao_numero ?? null, nova: linha.saida_nc_localizacao_nova === true }
          : null,
      })
    );
    if (conferencia.length > 0) agendarAvisoConferencia(linha.saida_id);
  }
  return {
    status: 200,
    body: { ok: true, inserted: !replay, saidaId: linha.saida_id, codigo: linha.saida_codigo, conferencia },
  };
}

/** Fotos da saída offline (L27): sobem depois; replay (já anexadas) apaga as recém-subidas e responde ok. */
export async function anexarFotosSaidaOffline(saidaId: string, fotos: FotosSaida): Promise<RespostaSync> {
  const usina = await usinaDe("saida_carga", saidaId);
  if (!usina || !(await podeRegistrarSaida(usina))) return erro(403, "forbidden", SEM_PERMISSAO);
  const up = await subirFotos(fotos);
  if (!up.keys) return erro(503, "server_error", "Falha no envio das fotos. Elas continuam no celular e serão enviadas de novo.");
  const [termometro, caminhao] = up.keys;
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("anexar_fotos_saida", {
    p_saida: saidaId,
    p_foto_termometro_key: termometro,
    p_foto_termometro_mime: fotos.termometro.mime,
    p_foto_caminhao_key: caminhao,
    // T-260 (D14): a original sem estampa não é mais guardada (parâmetro mantido na assinatura do banco).
    p_foto_caminhao_original_key: null,
    p_foto_caminhao_mime: fotos.caminhao.mime,
  });
  if (error || data !== true) {
    await apagarFoto(...up.keys);
    if (error) {
      logger.warn({ err: error, saidaId }, "[carga.anexarFotosSaidaOffline]");
      return erroDoBanco(error);
    }
    return { status: 200, body: { ok: true, inserted: false } };
  }
  return { status: 200, body: { ok: true, inserted: true } };
}
