"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase-admin";
import { validarArquivoLogo } from "../logo";
import { logger } from "@/lib/logger";
import { validateAccent } from "@/lib/theme/accent";
import { erroDeCampo } from "@/lib/form/field-errors";
import { criarTenantSchema, tenantFormSchema } from "../schema";
import { NEGADO, type AdminActionState } from "../_shared";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { linhaNovoTenant } from "./linha";

/**
 * Actions de Tenant (concessão) — T-88 (T-76). Extraído de
 * `lib/admin/actions.ts` (902 linhas) na fatia 3 do T-53.
 *
 * O racional de autorização vale integralmente aqui: ver `../_shared.ts`.
 */

// ---------------------------------------------------------------------------
// Tenant (concessão)
// ---------------------------------------------------------------------------

/**
 * Edita uma concessão: dados cadastrais, status e acento visual.
 *
 * Admin de tenant só edita o próprio; superadmin edita qualquer um. A cor
 * passa pelo validador de contraste antes de gravar — a rampa é derivada em
 * runtime, mas uma semente que não sobrevive à calibragem é rejeitada aqui
 * para não virar uma UI inacessível depois.
 */
export async function salvarTenantAction(
  tenantId: string,
  input: unknown
): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;

  if (!ctx!.isPlatformAdmin && tenantId !== ctx!.tenantId) {
    // Admin de tenant tentando editar outro cliente — id forjado no POST.
    logger.warn(
      { userId: ctx!.userId, tenantId },
      "[admin.salvarTenantAction] tentativa cross-tenant bloqueada"
    );
    return NEGADO;
  }

  const parsed = tenantFormSchema.safeParse(input);
  if (!parsed.success) return erroDeCampo<AdminActionState>(parsed.error);

  const acento = validateAccent(parsed.data.cor_acento);
  if (!acento.valido) {
    return {
      ok: false,
      error:
        "Cor de acento não atinge o contraste mínimo nem depois da calibragem.",
      fieldErrors: { cor_acento: "Escolha um tom com mais contraste." },
    };
  }

  const cadastro = {
    nome: parsed.data.nome,
    cnpj: parsed.data.cnpj,
    cor_acento: parsed.data.cor_acento,
    endereco: parsed.data.endereco,
    municipio: parsed.data.municipio,
    uf: parsed.data.uf,
    cep: parsed.data.cep,
    politica_qualidade_nome: parsed.data.politica_qualidade_nome ?? null,
    politica_qualidade_codigo: parsed.data.politica_qualidade_codigo ?? null,
    atualizado_em: new Date().toISOString(),
  };
  // B-09 (DECISÃO-30): status, slug e versões só pelo Master — o admin do
  // cliente que suspende o próprio tenant trava todos os usuários dele.
  const controle = ctx!.isPlatformAdmin
    ? {
        slug: parsed.data.slug,
        status: parsed.data.status,
        max_versoes_restauraveis: parsed.data.max_versoes_restauraveis,
      }
    : {};

  const admin = createAdminClient();
  const { error } = await admin
    .from("tenant")
    .update({ ...cadastro, ...controle })
    .eq("id", tenantId);

  if (error) {
    logger.error({ err: error }, "[admin.salvarTenantAction]");
    // 23505 = unique_violation; o único índice único de `tenant` é o slug.
    if ((error as { code?: string }).code === "23505") {
      return {
        ok: false,
        error: "Já existe uma concessão com este slug.",
        fieldErrors: { slug: "Slug já em uso." },
      };
    }
    return { ok: false, error: "Falha ao salvar a concessão. Tente novamente; se persistir, contate o suporte." };
  }

  revalidatePath("/admin/clientes");
  revalidatePath("/admin");
  return { ok: true };
}

/**
 * Sobe o logo do tenant (Task usuário 2026-08-22 #2). Bucket público
 * `tenant-logos` (migration 0041) — escrita só via service_role, mesmo
 * padrão de autorização do restante deste arquivo (app-layer, não RLS).
 * Ação separada de `salvarTenantAction` de propósito: upload de arquivo
 * usa FormData, o resto do form usa objeto plano — misturar os dois exigiria
 * reescrever o form inteiro pra FormData sem necessidade.
 */
export async function uploadLogoAction(
  tenantId: string,
  formData: FormData
): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!ctx!.isPlatformAdmin && tenantId !== ctx!.tenantId) return NEGADO;

  // T-177: o logo é servido na origem do app — só imagem raster (sem SVG).
  const arquivo = await validarArquivoLogo(formData);
  if (!arquivo.ok) return { ok: false, error: arquivo.error };
  const { file, ext, contentType } = arquivo;

  const admin = createAdminClient();
  const path = `${tenantId}/logo.${ext}`;

  const { error: upErr } = await admin.storage
    .from("tenant-logos")
    .upload(path, file, { cacheControl: "3600", upsert: true, contentType });
  if (upErr) {
    logger.error({ err: upErr }, "[admin.uploadLogoAction] upload");
    return { ok: false, error: "Falha ao enviar o logo. Tente novamente." };
  }

  const { data: pub } = admin.storage.from("tenant-logos").getPublicUrl(path);
  // Cache-bust — mesmo path é reusado a cada novo upload (upsert), sem isso
  // o browser mostraria o logo antigo até um hard refresh.
  const logoUrl = `${pub.publicUrl}?v=${Date.now()}`;

  const { error: dbErr } = await admin.from("tenant").update({ logo_url: logoUrl }).eq("id", tenantId);
  if (dbErr) {
    logger.error({ err: dbErr }, "[admin.uploadLogoAction] db");
    return { ok: false, error: "Logo enviado, mas falhou ao salvar a referência." };
  }

  revalidatePath("/admin/clientes");
  revalidatePath(`/admin/clientes/${tenantId}`);
  return { ok: true };
}

/**
 * Cria uma nova concessão (tenant) — Task usuário 2026-08-22 #5, "criar
 * novos clientes (admin master)". Só platform_admin. Não cria o 1º usuário
 * admin junto — isso continua sendo o fluxo de convite já existente
 * (`convidarUsuarioAction`), que exige um projeto dentro do tenant primeiro.
 * Escopo deliberadamente mínimo (nome/slug/cnpj) — cor_acento/status/demais
 * campos ficam no default e são editáveis depois em `/admin/clientes/[id]`.
 */
export async function criarTenantAction(input: unknown): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!ctx?.isPlatformAdmin) return NEGADO;

  const parsed = criarTenantSchema.safeParse(input);
  if (!parsed.success) return erroDeCampo<AdminActionState>(parsed.error);

  const admin = createAdminClient();
  const { error } = await admin.from("tenant").insert(linhaNovoTenant(parsed.data));

  if (error) {
    logger.error({ err: error }, "[admin.criarTenantAction]");
    if ((error as { code?: string }).code === "23505") {
      return { ok: false, error: "Já existe uma concessão com este slug.", fieldErrors: { slug: "Slug já em uso." } };
    }
    return { ok: false, error: "Falha ao criar a concessão. Tente novamente; se persistir, contate o suporte." };
  }

  revalidatePath("/admin/clientes");
  return { ok: true };
}

