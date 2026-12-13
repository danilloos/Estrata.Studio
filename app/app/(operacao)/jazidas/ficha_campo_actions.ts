"use server";

import { podeEscrever, SO_CONSULTA } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";
import { PONTO_COLETA_FORM_SCHEMA } from "@/lib/jazida/schema";
import { createPontoColetaComEvidencias } from "@/lib/jazida/queries";
import { erroDeCampo } from "@/lib/form/field-errors";
import type { PontoColetaCreatePayload } from "@/lib/offline/protocol";

/**
 * Server action da ficha de campo Etapa 1 (T-125) — caminho ONLINE.
 *
 * Recebe o payload já COMPLETO (ids gerados no client via
 * `buildPontoColetaOp`, o mesmo helper que o caminho offline usa pra
 * enfileirar) — não FormData. O componente decide entre chamar esta action
 * ou enfileirar offline com o MESMO objeto, sem duas versões da regra.
 */
export interface FichaCampoActionState {
  ok: boolean;
  id?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
}

const PAYLOAD_SCHEMA = z.object({
  pontoColetaId: z.string().guid(),
  jazidaId: z.string().guid(),
  codigo: z.string(),
  dataColeta: z.string(),
  etapa: z.string(),
  campanha: z.string(),
  tipoPonto: z.string(),
  latitude: z.string(),
  longitude: z.string(),
  profundidadeM: z.string(),
  nivelAguaM: z.string(),
  observacao: z.string(),
  capturadoLat: z.number().nullable(),
  capturadoLng: z.number().nullable(),
  camadas: z.array(
    z.object({
      id: z.string().guid(),
      ordem: z.number().int(),
      cotaInicialM: z.string(),
      cotaFinalM: z.string(),
      espessuraM: z.string(),
      horizonteAproveitavel: z.boolean(),
      descricao: z.string(),
    })
  ),
  evidenciasAmbientais: z.array(z.object({ itemKey: z.string(), status: z.string() })),
});

export async function criarFichaCampoAction(input: unknown): Promise<FichaCampoActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const parsedShape = PAYLOAD_SCHEMA.safeParse(input);
  if (!parsedShape.success) return erroDeCampo<FichaCampoActionState>(parsedShape.error);

  const p = parsedShape.data as PontoColetaCreatePayload;

  // Mesma validação de negócio do cadastro desktop (PONTO_COLETA_FORM_SCHEMA)
  // — lat/lng numéricos, código obrigatório etc. O route handler /api/sync
  // faz a MESMA checagem pro caminho offline (paridade online/offline).
  const parsedNegocio = PONTO_COLETA_FORM_SCHEMA.safeParse({
    jazida_id: p.jazidaId,
    codigo: p.codigo,
    data_coleta: p.dataColeta,
    etapa: p.etapa || undefined,
    campanha: p.campanha,
    tipo_ponto: p.tipoPonto,
    latitude: Number(p.latitude),
    longitude: Number(p.longitude),
    profundidade_m: p.profundidadeM,
    nivel_agua_m: p.nivelAguaM,
    observacao: p.observacao,
  });
  if (!parsedNegocio.success) return erroDeCampo<FichaCampoActionState>(parsedNegocio.error);

  const result = await createPontoColetaComEvidencias(p);
  if (result.error) return { ok: false, error: result.error };

  revalidatePath(`/jazidas/${p.jazidaId}`);
  return { ok: true, id: result.id };
}
