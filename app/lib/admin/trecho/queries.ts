import "server-only";
import { createAdminClient } from "@/lib/supabase-admin";
import { createServerClient } from "@/lib/supabase-server";
import { TIPO_ACESSOS } from "@/lib/domain/malha/tipos_obra";
import { rotuloPacote } from "@/lib/domain/obra/hierarquia";
import type { LocalizacaoAcesso } from "@/lib/domain/obra/localizacao";
import {
  ROTULO_LOTE_PADRAO,
  situacaoDaPrevia,
  type AcessoLinha,
  type CriterioAcesso,
  type DuplicacaoSemLado,
  type FaixaTh,
  type LinhaPrevia,
  type LocalizacaoLinha,
  type ObraPrevia,
  type ThLinha,
} from "./schema";

/**
 * Leituras da tela `/admin/trechos` (T-281). Tudo com o client de RLS, salvo a
 * prévia da divisão (`obra_divisao_previa`, só o dono do banco executa).
 * Falha de leitura LANÇA: a página mostra o erro em palavras, em vez de uma
 * tabela vazia que pareceria "nada a revisar".
 */

export interface ConcessaoTrechos {
  id: string;
  nome: string;
  rotulo_lote: string;
}

interface ObraAtiva {
  id: string;
  nome: string;
  codigo: string | null;
  tipo_catalogo: string | null;
  trecho_homogeneo_id: string | null;
  obra_principal_id: string | null;
  obra_principal_manual: boolean;
  lado_pista_nova: string | null;
  localizacao_estado: LocalizacaoAcesso | null;
  localizacao_estudo_data: string | null;
  localizacao_estudo_ref: string | null;
  localizacao_confirmada_por: string | null;
  localizacao_confirmada_em: string | null;
}

const COLUNAS_OBRA =
  "id, nome, codigo, tipo_catalogo, trecho_homogeneo_id, obra_principal_id, obra_principal_manual, lado_pista_nova, " +
  "localizacao_estado, localizacao_estudo_data, localizacao_estudo_ref, localizacao_confirmada_por, localizacao_confirmada_em";

type ColunasLocalizacao = Pick<
  ObraAtiva,
  | "localizacao_estado"
  | "localizacao_estudo_data"
  | "localizacao_estudo_ref"
  | "localizacao_confirmada_por"
  | "localizacao_confirmada_em"
>;

/**
 * Nomes de quem confirmou, pela sessão do usuário (`app_user_select`: o administrador lê os do próprio cliente).
 * Sem leitura, a tela mostra a confirmação sem o nome — não derruba a página.
 */
async function lerNomes(ids: (string | null)[]): Promise<Map<string, string>> {
  const unicos = [...new Set(ids.filter((i): i is string => !!i))];
  if (unicos.length === 0) return new Map();
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("app_user").select("id, nome").in("id", unicos);
  if (error || !data) return new Map();
  return new Map((data as unknown as { id: string; nome: string }[]).map((u) => [u.id, u.nome]));
}

function localizacaoDe(o: ColunasLocalizacao, nomes: Map<string, string>): LocalizacaoLinha {
  const confirmada = o.localizacao_estado === "confirmada";
  return {
    estado: confirmada ? "confirmada" : "provisoria",
    estudo_data: confirmada ? o.localizacao_estudo_data : null,
    estudo_ref: confirmada ? o.localizacao_estudo_ref : null,
    confirmada_por_nome: confirmada && o.localizacao_confirmada_por ? (nomes.get(o.localizacao_confirmada_por) ?? null) : null,
    confirmada_em: confirmada ? o.localizacao_confirmada_em : null,
  };
}

/** Localização de um acesso para o formulário da obra (nulo se a obra não existe para o usuário). */
export async function lerLocalizacaoAcesso(obraId: string): Promise<LocalizacaoLinha | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("obra")
    .select("localizacao_estado, localizacao_estudo_data, localizacao_estudo_ref, localizacao_confirmada_por, localizacao_confirmada_em")
    .eq("id", obraId)
    .maybeSingle();
  if (error || !data) return null;
  const o = data as unknown as ColunasLocalizacao;
  return localizacaoDe(o, await lerNomes([o.localizacao_confirmada_por]));
}

function ou<T>(r: { data: T | null; error: unknown }, onde: string): T {
  if (r.error || r.data === null) throw new Error(`[admin.trecho] ${onde}`);
  return r.data;
}

async function lerObrasAtivas(projetoId: string): Promise<ObraAtiva[]> {
  const supabase = await createServerClient();
  const r = await supabase
    .from("obra")
    .select(COLUNAS_OBRA)
    .eq("projeto_id", projetoId)
    .is("excluido_em", null)
    .order("nome");
  return ou(r, "obra") as unknown as ObraAtiva[];
}

export async function lerConcessaoTrechos(projetoId: string): Promise<ConcessaoTrechos | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("projeto")
    .select("id, nome, rotulo_lote")
    .eq("id", projetoId)
    .maybeSingle();
  if (error) throw new Error("[admin.trecho] projeto");
  if (!data) return null;
  const p = data as { id: string; nome: string; rotulo_lote: string | null };
  return { id: p.id, nome: p.nome, rotulo_lote: p.rotulo_lote || ROTULO_LOTE_PADRAO };
}

export async function listarTrechosHomogeneos(projetoId: string): Promise<ThLinha[]> {
  const supabase = await createServerClient();
  const [ths, faixas, lotes, obras] = await Promise.all([
    supabase
      .from("trecho_homogeneo")
      .select("id, codigo, lote_concessao_id, ordem, extensao_km, na_malha")
      .eq("projeto_id", projetoId)
      .order("ordem"),
    supabase
      .from("trecho_homogeneo_faixa")
      .select("trecho_homogeneo_id, rodovia, km_inicial, km_final")
      .eq("projeto_id", projetoId)
      .order("km_inicial"),
    supabase.from("lote_concessao").select("id, codigo").eq("projeto_id", projetoId),
    lerObrasAtivas(projetoId),
  ]);

  const codigoDoLote = new Map(
    (ou(lotes, "lote_concessao") as unknown as { id: string; codigo: string }[]).map((l) => [l.id, l.codigo])
  );
  const faixasDoTh = new Map<string, FaixaTh[]>();
  for (const f of ou(faixas, "trecho_homogeneo_faixa") as unknown as (FaixaTh & { trecho_homogeneo_id: string })[]) {
    const lista = faixasDoTh.get(f.trecho_homogeneo_id) ?? [];
    lista.push({ rodovia: f.rodovia, km_inicial: Number(f.km_inicial), km_final: Number(f.km_final) });
    faixasDoTh.set(f.trecho_homogeneo_id, lista);
  }
  const nObras = new Map<string, number>();
  for (const o of obras) {
    if (o.trecho_homogeneo_id) nObras.set(o.trecho_homogeneo_id, (nObras.get(o.trecho_homogeneo_id) ?? 0) + 1);
  }

  type LinhaTh = { id: string; codigo: string; lote_concessao_id: string | null; ordem: number; extensao_km: number | null; na_malha: boolean };
  return (ou(ths, "trecho_homogeneo") as unknown as LinhaTh[]).map((t) => ({
    id: t.id,
    codigo: t.codigo,
    lote_codigo: t.lote_concessao_id ? (codigoDoLote.get(t.lote_concessao_id) ?? null) : null,
    ordem: t.ordem,
    extensao_km: t.extensao_km === null ? null : Number(t.extensao_km),
    na_malha: t.na_malha,
    faixas: faixasDoTh.get(t.id) ?? [],
    n_obras: nObras.get(t.id) ?? 0,
  }));
}

/** Obras que cruzam trechos (podem ser divididas) ou que a regra deixa inteiras/recusa. */
export async function listarObrasQueAtravessam(projetoId: string): Promise<ObraPrevia[]> {
  const obras = await lerObrasAtivas(projetoId);
  if (obras.length === 0) return [];
  const { data, error } = await createAdminClient().rpc("obra_divisao_previa", { p_obras: obras.map((o) => o.id) });
  if (error) throw new Error("[admin.trecho] obra_divisao_previa");

  const porObra = new Map<string, LinhaPrevia[]>();
  for (const l of (data ?? []) as LinhaPrevia[]) {
    porObra.set(l.obra_id, [...(porObra.get(l.obra_id) ?? []), l]);
  }
  return obras
    .map((o) => ({
      obra_id: o.id,
      nome: o.nome,
      codigo: o.codigo,
      situacao: situacaoDaPrevia(porObra.get(o.id) ?? []),
    }))
    .filter((o) => o.situacao.tipo !== "nao_atravessa");
}

export async function listarAcessos(projetoId: string): Promise<AcessoLinha[]> {
  const obras = await lerObrasAtivas(projetoId);
  const acessos = obras.filter((o) => o.tipo_catalogo === TIPO_ACESSOS);
  if (acessos.length === 0) return [];

  const supabase = await createServerClient();
  const [ths, faixas, propostas] = await Promise.all([
    supabase.from("trecho_homogeneo").select("id, codigo").eq("projeto_id", projetoId),
    supabase
      .from("obra_faixa")
      .select("obra_id, rodovia, km_inicial, km_final")
      .in("obra_id", acessos.map((a) => a.id))
      .order("ordem"),
    Promise.all(acessos.map((a) => supabase.rpc("acesso_principal_proposta", { p_acesso: a.id }))),
  ]);

  const codigoDoTh = new Map((ou(ths, "trecho_homogeneo") as unknown as { id: string; codigo: string }[]).map((t) => [t.id, t.codigo]));
  const kmDoAcesso = new Map<string, FaixaTh[]>();
  for (const f of ou(faixas, "obra_faixa") as unknown as (FaixaTh & { obra_id: string })[]) {
    kmDoAcesso.set(f.obra_id, [
      ...(kmDoAcesso.get(f.obra_id) ?? []),
      { rodovia: f.rodovia, km_inicial: Number(f.km_inicial), km_final: Number(f.km_final) },
    ]);
  }
  const nomeDe = new Map(obras.map((o) => [o.id, o.nome]));
  const nomesQuemConfirmou = await lerNomes(acessos.map((a) => a.localizacao_confirmada_por));

  return acessos.map((a, i) => {
    const proposta = ((propostas[i].data ?? []) as { obra_id: string; distancia_km: number | string; criterio: CriterioAcesso }[])[0];
    // Sem correção manual, o vínculo gravado é a própria proposta.
    const automatica = !a.obra_principal_manual && proposta && proposta.obra_id === a.obra_principal_id;
    const thCodigo = a.trecho_homogeneo_id ? (codigoDoTh.get(a.trecho_homogeneo_id) ?? null) : null;
    return {
      id: a.id,
      nome: a.nome,
      codigo: a.codigo,
      km: kmDoAcesso.get(a.id) ?? [],
      th_codigo: thCodigo,
      pacote: !a.obra_principal_id && thCodigo ? rotuloPacote(thCodigo) : null,
      localizacao: localizacaoDe(a, nomesQuemConfirmou),
      principal_id: a.obra_principal_id,
      principal_nome: a.obra_principal_id ? (nomeDe.get(a.obra_principal_id) ?? null) : null,
      manual: a.obra_principal_manual,
      criterio: automatica ? proposta.criterio : null,
      distancia_km: automatica ? Number(proposta.distancia_km) : null,
      candidatas: obras
        .filter(
          (o) => o.id !== a.id && o.tipo_catalogo !== TIPO_ACESSOS && a.trecho_homogeneo_id !== null && o.trecho_homogeneo_id === a.trecho_homogeneo_id
        )
        .map((o) => ({ id: o.id, nome: o.nome })),
    };
  });
}

export async function listarDuplicacoesSemLado(projetoId: string): Promise<DuplicacaoSemLado[]> {
  const obras = await lerObrasAtivas(projetoId);
  return obras
    .filter((o) => o.tipo_catalogo === "duplicacao" && !o.lado_pista_nova)
    .map((o) => ({ id: o.id, nome: o.nome, codigo: o.codigo }));
}
