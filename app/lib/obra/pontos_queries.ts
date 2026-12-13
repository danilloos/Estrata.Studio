/**
 * Leituras dos pontos de material da home de obras (T-212, SPECS §Home-Obras §15):
 * furos (`sondagem`), jazidas/pedreiras (`jazida`) e usinas (`usina`).
 * Cliente do usuário — a RLS decide o que cada um vê (sondagem_select 0096,
 * jazida_select 0042, usina_select 0016). Sem `.in(...)` de ids (limite de URL, §13).
 */
import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { listAccessibleObras } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { lerPaginado } from "@/lib/db/paginar";
import { formatDecimal } from "@/lib/domain/format";
import { formatKm } from "@/lib/trecho/format";
import { TIPO_ROTULO } from "@/lib/sondagem/status";
import { JAZIDA_TIPO_LABEL, type JazidaTipo } from "@/lib/jazida/schema";
import type { TipoSondagem } from "@/lib/domain/sondagem/nbr6484";
import { SEM_ANALISE, type CamadaId, type PontoMaterial } from "@/lib/domain/obra/pontos";

/** Mesmo teto de `fetchSondagens` (/mapas): 100 páginas de 500. */
const MAX_PAGINAS = 100;

type Linha = Record<string, unknown>;

const texto = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);

function numero(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function coordDe(lng: unknown, lat: unknown): [number, number] | null {
  const x = numero(lng);
  const y = numero(lat);
  return x === null || y === null ? null : [x, y];
}

const juntar = (partes: (string | null)[]) => partes.filter(Boolean).join(" · ") || null;

const VAZIO = {
  rodovia: null, km: null, projeto_id: null, obra_id: null, furo_tipo: null, furo_status: null,
  furo_origem: null, jazida_status: null, jazida_conf: null,
} as const;

export function montarFuro(l: Linha): PontoMaterial {
  const c = (l.geom as { coordinates?: unknown } | null | undefined)?.coordinates;
  const coord = Array.isArray(c) && typeof c[0] === "number" && typeof c[1] === "number" ? coordDe(c[0], c[1]) : null;
  const km = numero(l.km);
  const prof = numero(l.prof_final_m);
  const tipo = texto(l.tipo);
  return {
    ...VAZIO,
    id: l.id as string, camada: "furos", titulo: texto(l.codigo) ?? "Furo", codigo: texto(l.codigo),
    detalhe: juntar([
      tipo ? (TIPO_ROTULO[tipo as TipoSondagem] ?? tipo) : null,
      km !== null ? `km ${formatKm(km)}` : null,
      prof !== null ? `${formatDecimal(prof, 2)} m` : null,
    ]),
    rodovia: texto(l.rodovia), km, coord, projeto_id: texto(l.projeto_id),
    furo_tipo: tipo, furo_status: texto(l.status), furo_origem: texto(l.origem_dado),
  };
}

interface Analise { status_tecnico?: unknown; revisao?: unknown; ativa?: unknown; excluido_em?: unknown }

/** Análise vigente = `ativa` e não excluída (regra de `lib/jazida_ciclo`); empate → maior revisão. */
function statusTecnico(analises: unknown): string {
  const lista = (Array.isArray(analises) ? analises : analises ? [analises] : []) as Analise[];
  const vigente = lista
    .filter((a) => a.ativa === true && a.excluido_em == null)
    .sort((a, b) => (numero(b.revisao) ?? 0) - (numero(a.revisao) ?? 0))[0];
  return texto(vigente?.status_tecnico) ?? SEM_ANALISE;
}

export function montarJazida(l: Linha): PontoMaterial {
  const tipo = texto(l.tipo);
  const local = [texto(l.municipio), texto(l.uf)].filter(Boolean).join("/") || null;
  return {
    ...VAZIO,
    id: l.id as string, camada: tipo === "pedreira" ? "pedreiras" : "jazidas",
    titulo: texto(l.nome_curto) ?? texto(l.codigo) ?? (tipo === "pedreira" ? "Pedreira" : "Jazida"),
    codigo: texto(l.codigo),
    detalhe: juntar([tipo ? (JAZIDA_TIPO_LABEL[tipo as JazidaTipo] ?? tipo) : null, local]),
    rodovia: texto(l.rodovia), km: numero(l.km_ref), coord: coordDe(l.longitude, l.latitude),
    jazida_status: statusTecnico(l.jazida_analise), jazida_conf: texto(l.confianca_localizacao),
  };
}

/** T-250: a usina é do cliente; a obra do ponto é a 1ª ligada (`usina_obra`) que o usuário acessa. */
function obraDaUsina(l: Linha, projetoDaObra: ReadonlyMap<string, string>): string | null {
  const ligadas = Array.isArray(l.usina_obra) ? (l.usina_obra as { obra_id?: unknown }[]) : [];
  for (const v of ligadas) {
    const id = texto(v.obra_id);
    if (id && projetoDaObra.has(id)) return id;
  }
  return null;
}

export function montarUsina(l: Linha, obraId: string, projetoDaObra: ReadonlyMap<string, string>): PontoMaterial {
  return {
    ...VAZIO,
    id: l.id as string, camada: "usinas",
    titulo: texto(l.nome_fantasia) ?? texto(l.razao_social) ?? "Usina", codigo: null,
    detalhe: [texto(l.municipio), texto(l.uf)].filter(Boolean).join("/") || null,
    coord: coordDe(l.longitude, l.latitude),
    obra_id: obraId, projeto_id: projetoDaObra.get(obraId) ?? null,
  };
}

const COLS_FURO = "id, codigo, tipo, status, origem_dado, rodovia, km, prof_final_m, projeto_id, geom";
const COLS_JAZIDA =
  "id, nome_curto, codigo, tipo, municipio, uf, rodovia, km_ref, latitude, longitude, confianca_localizacao, " +
  "jazida_analise(status_tecnico, revisao, ativa, excluido_em)";
const COLS_USINA = "id, nome_fantasia, razao_social, municipio, uf, latitude, longitude, usina_obra(obra_id)";

/** null = sem sessão ou qualquer leitura falhou (a tela mostra erro, nunca "0 pontos"). */
export async function carregarPontosMateriais(): Promise<PontoMaterial[] | null> {
  const obras = await listAccessibleObras();
  if (!obras) return null;
  const projetoDaObra = new Map(obras.map((o) => [o.id, o.projeto_id]));
  const supabase = await createServerClient();
  const opcoes = { maxPaginas: MAX_PAGINAS };
  const [furos, jazidas, usinas] = await Promise.all([
    lerPaginado<Linha>(() => supabase.from("sondagem").select(COLS_FURO).is("excluido_em", null), ["id"], opcoes),
    lerPaginado<Linha>(() => supabase.from("jazida").select(COLS_JAZIDA).is("excluido_em", null).eq("ativo", true), ["id"], opcoes),
    lerPaginado<Linha>(() => supabase.from("usina").select(COLS_USINA).is("excluido_em", null), ["id"], opcoes),
  ]);
  if (!furos.ok || !jazidas.ok || !usinas.ok) {
    const err = [furos, jazidas, usinas].find((r) => !r.ok);
    logger.warn({ err: err && !err.ok ? err.error : undefined }, "[obra.pontos carregarPontosMateriais]");
    return null;
  }
  return [
    ...furos.rows.map(montarFuro),
    ...jazidas.rows.map(montarJazida),
    ...usinas.rows.flatMap((u) => {
      const obraId = obraDaUsina(u, projetoDaObra);
      return obraId ? [montarUsina(u, obraId, projetoDaObra)] : [];
    }),
  ];
}

/** Contagem por camada para os cards e as chaves (sem baixar os pontos). null = alguma falhou. */
export async function carregarContagemCamadas(): Promise<Record<CamadaId, number> | null> {
  const supabase = await createServerClient();
  const contar = (t: string) => supabase.from(t).select("id", { count: "exact", head: true }).is("excluido_em", null);
  const r = await Promise.all([
    contar("sondagem"),
    contar("jazida").eq("ativo", true).in("tipo", ["jazida", "emprestimo"]),
    contar("jazida").eq("ativo", true).eq("tipo", "pedreira"),
    contar("usina"),
  ]);
  const falha = r.find((x) => x.error || x.count === null);
  if (falha) {
    logger.warn({ err: falha.error }, "[obra.pontos carregarContagemCamadas]");
    return null;
  }
  const [furos, jazidas, pedreiras, usinas] = r.map((x) => x.count as number);
  return { furos, jazidas, pedreiras, usinas };
}
