import "server-only";
import { requireUser } from "@/lib/auth";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import {
  erroFechamento,
  erroInstante,
  instanteDeBrasilia,
  motivoSemFechar,
  paraCampoLocal,
} from "@/lib/domain/testemunho/extracao";

/**
 * Dados da extração do testemunho (`testemunho_dado`, migration 0225): produção opcional, extração e fechamento do furo.
 * Tudo pelo client com RLS. O banco recusa extração sem foto da pista; aqui só se traduz a recusa. Erro do banco é
 * classificado por SQLSTATE (`classificarErroBanco`); o módulo só escolhe a frase.
 */

const MSG_LEITURA = "Não foi possível carregar os dados da extração. Atualize a página.";
const SEM_SONDAGEM = "Testemunho não encontrado ou sem permissão.";
const NAO_TESTEMUNHO = "Estes dados só valem para sondagem do tipo testemunho.";
const MAX_TEXTO = 200;

const SEM_PERMISSAO = "Seu papel nesta concessão não tem permissão para alterar este testemunho.";

const MSG_PRODUCAO: MensagensErroBanco = {
  rls: SEM_PERMISSAO,
  checagem: "Confira os dados de produção e tente de novo.",
  sessao: "Entre de novo no sistema para salvar.",
  padrao: "Não foi possível salvar os dados de produção. Tente de novo.",
};
const MSG_EXTRACAO: MensagensErroBanco = {
  rls: SEM_PERMISSAO,
  checagem: "Confira a data e a hora da extração e tente de novo.",
  sessao: "Entre de novo no sistema para salvar.",
  padrao: "Não foi possível marcar como extraído. Tente de novo.",
};
const SEM_FOTO_DA_PISTA = "Anexe a foto da pista antes de marcar como extraído.";
const MUDOU = "Este testemunho mudou enquanto esta tela estava aberta. Atualize a página e confira.";
const MSG_FECHAMENTO: MensagensErroBanco = {
  rls: SEM_PERMISSAO,
  checagem: "Confira a data e o material do fechamento e tente de novo.",
  sessao: "Entre de novo no sistema para salvar.",
  padrao: "Não foi possível registrar o fechamento. Tente de novo.",
};

export interface DadoTestemunho {
  dataCamada: string | null;
  cargaNotaFiscal: string | null;
  tracoDosagem: string | null;
  extraidoEm: string | null;
  /** Campo "data e hora" da tela (Brasília) de `extraidoEm`. */
  extraidoLocal: string | null;
  tapadoEm: string | null;
  tapadoLocal: string | null;
  tapamentoMaterial: string | null;
}

type Resultado = { ok: true } | { ok: false; error: string };
type LinhaDado = {
  data_camada: string | null;
  carga_nota_fiscal: string | null;
  traco_dosagem: string | null;
  extraido_em: string | null;
  tapado_em: string | null;
  tapamento_material: string | null;
};

const COLUNAS = "data_camada, carga_nota_fiscal, traco_dosagem, extraido_em, tapado_em, tapamento_material";

export async function lerDadoTestemunho(sondagemId: string): Promise<{ ok: true; dado: DadoTestemunho | null } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("testemunho_dado").select(COLUNAS).eq("sondagem_id", sondagemId).maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[testemunho.lerDadoTestemunho]");
    return { ok: false, error: MSG_LEITURA };
  }
  const l = data as LinhaDado | null;
  if (!l) return { ok: true, dado: null };
  return {
    ok: true,
    dado: {
      dataCamada: l.data_camada,
      cargaNotaFiscal: l.carga_nota_fiscal,
      tracoDosagem: l.traco_dosagem,
      extraidoEm: l.extraido_em,
      extraidoLocal: l.extraido_em ? paraCampoLocal(l.extraido_em) : null,
      tapadoEm: l.tapado_em,
      tapadoLocal: l.tapado_em ? paraCampoLocal(l.tapado_em) : null,
      tapamentoMaterial: l.tapamento_material,
    },
  };
}

type Cliente = Awaited<ReturnType<typeof createServerClient>>;

/** Sondagem lida pela sessão (a RLS esconde a alheia): tenant e concessão para gravar, e só testemunho. */
async function contexto(
  supabase: Cliente,
  sondagemId: string
): Promise<{ ok: true; tenantId: string; projetoId: string } | { ok: false; error: string }> {
  const { data } = await supabase.from("sondagem").select("id, tenant_id, projeto_id, tipo").eq("id", sondagemId).maybeSingle();
  const s = data as { tenant_id: string; projeto_id: string; tipo: string } | null;
  if (!s) return { ok: false, error: SEM_SONDAGEM };
  if (s.tipo !== "testemunho") return { ok: false, error: NAO_TESTEMUNHO };
  return { ok: true, tenantId: s.tenant_id, projetoId: s.projeto_id };
}

async function lerLinha(supabase: Cliente, sondagemId: string): Promise<{ ok: true; existe: boolean; extraidoEm: string | null; tapadoEm: string | null } | { ok: false; error: string }> {
  const { data, error } = await supabase.from("testemunho_dado").select("extraido_em, tapado_em").eq("sondagem_id", sondagemId).maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[testemunho.lerLinha]");
    return { ok: false, error: MSG_LEITURA };
  }
  const l = data as { extraido_em: string | null; tapado_em?: string | null } | null;
  return { ok: true, existe: l !== null, extraidoEm: l?.extraido_em ?? null, tapadoEm: l?.tapado_em ?? null };
}

function textoOuNulo(v: string, rotulo: string): { ok: true; valor: string | null } | { ok: false; error: string } {
  const t = v.trim();
  if (t.length > MAX_TEXTO) return { ok: false, error: `${rotulo}: no máximo ${MAX_TEXTO} caracteres.` };
  return { ok: true, valor: t === "" ? null : t };
}

function dataValida(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export interface ProducaoEntrada {
  dataCamada: string;
  cargaNotaFiscal: string;
  tracoDosagem: string;
}

/** Dados de produção (todos opcionais). Não mexe em extração nem em fechamento. */
export async function salvarProducao(sondagemId: string, e: ProducaoEntrada): Promise<Resultado> {
  const data = e.dataCamada.trim();
  if (data !== "" && !dataValida(data)) return { ok: false, error: "A data da camada não é uma data válida." };
  const carga = textoOuNulo(e.cargaNotaFiscal, "Carga ou nota fiscal");
  if (!carga.ok) return carga;
  const traco = textoOuNulo(e.tracoDosagem, "Traço ou dosagem");
  if (!traco.ok) return traco;

  const supabase = await createServerClient();
  const ctx = await contexto(supabase, sondagemId);
  if (!ctx.ok) return ctx;
  const { error } = await supabase.from("testemunho_dado").upsert(
    {
      tenant_id: ctx.tenantId,
      projeto_id: ctx.projetoId,
      sondagem_id: sondagemId,
      data_camada: data === "" ? null : data,
      carga_nota_fiscal: carga.valor,
      traco_dosagem: traco.valor,
    },
    { onConflict: "sondagem_id" }
  );
  if (error) {
    logger.warn({ err: error }, "[testemunho.salvarProducao]");
    return { ok: false, error: mensagemErroBanco(error, MSG_PRODUCAO) };
  }
  return { ok: true };
}

/** `local` = campo "data e hora" da tela, em Brasília. A foto da pista é exigida pelo banco. */
export async function marcarExtraido(sondagemId: string, local: string, agora: Date = new Date()): Promise<Resultado> {
  const instante = instanteDeBrasilia(local);
  if (!instante) return { ok: false, error: "Informe a data e a hora da extração." };
  const futuro = erroInstante(instante, agora);
  if (futuro) return { ok: false, error: futuro };

  const supabase = await createServerClient();
  const ctx = await contexto(supabase, sondagemId);
  if (!ctx.ok) return ctx;
  const atual = await lerLinha(supabase, sondagemId);
  if (!atual.ok) return atual;
  if (atual.extraidoEm) return { ok: false, error: "Este testemunho já foi marcado como extraído." };

  const user = await requireUser();
  const marca = { extraido_em: instante, extraido_por: user.id };
  const criar = () =>
    supabase.from("testemunho_dado").insert({ tenant_id: ctx.tenantId, projeto_id: ctx.projetoId, sondagem_id: sondagemId, ...marca }).select("id");
  // Só grava sobre linha ainda não marcada: duas pessoas ao mesmo tempo não trocam a data uma da outra.
  const atualizar = () => supabase.from("testemunho_dado").update(marca).eq("sondagem_id", sondagemId).is("extraido_em", null).select("id");
  let r = await (atual.existe ? atualizar() : criar());
  if (!atual.existe && r.error?.code === "23505") r = await atualizar();
  if (r.error) {
    logger.warn({ err: r.error }, "[testemunho.marcarExtraido]");
    const semFoto = r.error.code === "23514" && r.error.message.startsWith("Para marcar como extraído");
    return { ok: false, error: semFoto ? SEM_FOTO_DA_PISTA : mensagemErroBanco(r.error, MSG_EXTRACAO) };
  }
  return r.data?.length ? { ok: true } : { ok: false, error: MUDOU };
}

/** Fechamento do furo: data e material juntos, nunca antes da extração. A foto do fechamento não trava. */
export async function registrarFechamento(sondagemId: string, local: string, material: string, agora: Date = new Date()): Promise<Resultado> {
  const instante = instanteDeBrasilia(local);
  if (!instante) return { ok: false, error: "Informe a data e a hora do fechamento." };
  const futuro = erroInstante(instante, agora);
  if (futuro) return { ok: false, error: futuro };
  const mat = material.trim();
  if (mat === "") return { ok: false, error: "Informe o material usado para fechar o furo." };
  if (mat.length > MAX_TEXTO) return { ok: false, error: `Material: no máximo ${MAX_TEXTO} caracteres.` };

  const supabase = await createServerClient();
  const ctx = await contexto(supabase, sondagemId);
  if (!ctx.ok) return ctx;
  const atual = await lerLinha(supabase, sondagemId);
  if (!atual.ok) return atual;
  const motivo = motivoSemFechar({ podeEscrever: true, extraidoEm: atual.extraidoEm, tapadoEm: atual.tapadoEm, temFotoPista: true, temFotoTapamento: true });
  if (motivo) return { ok: false, error: motivo };
  const antes = atual.extraidoEm ? erroFechamento(atual.extraidoEm, instante) : null;
  if (antes) return { ok: false, error: antes };

  const user = await requireUser();
  const { data, error } = await supabase
    .from("testemunho_dado")
    .update({ tapado_em: instante, tapado_por: user.id, tapamento_material: mat })
    .eq("sondagem_id", sondagemId)
    .is("tapado_em", null)
    .select("id");
  if (error) {
    logger.warn({ err: error }, "[testemunho.registrarFechamento]");
    return { ok: false, error: mensagemErroBanco(error, MSG_FECHAMENTO) };
  }
  return data?.length ? { ok: true } : { ok: false, error: MUDOU };
}
