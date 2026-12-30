import "server-only";
import { lerPaginado, type ConsultaPaginavel } from "@/lib/db/paginar";
import {
  materialDaFicha,
  registroTardio,
  rotuloOrigem,
  type Chegada,
  type DecisaoAmostra,
  type MaterialAmostra,
  type OrigemAmostra,
  type SituacaoAmostra,
} from "@/lib/domain/amostra/amostra";
import { listObrasLaboratorio } from "@/lib/ficha/laboratorio";
import { listLaboratorios } from "@/lib/laboratorio/queries";
import { logger } from "@/lib/logger";
import { BUCKET_SONDAGEM_ANEXOS } from "@/lib/sondagem/anexo";
import { createServerClient } from "@/lib/supabase-server";

/**
 * Leitura das amostras colhidas (migration 0254). A sessão lê pela RLS: o escritório, as da concessão; o laboratório, as dele.
 * O laboratório não lê o cadastro de laboratórios nem os nomes das pessoas: esses campos voltam nulos.
 */

const MSG_LISTA = "Não foi possível carregar as amostras. Atualize a página.";
const URL_ASSINADA_S = 600;

type Cliente = Awaited<ReturnType<typeof createServerClient>>;
type Falha = { ok: false; error: string };

const COLUNAS =
  "id, projeto_id, obra_id, codigo, material, origem, local, massa_kg, colhida_em, laboratorio_id, ensaios, registrada_pelo_laboratorio, criado_por, criado_em, cancelada_em, cancelamento_motivo, envio_id, envio_codigo, recebimento_id, chegada, chegada_outra, recebida_em, decisao, decisao_motivo, situacao";

interface LinhaBanco {
  id: string;
  projeto_id: string;
  obra_id: string;
  codigo: string;
  material: MaterialAmostra;
  origem: OrigemAmostra;
  local: string;
  massa_kg: number | string;
  colhida_em: string;
  laboratorio_id: string;
  ensaios: string[];
  registrada_pelo_laboratorio: boolean;
  criado_por: string | null;
  criado_em: string;
  cancelada_em: string | null;
  cancelamento_motivo: string | null;
  envio_id: string | null;
  envio_codigo: string | null;
  recebimento_id: string | null;
  chegada: Chegada | null;
  chegada_outra: string | null;
  recebida_em: string | null;
  decisao: DecisaoAmostra | null;
  decisao_motivo: string | null;
  situacao: SituacaoAmostra;
}

export interface AmostraLinha {
  id: string;
  projetoId: string;
  obraId: string;
  obra: string | null;
  codigo: string;
  material: MaterialAmostra;
  origem: OrigemAmostra;
  local: string;
  massaKg: number;
  colhidaEm: string;
  laboratorioId: string;
  laboratorio: string | null;
  ensaios: string[];
  registradaPeloLaboratorio: boolean;
  criadoPor: string | null;
  criadoEm: string;
  cancelamentoMotivo: string | null;
  envioId: string | null;
  envioCodigo: string | null;
  recebimentoId: string | null;
  chegada: Chegada | null;
  chegadaOutra: string | null;
  recebidaEm: string | null;
  decisao: DecisaoAmostra | null;
  decisaoMotivo: string | null;
  situacao: SituacaoAmostra;
}

async function nomesDeObra(supabase: Cliente, ids: string[]): Promise<Map<string, string>> {
  const { data, error } = await supabase.from("obra").select("id, nome").in("id", ids);
  if (error) logger.warn({ err: error }, "[amostra_campo.nomesDeObra]");
  const nomes = new Map(((data ?? []) as { id: string; nome: string }[]).map((o) => [o.id, o.nome]));
  if (ids.every((id) => nomes.has(id))) return nomes;
  return new Map([...(await listObrasLaboratorio()).map((o) => [o.id, o.nome] as const), ...nomes]);
}

async function completar(supabase: Cliente, linhas: LinhaBanco[]): Promise<AmostraLinha[]> {
  if (linhas.length === 0) return [];
  const [obras, laboratorios] = await Promise.all([nomesDeObra(supabase, [...new Set(linhas.map((l) => l.obra_id))]), listLaboratorios()]);
  const labs = new Map(laboratorios.map((l) => [l.id, l.nome]));
  return linhas.map((l) => ({
    id: l.id,
    projetoId: l.projeto_id,
    obraId: l.obra_id,
    obra: obras.get(l.obra_id) ?? null,
    codigo: l.codigo,
    material: l.material,
    origem: l.origem,
    local: l.local,
    massaKg: Number(l.massa_kg),
    colhidaEm: l.colhida_em,
    laboratorioId: l.laboratorio_id,
    laboratorio: labs.get(l.laboratorio_id) ?? null,
    ensaios: l.ensaios,
    registradaPeloLaboratorio: l.registrada_pelo_laboratorio,
    criadoPor: l.criado_por,
    criadoEm: l.criado_em,
    cancelamentoMotivo: l.cancelamento_motivo,
    envioId: l.envio_id,
    envioCodigo: l.envio_codigo,
    recebimentoId: l.recebimento_id,
    chegada: l.chegada,
    chegadaOutra: l.chegada_outra,
    recebidaEm: l.recebida_em,
    decisao: l.decisao,
    decisaoMotivo: l.decisao_motivo,
    situacao: l.situacao,
  }));
}

/** Da mais nova à mais antiga. Concessão nula: tudo o que a sessão enxerga (laboratório). */
export async function listarAmostras(projetoId: string | null): Promise<{ ok: true; amostras: AmostraLinha[] } | Falha> {
  const supabase = await createServerClient();
  const r = await lerPaginado<LinhaBanco>(() => {
    const q = supabase.from("vw_amostra_situacao").select(COLUNAS);
    return (projetoId === null ? q : q.eq("projeto_id", projetoId)) as unknown as ConsultaPaginavel;
  }, [["criado_em", "desc"], "id"]);
  if (!r.ok) {
    logger.warn({ err: r.error }, "[amostra_campo.listarAmostras]");
    return { ok: false, error: MSG_LISTA };
  }
  return { ok: true, amostras: await completar(supabase, r.rows) };
}

/** Uma amostra que a sessão enxerga. Alheia ou inexistente: `null`. */
export async function lerAmostra(id: string): Promise<{ ok: true; amostra: AmostraLinha | null } | Falha> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("vw_amostra_situacao").select(COLUNAS).eq("id", id).maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[amostra_campo.lerAmostra]");
    return { ok: false, error: "Não foi possível carregar a amostra. Atualize a página." };
  }
  return { ok: true, amostra: data ? (await completar(supabase, [data as unknown as LinhaBanco]))[0] : null };
}

export interface RegistroChegada {
  id: string;
  chegada: Chegada;
  outra: string | null;
  porQr: boolean;
  observacao: string | null;
  fotoUrl: string | null;
  motivoCorrecao: string | null;
  por: string | null;
  em: string;
  decisao: { tipo: DecisaoAmostra; motivo: string; por: string | null; em: string } | null;
}

export interface FichaDaAmostra {
  id: string;
  fe: string;
  codigo: string;
  status: string;
}

/** Chegadas (da mais nova à mais antiga, com a foto por 10 minutos) e fichas ligadas. Nulo: a leitura falhou. */
export async function lerHistorico(amostraId: string): Promise<{ registros: RegistroChegada[]; fichas: FichaDaAmostra[] } | null> {
  const supabase = await createServerClient();
  const [lidos, fichas] = await Promise.all([
    supabase
      .from("amostra_recebimento")
      .select("id, situacao, situacao_outra, por_qr, observacao, foto_key, motivo_correcao, registrado_por, registrado_em, decisao, decisao_motivo, decidido_por, decidido_em")
      .eq("amostra_id", amostraId)
      .order("numero", { ascending: false }),
    supabase
      .from("ficha_en_saio")
      .select("id, fe_code, codigo_exibicao, unique_id, status")
      .eq("amostra_campo_id", amostraId)
      .is("excluido_em", null)
      .order("criado_em", { ascending: true }),
  ]);
  if (lidos.error || fichas.error) {
    logger.warn({ err: lidos.error ?? fichas.error }, "[amostra_campo.lerHistorico]");
    return null;
  }
  const linhas = (lidos.data ?? []) as {
    id: string;
    situacao: Chegada;
    situacao_outra: string | null;
    por_qr: boolean;
    observacao: string | null;
    foto_key: string | null;
    motivo_correcao: string | null;
    registrado_por: string | null;
    registrado_em: string;
    decisao: DecisaoAmostra | null;
    decisao_motivo: string | null;
    decidido_por: string | null;
    decidido_em: string | null;
  }[];
  const chaves = [...new Set(linhas.flatMap((r) => r.foto_key ?? []))];
  const usuarios = [...new Set(linhas.flatMap((r) => [r.registrado_por, r.decidido_por]).filter((u): u is string => Boolean(u)))];
  const [fotos, pessoas] = await Promise.all([
    chaves.length > 0 ? supabase.storage.from(BUCKET_SONDAGEM_ANEXOS).createSignedUrls(chaves, URL_ASSINADA_S) : { data: [], error: null },
    usuarios.length > 0 ? supabase.from("app_user").select("id, nome").in("id", usuarios) : { data: [], error: null },
  ]);
  if (fotos.error) logger.warn({ err: fotos.error }, "[amostra_campo.lerHistorico] fotos");
  if (pessoas.error) logger.warn({ err: pessoas.error }, "[amostra_campo.lerHistorico] nomes");
  const urlDe = new Map((fotos.data ?? []).map((f) => [f.path, f.signedUrl]));
  const nomeDe = new Map(((pessoas.data ?? []) as { id: string; nome: string | null }[]).map((p) => [p.id, p.nome]));
  const nome = (id: string | null) => (id && nomeDe.get(id)) || null;
  return {
    registros: linhas.map((r) => ({
      id: r.id,
      chegada: r.situacao,
      outra: r.situacao_outra,
      porQr: r.por_qr,
      observacao: r.observacao,
      fotoUrl: (r.foto_key && urlDe.get(r.foto_key)) || null,
      motivoCorrecao: r.motivo_correcao,
      por: nome(r.registrado_por),
      em: r.registrado_em,
      decisao: r.decisao && r.decidido_em ? { tipo: r.decisao, motivo: r.decisao_motivo ?? "", por: nome(r.decidido_por), em: r.decidido_em } : null,
    })),
    fichas: ((fichas.data ?? []) as { id: string; fe_code: string; codigo_exibicao: string | null; unique_id: string | null; status: string }[]).map((f) => ({
      id: f.id,
      fe: f.fe_code,
      codigo: f.codigo_exibicao ?? f.unique_id ?? f.fe_code,
      status: f.status,
    })),
  };
}

export interface EnvioAmostra {
  id: string;
  projetoId: string;
  codigo: string;
  dataEnvio: string;
  transportadoPor: string;
  observacao: string | null;
  laboratorio: { nome: string; endereco: string | null; municipio: string | null; uf: string | null } | null;
  /** Códigos na hora do despacho: ficam mesmo depois do cancelamento. */
  codigos: string[];
  cancelado: { em: string; motivo: string } | null;
  /** Vazio no envio cancelado: as amostras voltaram para a lista de espera. */
  amostras: AmostraLinha[];
}

/** Envio que a sessão não vê: `envio: null`. */
export async function lerEnvioAmostra(id: string): Promise<{ ok: true; envio: EnvioAmostra | null } | Falha> {
  const supabase = await createServerClient();
  const [envio, itens] = await Promise.all([
    supabase
      .from("amostra_envio")
      .select("id, projeto_id, codigo, data_envio, transportado_por, observacao, amostras, cancelado_em, cancelamento_motivo, laboratorio:laboratorio_id(nome, endereco, municipio, uf)")
      .eq("id", id)
      .maybeSingle(),
    supabase.from("vw_amostra_situacao").select(COLUNAS).eq("envio_id", id).order("codigo", { ascending: true }),
  ]);
  if (envio.error || itens.error) {
    logger.warn({ err: envio.error ?? itens.error }, "[amostra_campo.lerEnvioAmostra]");
    return { ok: false, error: "Não foi possível carregar o envio. Atualize a página." };
  }
  if (!envio.data) return { ok: true, envio: null };
  const e = envio.data as unknown as {
    id: string;
    projeto_id: string;
    codigo: string;
    data_envio: string;
    transportado_por: string;
    observacao: string | null;
    amostras: string[];
    cancelado_em: string | null;
    cancelamento_motivo: string | null;
    laboratorio: EnvioAmostra["laboratorio"];
  };
  return {
    ok: true,
    envio: {
      id: e.id,
      projetoId: e.projeto_id,
      codigo: e.codigo,
      dataEnvio: e.data_envio,
      transportadoPor: e.transportado_por,
      observacao: e.observacao,
      laboratorio: e.laboratorio,
      codigos: e.amostras,
      cancelado: e.cancelado_em ? { em: e.cancelado_em, motivo: e.cancelamento_motivo ?? "" } : null,
      amostras: await completar(supabase, (itens.data ?? []) as unknown as LinhaBanco[]),
    },
  };
}

/** Amostras fora de ordem que esperam a decisão do gestor. Falha não vira aviso falso: 0. */
export async function avisosDeAmostra(projetoId: string): Promise<number> {
  const supabase = await createServerClient();
  const { count, error } = await supabase
    .from("vw_amostra_situacao")
    .select("id", { count: "exact", head: true })
    .eq("projeto_id", projetoId)
    .eq("situacao", "aguarda_decisao");
  if (error) logger.warn({ err: error }, "[amostra_campo.avisosDeAmostra]");
  return error ? 0 : (count ?? 0);
}

export interface AmostraNaFicha {
  /** O ensaio não usa amostra colhida: a ficha não mostra a seção. */
  material: MaterialAmostra | null;
  exige: boolean;
  amostra: { id: string; codigo: string; origem: string; local: string; colhidaEm: string; situacao: SituacaoAmostra; tardio: boolean } | null;
}

/** Amostra ligada à ficha. Nulo: a leitura falhou. */
export async function amostraDaFicha(fichaId: string): Promise<AmostraNaFicha | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("ficha_en_saio").select("fe_code, criado_em, amostra_campo_id, exige_amostra").eq("id", fichaId).maybeSingle();
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[amostra_campo.amostraDaFicha]");
    return null;
  }
  const f = data as { fe_code: string; criado_em: string; amostra_campo_id: string | null; exige_amostra: boolean };
  const base = { material: materialDaFicha(f.fe_code), exige: f.exige_amostra };
  if (!f.amostra_campo_id) return { ...base, amostra: null };
  const lida = await supabase.from("vw_amostra_situacao").select("id, codigo, material, origem, local, colhida_em, criado_em, situacao").eq("id", f.amostra_campo_id).maybeSingle();
  if (lida.error || !lida.data) {
    logger.warn({ err: lida.error }, "[amostra_campo.amostraDaFicha] amostra");
    return null;
  }
  const a = lida.data as unknown as Pick<LinhaBanco, "id" | "codigo" | "material" | "origem" | "local" | "colhida_em" | "criado_em" | "situacao">;
  return {
    ...base,
    amostra: {
      id: a.id,
      codigo: a.codigo,
      origem: rotuloOrigem(a.material, a.origem),
      local: a.local,
      colhidaEm: a.colhida_em,
      situacao: a.situacao,
      tardio: registroTardio(a.criado_em, f.criado_em),
    },
  };
}

/** Amostras da obra que a ficha pode usar: do material dela, fora cancelada e trocada. */
export async function amostrasParaFicha(obraId: string, material: MaterialAmostra): Promise<{ id: string; rotulo: string }[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("vw_amostra_situacao")
    .select("id, codigo, local")
    .eq("obra_id", obraId)
    .eq("material", material)
    .in("situacao", ["registrada", "enviada", "aguarda_decisao", "recebida"])
    .order("criado_em", { ascending: false })
    .limit(200);
  if (error) logger.warn({ err: error }, "[amostra_campo.amostrasParaFicha]");
  return ((data ?? []) as { id: string; codigo: string; local: string }[]).map((a) => ({ id: a.id, rotulo: `${a.codigo}, ${a.local}` }));
}
