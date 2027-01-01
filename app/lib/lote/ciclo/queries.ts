import "server-only";

import { logger } from "@/lib/logger";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { formatPercentVariavel } from "@/lib/domain/format";
import { createServerClient } from "@/lib/supabase-server";
import type { SelectOption } from "../queries";
import type { AbrirLoteValues, LoteCicloRow } from "./schema";

/**
 * Ciclo do lote da usina (T-250 fatia 3, DECISÃO-73/76): abrir, fechar e reabrir
 * só pelas funções do banco (migration 0136), que conferem o papel e geram o ID.
 * Erros pelo SQLSTATE (`mensagemErroBanco`); este módulo escolhe a frase.
 */

const MSG_SESSAO = "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente.";

const MSG_ABRIR: MensagensErroBanco = {
  duplicado: "Já existe lote aberto deste traço nesta usina. Feche-o antes de abrir outro.",
  checagem: "A usina precisa ter código definido para abrir lote (ou o limite de lotes do dia foi atingido).",
  referencia: "Traço não encontrado para esta usina.",
  receita_nao_aprovada: "O traço ainda não foi aprovado pelo administrador da concessão. Só traço aprovado abre lote.",
  obra_parada: "Nenhuma obra ativa usa esta usina com este traço. O administrador da concessão reativa a obra.",
  rls: "Você não tem permissão para abrir lote nesta usina.",
  sessao: MSG_SESSAO,
  padrao: "Falha ao abrir o lote.",
};

const MSG_FECHAR: MensagensErroBanco = {
  checagem: "O lote já está fechado.",
  rls: "Você não tem permissão para fechar este lote.",
  sessao: MSG_SESSAO,
  padrao: "Falha ao fechar o lote.",
};

const MSG_REABRIR: MensagensErroBanco = {
  duplicado: "Já existe outro lote aberto deste traço nesta usina. Feche-o antes de reabrir este.",
  checagem: "Informe a justificativa. O lote precisa estar fechado.",
  rls: "Só o administrador do cliente ou o gestor pode reabrir lote.",
  sessao: MSG_SESSAO,
  padrao: "Falha ao reabrir o lote.",
};

export type ResultadoCiclo = { ok: true } | { ok: false; error: string };

export async function abrirLote(values: AbrirLoteValues): Promise<{ id?: string; codigo?: string; error?: string }> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("abrir_lote", {
    p_usina: values.usina_id,
    p_dosagem: values.dosagem_id,
    p_data: values.data ?? null,
  });
  if (error) {
    logger.warn({ err: error }, "[lote.abrirLote]");
    return { error: mensagemErroBanco(error, MSG_ABRIR) };
  }
  const linha = (Array.isArray(data) ? data[0] : data) as { lote_id?: string; lote_codigo?: string } | null | undefined;
  if (!linha?.lote_id || !linha.lote_codigo) return { error: MSG_ABRIR.padrao };
  return { id: linha.lote_id, codigo: linha.lote_codigo };
}

export async function fecharLote(loteId: string): Promise<ResultadoCiclo> {
  const supabase = await createServerClient();
  const { error } = await supabase.rpc("fechar_lote", { p_lote: loteId });
  if (error) {
    logger.warn({ err: error }, "[lote.fecharLote]");
    return { ok: false, error: mensagemErroBanco(error, MSG_FECHAR) };
  }
  return { ok: true };
}

export async function reabrirLote(loteId: string, justificativa: string): Promise<ResultadoCiclo> {
  const supabase = await createServerClient();
  const { error } = await supabase.rpc("reabrir_lote", { p_lote: loteId, p_justificativa: justificativa });
  if (error) {
    logger.warn({ err: error }, "[lote.reabrirLote]");
    return { ok: false, error: mensagemErroBanco(error, MSG_REABRIR) };
  }
  return { ok: true };
}

type Um<T> = T | T[] | null;
const primeiro = <T>(v: Um<T> | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

/**
 * Lotes novos (sem obra) da usina, abertos primeiro e depois os mais recentes.
 * A contagem de saídas é 0 até a fatia 4 (saída por placa).
 */
export async function listLotesDaUsina(usinaId: string): Promise<LoteCicloRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("lote_usinagem")
    .select(
      `id, codigo, data_usinagem, aberto_em, fechado_em, reaberto_em, justificativa_reabertura,
       dosagem:projeto_dosagem(numero, tipo_ligante),
       aberto:app_user!lote_usinagem_aberto_por_fkey(nome)`
    )
    .eq("usina_id", usinaId)
    .is("obra_id", null)
    .order("aberto_em", { ascending: false });
  if (error) {
    logger.warn({ err: error }, "[lote.listLotesDaUsina]");
    return [];
  }
  type Bruto = {
    id: string;
    codigo: string;
    data_usinagem: string;
    aberto_em: string | null;
    fechado_em: string | null;
    reaberto_em: string | null;
    justificativa_reabertura: string | null;
    dosagem: Um<{ numero: string; tipo_ligante: string }>;
    aberto: Um<{ nome: string }>;
  };
  const linhas = ((data ?? []) as unknown as Bruto[]).map((r): LoteCicloRow => {
    const dosagem = primeiro(r.dosagem);
    return {
      id: r.id,
      codigo: r.codigo,
      dataUsinagem: r.data_usinagem,
      traco: dosagem ? `${dosagem.numero} · ${dosagem.tipo_ligante}` : "—",
      abertoEm: r.aberto_em,
      abertoPor: primeiro(r.aberto)?.nome ?? null,
      fechado: r.fechado_em !== null,
      fechadoEm: r.fechado_em,
      reabertoEm: r.reaberto_em,
      justificativaReabertura: r.justificativa_reabertura,
      saidas: 0,
    };
  });
  // Abertos antes dos fechados; dentro de cada grupo a ordem do banco (mais novo primeiro).
  return [...linhas.filter((l) => !l.fechado), ...linhas.filter((l) => l.fechado)];
}

/**
 * Traços (dosagens ativas) que a usina pode abrir: os dos projetos das obras que
 * ela atende (a mesma regra do `abrir_lote`). A RLS de `projeto_dosagem` filtra
 * pelo que o usuário enxerga.
 */
export async function listDosagensDaUsina(usinaId: string): Promise<SelectOption[]> {
  const supabase = await createServerClient();
  const { data: vinculos, error: vErr } = await supabase
    .from("usina_obra")
    .select("obra:obra_id(projeto_id)")
    .eq("usina_id", usinaId);
  if (vErr) {
    logger.warn({ err: vErr }, "[lote.listDosagensDaUsina] vinculos");
    return [];
  }
  const projetos = [
    ...new Set(
      ((vinculos ?? []) as unknown as Array<{ obra: Um<{ projeto_id: string }> }>)
        .map((v) => primeiro(v.obra)?.projeto_id)
        .filter((p): p is string => Boolean(p))
    ),
  ];
  if (projetos.length === 0) return [];

  const { data, error } = await supabase
    .from("projeto_dosagem")
    .select("id, numero, tipo_ligante, teor_ligante_alvo")
    .in("project_id", projetos)
    .eq("ativo", true)
    .eq("status", "aprovado")
    .order("numero", { ascending: true });
  if (error) {
    logger.warn({ err: error }, "[lote.listDosagensDaUsina]");
    return [];
  }
  return (data ?? []).map((p) => ({
    id: p.id as string,
    nome: `${p.numero} · ${p.tipo_ligante} (${formatPercentVariavel(Number(p.teor_ligante_alvo))})`,
    codigo: p.numero as string,
  }));
}
