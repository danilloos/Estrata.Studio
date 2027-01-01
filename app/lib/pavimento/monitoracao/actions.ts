"use server";

import { revalidatePath } from "next/cache";
import { autorizar, getActiveObraContext, podeAdministrarCliente, podeEscreverConcessao, requireUser, SO_CONSULTA } from "@/lib/auth";
import { fieldErrorsOf } from "@/lib/form/field-errors";
import { optionalString } from "@/lib/form/optional-string";
import { parseFormNumber } from "@/lib/form/parse-form-value";
import { logger } from "@/lib/logger";
import { IMPORTACAO_MAX_BYTES } from "@/lib/sondagem/planilha_xlsx";
import { MSG_IMPORTACAO_GRANDE } from "@/lib/sondagem/schema";
import { z } from "@/lib/zod";
import { analisarCarga, gravarCarga, type AnaliseCarga } from "./importar";
import { cancelarCarga, criarCampanha, getCampanha, getCarga, salvarLimite } from "./queries";
import { PARAMETROS, PISTAS, REFERENCIAS_KM, SENTIDOS } from "./schema";

/**
 * Ações da monitoração do pavimento. A concessão de cada ação vem do banco (campanha, carga) ou da obra ativa no servidor,
 * nunca do formulário. Escrever vale pela função compartilhada `podeEscreverConcessao`; o banco confere de novo.
 */

export type ErroAcao = { ok: false; error?: string; fieldErrors?: Record<string, string> };
export type CampanhaState = { ok: true; id: string } | ErroAcao;
export type AnaliseCargaState = Extract<AnaliseCarga, { ok: true }> & { arquivo: string } | { ok: false; error: string };
export type GravarCargaState = { ok: true; cargaId: string } | { ok: false; error: string };
export type CancelarCargaState = { ok: true } | { ok: false; error: string };
export type LimiteState = { ok: true; id: string } | ErroAcao;

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const MSG_DATA = "Use o formato AAAA-MM-DD.";
const SEM_CONCESSAO = "Selecione uma obra com concessão para continuar.";
const SEM_CONSULTA = "Não foi possível consultar o banco. Nada foi alterado; tente de novo.";

const dataOpcional = z
  .string()
  .trim()
  .regex(DATA_ISO, MSG_DATA)
  .or(z.literal(""))
  .transform((v) => (v === "" ? undefined : v))
  .optional();

const CAMPANHA_SCHEMA = z
  .object({
    nome: z.string().trim().min(1, "Informe o nome da campanha.").max(200, "Use até 200 caracteres."),
    executora: optionalString(200),
    contrato_numero: optionalString(100),
    data_ini: dataOpcional,
    data_fim: dataOpcional,
    observacao: optionalString(1000),
  })
  .refine((d) => !d.data_ini || !d.data_fim || d.data_fim >= d.data_ini, {
    path: ["data_fim"],
    message: "A data final não pode ser antes da inicial.",
  });

const ARQUIVO_SCHEMA = z.object({
  campanhaId: z.string().trim().guid(),
  referencia: z.enum(REFERENCIAS_KM, "Escolha SNV ou PER."),
});
const HASH_SCHEMA = z.string().regex(/^[0-9a-f]{64}$/);

const CANCELAR_SCHEMA = z.object({
  cargaId: z.string().trim().guid(),
  motivo: z.string().trim().min(1, "Informe o motivo do cancelamento.").max(500, "Use até 500 caracteres."),
});

const LIMITE_SCHEMA = z
  .object({
    id: z.string().trim().guid().optional(),
    parametro: z.enum(PARAMETROS),
    pista: z.enum(PISTAS),
    base_m: z.enum(["200", "1000"]).transform((v) => Number(v) as 200 | 1000),
    valor: z.number(),
    sentido_limite: z.enum(["maximo", "minimo"]),
    extensao_minima_pct: z.number().gt(0, "Use um percentual maior que zero.").max(100, "Use até 100.").optional(),
    papel: z.enum(["contratual", "alerta"]),
    vig_ini: z.string().trim().regex(DATA_ISO, MSG_DATA),
    vig_fim: dataOpcional,
    fonte: optionalString(500),
  })
  .refine((d) => !d.vig_fim || d.vig_fim >= d.vig_ini, {
    path: ["vig_fim"],
    message: "A vigência não pode terminar antes de começar.",
  });

/** Texto de um campo do formulário; campo ausente ou arquivo vira `undefined`. */
const campo = (f: FormData, nome: string): string | undefined => {
  const v = f.get(nome);
  return typeof v === "string" ? v : undefined;
};

/** Concessão da campanha, lida do banco. `null` quando não existe ou a RLS a esconde; erro de leitura vira frase. */
async function projetoDaCampanha(campanhaId: string): Promise<{ projetoId: string } | { error: string }> {
  try {
    const c = await getCampanha(campanhaId);
    return c ? { projetoId: c.projeto_id } : { error: "Campanha não encontrada. Atualize a página." };
  } catch (e) {
    logger.warn({ err: e, campanhaId }, "[pavimento.actions] getCampanha");
    return { error: SEM_CONSULTA };
  }
}

interface Entrada {
  campanhaId: string;
  referencia: (typeof REFERENCIAS_KM)[number];
  projetoId: string;
  bytes: Buffer;
  nome: string;
}

/** Valida o formulário do arquivo, acha a concessão no banco e confere a permissão de escrever nela. */
async function lerEntrada(formData: FormData): Promise<Entrada | { error: string }> {
  const parsed = ARQUIVO_SCHEMA.safeParse({ campanhaId: campo(formData, "campanhaId"), referencia: campo(formData, "referencia") });
  if (!parsed.success) return { error: "Escolha a campanha e a referência do km (SNV ou PER)." };
  const arquivo = formData.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0) return { error: "Escolha o arquivo .xlsx da planilha." };
  if (arquivo.size > IMPORTACAO_MAX_BYTES) return { error: MSG_IMPORTACAO_GRANDE };

  const c = await projetoDaCampanha(parsed.data.campanhaId);
  if ("error" in c) return c;
  if (!(await podeEscreverConcessao(c.projetoId))) return { error: SO_CONSULTA };
  return { ...parsed.data, projetoId: c.projetoId, bytes: Buffer.from(await arquivo.arrayBuffer()), nome: arquivo.name };
}

export async function criarCampanhaAction(formData: FormData): Promise<CampanhaState> {
  await requireUser();
  const parsed = CAMPANHA_SCHEMA.safeParse({
    nome: campo(formData, "nome") ?? "",
    executora: campo(formData, "executora"),
    contrato_numero: campo(formData, "contrato_numero"),
    data_ini: campo(formData, "data_ini"),
    data_fim: campo(formData, "data_fim"),
    observacao: campo(formData, "observacao"),
  });
  if (!parsed.success) return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };

  // A concessão vem da obra ativa no servidor, nunca do formulário.
  const { projetoId } = await getActiveObraContext();
  if (!projetoId) return { ok: false, error: SEM_CONCESSAO };
  if (!(await podeEscreverConcessao(projetoId))) return { ok: false, error: SO_CONSULTA };

  const r = await criarCampanha(projetoId, parsed.data);
  if (!r.ok) return r;
  revalidatePath("/pavimento");
  return r;
}

/** Só confere o arquivo; não grava. */
export async function analisarCargaAction(formData: FormData): Promise<AnaliseCargaState> {
  await requireUser();
  const e = await lerEntrada(formData);
  if ("error" in e) return { ok: false, error: e.error };
  const a = await analisarCarga(e.projetoId, e.referencia, e.bytes, e.nome);
  return a.ok ? { ...a, arquivo: e.nome } : a;
}

/** O arquivo é reenviado e relido; só o hash da conferência vale. */
export async function gravarCargaAction(formData: FormData): Promise<GravarCargaState> {
  await requireUser();
  const hash = HASH_SCHEMA.safeParse(campo(formData, "hash"));
  const e = await lerEntrada(formData);
  if ("error" in e) return { ok: false, error: e.error };
  if (!hash.success) return { ok: false, error: "Confira o arquivo antes de gravar." };

  const r = await gravarCarga(e.campanhaId, e.projetoId, e.referencia, e.bytes, e.nome, hash.data);
  if (!r.ok) return r;
  logger.info({ campanhaId: e.campanhaId, cargaId: r.cargaId }, "[pavimento.actions] carga gravada");
  revalidatePath("/pavimento");
  revalidatePath("/pavimento/[id]", "page");
  return r;
}

export async function cancelarCargaAction(formData: FormData): Promise<CancelarCargaState> {
  await requireUser();
  const parsed = CANCELAR_SCHEMA.safeParse({ cargaId: campo(formData, "cargaId"), motivo: campo(formData, "motivo") ?? "" });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Verifique os campos." };

  let projetoId: string | null;
  try {
    projetoId = (await getCarga(parsed.data.cargaId))?.projeto_id ?? null;
  } catch (e) {
    logger.warn({ err: e }, "[pavimento.actions] getCarga");
    return { ok: false, error: SEM_CONSULTA };
  }
  if (!projetoId) return { ok: false, error: "Carga não encontrada. Atualize a página." };
  if (!(await podeEscreverConcessao(projetoId))) return { ok: false, error: SO_CONSULTA };

  const r = await cancelarCarga(parsed.data.cargaId, parsed.data.motivo);
  if (!r.ok) return r;
  revalidatePath("/pavimento");
  revalidatePath("/pavimento/[id]", "page");
  return r;
}

/** Limite é do administrador do cliente (o banco confere `is_tenant_admin()`, não o papel da plataforma): cria, ou corrige quando o formulário traz `id`. */
export async function salvarLimiteAction(formData: FormData): Promise<LimiteState> {
  await requireUser();
  if (!podeAdministrarCliente(await autorizar())) return { ok: false, error: "Só o administrador do cliente salva limites." };

  const parsed = LIMITE_SCHEMA.safeParse({
    id: campo(formData, "id") || undefined,
    parametro: campo(formData, "parametro"),
    pista: campo(formData, "pista"),
    base_m: campo(formData, "base_m"),
    valor: parseFormNumber(formData.get("valor")),
    sentido_limite: campo(formData, "sentido_limite"),
    extensao_minima_pct: parseFormNumber(formData.get("extensao_minima_pct")),
    papel: campo(formData, "papel"),
    vig_ini: campo(formData, "vig_ini"),
    vig_fim: campo(formData, "vig_fim"),
    fonte: campo(formData, "fonte"),
  });
  if (!parsed.success) return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };

  const { projetoId } = await getActiveObraContext();
  if (!projetoId) return { ok: false, error: SEM_CONCESSAO };

  const { id, ...dados } = parsed.data;
  const r = await salvarLimite(projetoId, dados, id);
  if (!r.ok) return r;
  revalidatePath("/pavimento/limites");
  revalidatePath("/pavimento/[id]", "page");
  return r;
}
