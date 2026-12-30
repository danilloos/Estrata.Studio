import "server-only";
import { classificarErroBanco, mensagemErroBanco, type ErroBancoEntrada, type MensagensErroBanco } from "@/lib/db/erro";
import { lerPaginado, type ConsultaPaginavel, type LeituraPaginada } from "@/lib/db/paginar";
import { localDoTestemunho } from "@/lib/domain/testemunho/envio";
import { contagemDoRecebimento, situacaoDoEnvio, type SituacaoDoEnvio, type SituacaoPeca } from "@/lib/domain/testemunho/recebimento";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { registrosDoEnvio, type RegistroPeca } from "./recebimento";
import type { DespachoValores } from "./schema";

/**
 * Envio de testemunhos ao laboratório (migration 0244). No banco o envio é a `testemunho_remessa`. Tudo pelo client com
 * RLS: despachar, retirar e cancelar são funções do banco, que conferem papel, concessão e situação numa transação. Erro
 * do banco é classificado por SQLSTATE; o módulo só escolhe a frase.
 */

const MSG_NAO_ENCONTRADO = "Envio ou testemunho não encontrado. Atualize a página e confira.";
const MSG_COMUM = {
  sessao: "Entre de novo no sistema para continuar.",
  funcao_inexistente: "O envio de testemunhos ainda não está disponível neste banco. Peça a atualização do banco.",
};

const MSG_DESPACHO: MensagensErroBanco = {
  ...MSG_COMUM,
  rls: "Seu papel nesta concessão não tem permissão para despachar envios.",
  duplicado: "Um dos testemunhos já está em outro envio. Atualize a página e confira a lista.",
  referencia: "O laboratório escolhido não está mais ativo no cadastro. Escolha outro.",
  checagem: "Um dos testemunhos não está mais extraído ou ficou sem camada. Atualize a página e confira a lista.",
  padrao: "Não foi possível despachar o envio. Tente de novo.",
};

const MSG_MUDANCA: MensagensErroBanco = {
  ...MSG_COMUM,
  rls: "Só o gestor ou o administrador retira peça ou cancela um envio.",
  checagem: "O motivo é inválido. Confira e tente de novo.",
  padrao: "Não foi possível alterar o envio. Tente de novo.",
};

/** Recusas com o mesmo SQLSTATE (23514): o início da frase do banco separa (paridade em `testemunho_recebimento_paridade_sql.test.ts`). */
export const FRASES_MUDANCA: readonly (readonly [string, string])[] = [
  ["É o último testemunho do envio", "É o último testemunho do envio. Para tirar este, cancele o envio."],
  ["Este envio já foi cancelado", "Este envio já foi cancelado. Atualize a página."],
  ["O laboratório já começou a receber este envio: só sai", "O laboratório já começou a receber este envio. Agora só sai a peça que não chegou. Atualize a página."],
  ["O laboratório já começou a receber este envio: ele não", "O laboratório já começou a receber este envio. Ele não pode mais ser cancelado. Atualize a página."],
];

const MSG_LISTA = "Não foi possível carregar os envios. Atualize a página.";
const MSG_ENVIO = "Não foi possível carregar o envio. Atualize a página.";
const MSG_TESTEMUNHOS = "Não foi possível carregar os testemunhos. Atualize a página.";
const SEM_USUARIO = "Usuário removido";

type Cliente = Awaited<ReturnType<typeof createServerClient>>;
export type ResultadoEnvio = { ok: true } | { ok: false; error: string };

export async function despacharEnvio(projetoId: string, v: DespachoValores): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("testemunho_remessa_despachar", {
    p_projeto: projetoId,
    p_laboratorio: v.laboratorioId,
    p_data: v.data,
    p_transportado_por: v.transportadoPor,
    p_observacao: v.observacao,
    p_pecas: v.pecas.map((p) => ({ sondagem_id: p.sondagemId, caixa: p.caixa })),
  });
  if (error || typeof data !== "string") {
    logger.warn({ err: error }, "[testemunho.despacharEnvio]");
    return { ok: false, error: mensagemErroBanco(error, MSG_DESPACHO) };
  }
  return { ok: true, id: data };
}

function recusaDeMudanca(error: ErroBancoEntrada): ResultadoEnvio {
  if (error.code === "P0002") return { ok: false, error: MSG_NAO_ENCONTRADO };
  const frase = classificarErroBanco(error) === "checagem" ? FRASES_MUDANCA.find(([inicio]) => (error.message ?? "").startsWith(inicio)) : undefined;
  return { ok: false, error: frase ? frase[1] : mensagemErroBanco(error, MSG_MUDANCA) };
}

export async function retirarDoEnvio(envioId: string, sondagemId: string, motivo: string): Promise<ResultadoEnvio> {
  const supabase = await createServerClient();
  const { error } = await supabase.rpc("testemunho_remessa_retirar", { p_remessa: envioId, p_sondagem: sondagemId, p_motivo: motivo });
  if (!error) return { ok: true };
  logger.warn({ err: error }, "[testemunho.retirarDoEnvio]");
  return recusaDeMudanca(error);
}

export async function cancelarEnvio(envioId: string, motivo: string): Promise<ResultadoEnvio> {
  const supabase = await createServerClient();
  const { error } = await supabase.rpc("testemunho_remessa_cancelar", { p_remessa: envioId, p_motivo: motivo });
  if (!error) return { ok: true };
  logger.warn({ err: error }, "[testemunho.cancelarEnvio]");
  return recusaDeMudanca(error);
}

/** Concessão do envio, lida pela sessão (a RLS esconde o alheio). Sem linha ou com erro: null. */
export async function projetoDoEnvio(envioId: string): Promise<string | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("testemunho_remessa").select("projeto_id").eq("id", envioId).maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[testemunho.projetoDoEnvio]");
    return null;
  }
  return (data as { projeto_id?: string } | null)?.projeto_id ?? null;
}

/** Linhas de uma tabela da concessão, todas as páginas. Concessão nula: tudo o que a sessão enxerga (laboratório). */
function daConcessao<T>(supabase: Cliente, tabela: string, colunas: string, projetoId: string | null, ordem: string): Promise<LeituraPaginada<T>> {
  return lerPaginado<T>(() => {
    const q = supabase.from(tabela).select(colunas);
    return (projetoId === null ? q : q.eq("projeto_id", projetoId)) as unknown as ConsultaPaginavel;
  }, [ordem]);
}

export interface EnvioLinha {
  id: string;
  codigo: string;
  dataEnvio: string;
  laboratorio: string | null;
  transportadoPor: string;
  testemunhos: number;
  caixas: number;
  cancelado: boolean;
  situacao: SituacaoDoEnvio;
  /** Testemunhos que chegaram e foram conferidos. */
  conferidos: number;
  /** Peças danificadas ou que não chegaram, ainda sem a ciência do gestor. */
  avisos: number;
}

type LaboratorioBanco = { nome: string; municipio: string | null; uf: string | null; endereco: string | null };

type EnvioBanco = { id: string; codigo: string; data_envio: string; transportado_por: string; criado_em: string; cancelada_em: string | null; laboratorio: { nome: string } | null };

type RecebimentoAtual = { remessa_id: string; sondagem_id: string; situacao: SituacaoPeca; visto_em: string | null };

/** Envios da concessão (ou todos os que a sessão enxerga, com `null`), os mais novos primeiro. Leitura que falha é erro, nunca "nenhum". */
export async function listarEnvios(projetoId: string | null): Promise<{ ok: true; envios: EnvioLinha[] } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const [envios, itens, recebidos] = await Promise.all([
    daConcessao<EnvioBanco>(supabase, "testemunho_remessa", "id, codigo, data_envio, transportado_por, criado_em, cancelada_em, laboratorio:laboratorio_id(nome)", projetoId, "id"),
    daConcessao<{ remessa_id: string; sondagem_id: string; caixa: string }>(supabase, "testemunho_remessa_item", "id, remessa_id, sondagem_id, caixa", projetoId, "id"),
    daConcessao<RecebimentoAtual>(supabase, "vw_testemunho_recebimento_atual", "id, remessa_id, sondagem_id, situacao, visto_em", projetoId, "id"),
  ]);
  if (!envios.ok || !itens.ok || !recebidos.ok) {
    logger.warn({ err: [envios, itens, recebidos].find((r) => !r.ok) }, "[testemunho.listarEnvios]");
    return { ok: false, error: MSG_LISTA };
  }
  const contagem = new Map<string, { testemunhos: Set<string>; caixas: Set<string> }>();
  for (const i of itens.rows) {
    const c = contagem.get(i.remessa_id) ?? { testemunhos: new Set(), caixas: new Set() };
    c.testemunhos.add(i.sondagem_id);
    c.caixas.add(i.caixa);
    contagem.set(i.remessa_id, c);
  }
  // A visão traz só o último registro da peça que continua no envio.
  const atual = new Map(recebidos.rows.map((x) => [`${x.remessa_id}/${x.sondagem_id}`, x]));
  return {
    ok: true,
    envios: envios.rows.sort((a, b) => b.criado_em.localeCompare(a.criado_em)).map((r) => {
      const c = contagem.get(r.id);
      const registros = [...(c?.testemunhos ?? [])].map((s) => atual.get(`${r.id}/${s}`));
      const recebimento = contagemDoRecebimento(registros.map((x) => x?.situacao));
      return {
        id: r.id,
        codigo: r.codigo,
        dataEnvio: r.data_envio,
        laboratorio: r.laboratorio?.nome ?? null,
        transportadoPor: r.transportado_por,
        testemunhos: recebimento.total,
        caixas: c?.caixas.size ?? 0,
        cancelado: r.cancelada_em !== null,
        situacao: situacaoDoEnvio(r.cancelada_em !== null, recebimento),
        conferidos: recebimento.conferidos,
        avisos: registros.filter((x) => x && x.situacao !== "integra" && !x.visto_em).length,
      };
    }),
  };
}

type SondagemBanco = { id: string; codigo: string; rodovia: string | null; km: number | string | null; pav_sentido: string | null; pav_faixa: string | null };

const localDe = (s: SondagemBanco) => localDoTestemunho({ rodovia: s.rodovia, km: s.km === null ? null : Number(s.km), sentido: s.pav_sentido, faixa: s.pav_faixa });

/** Testemunhos da concessão; a RLS esconde os excluídos (testemunho em envio não se exclui, 0244). */
function lerSondagens(supabase: Cliente, projetoId: string): Promise<LeituraPaginada<SondagemBanco>> {
  return lerPaginado<SondagemBanco>(
    () =>
      supabase
        .from("sondagem")
        .select("id, codigo, rodovia, km, pav_sentido, pav_faixa")
        .eq("projeto_id", projetoId)
        .eq("tipo", "testemunho") as unknown as ConsultaPaginavel,
    ["codigo", "id"],
  );
}

export interface TestemunhoParaEnvio {
  id: string;
  codigo: string;
  local: string;
  letras: string[];
  extraidoEm: string | null;
  furoFechado: boolean;
}

/** Testemunhos que não estão em nenhum envio. Os que ainda não podem ir também vêm: a tela diz o que falta. */
export async function testemunhosParaEnvio(projetoId: string): Promise<{ ok: true; testemunhos: TestemunhoParaEnvio[] } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const [sondagens, dados, camadas, enviados] = await Promise.all([
    lerSondagens(supabase, projetoId),
    daConcessao<{ sondagem_id: string; extraido_em: string | null; tapado_em: string | null }>(supabase, "testemunho_dado", "id, sondagem_id, extraido_em, tapado_em", projetoId, "id"),
    lerPaginado<{ sondagem_id: string; sufixo: string }>(
      () => supabase.from("sondagem_camada").select("id, sondagem_id, sufixo").eq("projeto_id", projetoId).not("sufixo", "is", null) as unknown as ConsultaPaginavel,
      ["id"],
    ),
    daConcessao<{ sondagem_id: string }>(supabase, "testemunho_remessa_item", "id, sondagem_id", projetoId, "id"),
  ]);
  if (!sondagens.ok || !dados.ok || !camadas.ok || !enviados.ok) {
    logger.warn({ err: [sondagens, dados, camadas, enviados].find((r) => !r.ok) }, "[testemunho.testemunhosParaEnvio]");
    return { ok: false, error: MSG_TESTEMUNHOS };
  }
  const emEnvio = new Set(enviados.rows.map((i) => i.sondagem_id));
  const dadoDe = new Map(dados.rows.map((d) => [d.sondagem_id, d]));
  const letrasDe = new Map<string, string[]>();
  for (const c of camadas.rows) letrasDe.set(c.sondagem_id, [...(letrasDe.get(c.sondagem_id) ?? []), c.sufixo]);
  return {
    ok: true,
    testemunhos: sondagens.rows
      .filter((s) => !emEnvio.has(s.id))
      .map((s) => ({
        id: s.id,
        codigo: s.codigo,
        local: localDe(s),
        letras: (letrasDe.get(s.id) ?? []).sort(),
        extraidoEm: dadoDe.get(s.id)?.extraido_em ?? null,
        furoFechado: Boolean(dadoDe.get(s.id)?.tapado_em),
      })),
  };
}

export interface EnvioDetalhe {
  id: string;
  projetoId: string;
  codigo: string;
  dataEnvio: string;
  transportadoPor: string;
  observacao: string | null;
  laboratorio: LaboratorioBanco | null;
  despachadoPor: string;
  despachadoEm: string;
  cancelamento: { em: string; por: string; motivo: string } | null;
  testemunhos: { sondagemId: string; codigo: string; local: string; letras: string[]; caixa: string; registros: RegistroPeca[] }[];
  retiradas: { id: string; codigo: string; letras: string[]; caixa: string; motivo: string; porCancelamento: boolean; por: string; em: string }[];
}

type RemessaBanco = {
  id: string;
  projeto_id: string;
  codigo: string;
  data_envio: string;
  transportado_por: string;
  observacao: string | null;
  criado_por: string | null;
  criado_em: string;
  cancelada_em: string | null;
  cancelada_por: string | null;
  cancelamento_motivo: string | null;
  laboratorio: LaboratorioBanco | null;
};
type RetiradaBanco = { id: string; codigo: string; sufixos: string[]; caixa: string; motivo: string; por_cancelamento: boolean; retirado_por: string | null; retirado_em: string };

/** Um envio com as peças e o histórico. Envio que a sessão não vê: `envio: null`. */
export async function lerEnvio(envioId: string): Promise<{ ok: true; envio: EnvioDetalhe | null } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const falha = (err: unknown) => {
    logger.warn({ err }, "[testemunho.lerEnvio]");
    return { ok: false as const, error: MSG_ENVIO };
  };
  const { data, error } = await supabase
    .from("testemunho_remessa")
    .select(
      "id, projeto_id, codigo, data_envio, transportado_por, observacao, criado_por, criado_em, cancelada_em, cancelada_por, cancelamento_motivo, laboratorio:laboratorio_id(nome, municipio, uf, endereco)",
    )
    .eq("id", envioId)
    .maybeSingle();
  if (error) return falha(error);
  if (!data) return { ok: true, envio: null };
  const r = data as unknown as RemessaBanco;

  const doEnvio = <T,>(tabela: string, colunas: string) =>
    lerPaginado<T>(() => supabase.from(tabela).select(colunas).eq("remessa_id", envioId) as unknown as ConsultaPaginavel, ["id"]);
  const [itens, retiradas, sondagens, recebidos] = await Promise.all([
    doEnvio<{ sondagem_id: string; sufixo: string; caixa: string }>("testemunho_remessa_item", "id, sondagem_id, sufixo, caixa"),
    doEnvio<RetiradaBanco>("testemunho_remessa_retirada", "id, codigo, sufixos, caixa, motivo, por_cancelamento, retirado_por, retirado_em"),
    lerSondagens(supabase, r.projeto_id),
    registrosDoEnvio(supabase, envioId),
  ]);
  if (!recebidos.ok) return falha(recebidos.error);
  if (!itens.ok) return falha(itens.error);
  if (!retiradas.ok) return falha(retiradas.error);
  if (!sondagens.ok) return falha(sondagens.error);
  const sondagemDe = new Map(sondagens.rows.map((s) => [s.id, s]));
  // Lê o envio mas não o testemunho: é laboratório nesta concessão (com outro papel em outra). Não abre, em vez de mostrar peça sem código.
  if (itens.rows.some((i) => !sondagemDe.has(i.sondagem_id))) return { ok: true, envio: null };

  const idsUsuarios = [...new Set([r.criado_por, r.cancelada_por, ...retiradas.rows.map((x) => x.retirado_por)].filter((v): v is string => Boolean(v)))];
  const nomes = new Map<string, string>();
  let semNome = SEM_USUARIO;
  if (idsUsuarios.length > 0) {
    const u = await supabase.from("app_user").select("id, nome").in("id", idsUsuarios);
    if (u.error) {
      logger.warn({ err: u.error }, "[testemunho.lerEnvio.nomes]");
      semNome = "Nome indisponível";
    }
    for (const x of (u.data ?? []) as { id: string; nome: string | null }[]) if (x.nome) nomes.set(x.id, x.nome);
  }
  const nome = (id: string | null) => (id ? (nomes.get(id) ?? semNome) : SEM_USUARIO);

  const porTestemunho = new Map<string, EnvioDetalhe["testemunhos"][number]>();
  for (const i of itens.rows) {
    const s = sondagemDe.get(i.sondagem_id)!;
    const t = porTestemunho.get(i.sondagem_id) ?? { sondagemId: i.sondagem_id, codigo: s.codigo, local: localDe(s), letras: [], caixa: i.caixa, registros: recebidos.porPeca.get(i.sondagem_id) ?? [] };
    t.letras = [...t.letras, i.sufixo].sort();
    porTestemunho.set(i.sondagem_id, t);
  }
  return {
    ok: true,
    envio: {
      id: r.id,
      projetoId: r.projeto_id,
      codigo: r.codigo,
      dataEnvio: r.data_envio,
      transportadoPor: r.transportado_por,
      observacao: r.observacao,
      laboratorio: r.laboratorio,
      despachadoPor: nome(r.criado_por),
      despachadoEm: r.criado_em,
      cancelamento: r.cancelada_em ? { em: r.cancelada_em, por: nome(r.cancelada_por), motivo: r.cancelamento_motivo ?? "" } : null,
      testemunhos: [...porTestemunho.values()],
      retiradas: retiradas.rows
        .map((x) => ({ id: x.id, codigo: x.codigo, letras: x.sufixos, caixa: x.caixa, motivo: x.motivo, porCancelamento: x.por_cancelamento, por: nome(x.retirado_por), em: x.retirado_em }))
        .sort((a, b) => b.em.localeCompare(a.em) || a.codigo.localeCompare(b.codigo)),
    },
  };
}
