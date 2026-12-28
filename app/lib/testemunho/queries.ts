import "server-only";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import { hojeLocal } from "@/lib/domain/format";
import { inicioSemUso, type ReservaLinha } from "@/lib/domain/testemunho/reserva";
import { etiquetaCadastrada, etiquetaReservada, type EtiquetaDados } from "./etiqueta";

/**
 * Reserva de códigos de testemunho (migration 0231). Tudo pelo client com RLS: quem escreve na concessão reserva,
 * gestor e administrador anulam (as funções do banco conferem de novo). Erro do banco é classificado por SQLSTATE
 * (`classificarErroBanco`); o módulo só escolhe a frase.
 */

const MSG_RESERVA: MensagensErroBanco = {
  rls: "Seu papel nesta concessão não tem permissão para reservar códigos de testemunho.",
  checagem: "Reserve de 1 a 50 códigos por vez.",
  sessao: "Entre de novo no sistema para reservar.",
  funcao_inexistente: "A reserva de códigos ainda não está disponível neste banco. Peça a atualização do banco.",
  padrao: "Não foi possível reservar os códigos. Tente de novo.",
};

const MSG_ANULACAO: MensagensErroBanco = {
  rls: "Só o gestor ou o administrador pode anular um código reservado.",
  checagem: "Este código já foi usado ou anulado, ou o motivo é inválido. Confira e tente de novo.",
  sessao: "Entre de novo no sistema para anular.",
  funcao_inexistente: "A anulação de códigos ainda não está disponível neste banco. Peça a atualização do banco.",
  padrao: "Não foi possível anular o código. Tente de novo.",
};

const MSG_LEITURA = "Não foi possível carregar os códigos reservados. Atualize a página.";
const TABELA = "testemunho_codigo_reserva";
const COLUNAS_RESERVA = "id, numero, codigo, lote_id, reservado_em, sondagem_id, anulado_em";
/** Teto de linhas lidas por tela: acima disso a lista de lotes mostra os mais novos. */
const LIMITE_LINHAS = 500;

export type ResultadoReserva = { ok: true; loteId: string; codigos: string[] } | { ok: false; error: string };

export async function reservarCodigos(projetoId: string, quantidade: number): Promise<ResultadoReserva> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("testemunho_reservar_codigos", { p_projeto: projetoId, p_quantidade: quantidade });
  if (error) {
    logger.warn({ err: error }, "[testemunho.reservarCodigos]");
    return { ok: false, error: mensagemErroBanco(error, MSG_RESERVA) };
  }
  const linhas = ((data ?? []) as { numero: number; codigo: string; lote_id: string }[]).slice().sort((a, b) => a.numero - b.numero);
  if (linhas.length === 0) return { ok: false, error: MSG_RESERVA.padrao };
  return { ok: true, loteId: linhas[0].lote_id, codigos: linhas.map((l) => l.codigo) };
}

export async function anularCodigo(reservaId: string, motivo: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const { error } = await supabase.rpc("testemunho_anular_codigo", { p_reserva: reservaId, p_motivo: motivo });
  if (error) {
    logger.warn({ err: error }, "[testemunho.anularCodigo]");
    // P0002 (reserva que o banco não encontra) não tem classe própria: cai na frase padrão.
    return { ok: false, error: mensagemErroBanco(error, MSG_ANULACAO) };
  }
  return { ok: true };
}

/** Concessão da reserva, lida pela sessão do usuário (a RLS esconde a alheia). Sem linha ou com erro: null. */
export async function projetoDaReserva(reservaId: string): Promise<string | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from(TABELA).select("projeto_id").eq("id", reservaId).maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[testemunho.projetoDaReserva]");
    return null;
  }
  return (data as { projeto_id?: string } | null)?.projeto_id ?? null;
}

export type LeituraReservas = { ok: true; linhas: ReservaLinha[] } | { ok: false; error: string };

/** Reservas mais novas da concessão (para a lista de lotes). Leitura que falha é erro, nunca "nenhuma". */
export async function listarReservas(projetoId: string): Promise<LeituraReservas> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from(TABELA)
    .select(COLUNAS_RESERVA)
    .eq("projeto_id", projetoId)
    .order("numero", { ascending: false })
    .limit(LIMITE_LINHAS);
  if (error) {
    logger.warn({ err: error }, "[testemunho.listarReservas]");
    return { ok: false, error: MSG_LEITURA };
  }
  const linhas = (data ?? []) as ReservaLinha[];
  // Cortou no teto: as linhas vêm da mais nova para a mais antiga, então o lote da última pode estar partido. Fora dele.
  if (linhas.length >= LIMITE_LINHAS) {
    const partido = linhas[linhas.length - 1].lote_id;
    return { ok: true, linhas: linhas.filter((l) => l.lote_id !== partido) };
  }
  return { ok: true, linhas };
}

/** Códigos reservados e não usados há mais de `DIAS_SEM_USO` dias, nem anulados: a lista do gestor. */
export async function listarSemUso(projetoId: string, agora: Date = new Date()): Promise<LeituraReservas> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from(TABELA)
    .select(COLUNAS_RESERVA)
    .eq("projeto_id", projetoId)
    .is("sondagem_id", null)
    .is("anulado_em", null)
    .lte("reservado_em", inicioSemUso(agora))
    .order("numero", { ascending: true })
    .limit(LIMITE_LINHAS);
  if (error) {
    logger.warn({ err: error }, "[testemunho.listarSemUso]");
    return { ok: false, error: MSG_LEITURA };
  }
  return { ok: true, linhas: (data ?? []) as ReservaLinha[] };
}

export type LeituraCodigosLivres = { ok: true; codigos: string[] } | { ok: false; error: string };

/** Códigos reservados que ainda não foram usados nem anulados: a lista de escolha do cadastro do testemunho. */
export async function listarCodigosLivres(projetoId: string): Promise<LeituraCodigosLivres> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from(TABELA)
    .select("codigo")
    .eq("projeto_id", projetoId)
    .is("sondagem_id", null)
    .is("anulado_em", null)
    .order("numero", { ascending: true })
    .limit(LIMITE_LINHAS);
  if (error) {
    logger.warn({ err: error }, "[testemunho.listarCodigosLivres]");
    return { ok: false, error: MSG_LEITURA };
  }
  return { ok: true, codigos: ((data ?? []) as { codigo: string }[]).map((l) => l.codigo) };
}

export interface CriterioImpressao {
  lote?: string;
  reserva?: string;
  sondagem?: string;
}

type Cliente = Awaited<ReturnType<typeof createServerClient>>;

/** Nome da concessionária (o cliente). Falha na leitura não impede a impressão: a etiqueta sai sem o nome. */
async function lerConcessionaria(supabase: Cliente): Promise<string | null> {
  const { data, error } = await supabase.from("tenant").select("nome").maybeSingle();
  if (error) logger.warn({ err: error }, "[testemunho.lerConcessionaria]");
  return (data as { nome: string } | null)?.nome ?? null;
}

/** O mesmo nome, para a guia de envio ao laboratório. */
export async function nomeDaConcessionaria(): Promise<string | null> {
  return lerConcessionaria(await createServerClient());
}

/** Rodovias vigentes na malha da concessão, sem repetir. Falha na leitura: nenhuma (a etiqueta traz a linha em branco). */
async function lerRodovias(supabase: Cliente, projetoId: string): Promise<string[]> {
  const { data, error } = await supabase.from("eixo").select("rodovia").eq("projeto_id", projetoId).is("vig_fim", null).order("rodovia");
  if (error) logger.warn({ err: error }, "[testemunho.lerRodovias]");
  return [...new Set(((data ?? []) as { rodovia: string }[]).map((e) => e.rodovia))];
}

/**
 * Etiquetas a imprimir. `lote`/`reserva`: códigos reservados livres (em branco; usado ou anulado não sai). `sondagem`: testemunho já
 * cadastrado, preenchido (reimpressão). Nada achado (a RLS esconde o alheio), critério vazio ou leitura com erro: null.
 */
export async function etiquetasParaImprimir(c: CriterioImpressao): Promise<EtiquetaDados[] | null> {
  const supabase = await createServerClient();
  if (c.lote || c.reserva) {
    // Só reserva livre: etiqueta em branco de código já usado ou anulado não se reimprime.
    let q = supabase.from(TABELA).select("codigo, projeto_id").is("anulado_em", null).is("sondagem_id", null);
    q = c.lote ? q.eq("lote_id", c.lote) : q.eq("id", c.reserva as string);
    const { data, error } = await q.order("numero", { ascending: true }).limit(LIMITE_LINHAS);
    if (error) {
      logger.warn({ err: error }, "[testemunho.etiquetasParaImprimir.reserva]");
      return null;
    }
    const linhas = (data ?? []) as { codigo: string; projeto_id: string }[];
    if (linhas.length === 0) return null;
    // Um lote é sempre de uma concessão só.
    const [concessionaria, rodovias] = await Promise.all([lerConcessionaria(supabase), lerRodovias(supabase, linhas[0].projeto_id)]);
    return linhas.map((l) => etiquetaReservada(l.codigo, { concessionaria, rodovias }));
  }
  if (c.sondagem) {
    const { data: s, error } = await supabase
      .from("sondagem")
      .select("codigo, rodovia, km, pav_sentido, pav_faixa, data_inicio")
      .eq("id", c.sondagem)
      .eq("tipo", "testemunho")
      .is("excluido_em", null)
      .maybeSingle();
    if (error) {
      logger.warn({ err: error }, "[testemunho.etiquetasParaImprimir.sondagem]");
      return null;
    }
    if (!s) return null;
    const [{ data: d }, concessionaria] = await Promise.all([
      supabase.from("testemunho_dado").select("extraido_em").eq("sondagem_id", c.sondagem).maybeSingle(),
      lerConcessionaria(supabase),
    ]);
    const t = s as { codigo: string; rodovia: string | null; km: number | null; pav_sentido: string | null; pav_faixa: string | null; data_inicio: string | null };
    const extraido = (d as { extraido_em?: string | null } | null)?.extraido_em ?? null;
    return [
      etiquetaCadastrada({
        codigo: t.codigo,
        concessionaria,
        rodovia: t.rodovia,
        km: t.km === null ? null : Number(t.km),
        pav_sentido: t.pav_sentido,
        pav_faixa: t.pav_faixa,
        data: extraido ? hojeLocal(new Date(extraido)) : t.data_inicio,
      }),
    ];
  }
  return null;
}
