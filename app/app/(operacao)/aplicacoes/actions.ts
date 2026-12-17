"use server";

import { revalidatePath } from "next/cache";
import {
  requireUser,
  requireActiveObra,
  podeEscrever,
  podeGerirAplicacao,
  podeAnexarFotoAplicacao,
  SO_QUEM_REGISTROU_FOTOS,
} from "@/lib/auth";
import {
  APLICACAO_FORM_SCHEMA,
  buildAplicacaoInsert,
} from "@/lib/trecho/aplicacao/schema";
import { buildTrechoInsert } from "@/lib/trecho/schema";
import type {
  TrechoSentido,
  TrechoPista,
  TrechoFaixa,
  MotivoAplicacao,
} from "@/lib/trecho/status";
import { createAplicacao } from "@/lib/trecho/aplicacao/queries";
import { parseAplicacaoRaw } from "@/lib/trecho/parse";
import { fotoComMimeReal } from "@/lib/anexo/tipo";
import type { AnexoUploadState } from "@/components/campo/FotosCampoPanel";
import { fieldErrorsFirstOf } from "@/lib/form/field-errors";
import { envioIdOuNada } from "@/lib/envio";

/**
 * Server Action — criar Aplicação CBUQ (T-28).
 *
 * Fluxo:
 *   1. requireUser + requireActiveObra → obraId
 *   2. Extrai valores do FormData; converte números pt-BR/EN
 *   3. zod valida (APLICACAO_FORM_SCHEMA) — autoritativo client+server
 *   4. buildTrechoInsert + buildAplicacaoInsert (payloads)
 *   5. createAplicacao (queries.ts) → 2 inserts (trecho → aplicacao_cbuq)
 *      injeta tenant_id (JWT) + criado_por (auth.uid()) + data
 *   6. revalidatePath("/aplicacoes") — DataTable + heatmap refletem insert
 *
 * Retorno (CreateAplicacaoState):
 *   { ok: true, aplicacaoId } | { ok: false, error?, fieldErrors? } | null
 *
 * `null` inicial corresponde ao estado "nunca submetido".
 */
const SO_GESTOR_CADASTRA = "Só o gestor da obra ou o administrador cadastra a aplicação à mão. Pelo campo, a aplicação nasce da descarga.";

export type CreateAplicacaoState =
  | { ok: true; aplicacaoId: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

export async function createAplicacaoAction(
  _prev: CreateAplicacaoState,
  formData: FormData
): Promise<CreateAplicacaoState> {
  // 1. Contexto server-side
  await requireUser();
  const obraId = await requireActiveObra();
  // 0204 (fatia 6): cadastro manual é só do gestor e do administrador (o banco trava o INSERT do mesmo jeito).
  if (!(await podeGerirAplicacao())) return { ok: false, error: SO_GESTOR_CADASTRA };

  // 2. Extrai valores do FormData (parse compartilhado com /api/sync — T-60)
  const raw = parseAplicacaoRaw(formData);

  // 3. zod validation
  const parsed = APLICACAO_FORM_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = fieldErrorsFirstOf(parsed.error.issues);
    return { ok: false, fieldErrors, error: "Verifique os campos destacados." };
  }

  // 4. Constrói payloads
  // (zod refine não narrow tipo string→TrechoSentido, mas a validação
  //  já garantiu que são valores válidos do enum — cast seguro)
  const d = parsed.data as unknown as {
    rodovia: string;
    km_inicial: number;
    km_final: number;
    sentido: TrechoSentido;
    pista: TrechoPista;
    faixa: TrechoFaixa;
    latitude: number;
    longitude: number;
    lote_id?: string;
    usina_id?: string;
    data_aplicacao: string;
    motivo_aplicacao: MotivoAplicacao;
    espessura_mm: number;
    area_m2: number;
    quantidade_t: number;
    temperatura_c?: number;
    observacao?: string;
  };
  const trechoPayload = buildTrechoInsert(
    {
      rodovia: d.rodovia,
      km_inicial: d.km_inicial,
      km_final: d.km_final,
      sentido: d.sentido,
      pista: d.pista,
      faixa: d.faixa,
      latitude: d.latitude,
      longitude: d.longitude,
    },
    obraId
  );
  const aplicacaoPayload = buildAplicacaoInsert(
    {
      ...d,
      lote_id: d.lote_id,
      usina_id: d.usina_id,
      temperatura_c: d.temperatura_c,
      observacao: d.observacao,
    },
    "",
    obraId
  );

  // 5. Inserts
  // 0199: identificador do envio gerado no aparelho; o segundo envio igual devolve a mesma aplicação (sem erro).
  const result = await createAplicacao(obraId, trechoPayload, aplicacaoPayload, envioIdOuNada(formData.get("envio_id")));
  if (result.error || !result.id) {
    return {
      ok: false,
      error: result.error ?? "Falha ao salvar aplicação.",
    };
  }

  // 6. Revalidação para a listagem + heatmap refletirem o insert
  void obraId;
  revalidatePath("/aplicacoes");
  return { ok: true, aplicacaoId: result.id };
}

export type AnexarFotoState = AnexoUploadState;

/**
 * Server Action — anexar foto de campo à aplicação (T-66).
 *
 * Só-online v1 (decisão da fatia): File via FormData direto para o Storage
 * (bucket campo-fotos, mig 0025) — binário NÃO entra na fila offline.
 * O FotosCampoPanel desabilita o upload quando isOffline.
 */
export async function anexarFotoAction(
  _prev: AnexarFotoState,
  formData: FormData
): Promise<AnexarFotoState> {
  await requireUser();
  const obraId = await requireActiveObra();

  const aplicacaoId = String(formData.get("aplicacao_id") ?? "");
  const file = formData.get("foto");
  if (!aplicacaoId) return { ok: false, error: "Aplicação não identificada." };
  // 0189: quem escreve na obra, ou o apontador/fiscal AUTOR do registro (mesma função do painel de fotos).
  if (!(await podeAnexarFotoAplicacao(aplicacaoId))) return { ok: false, error: SO_QUEM_REGISTROU_FOTOS };
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: "Selecione uma foto." };
  }
  if (file.size > 8 * 1024 * 1024) {
    return { ok: false, error: "Foto acima de 8 MB." };
  }
  const foto = await fotoComMimeReal(file);
  if (!foto.ok) return { ok: false, error: foto.error };

  const { attachAplicacaoFoto } = await import(
    "@/lib/trecho/aplicacao/queries"
  );
  // 0199: identificador do envio da foto (gerado no aparelho); o segundo envio igual devolve o mesmo anexo (sem erro).
  const result = await attachAplicacaoFoto({
    aplicacaoId,
    obraId,
    file: foto.file,
    envioId: envioIdOuNada(formData.get("envio_id")),
  });
  if (result.error || !result.id) {
    return { ok: false, error: result.error ?? "Falha no upload." };
  }
  revalidatePath(`/aplicacoes/${aplicacaoId}`);
  return { ok: true, anexoId: result.id };
}
