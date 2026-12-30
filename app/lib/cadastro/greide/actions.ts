"use server";

import { revalidatePath } from "next/cache";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { classificarErroBanco, mensagemErroBanco } from "@/lib/db/erro";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { formatDecimal } from "@/lib/domain/format";
import { carregarDadosTrecho } from "./queries";
import {
  carregarPerfilEntrada,
  gravarGreideEntrada,
  removerPontoEntrada,
  type LinhaRecusada,
  type PontoGreide,
  type ResultadoCarregarPerfil,
  type ResultadoGreide,
  type ResultadoTrecho,
} from "./schema";

const NEGADO = "Sem permissão para carregar o perfil deste eixo.";
const NEGADO_EDITAR = "Sem permissão: só o administrador do cliente altera o perfil da rodovia.";
const SEM_JUSTIFICATIVA = "Escreva a justificativa (de 5 a 500 caracteres) e tente de novo.";
const ATUALIZAR_BANCO = "O banco ainda não recebeu a atualização do perfil da rodovia. Aplique as migrations e tente de novo.";

type ErroDoBanco = { code?: string | null; message?: string | null; details?: unknown; detail?: unknown };

/** SQLSTATE exato (a classificação por tipo é de `classificarErroBanco`; 22023 e 22001 ainda não têm tipo lá). */
const ehSqlState = (err: ErroDoBanco, codigo: string): boolean => err.code === codigo;

/** A lista `[{linha, motivo}]` que o banco põe no detalhe do 23514 de um lote inválido. */
function linhasDoDetalhe(err: ErroDoBanco): LinhaRecusada[] | undefined {
  const bruto = err.details ?? err.detail;
  if (typeof bruto !== "string") return undefined;
  try {
    const lista: unknown = JSON.parse(bruto);
    if (!Array.isArray(lista)) return undefined;
    const linhas = lista.filter(
      (l): l is LinhaRecusada => typeof l?.linha === "number" && typeof l?.motivo === "string"
    );
    return linhas.length > 0 ? linhas : undefined;
  } catch {
    return undefined;
  }
}

function falhaDeEscrita(err: ErroDoBanco, acao: "gravar" | "remover"): Extract<ResultadoGreide, { ok: false }> {
  if (ehSqlState(err, "22023") || ehSqlState(err, "22001")) return { ok: false, error: SEM_JUSTIFICATIVA };
  const frases = {
    rls: NEGADO_EDITAR,
    funcao_inexistente: ATUALIZAR_BANCO,
    checagem:
      acao === "gravar"
        ? "O banco recusou o lote e nada foi gravado. Confira o trecho e os pontos (uma curva precisa de ponto antes e depois)."
        : "O banco recusou a remoção e nada foi removido: o ponto não existe neste trecho e cenário, ou uma curva ficaria sem ponto antes ou depois.",
    padrao: acao === "gravar" ? "Não foi possível gravar. Nada foi gravado. Tente de novo." : "Não foi possível remover. Tente de novo.",
  };
  const linhas = classificarErroBanco(err) === "checagem" ? linhasDoDetalhe(err) : undefined;
  if (linhas) {
    return { ok: false, error: `O banco recusou ${linhas.length} linha(s) e nada foi gravado. Corrija e grave de novo.`, linhas };
  }
  return { ok: false, error: mensagemErroBanco(err, frases) };
}

/** `pontos` do retorno das funções do banco, já com rampas e curva recalculadas. */
const pontosDoRetorno = (data: unknown): PontoGreide[] => {
  const pontos = (data as { pontos?: unknown } | null)?.pontos;
  return Array.isArray(pontos) ? (pontos as PontoGreide[]) : [];
};

const kmTexto = (km: number): string => formatDecimal(km, 3);

/**
 * Grava pontos do greide de um trecho e cenário (incluir ou alterar por km), tudo ou nada, com uma justificativa por
 * gravação. Só o administrador (a mesma `podeAdministrar` do botão); o banco confere de novo. A rampa nunca vai: o banco
 * a calcula dos pontos vizinhos e devolve os pontos recalculados.
 */
export async function gravarGreideAction(entrada: unknown): Promise<ResultadoGreide> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return { ok: false, error: NEGADO_EDITAR };
  const e = gravarGreideEntrada.safeParse(entrada);
  if (!e.success) {
    const justificativa = e.error.issues.some((i) => i.path[0] === "justificativa");
    return { ok: false, error: justificativa ? SEM_JUSTIFICATIVA : "Confira os pontos: km e cota são números e a curva não é negativa." };
  }

  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("cadastro_greide_gravar", {
    p_eixo: e.data.eixoId,
    p_trecho_snv: e.data.trecho,
    p_cenario: e.data.cenario,
    p_pontos: e.data.pontos.map((p) => ({ km: p.km, cota: p.cota, comp_curva_m: p.comp_curva_m })),
    p_justificativa: e.data.justificativa,
  });
  if (error) {
    logger.warn({ err: error }, "[cadastro.gravarGreide]");
    return falhaDeEscrita(error, "gravar");
  }
  const r = (data ?? {}) as { inseridos?: number; alterados?: number; sem_mudanca?: number };
  return {
    ok: true,
    mensagem: `Gravado: ${r.inseridos ?? 0} incluídos, ${r.alterados ?? 0} alterados, ${r.sem_mudanca ?? 0} sem mudança.`,
    pontos: pontosDoRetorno(data),
  };
}

/** Remove um ponto do greide (pelo km), com justificativa. Mesmas regras de `gravarGreideAction`. */
export async function removerPontoGreideAction(entrada: unknown): Promise<ResultadoGreide> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return { ok: false, error: NEGADO_EDITAR };
  const e = removerPontoEntrada.safeParse(entrada);
  if (!e.success) {
    const justificativa = e.error.issues.some((i) => i.path[0] === "justificativa");
    return { ok: false, error: justificativa ? SEM_JUSTIFICATIVA : "Ponto inválido." };
  }

  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("cadastro_greide_remover_ponto", {
    p_eixo: e.data.eixoId,
    p_trecho_snv: e.data.trecho,
    p_cenario: e.data.cenario,
    p_km: e.data.km,
    p_justificativa: e.data.justificativa,
  });
  if (error) {
    logger.warn({ err: error }, "[cadastro.removerPontoGreide]");
    return falhaDeEscrita(error, "remover");
  }
  return { ok: true, mensagem: `Removido: ponto do km ${kmTexto(e.data.km)}.`, pontos: pontosDoRetorno(data) };
}

/**
 * Lê um trecho do eixo (terreno e greide dos três cenários) para a tela do perfil, que carrega o trecho aberto e os
 * vizinhos em segundo plano. Leitura: todo usuário logado, a RLS decide o que ele vê.
 */
export async function carregarTrechoAction(eixoId: string, trecho: string): Promise<ResultadoTrecho> {
  const ctx = await autorizar();
  if (!ctx) return { ok: false, error: "Sua sessão terminou. Entre de novo." };
  if (!carregarPerfilEntrada.safeParse({ eixoId }).success || typeof trecho !== "string" || trecho.trim() === "") {
    return { ok: false, error: "Trecho inválido." };
  }
  const r = await carregarDadosTrecho(eixoId, trecho);
  if (!r.ok) return { ok: false, error: "Não foi possível ler este trecho. Tente de novo ou recarregue a página." };
  return { ok: true, dados: r.dados };
}

/**
 * Carrega (ou recarrega) o perfil do eixo principal a partir das cotas dos marcos da malha (`malha_cota`).
 * Quem administra o cliente decide aqui e no banco (`cadastro_carregar_perfil`). Repetir troca os pontos da
 * mesma fonte e tira a marca de desatualizado.
 */
export async function carregarPerfilAction(eixoId: string): Promise<ResultadoCarregarPerfil> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return { ok: false, error: NEGADO };
  const entrada = carregarPerfilEntrada.safeParse({ eixoId });
  if (!entrada.success) return { ok: false, error: "Eixo inválido." };

  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("cadastro_carregar_perfil", { p_eixo: entrada.data.eixoId });
  if (error) {
    logger.warn({ err: error }, "[cadastro.carregarPerfil]");
    return {
      ok: false,
      error: mensagemErroBanco(error, {
        rls: NEGADO,
        checagem: "Só o eixo principal (pista simples, ou pista dupla crescente ou decrescente) tem perfil.",
        funcao_inexistente: "O banco ainda não recebeu a atualização do cadastro rodoviário. Aplique as migrations e tente de novo.",
        padrao: "Não foi possível carregar o perfil. Tente de novo.",
      }),
    };
  }
  revalidatePath("/cadastro");
  return { ok: true, pontos: typeof data === "number" ? data : Number(data ?? 0) };
}
