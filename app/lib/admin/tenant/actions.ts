"use server";

import { revalidatePath } from "next/cache";
import { adminSql, createAdminClient } from "@/lib/supabase-admin";
import { classificarErroBanco } from "@/lib/db/erro";
import { CONVITE_TTL_HORAS, inserirTokenSenha } from "@/lib/neon/usuarios";
import { notificarConvite } from "@/lib/notifications/templates";
import { criarContaConvidada, montarLinkConvite, recusaPorContaCancelada } from "../usuario/convite";
import { validarArquivoLogo } from "../logo";
import { logger } from "@/lib/logger";
import { erroDeCampo } from "@/lib/form/field-errors";
import { criarClienteSchema, tenantFormSchema } from "../schema";
import { COR_HEX } from "@/lib/theme/acento";
import { NEGADO, resultadoConvite, type AdminActionState, type ConviteActionState } from "../_shared";
import { autorizar, podeAdministrar, podeAdministrarCliente } from "@/lib/auth";
import { avisarTrocaDeIdentidade, gravarEmpresa, informarAutor, type IdentidadeEmpresa } from "./gravar";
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
 * Admin de tenant só edita o próprio; superadmin edita qualquer um. A cor é
 * gravada como veio: o contraste é ajustado ao pintar (`lib/theme/acento.ts`).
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

  const cadastro = {
    nome: parsed.data.nome,
    cnpj: parsed.data.cnpj,
    endereco: parsed.data.endereco,
    municipio: parsed.data.municipio,
    uf: parsed.data.uf,
    cep: parsed.data.cep,
    politica_qualidade_nome: parsed.data.politica_qualidade_nome ?? null,
    politica_qualidade_codigo: parsed.data.politica_qualidade_codigo ?? null,
    ...(parsed.data.cor_acento ? { cor_acento: parsed.data.cor_acento } : {}),
    // 0230: só o administrador do cliente muda o prazo da NC automática, e só do cliente que ele administra agora (Master que
    // assumiu o cliente A não muda o prazo do B), e só quando o envio traz o campo (banco sem a 0230 não tem a coluna).
    ...(podeAdministrarCliente(ctx) && tenantId === ctx!.tenantId && parsed.data.prazo_nc_automatica_dias !== undefined
      ? { prazo_nc_automatica_dias: parsed.data.prazo_nc_automatica_dias }
      : {}),
    // 0242: mesma regra para o prazo de resposta da contestação.
    ...(podeAdministrarCliente(ctx) && tenantId === ctx!.tenantId && parsed.data.prazo_resposta_contestacao_dias !== undefined
      ? { prazo_resposta_contestacao_dias: parsed.data.prazo_resposta_contestacao_dias }
      : {}),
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

  let antes: IdentidadeEmpresa | undefined;
  try {
    antes = await gravarEmpresa(ctx!.userId, tenantId, { ...cadastro, ...controle });
  } catch (error) {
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

  if (antes && !ctx!.isPlatformAdmin) {
    await avisarTrocaDeIdentidade(tenantId, antes, { nome: parsed.data.nome, cnpj: parsed.data.cnpj });
  }

  revalidatePath("/admin/clientes");
  revalidatePath("/admin/minha-empresa");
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
 *
 * Duas versões (DECISÃO-391), as duas em PNG: `padrao`, que traz junto a cor lida da imagem, e `branca`,
 * da barra escura. O fundo transparente é conferido na tela, onde a imagem é lida.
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
  const { file, contentType } = arquivo;
  if (contentType !== "image/png") return { ok: false, error: "Use um PNG com fundo transparente." };
  const branca = formData.get("versao") === "branca";
  const cor = formData.get("cor");

  const admin = createAdminClient();
  const path = `${tenantId}/${branca ? "logo-branca" : "logo"}.png`;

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

  const mudanca = branca
    ? { logo_branca_url: logoUrl }
    : { logo_url: logoUrl, ...(typeof cor === "string" && COR_HEX.test(cor) ? { cor_acento: cor.toUpperCase() } : {}) };
  try {
    await gravarEmpresa(ctx!.userId, tenantId, mudanca);
  } catch (err) {
    logger.error({ err }, "[admin.uploadLogoAction] db");
    return { ok: false, error: "Logo enviado, mas falhou ao salvar a referência." };
  }

  revalidatePath("/admin/clientes");
  revalidatePath(`/admin/clientes/${tenantId}`);
  revalidatePath("/admin/minha-empresa");
  return { ok: true };
}

/** Recusa que desfaz a transação de `criarTenantAction` (e vira a resposta da tela). */
class RecusaCliente extends Error {
  constructor(readonly estado: ConviteActionState) {
    super("recusa");
  }
}

/**
 * Cria um cliente (tenant) e convida quem o administra — "criar novos clientes
 * (admin master)". Só platform_admin. O administrador da empresa nasce como conta
 * convidada com `is_tenant_admin` (nunca platform_admin) e SEM projeto: o papel de
 * administrador do cliente não depende de `projeto_membership` (ele cria as
 * concessões depois, em `/admin`).
 *
 * Empresa, conta e token de convite saem numa só transação (conexão do dono): e-mail
 * que já tem conta, slug repetido ou falha no link desfazem tudo — nunca fica cliente
 * sem administrador. O e-mail só sai depois do commit; sem motor de e-mail, o link
 * volta para quem criou (`resultadoConvite`). A trilha da
 * empresa sai com o autor (0237). status/demais campos ficam no default e
 * são editáveis depois em `/admin/clientes/[id]`.
 */
export async function criarTenantAction(input: unknown): Promise<ConviteActionState> {
  const ctx = await autorizar();
  if (!ctx?.isPlatformAdmin) return NEGADO;

  const parsed = criarClienteSchema.safeParse(input);
  if (!parsed.success) return erroDeCampo<AdminActionState>(parsed.error);
  const { admin_nome, admin_email, ...empresa } = parsed.data;

  const recusa = await recusaPorContaCancelada(admin_email, "admin.criarTenantAction");
  if (recusa) return { ok: false, error: recusa, fieldErrors: { admin_email: recusa } };

  let link = "";
  try {
    await adminSql().begin(async (tx) => {
      await informarAutor(tx, ctx.userId);
      const [t] = await tx`insert into public.tenant ${tx(linhaNovoTenant(empresa))} returning id::text as id`;
      const conta = await criarContaConvidada({
        email: admin_email,
        nome: admin_nome,
        tenantId: t.id as string,
        isTenantAdmin: true,
        db: tx,
      });
      if (!conta.ok) {
        throw new RecusaCliente({ ok: false, error: conta.error, fieldErrors: { admin_email: conta.error } });
      }
      link = montarLinkConvite(await inserirTokenSenha(tx, conta.userId, CONVITE_TTL_HORAS));
    });
  } catch (err) {
    if (err instanceof RecusaCliente) return err.estado;
    logger.error({ err }, "[admin.criarTenantAction]");
    if (classificarErroBanco(err as { code?: string; message?: string }) === "duplicado") {
      return { ok: false, error: "Já existe uma concessão com este slug.", fieldErrors: { slug: "Slug já em uso." } };
    }
    return { ok: false, error: "Falha ao criar o cliente. Tente novamente; se persistir, contate o suporte." };
  }

  const enviado = await notificarConvite({
    email: admin_email,
    tenantNome: empresa.nome,
    actionLink: link,
    nome: admin_nome,
  });

  revalidatePath("/admin/clientes");
  return resultadoConvite(enviado, link);
}

