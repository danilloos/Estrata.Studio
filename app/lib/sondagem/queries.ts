import "server-only";
import { classificarErroBanco, mensagemErroBanco, type ErroBancoEntrada, type MensagensErroBanco } from "@/lib/db/erro";
import { createServerClient } from "@/lib/supabase-server";
import { createAdminClient, adminSql } from "@/lib/supabase-admin";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser, autorizar, podeAdministrar } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { lerPaginado } from "@/lib/db/paginar";
import { distanciaMetros } from "@/lib/domain/malha/marcos";
import { escaparLike, formatDecimal } from "@/lib/domain/format";
import { UNIDADES_PADRAO } from "@/lib/domain/sondagem/unidades";
import { erroEstadosCamada } from "@/lib/domain/sondagem/janela_pavimento";
import { verificarCamadas } from "@/lib/domain/sondagem/camadas";
import { ordenarDeslocamentos } from "@/lib/domain/sondagem/ordem_camadas";
import { MENSAGEM_KM_SEM_MALHA, type CampoMantido } from "@/lib/domain/sondagem/planilha";
import { COLUNAS_CONFERENCIA, motivosDeConferencia } from "./conferencia";
import type {
  CamadaForm,
  FiltroSondagem,
  DcpForm,
  ManobraForm,
  NaForm,
  SondagemDetalhe,
  SondagemForm,
  SondagemListRow,
  SondagemUnidadeRow,
  SptForm,
} from "./schema";
import { filhasQueSomem, mensagemTrocaDeTipo, mensagemTrocaInvestigacao, type FilhaDoTipo } from "./troca_tipo";
import type { TipoSondagem } from "@/lib/domain/sondagem/nbr6484";

/**
 * Queries do acervo de sondagens — SPECS-Pavicycle.studio.md §Sondagens §3, §4 e §7.
 * Leitura e escrita da sondagem pelo client RLS. As filhas (camada/SPT/NA/manobra)
 * são gravadas por substituição integral pela conexão do dono, porque o DELETE
 * dessas tabelas é só admin (mig 0096, policy `*_delete`); a autorização é
 * conferida antes pelo client RLS (ver `exigirEscrita`).
 */

type Posicao = SondagemForm["posicao"];

const KM_SEM_MALHA = MENSAGEM_KM_SEM_MALHA;
const UTM_FORA_DA_FAIXA = "Coordenada fora da faixa da zona UTM — confira vírgula decimal e fuso.";
const AVISO_LONGE_DA_MALHA = "Furo a mais de 1 km da malha: fica fora do perfil longitudinal.";
const DIVERGENCIA_MAX_M = 200;
const SEM_PERMISSAO = "Sondagem não encontrada ou sem permissão de edição.";

const AVISO_KM_SEM_MALHA = "Sem malha neste km: o furo fica fora do perfil longitudinal.";
const AVISO_VOLTOU_RASCUNHO = "Sondagem voltou a rascunho: confira novamente.";

const MSG_EXCLUSAO_EM_ENVIO = "Este testemunho está em um envio ao laboratório. Retire-o do envio ou cancele o envio antes de excluir.";
const MSG_CAMADA_EM_REMESSA = "Esta camada já está em um envio ao laboratório e não pode ser removida.";

/** Abertura das frases que as funções das migrations 0224/0225 levantam com SQLSTATE 23514 (já em pt-BR e claras ao usuário). */
const PREFIXOS_REGRA_DO_BANCO = [
  "Para conferir faltam: ",
  "O código do testemunho é gerado pelo sistema",
  // 0231: código reservado que já foi usado ou foi anulado (gatilho de cadastro do testemunho).
  "Este código de testemunho ",
  "Não há código de testemunho livre",
  "O testemunho já usa todas as letras",
  "A letra da peça do testemunho não muda",
  "Os dados de extração só valem",
  "Para marcar como extraído, anexe a foto",
  "Este testemunho já foi extraído",
  "Só entra na remessa a peça",
];

export function translatePgError(
  err: { message?: string; code?: string; constraint_name?: string },
  duplicado = "Já existe uma sondagem com este código nesta concessão."
): string {
  const msg = err.message ?? "";
  const fk = `${err.constraint_name ?? ""} ${msg}`;
  // Nomes de FK/constraint do módulo: SQLSTATE 23503 não distingue qual.
  if (/sondagem_camada_unidade_fk/.test(fk)) return "Unidade geotécnica não pertence a esta concessão.";
  if (/sondagem_origem_fk/.test(fk)) return "Furo de origem não pertence a esta concessão.";
  if (/testemunho_remessa_item_peca_fk/.test(fk)) return MSG_CAMADA_EM_REMESSA;
  if (/exclusion_violation|sobrep[oõ]e/i.test(msg)) return "Camadas sobrepostas no mesmo furo.";
  // Regra levantada por função do banco (0224/0225): só repassa a frase que o banco levantou se ela abre com um dos
  // prefixos conhecidos abaixo (lista fechada; texto de CHECK ou de outra função cai na frase genérica).
  if (err.code === "23514" && PREFIXOS_REGRA_DO_BANCO.some((p) => msg.startsWith(p))) return msg;
  return mensagemErroBanco(err, {
    exclusao: "Camadas sobrepostas no mesmo furo.",
    duplicado,
    rls: "Acesso negado.",
    padrao: "Falha ao salvar a sondagem. Tente novamente; se persistir, contate o suporte.",
  });
}

/** Campo do formulário a que o erro do banco se refere. */
function campoDoErro(err: { message?: string; code?: string; constraint_name?: string }): string | undefined {
  if (err.code === "23514" && (err.message ?? "").startsWith("Este código de testemunho ")) return "codigo";
  return /sondagem_origem_fk/.test(`${err.constraint_name ?? ""} ${err.message ?? ""}`) ? "sondagem_origem_id" : undefined;
}

const NUMERICOS = [
  "km", "prof_final_m", "prof_programada_m", "cota_boca_m", "afastamento_m", "distancia_eixo_m",
  "prof_de_m", "prof_ate_m", "prof_m", "prof_na_m", "prof_furo_m", "umidade_pct",
  "recuperacao_pct", "rqd_pct", "nspt", "golpes_1", "golpes_2", "golpes_3", "pen_1_cm", "pen_2_cm", "pen_3_cm",
  "utm_e", "utm_n", "martelo_kg", "queda_cm", "km_snv", "prof_mm", "golpes",
];

/** PostgREST pode devolver `numeric` como string; normaliza as colunas numéricas conhecidas. */
export function numerificar<T extends Record<string, unknown>>(row: T): T {
  const out: Record<string, unknown> = { ...row };
  for (const k of NUMERICOS) {
    if (out[k] !== null && out[k] !== undefined) out[k] = Number(out[k]);
  }
  return out as T;
}

// ---------------------------------------------------------------------------
// Geometria: o PostgREST devolve `geometry` como GeoJSON e aceita EWKT na entrada.
// ---------------------------------------------------------------------------

function lngLat(geo: unknown): [number, number] | null {
  const c = (geo as { coordinates?: unknown } | null)?.coordinates;
  return Array.isArray(c) && typeof c[0] === "number" && typeof c[1] === "number" ? [c[0], c[1]] : null;
}

/** EWKT com a ordem certa: POINT(lng lat). */
function ewktPonto(lng: number, lat: number): string {
  return `SRID=4326;POINT(${lng} ${lat})`;
}

function ewktDeGeoJson(geo: unknown): string | null {
  const p = lngLat(geo);
  return p ? ewktPonto(p[0], p[1]) : null;
}

// ---------------------------------------------------------------------------
// Leitura
// ---------------------------------------------------------------------------

function paraListRow(row: Record<string, unknown>): SondagemListRow {
  const r = numerificar(row);
  const p = lngLat(r.geom);
  const { geom: _geom, ...resto } = r;
  return { ...(resto as unknown as SondagemListRow), longitude: p?.[0] ?? null, latitude: p?.[1] ?? null };
}

const COLUNAS_LISTA =
  "id, codigo, codigo_provisorio, tipo, status, executora, data_fim, rodovia, km, lado, prof_final_m, cota_boca_m, cota_origem, origem_dado, geom";

/** Leitura do acervo: falha é estado próprio (a tela mostra erro), nunca "nenhuma sondagem". */
export type ListaSondagens = { ok: true; sondagens: SondagemListRow[] } | { ok: false; error: string };

export const ERRO_LISTA_SONDAGENS = "Não foi possível carregar o acervo de sondagens. Atualize a página; se continuar, contate o suporte.";

/** Todas as páginas (lib/db/paginar.ts), em ordem de código; o acervo passa de 1000 furos por concessão. */
export async function listSondagens(projetoId: string, filtro: FiltroSondagem = {}): Promise<ListaSondagens> {
  const supabase = await createServerClient();
  const montar = () => {
    let q = supabase.from("sondagem").select(COLUNAS_LISTA).eq("projeto_id", projetoId);
    if (filtro.tipo) q = q.eq("tipo", filtro.tipo);
    if (filtro.status) q = q.eq("status", filtro.status);
    if (filtro.rodovia) q = q.eq("rodovia", filtro.rodovia);
    if (filtro.kmDe !== undefined) q = q.gte("km", filtro.kmDe);
    if (filtro.kmAte !== undefined) q = q.lte("km", filtro.kmAte);
    if (filtro.dataDe) q = q.gte("data_inicio", filtro.dataDe);
    if (filtro.dataAte) q = q.lte("data_inicio", filtro.dataAte);
    if (filtro.origemDado) q = q.eq("origem_dado", filtro.origemDado);
    // Curingas digitados (% _) valem como texto.
    if (filtro.executora) q = q.ilike("executora", `%${escaparLike(filtro.executora)}%`);
    return q;
  };
  const r = await lerPaginado<Record<string, unknown>>(montar, ["codigo", "id"]);
  if (!r.ok) {
    logger.warn({ err: r.error }, "[sondagem.listSondagens]");
    return { ok: false, error: ERRO_LISTA_SONDAGENS };
  }
  return { ok: true, sondagens: r.rows.map(paraListRow) };
}

export async function getSondagem(id: string): Promise<SondagemDetalhe | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("sondagem").select("*").eq("id", id).maybeSingle();
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[sondagem.getSondagem]");
    return null;
  }
  const filhas = async (tabela: string, ordem: string) => {
    const r = await supabase.from(tabela).select("*").eq("sondagem_id", id).order(ordem, { ascending: true });
    if (r.error) logger.warn({ err: r.error }, `[sondagem.getSondagem] ${tabela}`);
    return ((r.data ?? []) as Record<string, unknown>[]).map(numerificar);
  };
  const [camadas, spt, lavagem, na, manobras, dcp, anexos] = await Promise.all([
    filhas("sondagem_camada", "prof_de_m"),
    filhas("sondagem_spt", "prof_m"),
    filhas("sondagem_lavagem", "prof_m"),
    filhas("sondagem_na", "tipo"),
    filhas("sondagem_manobra", "prof_de_m"),
    filhas("sondagem_dcp", "prof_mm"),
    filhas("sondagem_anexo", "criado_em"),
  ]);
  const { geom: _geom, ...dados } = numerificar(data as Record<string, unknown>);
  return {
    ...paraListRow(data as Record<string, unknown>),
    projeto_id: (data as { projeto_id: string }).projeto_id,
    dados,
    camadas, spt, lavagem, na, manobras, dcp, anexos,
  };
}

// ---------------------------------------------------------------------------
// Posição e cota (§4, §3.9)
// ---------------------------------------------------------------------------

type LadoProjetado = "LD" | "LE" | "eixo";
const LADOS_PROJETADOS: readonly string[] = ["LD", "LE", "eixo"];

export type PosicaoResolvida =
  | {
      ok: true;
      geom: string;
      rodovia: string | null;
      km: number | null;
      km_origem: "informado" | "projetado" | null;
      distancia_eixo_m: number | null;
      /** Lado pela projeção no eixo (mig 0103). Com km informado, só quando a rodovia projetada é a mesma. */
      lado_projetado?: LadoProjetado | null;
      avisos: string[];
    }
  | { ok: false; campo: string; erro: string };

type Cliente = Awaited<ReturnType<typeof createServerClient>>;

async function pontoPorKm(
  supabase: Cliente,
  projetoId: string,
  rodovia: string,
  km: number,
  lado: string | null,
  afastamento: number | null,
  aoFalhar?: () => void
): Promise<unknown> {
  const { data, error } = await supabase.rpc("sondagem_ponto_por_km", {
    p_projeto: projetoId,
    p_rodovia: rodovia,
    p_km: km,
    p_lado: lado,
    p_afastamento: afastamento,
  });
  if (error) {
    logger.warn({ err: error }, "[sondagem.pontoPorKm]");
    aoFalhar?.();
  }
  return data ?? null;
}

/** Há malha neste rodovia+km? A MESMA consulta que o salvar (`resolverPosicao`, modo km) usa para recusar o furo. */
export async function kmTemMalha(projetoId: string, rodovia: string, km: number): Promise<boolean> {
  const supabase = await createServerClient();
  return ewktDeGeoJson(await pontoPorKm(supabase, projetoId, rodovia, km, null, null)) !== null;
}

function distanciaEntre(a: unknown, b: unknown): number | null {
  const pa = lngLat(a);
  const pb = lngLat(b);
  return pa && pb ? distanciaMetros({ lon: pa[0], lat: pa[1] }, { lon: pb[0], lat: pb[1] }) : null;
}

/** Coordenada já resolvida (UTM/latlng): projeta no eixo e compara com o km informado, se houver. */
async function completarPorCoordenada(
  supabase: Cliente,
  projetoId: string,
  geom: string,
  geoJson: unknown,
  informado: { rodovia?: string; km?: number; lado?: string },
  aoFalhar?: () => void
): Promise<PosicaoResolvida> {
  const avisos: string[] = [];
  const { data, error } = await supabase.rpc("sondagem_km_por_ponto", { p_projeto: projetoId, p_ponto: geom });
  if (error) {
    logger.warn({ err: error }, "[sondagem.kmPorPonto]");
    aoFalhar?.();
  }
  const linha = (Array.isArray(data) ? data[0] : null) as
    | { rodovia: string; km: number | string; distancia_eixo_m: number | string; lado?: string | null }
    | null;
  const distancia = linha ? Number(linha.distancia_eixo_m) : null;

  if (!linha) avisos.push(AVISO_LONGE_DA_MALHA);

  const mesmaRodovia = !informado.rodovia || informado.rodovia === linha?.rodovia;
  const lado_projetado = mesmaRodovia && linha?.lado && LADOS_PROJETADOS.includes(linha.lado) ? (linha.lado as LadoProjetado) : null;
  const opostos = [informado.lado, lado_projetado];
  if (opostos.includes("LD") && opostos.includes("LE")) {
    avisos.push(`Lado informado (${informado.lado}) difere do lado calculado pela coordenada (${lado_projetado}).`);
  }

  if (informado.rodovia && informado.km !== undefined) {
    const eixo = await pontoPorKm(supabase, projetoId, informado.rodovia, informado.km, null, null, aoFalhar);
    if (!ewktDeGeoJson(eixo)) {
      // Sem malha no km digitado: não grava km/rodovia (o furo não entra no perfil).
      avisos.push(AVISO_KM_SEM_MALHA);
      return { ok: true, geom, rodovia: null, km: null, km_origem: null, distancia_eixo_m: distancia, avisos };
    }
    const d = distanciaEntre(geoJson, eixo);
    if (d !== null && d > DIVERGENCIA_MAX_M) {
      avisos.push(`Coordenada e km divergem ${formatDecimal(d, 0)} m.`);
    }
    return { ok: true, geom, rodovia: informado.rodovia, km: informado.km, km_origem: "informado", distancia_eixo_m: distancia, lado_projetado, avisos };
  }
  if (!linha) {
    return { ok: true, geom, rodovia: null, km: null, km_origem: null, distancia_eixo_m: null, avisos };
  }
  return { ok: true, geom, rodovia: linha.rodovia, km: Number(linha.km), km_origem: "projetado", distancia_eixo_m: distancia, lado_projetado, avisos };
}

/** `aoFalhar`: avisa que o banco não respondeu. Sem isso, "não achei a malha" e "não consegui ler a malha" são iguais para quem chama. */
export async function resolverPosicao(projetoId: string, p: Posicao, aoFalhar?: () => void): Promise<PosicaoResolvida> {
  const supabase = await createServerClient();

  if (p.modo === "km") {
    const lado = p.lado ?? null;
    const afastamento = p.afastamento_m ?? null;
    const ponto = await pontoPorKm(supabase, projetoId, p.rodovia, p.km, lado, afastamento, aoFalhar);
    const geom = ewktDeGeoJson(ponto);
    if (!geom) return { ok: false, campo: "posicao.km", erro: KM_SEM_MALHA };

    const avisos: string[] = [];
    const comDeslocamento = (lado === "LD" || lado === "LE") && (afastamento ?? 0) > 0;
    if (comDeslocamento) {
      // Limitação conhecida da mig 0097: no último marco da rodovia a função devolve o eixo, sem deslocar.
      const eixo = await pontoPorKm(supabase, projetoId, p.rodovia, p.km, null, null);
      const d = distanciaEntre(ponto, eixo);
      if (d !== null && d < (afastamento ?? 0) - 1) {
        avisos.push("Último marco da rodovia: o afastamento lateral não foi aplicado, a posição ficou no eixo.");
      }
    }
    return {
      ok: true,
      geom,
      rodovia: p.rodovia,
      km: p.km,
      km_origem: "informado",
      distancia_eixo_m: comDeslocamento ? (afastamento ?? 0) : 0,
      avisos,
    };
  }

  if (p.modo === "utm") {
    const { data, error } = await supabase.rpc("sondagem_utm_para_ponto", {
      p_e: p.utm_e,
      p_n: p.utm_n,
      p_fuso: p.utm_fuso,
      p_datum: p.datum,
    });
    if (error) logger.warn({ err: error }, "[sondagem.utmParaPonto]");
    const geom = ewktDeGeoJson(data);
    if (!geom) return { ok: false, campo: "posicao.utm_n", erro: UTM_FORA_DA_FAIXA };
    return completarPorCoordenada(supabase, projetoId, geom, data, p);
  }

  const geoJson = { type: "Point", coordinates: [p.lng, p.lat] };
  return completarPorCoordenada(supabase, projetoId, ewktPonto(p.lng, p.lat), geoJson, p, aoFalhar);
}

export async function cotaEstimada(
  projetoId: string,
  rodovia: string,
  km: number
): Promise<{ cota_m: number; fonte: "mdt" | "topografia_projeto" } | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("malha_cota_no_km", { p_projeto: projetoId, p_rodovia: rodovia, p_km: km });
  if (error) logger.warn({ err: error }, "[sondagem.cotaEstimada]");
  const linha = Array.isArray(data) ? data[0] : null;
  if (!linha || linha.cota_m === null || linha.cota_m === undefined) return null;
  return { cota_m: Number(linha.cota_m), fonte: linha.fonte };
}

// ---------------------------------------------------------------------------
// Comparação com o gravado (R23): conferida só volta a rascunho se algo muda
// ---------------------------------------------------------------------------

/** Casas decimais das colunas numéricas (mig 0096): o banco arredonda, a comparação também. */
const ESCALA: Record<string, number> = {
  prof_programada_m: 2, prof_final_m: 2, revestimento_diam_mm: 1, revestimento_comp_m: 2, amostrador_de_mm: 1,
  amostrador_di_mm: 1, martelo_kg: 1, queda_cm: 1, diametro_trado_pol: 1, km: 3, afastamento_m: 2, utm_e: 3,
  utm_n: 3, utm_fuso: 0, distancia_eixo_m: 1, cota_boca_m: 3, km_snv: 3, prof_mm: 1, golpes: 0,
  prof_de_m: 2, prof_ate_m: 2, umidade_pct: 2, prof_m: 2, golpes_1: 0, golpes_2: 0, golpes_3: 0,
  pen_1_cm: 1, pen_2_cm: 1, pen_3_cm: 1, prof_na_m: 2, prof_furo_m: 2, recuperacao_pct: 1, rqd_pct: 1,
};
const BOOLEANAS = new Set(["lente", "nao_encontrado", "datum_inferido"]);

/** Arredonda como o `numeric(p,s)` do Postgres: decimal, metade para longe do zero (nunca binário, como o toFixed). */
function arredondaComoPostgres(x: number, escala: number): number {
  if (!Number.isFinite(x)) return x;
  const abs = Math.abs(x);
  const txt = /^\d+(\.\d+)?$/.test(String(abs)) ? String(abs) : abs.toFixed(escala + 6);
  const [inteiro, frac = ""] = txt.split(".");
  const fracPad = frac.padEnd(escala + 1, "0");
  let escalado = BigInt(inteiro + fracPad.slice(0, escala));
  if (fracPad[escala] >= "5") escalado += 1n;
  const d = escalado.toString().padStart(escala + 1, "0");
  const r = Number(escala ? `${d.slice(0, -escala)}.${d.slice(-escala)}` : d);
  return r === 0 ? 0 : x < 0 ? -r : r;
}

/** Valor como o banco o guarda (numeric como texto, `date` do postgres.js como Date, `time` com segundos). */
function comoGravado(coluna: string, v: unknown): string | number | boolean | null {
  // text[]: o banco guarda a ordem em que veio, mas a lista é um conjunto (a tela pode reordenar).
  if (v === null || v === undefined || v === "") return null;
  if (coluna in ESCALA) return arredondaComoPostgres(Number(v), ESCALA[coluna]);
  if (BOOLEANAS.has(coluna)) return v === true || v === "true";
  if (Array.isArray(v)) return v.length ? JSON.stringify([...v].map(String).sort()) : null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (coluna === "hora") return /^\d{2}:\d{2}$/.test(String(v)) ? `${v}:00` : String(v);
  return String(v);
}

function mesmoPonto(ewkt: unknown, geo: unknown): boolean {
  const m = /POINT\(([^ ]+) ([^)]+)\)/.exec(String(ewkt ?? ""));
  const p = lngLat(geo);
  return Boolean(m && p && Math.abs(Number(m[1]) - p[0]) < 1e-9 && Math.abs(Number(m[2]) - p[1]) < 1e-9);
}

/** O que seria gravado (posição/cota já resolvidas no servidor) é igual à linha lida sob RLS? */
function paiInalterado(payload: Record<string, unknown>, atual: Record<string, unknown>): boolean {
  return Object.entries(payload).every(([k, v]) =>
    k === "geom" ? mesmoPonto(v, atual.geom) : comoGravado(k, v) === comoGravado(k, atual[k])
  );
}

/** Mesmo conjunto de linhas (sem ordem), nas colunas graváveis da filha. */
function filhasInalteradas(tabela: TabelaFilha, atuais: Record<string, unknown>[], novas: Record<string, unknown>[]): boolean {
  if (atuais.length !== novas.length) return false;
  const chaves = (linhas: Record<string, unknown>[]) =>
    linhas.map((l) => JSON.stringify(COLUNAS_FILHA[tabela].map((c) => comoGravado(c, l[c])))).sort();
  const a = chaves(atuais);
  const b = chaves(novas);
  return a.every((x, i) => x === b[i]);
}

// ---------------------------------------------------------------------------
// Escrita da sondagem
// ---------------------------------------------------------------------------

export async function montarPayload(projetoId: string, form: SondagemForm, pos: Extract<PosicaoResolvida, { ok: true }>) {
  const { posicao, cota_boca_m, cota_origem, km_estimado, datum_inferido, ...resto } = form;
  let cota: { cota_boca_m: number | null; cota_origem: string | null } = {
    cota_boca_m: cota_boca_m ?? null,
    cota_origem: cota_origem ?? null,
  };
  if (cota_boca_m === undefined && pos.rodovia && pos.km !== null) {
    const est = await cotaEstimada(projetoId, pos.rodovia, pos.km);
    if (est) cota = { cota_boca_m: est.cota_m, cota_origem: est.fonte };
  }
  // Com km digitado, o lado calculado só interessa ao pavimento: nos outros furos continua em branco.
  const usaLadoCalculado = pos.km_origem === "projetado" || form.tipo === "pavimento" || form.tipo === "testemunho";
  // Testemunho sem código: não manda a chave, o banco gera (a coluna é obrigatória, null não serve).
  const campos = Object.fromEntries(
    Object.entries(resto)
      .filter(([k, v]) => !(k === "codigo" && v === undefined))
      .map(([k, v]) => [k, v ?? null])
  );
  return {
    ...campos,
    rodovia: pos.rodovia,
    km: pos.km,
    lado: posicao.lado ?? (usaLadoCalculado ? pos.lado_projetado : null) ?? null,
    afastamento_m: posicao.modo === "km" ? (posicao.afastamento_m ?? null) : null,
    geom: pos.geom,
    coord_origem: posicao.modo === "km" ? "malha" : posicao.modo,
    utm_e: posicao.modo === "utm" ? posicao.utm_e : null,
    utm_n: posicao.modo === "utm" ? posicao.utm_n : null,
    utm_fuso: posicao.modo === "utm" ? posicao.utm_fuso : null,
    datum: posicao.modo === "utm" ? posicao.datum : null,
    // T-195: km informado que veio de correlação (estaca × km) fica marcado como estimado.
    km_origem: pos.km_origem === "informado" && km_estimado ? "estimado" : pos.km_origem,
    distancia_eixo_m: pos.distancia_eixo_m,
    datum_inferido: posicao.modo === "utm" && datum_inferido,
    ...cota,
  };
}

export async function createSondagem(
  projetoId: string,
  form: SondagemForm
): Promise<{ id?: string; codigo?: string; error?: string; campo?: string; avisos: string[] }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return {
      error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente.",
      avisos: [],
    };
  }

  const pos = await resolverPosicao(projetoId, form.posicao);
  if (!pos.ok) return { error: pos.erro, campo: pos.campo, avisos: [] };

  await garantirUnidadesPadrao(projetoId);

  const payload = await montarPayload(projetoId, form, pos);
  const { data, error } = await supabase
    .from("sondagem")
    .insert({ ...payload, tenant_id: tenantId, projeto_id: projetoId, criado_por: user.id })
    .select("id, codigo")
    .single();
  if (error) {
    logger.warn({ err: error }, "[sondagem.createSondagem]");
    return { error: translatePgError(error), campo: campoDoErro(error), avisos: pos.avisos };
  }
  // O código vem do banco: no testemunho ele pode ter sido gerado ou ser o reservado escolhido.
  return { id: data.id as string, codigo: data.codigo as string | undefined, avisos: pos.avisos };
}

export async function updateSondagem(
  id: string,
  form: SondagemForm
): Promise<{ ok: boolean; error?: string; campo?: string; avisos: string[]; alterado?: boolean }> {
  const supabase = await createServerClient();
  await requireUser();

  const { data: atual } = await supabase.from("sondagem").select("*").eq("id", id).maybeSingle();
  if (!atual) return { ok: false, error: SEM_PERMISSAO, avisos: [] };
  const projetoId = atual.projeto_id as string;
  const voltaRascunho = atual.status === "conferida";

  // R17: trocar para um tipo sem a aba (SPT/NA/Manobras) deixaria linhas órfãs no detalhe.
  const TABELA_DA_FILHA = { spt: "sondagem_spt", na: "sondagem_na", manobras: "sondagem_manobra", dcp: "sondagem_dcp" } as const;
  const gravadas: Partial<Record<FilhaDoTipo, number>> = {};
  for (const filha of filhasQueSomem(form.tipo)) {
    const { count, error: errContagem } = await supabase
      .from(TABELA_DA_FILHA[filha])
      .select("id", { count: "exact", head: true })
      .eq("sondagem_id", id);
    if (errContagem) {
      logger.warn({ err: errContagem }, "[sondagem.updateSondagem] contagem de filhas");
      return { ok: false, error: "Falha ao verificar as listas do furo. Tente novamente.", avisos: [] };
    }
    gravadas[filha] = count ?? 0;
  }
  const bloqueio = mensagemTrocaDeTipo(form.tipo, gravadas);
  if (bloqueio) return { ok: false, error: bloqueio, campo: "tipo", avisos: [] };

  // Janela de pavimento e testemunho: dado que só vale no tipo de origem não pode ficar órfão. As consultas
  // extras só rodam quando o tipo muda.
  if (atual.tipo !== form.tipo) {
    const tipoAtual = atual.tipo as TipoSondagem;
    const a = atual as Record<string, unknown>;
    const temLista = (v: unknown) => Array.isArray(v) && v.length > 0;
    const dados = {
      janela: a.janela_comprimento_cm != null || a.janela_largura_cm != null || temLista(a.janela_defeitos),
      local: a.pav_pista != null || a.pav_tipo_pista != null || a.pav_faixa != null || a.pav_sentido != null,
      testemunho: false,
      camadas: false,
    };
    if (tipoAtual === "testemunho") {
      const { count, error: errDado } = await supabase
        .from("testemunho_dado")
        .select("id", { count: "exact", head: true })
        .eq("sondagem_id", id);
      if (errDado) {
        logger.warn({ err: errDado }, "[sondagem.updateSondagem] testemunho_dado");
        return { ok: false, error: "Falha ao verificar os dados do furo. Tente novamente.", avisos: [] };
      }
      dados.testemunho = (count ?? 0) > 0;
    }
    if (tipoAtual === "pavimento" || tipoAtual === "testemunho") {
      const { data: cams, error: errCam } = await supabase
        .from("sondagem_camada")
        .select("material_pavimento_cod, tipo_camada_outro, estados_pavimento, estado_outro_texto, estados_visuais")
        .eq("sondagem_id", id);
      if (errCam) {
        logger.warn({ err: errCam }, "[sondagem.updateSondagem] camadas");
        return { ok: false, error: "Falha ao verificar os dados do furo. Tente novamente.", avisos: [] };
      }
      dados.camadas = ((cams ?? []) as Record<string, unknown>[]).some(
        (c) =>
          c.material_pavimento_cod != null || c.tipo_camada_outro != null || c.estado_outro_texto != null ||
          temLista(c.estados_pavimento) || temLista(c.estados_visuais)
      );
    }
    const bloqueioInv = mensagemTrocaInvestigacao(tipoAtual, form.tipo, dados);
    if (bloqueioInv) return { ok: false, error: bloqueioInv, campo: "tipo", avisos: [] };
  }

  const pos = await resolverPosicao(projetoId, form.posicao);
  if (!pos.ok) return { ok: false, error: pos.erro, campo: pos.campo, avisos: [] };

  const payload = await montarPayload(projetoId, form, pos);
  // R23: nada muda → não grava nem desconfere; a trava de escrita (RLS) vale do mesmo jeito.
  if (paiInalterado(payload, atual as Record<string, unknown>)) {
    const acesso = await exigirEscrita(id);
    if (!acesso.ok) return { ok: false, error: acesso.error, avisos: [] };
    return { ok: true, alterado: false, avisos: pos.avisos };
  }
  const { data, error } = await supabase
    .from("sondagem")
    .update(voltaRascunho ? { ...payload, status: "rascunho" } : payload)
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[sondagem.updateSondagem]");
    return { ok: false, error: translatePgError(error), campo: campoDoErro(error), avisos: pos.avisos };
  }
  if (!data) return { ok: false, error: SEM_PERMISSAO, avisos: [] };
  return { ok: true, alterado: true, avisos: voltaRascunho ? [...pos.avisos, AVISO_VOLTOU_RASCUNHO] : pos.avisos };
}

// ---------------------------------------------------------------------------
// Filhas — substituição integral
// ---------------------------------------------------------------------------

/**
 * Autorização da escrita nas filhas: o usuário precisa ENXERGAR e conseguir
 * ATUALIZAR a sondagem pelo client RLS (policy `sondagem_update` = membro do
 * projeto). O update é um toque em `atualizado_em`; se a RLS não deixar, volta
 * 0 linhas. Só depois disso a escrita vai pela conexão do dono.
 */
async function exigirEscrita(
  sondagemId: string
): Promise<
  | { ok: true; tenant_id: string; projeto_id: string; prof_final_m: number; conferida: boolean; usuario_id: string }
  | { ok: false; error: string }
> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const { data: pai } = await supabase
    .from("sondagem")
    .select("tenant_id, projeto_id, prof_final_m, status")
    .eq("id", sondagemId)
    .maybeSingle();
  if (!pai) return { ok: false, error: SEM_PERMISSAO };
  const { data: tocada, error } = await supabase
    .from("sondagem")
    .update({ atualizado_em: new Date().toISOString() })
    .eq("id", sondagemId)
    .select("id")
    .maybeSingle();
  if (error || !tocada) return { ok: false, error: SEM_PERMISSAO };
  return { ok: true, tenant_id: pai.tenant_id, projeto_id: pai.projeto_id, prof_final_m: Number(pai.prof_final_m),
    conferida: pai.status === "conferida",
    usuario_id: user.id,
  };
}

type TabelaFilha = "sondagem_camada" | "sondagem_spt" | "sondagem_na" | "sondagem_manobra" | "sondagem_dcp";

/**
 * `alterado: false` = a lista era idêntica à gravada e nada foi escrito (R23).
 * `camadaIds` (só camadas) = id gravado de cada linha, na ordem do formulário: sem ele o próximo "Salvar" trataria a
 * camada recém-criada, se a profundidade mudar, como outra camada.
 */
export type ResultadoFilhas = { ok: boolean; error?: string; avisos?: string[]; alterado?: boolean; camadaIds?: string[] };

/** Colunas graváveis por tabela (espelham os schemas zod); ausentes no input entram como null. */
const COLUNAS_FILHA: Record<TabelaFilha, string[]> = {
  sondagem_camada: [
    "prof_de_m", "prof_ate_m", "descricao", "cor", "consistencia_compacidade", "origem", "funcao_pavimento",
    "material_pavimento", "material_pavimento_cod", "tipo_camada_outro", "estados_pavimento", "estado_outro_texto",
    "estados_visuais", "unidade_id", "lente", "amostra_codigo", "hrb", "sucs", "mct", "umidade_pct", "observacao",
  ],
  sondagem_spt: [
    "prof_m", "golpes_1", "golpes_2", "golpes_3", "pen_1_cm", "pen_2_cm", "pen_3_cm", "amostra_codigo", "metodo_avanco",
  ],
  sondagem_na: ["tipo", "data", "hora", "nao_encontrado", "prof_na_m", "prof_furo_m"],
  sondagem_manobra: [
    "prof_de_m", "prof_ate_m", "diametro", "recuperacao_pct", "rqd_pct", "grau_alteracao", "grau_fraturamento", "observacao",
  ],
  sondagem_dcp: ["prof_mm", "golpes"],
};

/** Gravação de camadas recusada com a frase já pronta ao usuário (ensaios ligados ou peça já numa remessa). */
class CamadaComEnsaiosError extends Error {}

type CamadaAtual = {
  id: string;
  prof_de_m: unknown;
  prof_ate_m: unknown;
  ensaios: unknown;
  remessas?: unknown;
  sufixo?: string | null;
};

/** O que a gravação das camadas faz: atualizar no lugar, inserir as novas, apagar as que saíram do formulário. */
type PlanoCamadas = {
  atualizar: { id: string; registro: Record<string, unknown>; antes: { de: number; ate: number }; sufixo: string | null; emRemessa: boolean }[];
  inserir: Record<string, unknown>[];
  remover: string[];
  /** Id de cada linha do formulário, na ordem dele. */
  ids: string[];
};

/** Intervalo com as 2 casas da coluna: casa a linha do formulário com a camada gravada. */
const chaveIntervalo = (de: unknown, ate: unknown) => `${Number(Number(de).toFixed(2))}|${Number(Number(ate).toFixed(2))}`;

/**
 * T-193 + 0225 — as camadas são gravadas NO LUGAR: a camada de uma peça de testemunho já enviada ao laboratório não
 * pode ser apagada (a remessa aponta para ela). Casa cada linha do formulário com a camada gravada pelo `id`, se o
 * formulário o traz, ou pelo intervalo (de, até); a casada é atualizada (mantém id, letra e ensaios), a sem par é
 * inserida e a gravada sem par é apagada. Apagar camada com ensaios ligados ou numa remessa barra o save. Conta pela
 * conexão do dono: o RLS do ensaio é por obra e esconderia ensaios de outras obras da concessão.
 */
async function reconciliarCamadas(
  tx: ReturnType<typeof adminSql>,
  sondagemId: string,
  projetoId: string,
  registros: Record<string, unknown>[],
  completas: Map<string, Record<string, unknown>>
): Promise<PlanoCamadas> {
  const atuais = (await tx`select c.id, c.sufixo, c.prof_de_m, c.prof_ate_m, (select count(*) from public.ensaio e where e.ref_tipo = 'sondagem_camada' and e.ref_id = c.id) as ensaios, (select count(*) from public.testemunho_remessa_item i where i.sondagem_id = c.sondagem_id and i.sufixo = c.sufixo) as remessas from public.sondagem_camada c where c.sondagem_id = ${sondagemId} and c.projeto_id = ${projetoId}`) as unknown as CamadaAtual[];
  const livres = new Map(atuais.map((a) => [a.id, a]));
  const casadas = new Map<Record<string, unknown>, CamadaAtual>();
  for (const r of registros) {
    const a = typeof r.id === "string" ? livres.get(r.id) : undefined;
    if (a) {
      casadas.set(r, a);
      livres.delete(a.id);
    }
  }
  for (const r of registros) {
    if (casadas.has(r)) continue;
    const k = chaveIntervalo(r.prof_de_m, r.prof_ate_m);
    const a = [...livres.values()].find((x) => chaveIntervalo(x.prof_de_m, x.prof_ate_m) === k);
    if (a) {
      casadas.set(r, a);
      livres.delete(a.id);
    }
  }
  for (const a of livres.values()) {
    if (Number(a.remessas) > 0) throw new CamadaComEnsaiosError(MSG_CAMADA_EM_REMESSA);
    const n = Number(a.ensaios);
    if (n > 0) {
      throw new CamadaComEnsaiosError(
        `A camada ${formatDecimal(Number(a.prof_de_m), 2)}–${formatDecimal(Number(a.prof_ate_m), 2)} m tem ${n} ${n === 1 ? "ensaio ligado" : "ensaios ligados"}. Mova ou exclua os ensaios antes de alterar o intervalo.`
      );
    }
  }
  const plano: PlanoCamadas = { atualizar: [], inserir: [], remover: [...livres.keys()], ids: [] };
  for (const r of registros) {
    const a = casadas.get(r);
    if (!a) {
      const id = crypto.randomUUID();
      plano.inserir.push({ ...r, id });
      plano.ids.push(id);
      continue;
    }
    plano.ids.push(a.id);
    const gravada = completas.get(a.id) ?? {};
    const mudou = COLUNAS_FILHA.sondagem_camada.some((c) => comoGravado(c, gravada[c]) !== comoGravado(c, r[c]));
    if (mudou) {
      plano.atualizar.push({
        id: a.id,
        registro: r,
        antes: { de: Number(a.prof_de_m), ate: Number(a.prof_ate_m) },
        sufixo: a.sufixo ?? null,
        emRemessa: Number(a.remessas) > 0,
      });
    }
  }
  return plano;
}

/**
 * Copia para cada camada os campos que a planilha não trouxe, a partir da camada gravada no mesmo intervalo.
 * Recusa quando manter não é possível: o intervalo gravado saiu da lista, ou o estado gravado não vale mais para a camada.
 */
function manterGravado(registros: Record<string, unknown>[], atuais: Record<string, unknown>[], manter: readonly string[]): void {
  const faixa = (c: Record<string, unknown>) => `${formatDecimal(Number(c.prof_de_m), 2)}–${formatDecimal(Number(c.prof_ate_m), 2)} m`;
  const gravadas = new Map(atuais.map((a) => [chaveIntervalo(a.prof_de_m, a.prof_ate_m), a]));
  const naLista = new Set(registros.map((r) => chaveIntervalo(r.prof_de_m, r.prof_ate_m)));
  const preenchido = (v: unknown) => (Array.isArray(v) ? v.length > 0 : v != null);
  for (const [intervalo, a] of gravadas) {
    if (naLista.has(intervalo) || !manter.some((c) => preenchido(a[c]))) continue;
    throw new CamadaComEnsaiosError(
      `A camada ${faixa(a)} tem material ou estado gravado, e a planilha não tem essas colunas nem uma camada neste intervalo. Use a planilha-modelo atual, ou altere a camada no formulário.`
    );
  }
  for (const r of registros) {
    const a = gravadas.get(chaveIntervalo(r.prof_de_m, r.prof_ate_m));
    if (!a) continue;
    for (const c of manter) r[c] = a[c] ?? null;
    // O material "Outro" exige o texto: sem ele na planilha, fica o gravado.
    if (manter.includes("material_pavimento_cod") && a.material_pavimento_cod === "outro") r.material_pavimento ??= a.material_pavimento;
    const erro = erroEstadosCamada({
      funcao: r.funcao_pavimento as string | null,
      materialCod: r.material_pavimento_cod as string | null,
      tipoOutro: r.tipo_camada_outro as string | null,
      estados: (r.estados_pavimento as string[] | null) ?? [],
      estadoOutroTexto: r.estado_outro_texto as string | null,
      estadosVisuais: (r.estados_visuais as string[] | null) ?? [],
    });
    if (erro) throw new CamadaComEnsaiosError(`Camada ${faixa(r)}: ${erro} O estado já estava gravado; corrija-o no formulário ou use a planilha-modelo atual.`);
  }
}

/**
 * Delete + insert numa transação: falha no insert não apaga o que já estava salvo.
 * Tudo escopado por sondagem_id + projeto_id do pai lido sob RLS. Se o furo estava
 * conferido, volta a rascunho na mesma transação — mas só se a lista mudou (R23):
 * lista idêntica à gravada não apaga, não insere e não desconfere (`alterado: false`).
 */
async function substituirFilhas(
  tabela: TabelaFilha,
  pai: { tenant_id: string; projeto_id: string; conferida: boolean; usuario_id: string },
  sondagemId: string,
  linhas: Record<string, unknown>[],
  duplicado?: string,
  manter: readonly string[] = []
): Promise<ResultadoFilhas> {
  const sql = adminSql();
  const colunas = [...COLUNAS_FILHA[tabela], "tenant_id", "projeto_id", "sondagem_id"];
  const registros = linhas.map((l) => {
    const completo: Record<string, unknown> = {
      ...l,
      tenant_id: pai.tenant_id,
      projeto_id: pai.projeto_id,
      sondagem_id: sondagemId,
    };
    const registro = Object.fromEntries(colunas.map((c) => [c, completo[c] ?? null]));
    // Camada: o `id` que o formulário trouxer (se trouxer) casa com a camada gravada.
    if (tabela === "sondagem_camada" && typeof l.id === "string") registro.id = l.id;
    return registro;
  });
  let alterado = true;
  let camadaIds: string[] | undefined;
  try {
    await sql.begin(async (tx) => {
      const atuais = (await tx`select * from ${tx(tabela)} where sondagem_id = ${sondagemId} and projeto_id = ${pai.projeto_id}`) as unknown as Record<string, unknown>[];
      if (manter.length) manterGravado(registros, atuais, manter);
      if (filhasInalteradas(tabela, atuais, registros)) {
        alterado = false;
        if (tabela === "sondagem_camada") {
          const porIntervalo = new Map(atuais.map((a) => [chaveIntervalo(a.prof_de_m, a.prof_ate_m), String(a.id)]));
          camadaIds = registros.map((r) => porIntervalo.get(chaveIntervalo(r.prof_de_m, r.prof_ate_m))!);
        }
        return;
      }
      if (tabela === "sondagem_camada") {
        const completas = new Map(atuais.map((a) => [String(a.id), a]));
        const plano = await reconciliarCamadas(tx as never, sondagemId, pai.projeto_id, registros, completas);
        camadaIds = plano.ids;
        // Ordem: apaga o que saiu, atualiza o que existe, insere o novo (sem letra no comando: o banco dá a próxima).
        for (const id of plano.remover) {
          await tx`delete from public.sondagem_camada where id = ${id} and sondagem_id = ${sondagemId} and projeto_id = ${pai.projeto_id}`;
        }
        // O banco recusa sobreposição a cada linha gravada: a ordem dos passos evita a sobreposição passageira.
        const c2 = (n: unknown) => Number(Number(n).toFixed(2));
        const registroDe = new Map(plano.atualizar.map((a) => [a.id, a.registro]));
        const passos = ordenarDeslocamentos(
          plano.atualizar.map(({ id, registro, antes }) => ({ id, antes, depois: { de: c2(registro.prof_de_m), ate: c2(registro.prof_ate_m) } })),
          Math.max(0, ...atuais.map((a) => Number(a.prof_ate_m)))
        );
        for (const { id, de, ate, final } of passos) {
          const valores = final
            ? tx(registroDe.get(id) as never, ...COLUNAS_FILHA.sondagem_camada)
            : tx({ prof_de_m: de, prof_ate_m: ate } as never, "prof_de_m", "prof_ate_m");
          await tx`update public.sondagem_camada set ${valores} where id = ${id} and sondagem_id = ${sondagemId} and projeto_id = ${pai.projeto_id}`;
        }
        // Peça já enviada ao laboratório: a correção de profundidade mantém a letra e fica no histórico do testemunho (0246).
        const correcoes = plano.atualizar
          .filter((a) => a.emRemessa && a.sufixo)
          .map((a) => ({
            tenant_id: pai.tenant_id,
            projeto_id: pai.projeto_id,
            sondagem_id: sondagemId,
            tipo: "profundidade",
            camada_id: a.id,
            sufixo: a.sufixo,
            de_antes: a.antes.de,
            ate_antes: a.antes.ate,
            de_depois: c2(a.registro.prof_de_m),
            ate_depois: c2(a.registro.prof_ate_m),
            por: pai.usuario_id,
          }))
          .filter((e) => e.de_antes !== e.de_depois || e.ate_antes !== e.ate_depois);
        if (correcoes.length) {
          await tx`insert into public.testemunho_evento ${tx(correcoes as never, ...Object.keys(correcoes[0]))}`;
        }
        if (plano.inserir.length) {
          await tx`insert into public.sondagem_camada ${tx(plano.inserir as never, ...colunas, "id")}`;
        }
      } else {
        await tx`delete from ${tx(tabela)} where sondagem_id = ${sondagemId} and projeto_id = ${pai.projeto_id}`;
        if (registros.length) await tx`insert into ${tx(tabela)} ${tx(registros as never, ...colunas)}`;
      }
      if (pai.conferida) {
        await tx`update public.sondagem set status = 'rascunho', atualizado_em = now() where id = ${sondagemId} and projeto_id = ${pai.projeto_id}`;
      }
    });
    const ids = camadaIds ? { camadaIds } : {};
    if (!alterado) return { ok: true, alterado: false, ...ids };
    return pai.conferida ? { ok: true, alterado: true, avisos: [AVISO_VOLTOU_RASCUNHO], ...ids } : { ok: true, alterado: true, ...ids };
  } catch (err) {
    if (err instanceof CamadaComEnsaiosError) return { ok: false, error: err.message };
    logger.warn({ err }, `[sondagem.substituirFilhas] ${tabela}`);
    return { ok: false, error: translatePgError(err as { message?: string; code?: string }, duplicado) };
  }
}

/** `manter`: campos que quem chama não tem como informar (planilha sem a coluna); ficam como estão no banco. */
export async function salvarCamadas(sondagemId: string, camadas: CamadaForm[], manter: readonly CampoMantido[] = []): Promise<ResultadoFilhas> {
  const acesso = await exigirEscrita(sondagemId);
  if (!acesso.ok) return acesso;
  // Sobreposição barrada aqui (mensagem com as profundidades); o trigger do banco é a rede de proteção.
  const sobrepostas = verificarCamadas(
    camadas.map((c) => ({ profDe: c.prof_de_m, profAte: c.prof_ate_m })),
    0
  ).filter((p) => p.tipo === "sobreposicao");
  if (sobrepostas.length) {
    const p = sobrepostas[0];
    return { ok: false, error: `Camadas sobrepostas: ${formatDecimal(p.de, 2)}–${formatDecimal(p.ate, 2)} m.` };
  }
  return substituirFilhas("sondagem_camada", acesso, sondagemId, camadas, undefined, manter);
}

export async function salvarSpt(sondagemId: string, linhas: SptForm[]): Promise<ResultadoFilhas> {
  const acesso = await exigirEscrita(sondagemId);
  if (!acesso.ok) return acesso;
  const repetida = linhas.find((l, i) => linhas.findIndex((o) => o.prof_m === l.prof_m) !== i);
  if (repetida) return { ok: false, error: `Profundidade repetida no SPT: ${formatDecimal(repetida.prof_m, 2)} m.` };
  return substituirFilhas("sondagem_spt", acesso, sondagemId, linhas);
}

export async function salvarNa(sondagemId: string, linhas: NaForm[]): Promise<ResultadoFilhas> {
  const acesso = await exigirEscrita(sondagemId);
  if (!acesso.ok) return acesso;
  return substituirFilhas("sondagem_na", acesso, sondagemId, linhas);
}

export async function salvarManobras(sondagemId: string, linhas: ManobraForm[]): Promise<ResultadoFilhas> {
  const acesso = await exigirEscrita(sondagemId);
  if (!acesso.ok) return acesso;
  return substituirFilhas("sondagem_manobra", acesso, sondagemId, linhas);
}

/** Leituras do DCP (T-195, §11): penetração acumulada única por furo. */
export async function salvarDcp(sondagemId: string, linhas: DcpForm[]): Promise<ResultadoFilhas> {
  const acesso = await exigirEscrita(sondagemId);
  if (!acesso.ok) return acesso;
  const repetida = linhas.find((l, i) => linhas.findIndex((o) => o.prof_mm === l.prof_mm) !== i);
  if (repetida) return { ok: false, error: `Penetração repetida no DCP: ${formatDecimal(repetida.prof_mm, 1)} mm.` };
  return substituirFilhas("sondagem_dcp", acesso, sondagemId, linhas);
}

// ---------------------------------------------------------------------------
// Conferência, exclusão, catálogo
// ---------------------------------------------------------------------------

export async function conferirSondagem(id: string): Promise<{ ok: true } | { ok: false; motivos: string[] }> {
  const supabase = await createServerClient();
  await requireUser();
  const { data: s } = await supabase.from("sondagem").select(COLUNAS_CONFERENCIA).eq("id", id).maybeSingle();
  if (!s) return { ok: false, motivos: [SEM_PERMISSAO] };

  const [camadas, anexos] = await Promise.all([
    supabase.from("sondagem_camada").select("prof_de_m, prof_ate_m").eq("sondagem_id", id),
    supabase.from("sondagem_anexo").select("tipo").eq("sondagem_id", id),
  ]);
  if (camadas.error || anexos.error) {
    logger.warn({ err: camadas.error ?? anexos.error }, "[sondagem.conferirSondagem]");
    return { ok: false, motivos: ["Não foi possível ler camadas e anexos. Tente novamente."] };
  }
  const motivos = motivosDeConferencia(s, camadas.data ?? [], anexos.data ?? []);
  if (motivos.length > 0) return { ok: false, motivos };

  const { data, error } = await supabase.from("sondagem").update({ status: "conferida" }).eq("id", id).select("id").maybeSingle();
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[sondagem.conferirSondagem] update");
    return { ok: false, motivos: [error ? translatePgError(error) : SEM_PERMISSAO] };
  }
  return { ok: true };
}

/**
 * Soft-delete é admin-only e o `authenticated` não consegue nem fazer o update
 * (a policy de select esconde a linha nova): confere admin + visibilidade pelo
 * client RLS e grava `excluido_em` pela conexão do dono.
 */
export async function excluirSondagem(id: string): Promise<{ ok: boolean; error?: string }> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return { ok: false, error: "Sem permissão para esta operação." };

  const supabase = await createServerClient();
  const { data: visivel } = await supabase.from("sondagem").select("id, tenant_id, projeto_id").eq("id", id).maybeSingle();
  if (!visivel) return { ok: false, error: "Sondagem não encontrada." };

  const { error } = await createAdminClient()
    .from("sondagem")
    .update({ excluido_em: new Date().toISOString() })
    .eq("id", id)
    .eq("tenant_id", visivel.tenant_id)
    .eq("projeto_id", visivel.projeto_id);
  if (error) {
    logger.warn({ err: error }, "[sondagem.excluirSondagem]");
    if (classificarErroBanco(error) === "checagem") return { ok: false, error: MSG_EXCLUSAO_EM_ENVIO };
    return { ok: false, error: "Falha ao excluir a sondagem. Tente novamente." };
  }
  return { ok: true };
}

/** Catálogo de unidades da concessão (com a hachura do perfil), na ordem estratigráfica (§3.6). Leitura pelo client RLS. */
export async function listUnidades(projetoId: string): Promise<SondagemUnidadeRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("sondagem_unidade")
    .select("id, codigo, nome, ordem, grupo, cor_hex, hachura")
    .eq("projeto_id", projetoId)
    .is("excluido_em", null)
    .order("ordem", { ascending: true });
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[sondagem.listUnidades]");
    return [];
  }
  return data as SondagemUnidadeRow[];
}

/**
 * Semeia o catálogo-padrão de unidades (§3.6) quando a concessão não tem nenhuma.
 * Quem chama pode ser membro comum (escrita em `sondagem_unidade` é admin), então
 * grava pela conexão do dono depois de confirmar, pelo client RLS, que enxerga o projeto.
 * Idempotente: só semeia com o catálogo vazio; corrida cai no unique (projeto, código).
 */
export async function garantirUnidadesPadrao(projetoId: string): Promise<void> {
  const supabase = await createServerClient();
  const { data: projeto } = await supabase.from("projeto").select("id, tenant_id").eq("id", projetoId).maybeSingle();
  if (!projeto) return;

  const admin = createAdminClient();
  const { data: existentes } = await admin.from("sondagem_unidade").select("id").eq("projeto_id", projetoId).limit(1);
  if (existentes && existentes.length > 0) return;

  const { error } = await admin
    .from("sondagem_unidade")
    .insert(UNIDADES_PADRAO.map((u) => ({ ...u, tenant_id: projeto.tenant_id, projeto_id: projetoId })));
  if (error && error.code !== "23505") logger.warn({ err: error }, "[sondagem.garantirUnidadesPadrao]");
}

// ---------------------------------------------------------------------------
// Ajuste manual da correlação (perfil longitudinal) — §Sondagens §6, T-193 Task 8
// ---------------------------------------------------------------------------

const UNIDADE_DE_OUTRA_CONCESSAO = "Unidade geotécnica não pertence a esta concessão.";

/**
 * Troca unidade e flag de lente de UMA camada, sem substituir a lista (o
 * `salvarCamadas` é replace-all). Tudo pelo client RLS: `sondagem_camada_update`
 * deixa o membro do projeto gravar. Mesma trava de `exigirEscrita` das filhas.
 * Furo conferido volta a rascunho ANTES de a camada mudar: se a gravação da
 * camada falhar depois, o pior caso é um rascunho a reconferir, nunca um furo
 * "conferido" com correlação que ninguém conferiu.
 */
export async function ajustarCamada(
  camadaId: string,
  patch: { unidade_id: string | null; lente: boolean }
): Promise<{ ok: boolean; sondagemId?: string; error?: string; avisos?: string[] }> {
  const supabase = await createServerClient();
  await requireUser();
  const { data: camada } = await supabase
    .from("sondagem_camada")
    .select("id, sondagem_id, unidade_id, lente")
    .eq("id", camadaId)
    .maybeSingle();
  if (!camada) return { ok: false, error: "Camada não encontrada ou sem permissão de edição." };
  const sondagemId = camada.sondagem_id as string;
  // Nada muda: não toca o furo (um conferido não volta a rascunho por um "salvar" vazio).
  if (camada.unidade_id === patch.unidade_id && camada.lente === patch.lente) return { ok: true, sondagemId };

  const acesso = await exigirEscrita(sondagemId);
  if (!acesso.ok) return acesso;

  if (patch.unidade_id) {
    const { data: unidade } = await supabase
      .from("sondagem_unidade")
      .select("id")
      .eq("id", patch.unidade_id)
      .eq("projeto_id", acesso.projeto_id)
      .is("excluido_em", null)
      .maybeSingle();
    if (!unidade) return { ok: false, error: UNIDADE_DE_OUTRA_CONCESSAO };
  }

  if (acesso.conferida) {
    const { data, error } = await supabase
      .from("sondagem")
      .update({ status: "rascunho" })
      .eq("id", sondagemId)
      .select("id")
      .maybeSingle();
    if (error || !data) {
      if (error) logger.warn({ err: error }, "[sondagem.ajustarCamada] volta a rascunho");
      return { ok: false, error: "Não foi possível devolver o furo a rascunho; a camada não foi alterada." };
    }
  }

  const { data, error } = await supabase
    .from("sondagem_camada")
    .update({ unidade_id: patch.unidade_id, lente: patch.lente })
    .eq("id", camadaId)
    .eq("sondagem_id", sondagemId)
    .select("id")
    .maybeSingle();
  // O furo já voltou a rascunho: o erro precisa dizer isso, senão o usuário acha que nada mudou.
  const jaEmRascunho = (msg: string) => (acesso.conferida ? `${msg} O furo já voltou a rascunho: confira novamente.` : msg);
  if (error) {
    logger.warn({ err: error }, "[sondagem.ajustarCamada]");
    return { ok: false, error: jaEmRascunho(translatePgError(error)) };
  }
  if (!data) return { ok: false, error: jaEmRascunho(SEM_PERMISSAO) };
  return acesso.conferida ? { ok: true, sondagemId, avisos: [AVISO_VOLTOU_RASCUNHO] } : { ok: true, sondagemId };
}
