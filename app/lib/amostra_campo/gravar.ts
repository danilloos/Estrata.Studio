import "server-only";
import type { DecisaoAmostra } from "@/lib/domain/amostra/amostra";
import { nomeSeguro } from "@/lib/domain/format";
import { logger } from "@/lib/logger";
import { BUCKET_SONDAGEM_ANEXOS, validarArquivoAnexo } from "@/lib/sondagem/anexo";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { recusaDaAmostra } from "./recusa";
import type { AmostraValores, ChegadaValores, EnvioAmostraValores } from "./schema";

/** Gravações da amostra colhida (migration 0254). Cada uma é uma função do banco, que confere papel, concessão e situação. */

export type Resultado = { ok: true } | { ok: false; error: string };
export type ResultadoComId = { ok: true; id: string } | { ok: false; error: string };

async function chamar(rpc: string, args: Record<string, unknown>): Promise<Resultado & { id?: string }> {
  const { data, error } = await (await createServerClient()).rpc(rpc, args);
  if (!error) return { ok: true, id: typeof data === "string" ? data : undefined };
  logger.warn({ err: error }, `[amostra_campo.${rpc}]`);
  return { ok: false, error: recusaDaAmostra(error) };
}

async function chamarComId(rpc: string, args: Record<string, unknown>): Promise<ResultadoComId> {
  const r = await chamar(rpc, args);
  if (!r.ok) return r;
  return r.id ? { ok: true, id: r.id } : { ok: false, error: recusaDaAmostra(null) };
}

const dados = (v: AmostraValores) => ({
  material: v.material,
  origem: v.origem,
  local: v.local,
  massa_kg: v.massa,
  colhida_em: v.colhidaEm,
  laboratorio_id: v.laboratorioId,
  ensaios: v.ensaios,
});

export const registrarAmostra = (obraId: string, v: AmostraValores) => chamarComId("amostra_registrar", { p_obra: obraId, p: dados(v) });
export const corrigirAmostra = (amostraId: string, v: AmostraValores): Promise<Resultado> => chamar("amostra_corrigir", { p_amostra: amostraId, p: dados(v) });
export const cancelarAmostra = (amostraId: string, motivo: string): Promise<Resultado> => chamar("amostra_cancelar", { p_amostra: amostraId, p_motivo: motivo });

export const despacharAmostras = (projetoId: string, v: EnvioAmostraValores) =>
  chamarComId("amostra_envio_despachar", {
    p_projeto: projetoId,
    p_laboratorio: v.laboratorioId,
    p_data: v.data,
    p_transportado_por: v.transportadoPor,
    p_observacao: v.observacao,
    p_amostras: v.amostras,
  });
export const cancelarEnvioAmostra = (envioId: string, motivo: string): Promise<Resultado> => chamar("amostra_envio_cancelar", { p_envio: envioId, p_motivo: motivo });

export const decidirAmostra = (recebimentoId: string, decisao: DecisaoAmostra, motivo: string): Promise<Resultado> =>
  chamar("amostra_decidir", { p_recebimento: recebimentoId, p_decisao: decisao, p_motivo: motivo });

/** Chegada e correção da chegada. Quem chama já confirmou que a sessão recebe esta amostra. */
export async function receberAmostra(userId: string, v: ChegadaValores, foto: File | null): Promise<Resultado> {
  const supabase = await createServerClient();
  let caminho: string | null = null;
  if (foto) {
    const valido = await validarArquivoAnexo(foto);
    if (!valido.ok) return valido;
    if (!valido.mime.startsWith("image/")) return { ok: false, error: "A foto precisa ser uma imagem (PNG, JPEG ou WEBP)." };
    const tenantId = await resolveTenantId(supabase, userId);
    if (!tenantId) return { ok: false, error: "Não foi possível confirmar sua sessão. Atualize a página." };
    caminho = `${tenantId}/${v.amostraId}/chegada-${crypto.randomUUID()}-${nomeSeguro(foto.name)}`;
    const { error } = await supabase.storage.from(BUCKET_SONDAGEM_ANEXOS).upload(caminho, foto, { cacheControl: "3600", upsert: false, contentType: valido.mime });
    if (error) {
      logger.warn({ err: error }, "[amostra_campo.receberAmostra] upload");
      return { ok: false, error: "A foto não foi enviada. Tente de novo." };
    }
  }
  const { error } = await supabase.rpc("amostra_receber", {
    p_amostra: v.amostraId,
    p_situacao: v.chegada,
    p_outra: v.outra,
    p_por_qr: v.porQr,
    p_observacao: v.observacao,
    p_foto: caminho,
    p_motivo: v.motivo,
  });
  if (!error) return { ok: true };
  logger.warn({ err: error }, "[amostra_campo.receberAmostra]");
  // Só com a recusa do banco (tem código) é certo que nada aponta para a foto. Sem resposta, o registro pode ter sido gravado.
  if (caminho && error.code) {
    const { error: rmErr } = await supabase.storage.from(BUCKET_SONDAGEM_ANEXOS).remove([caminho]);
    if (rmErr) logger.warn({ err: rmErr }, "[amostra_campo.receberAmostra] limpeza da foto órfã");
  }
  return { ok: false, error: recusaDaAmostra(error) };
}
