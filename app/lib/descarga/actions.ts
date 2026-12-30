"use server";

import { revalidatePath } from "next/cache";
import { podeApontar, podeConferirDescarga, podeFecharAplicacao, podeGerirAplicacao, requireUser } from "@/lib/auth";
import { fieldErrorsOf } from "@/lib/form/field-errors";
import { lerFotoSaida } from "@/lib/carga/foto";
import { agendarAvisosNc } from "@/lib/carga/avisos";
import { avisosDaDescarga } from "./avisos";
import { GPS_SCHEMA, type GpsSaida } from "@/lib/carga/schema";
import { areaDaAplicacao } from "@/lib/domain/carga/descarga";
import { parseNumeroPtBr } from "@/lib/form/parse-form-value";
import {
  CANCELAR_DESCARGA_SCHEMA,
  DESTINO_RECUSADA_SCHEMA,
  ENCERRAR_RECUSA_SCHEMA,
  FECHAR_APLICACAO_SCHEMA,
  LIGAR_CARGA_SCHEMA,
  REABRIR_APLICACAO_SCHEMA,
  REGISTRAR_DESCARGA_SCHEMA,
  RESOLVER_DESCARGA_SCHEMA,
  RESOLVER_PENDENTE_SCHEMA,
} from "./schema";
import type { DescargaLocalizacao, DescargaStatus } from "./status";
import {
  cancelarDescarga,
  consultarCarga,
  encerrarRecusa,
  fecharAplicacao,
  indicarDestinoRecusada,
  ligarDescargaCarga,
  obraDaAplicacao,
  obraDaAplicacaoPendente,
  obraDaDescarga,
  reabrirAplicacao,
  registrarDescarga,
  resolverAplicacaoPendente,
  resolverConferenciaDescarga,
  type ConsultaCarga,
} from "./queries";

/**
 * Actions da descarga pela carga (T-250 fatia 6, DECISÃO-90). Permissão pela obra com as MESMAS funções
 * do botão (SEC-5 item 4): registrar, consultar e indicar destino da recusada = `podeApontar(obra)`;
 * encerrar recusa, resolver pendência e cancelar = `podeConferirDescarga(obra da descarga)`. O banco
 * (0143) repete a regra. Os dados vão como JSON no campo `dados` (o mesmo objeto da fila offline).
 */

const SEM_PERMISSAO = "Só o apontador da obra, o gestor ou o administrador registra a descarga.";
const SEM_PERMISSAO_CONFERIR = "Só o gestor da obra ou o administrador confere a descarga.";

export type DescargaActionState =
  | { ok: true; id: string; codigo: string; status: DescargaStatus; localizacao: DescargaLocalizacao | null; conferencia: string[] }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;
export type SimplesState = { ok: true } | { ok: false; error?: string; fieldErrors?: Record<string, string> } | null;

const texto = (fd: FormData, nome: string): string => String(fd.get(nome) ?? "").trim();

function json(fd: FormData, nome: string): unknown {
  try {
    const t = texto(fd, nome);
    return t ? (JSON.parse(t) as unknown) : null;
  } catch {
    return undefined;
  }
}

/** GPS: ausente = sem GPS (null); presente e inválido = "invalido". */
function lerGps(fd: FormData): GpsSaida | null | "invalido" {
  const bruto = json(fd, "gps");
  if (bruto === null) return null;
  const p = GPS_SCHEMA.safeParse(bruto);
  return p.success ? p.data : "invalido";
}

export async function registrarDescargaAction(_prev: DescargaActionState, fd: FormData): Promise<DescargaActionState> {
  await requireUser();
  const bruto = json(fd, "dados");
  const obraId = typeof bruto === "object" && bruto ? String((bruto as { obra_id?: unknown }).obra_id ?? "") : "";
  if (!obraId || !(await podeApontar(obraId))) return { ok: false, error: SEM_PERMISSAO };

  const parsed = REGISTRAR_DESCARGA_SCHEMA.safeParse(bruto);
  const termometro = await lerFotoSaida(fd, "foto_termometro");
  const descarga = await lerFotoSaida(fd, "foto_descarga");
  const gps = lerGps(fd);
  if (!parsed.success || !termometro.foto || !descarga.foto || gps === "invalido") {
    const fieldErrors = parsed.success ? {} : fieldErrorsOf(parsed.error);
    if (termometro.erro) fieldErrors.foto_termometro = termometro.erro;
    if (descarga.erro) fieldErrors.foto_descarga = `Foto da descarga: ${descarga.erro}`;
    if (gps === "invalido") fieldErrors.gps = "Localização do celular inválida. Tente de novo.";
    return { ok: false, error: "Verifique os campos.", fieldErrors };
  }

  const r = await registrarDescarga(parsed.data, { termometro: termometro.foto, descarga: descarga.foto }, gps);
  if (!r.ok) return { ok: false, error: r.error };
  // Aviso das NCs depois da resposta (after), como a saída (DECISÃO-84); falha só loga.
  agendarAvisosNc(avisosDaDescarga(r));
  revalidatePath("/descarga");
  return { ok: true, id: r.id, codigo: r.codigo, status: r.status, localizacao: r.localizacao, conferencia: r.conferencia };
}

/** Consulta da carga pelo código (leitura; mesma permissão do registro). */
export async function consultarCargaAction(
  codigo: string,
  obraId: string
): Promise<ConsultaCarga> {
  await requireUser();
  if (!obraId || !(await podeApontar(obraId))) return { ok: false, error: SEM_PERMISSAO };
  return consultarCarga(codigo, obraId);
}

async function podeConferir(descargaId: string): Promise<boolean> {
  const obra = await obraDaDescarga(descargaId);
  return !!obra && (await podeConferirDescarga(obra));
}

export async function resolverDescargaAction(_prev: SimplesState, fd: FormData): Promise<SimplesState> {
  await requireUser();
  const parsed = RESOLVER_DESCARGA_SCHEMA.safeParse({
    descarga_id: texto(fd, "descarga_id"),
    decisao: texto(fd, "decisao"),
    justificativa: texto(fd, "justificativa"),
  });
  if (!parsed.success) return { ok: false, error: "Informe a decisão e a justificativa.", fieldErrors: fieldErrorsOf(parsed.error) };
  if (!(await podeConferir(parsed.data.descarga_id))) return { ok: false, error: SEM_PERMISSAO_CONFERIR };
  const r = await resolverConferenciaDescarga(parsed.data.descarga_id, parsed.data.decisao, parsed.data.justificativa);
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath("/descarga");
  return { ok: true };
}

export async function cancelarDescargaAction(_prev: SimplesState, fd: FormData): Promise<SimplesState> {
  await requireUser();
  const parsed = CANCELAR_DESCARGA_SCHEMA.safeParse({ descarga_id: texto(fd, "descarga_id"), motivo: texto(fd, "motivo") });
  if (!parsed.success) return { ok: false, error: "Informe o motivo.", fieldErrors: fieldErrorsOf(parsed.error) };
  if (!(await podeConferir(parsed.data.descarga_id))) return { ok: false, error: SEM_PERMISSAO_CONFERIR };
  const r = await cancelarDescarga(parsed.data.descarga_id, parsed.data.motivo);
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath("/descarga");
  return { ok: true };
}

export async function encerrarRecusaAction(_prev: SimplesState, fd: FormData): Promise<SimplesState> {
  await requireUser();
  const parsed = ENCERRAR_RECUSA_SCHEMA.safeParse({ descarga_id: texto(fd, "descarga_id"), observacao: texto(fd, "observacao") });
  if (!parsed.success) return { ok: false, error: "Descarga não identificada." };
  if (!(await podeConferir(parsed.data.descarga_id))) return { ok: false, error: SEM_PERMISSAO_CONFERIR };
  const r = await encerrarRecusa(parsed.data.descarga_id, parsed.data.observacao ?? null);
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath("/descarga");
  return { ok: true };
}

const SEM_PERMISSAO_FECHAR = "Só quem abriu a aplicação, o gestor da obra ou o administrador fecha a aplicação.";
const SEM_PERMISSAO_GERIR = "Só o gestor da obra ou o administrador faz isto.";

/**
 * 6b (DECISÃO-91) + 0204 (P6): fechar a aplicação — quem a abriu (apontador ou fiscal), o gestor e o administrador
 * (`podeFecharAplicacao`, a mesma função do botão; o banco repete a regra).
 */
export async function fecharAplicacaoAction(_prev: SimplesState, fd: FormData): Promise<SimplesState> {
  await requireUser();
  const area = areaDaAplicacao({
    area: parseNumeroPtBr(texto(fd, "area_m2")),
    comprimento: parseNumeroPtBr(texto(fd, "comprimento_m")),
    largura: parseNumeroPtBr(texto(fd, "largura_m")),
  });
  const parsed = FECHAR_APLICACAO_SCHEMA.safeParse({ aplicacao_id: texto(fd, "aplicacao_id"), area_m2: area ?? undefined });
  if (!parsed.success) return { ok: false, error: "Informe a área ou o comprimento e a largura.", fieldErrors: fieldErrorsOf(parsed.error) };
  if (!(await podeFecharAplicacao(parsed.data.aplicacao_id))) return { ok: false, error: SEM_PERMISSAO_FECHAR };
  const r = await fecharAplicacao(parsed.data.aplicacao_id, parsed.data.area_m2);
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath("/descarga");
  revalidatePath("/aplicacoes");
  return { ok: true };
}

/** 0204 (P5): reabrir a aplicação fechada, com justificativa obrigatória — gestor e administrador (`podeGerirAplicacao`). */
export async function reabrirAplicacaoAction(_prev: SimplesState, fd: FormData): Promise<SimplesState> {
  await requireUser();
  const parsed = REABRIR_APLICACAO_SCHEMA.safeParse({ aplicacao_id: texto(fd, "aplicacao_id"), justificativa: texto(fd, "justificativa") });
  if (!parsed.success) return { ok: false, error: "Informe a justificativa da reabertura.", fieldErrors: fieldErrorsOf(parsed.error) };
  const obra = await obraDaAplicacao(parsed.data.aplicacao_id);
  if (!obra || !(await podeGerirAplicacao(obra))) return { ok: false, error: SEM_PERMISSAO_GERIR };
  const r = await reabrirAplicacao(parsed.data.aplicacao_id, parsed.data.justificativa);
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath("/descarga");
  revalidatePath("/aplicacoes");
  return { ok: true };
}

/** 0204 (fatia 6): aceitar ou descartar o cadastro manual que veio do campo — gestor e administrador. */
export async function resolverAplicacaoPendenteAction(_prev: SimplesState, fd: FormData): Promise<SimplesState> {
  await requireUser();
  const parsed = RESOLVER_PENDENTE_SCHEMA.safeParse({
    pendente_id: texto(fd, "pendente_id"),
    decisao: texto(fd, "decisao"),
    justificativa: texto(fd, "justificativa"),
  });
  if (!parsed.success) return { ok: false, error: "Informe a decisão e a justificativa.", fieldErrors: fieldErrorsOf(parsed.error) };
  const obra = await obraDaAplicacaoPendente(parsed.data.pendente_id);
  if (!obra || !(await podeGerirAplicacao(obra))) return { ok: false, error: SEM_PERMISSAO_GERIR };
  const r = await resolverAplicacaoPendente(parsed.data.pendente_id, parsed.data.decisao, parsed.data.justificativa);
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath("/aplicacoes");
  return { ok: true };
}

/** 6b: ligar a descarga "carga não encontrada" à carga certa — gestor/admin (`podeConferirDescarga`). */
export async function ligarCargaAction(_prev: SimplesState, fd: FormData): Promise<SimplesState> {
  await requireUser();
  const parsed = LIGAR_CARGA_SCHEMA.safeParse({ descarga_id: texto(fd, "descarga_id"), codigo: texto(fd, "codigo") });
  if (!parsed.success) return { ok: false, error: "Informe o código da carga certa.", fieldErrors: fieldErrorsOf(parsed.error) };
  if (!(await podeConferir(parsed.data.descarga_id))) return { ok: false, error: SEM_PERMISSAO_CONFERIR };
  const r = await ligarDescargaCarga(parsed.data.descarga_id, parsed.data.codigo);
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath("/descarga");
  return { ok: true };
}

export async function destinoRecusadaAction(_prev: SimplesState, fd: FormData): Promise<SimplesState> {
  await requireUser();
  const parsed = DESTINO_RECUSADA_SCHEMA.safeParse({ descarga_id: texto(fd, "descarga_id"), observacao: texto(fd, "observacao") });
  const foto = await lerFotoSaida(fd, "foto_destino");
  if (!parsed.success || !foto.foto) {
    const fieldErrors = parsed.success ? {} : fieldErrorsOf(parsed.error);
    if (foto.erro) fieldErrors.foto_destino = foto.erro;
    return { ok: false, error: "Foto e observação são obrigatórias.", fieldErrors };
  }
  const obra = await obraDaDescarga(parsed.data.descarga_id);
  if (!obra || !(await podeApontar(obra))) return { ok: false, error: SEM_PERMISSAO };
  const r = await indicarDestinoRecusada(parsed.data.descarga_id, foto.foto, parsed.data.observacao);
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath("/descarga");
  return { ok: true };
}
