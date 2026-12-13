/**
 * Candidatas de obra do KMZ PER + aviso "fora do lote" (T-169 f6).
 *
 * Spec — SPECS-Pavicycle.studio.md §T-169-Malha §6.2 e §6.3. Mesmo padrão de
 * `marcos.ts`/`particao.ts`: funções puras, rodam no navegador (prévia) e são
 * reutilizadas pelo servidor (badge na listagem). O servidor NÃO confia no
 * resultado da normalização — revalida com zod na rota de gravação.
 *
 * §6.3: o aviso "fora do lote" é derivado na leitura, nunca gravado — a mesma
 * faixa pode mudar de lote e o aviso acompanha sem migration.
 */
import type { ItemRelatorio } from "./marcos";
import type { PlacemarkBruto } from "./kml";
import { lerKm, lerNumero, lerRodovia } from "./numeros";
import type { FaixaLote } from "./particao";
import type { TipoObra } from "./tipos_obra";

const AUSENTE = /^\s*(—|-|)\s*$/;
/** CHECK da coluna `obra.ano_concessao` (mig 0082). */
const ANO_MAX = 50;

/** Rótulos do perfil PER §6.2 (consumidos); todo o resto vai verbatim p/ `origem_per`. */
const ROTULO_RODOVIA = "rodovia";
const ROTULO_KM_INICIAL = "km inicial (per)";
const ROTULO_KM_FINAL = "km final (per)";
const ROTULO_KM_REFERENCIAL = "km (referencial per)";
const ROTULO_SENTIDO = "sentido/tipo";
const ROTULO_ANO = "ano de concessão";

const chave = (rotulo: string) => rotulo.trim().toLowerCase();
const ROTULOS_CONSUMIDOS = new Set([
  chave(ROTULO_RODOVIA),
  chave(ROTULO_KM_INICIAL),
  chave(ROTULO_KM_FINAL),
  chave(ROTULO_KM_REFERENCIAL),
  chave(ROTULO_SENTIDO),
  chave(ROTULO_ANO),
]);

// ---------------------------------------------------------------------------
// §6.3 — foraDaFatia
// ---------------------------------------------------------------------------

export interface IntervaloFaixaObra {
  rodovia: string;
  km_inicial: number;
  km_final: number;
  /** Endereço alternativo do leito coincidente (§2.1) — cair no lote por
   * qualquer um dos dois endereços conta como dentro. */
  rodovia_coincidente?: string | null;
  km_coincidente_inicial?: number | null;
  km_coincidente_final?: number | null;
}

/**
 * União das faixas do lote na rodovia, com faixas encostadas fundidas (a obra
 * pode atravessar o limite entre duas faixas do MESMO lote sem estar fora).
 * Contenção fechada nos dois extremos: a faixa da obra ocupa até o km_final
 * dela inclusive — o mesmo critério do último marco em `particao.ts`.
 */
function cobertoPor(rodovia: string, kmIni: number, kmFim: number, faixas: readonly FaixaLote[]): boolean {
  const proprias = faixas
    .filter((f) => f.rodovia === rodovia)
    .sort((a, b) => a.km_inicial - b.km_inicial);

  const unidas: { km_inicial: number; km_final: number }[] = [];
  for (const f of proprias) {
    const ultima = unidas[unidas.length - 1];
    if (ultima && f.km_inicial <= ultima.km_final) {
      ultima.km_final = Math.max(ultima.km_final, f.km_final);
    } else {
      unidas.push({ km_inicial: f.km_inicial, km_final: f.km_final });
    }
  }
  return unidas.some((u) => kmIni >= u.km_inicial && kmFim <= u.km_final);
}

/** true = a faixa (ou trecho de obra) NÃO está contido nas faixas do lote. */
export function foraDaFatia(intervalo: IntervaloFaixaObra, faixasDoLote: readonly FaixaLote[]): boolean {
  if (cobertoPor(intervalo.rodovia, intervalo.km_inicial, intervalo.km_final, faixasDoLote)) {
    return false;
  }
  const { rodovia_coincidente, km_coincidente_inicial, km_coincidente_final } = intervalo;
  if (
    rodovia_coincidente &&
    km_coincidente_inicial !== null &&
    km_coincidente_inicial !== undefined &&
    km_coincidente_final !== null &&
    km_coincidente_final !== undefined
  ) {
    return !cobertoPor(rodovia_coincidente, km_coincidente_inicial, km_coincidente_final, faixasDoLote);
  }
  return true;
}

/**
 * §6.3 um nível abaixo: segmento (`trecho`) fora das faixas da SUA obra →
 * aviso "fora da obra". Mesma `foraDaFatia`, com `obra_faixa` no lugar das
 * faixas do lote. Trecho pontual (km_final null) vale como ponto no km inicial.
 */
export function segmentoForaDaObra(
  trecho: { rodovia: string; km_inicial: number; km_final: number | null },
  faixasDaObra: readonly { rodovia: string; km_inicial: number; km_final: number }[]
): boolean {
  return foraDaFatia(
    { rodovia: trecho.rodovia, km_inicial: trecho.km_inicial, km_final: trecho.km_final ?? trecho.km_inicial },
    faixasDaObra.map((f) => ({ ...f, lote: "obra" }))
  );
}

// ---------------------------------------------------------------------------
// §6.2 — candidatas do KMZ PER
// ---------------------------------------------------------------------------

export interface CandidataObra {
  linha: number;
  nome: string;
  rodovia: string;
  km_inicial: number;
  km_final: number;
  sentido: string | null;
  ano_concessao: number | null;
  /** Atributos do placemark não reconhecidos pelo perfil, verbatim. */
  origem_per: Record<string, string>;
}

export interface ResultadoCandidatas {
  total: number;
  candidatas: CandidataObra[];
  relatorio: ItemRelatorio[];
}

type Leitura = { ok: CandidataObra; avisos: ItemRelatorio[] } | { erro: ItemRelatorio };

/**
 * 1 placemark = 1 obra candidata com 1 faixa (§6.2). O tipo vem do nome do
 * arquivo confirmado pelo usuário e decide que campos de km ler: linha usa
 * "km inicial (PER)"/"km final (PER)"; ponto usa "km (referencial PER)" e
 * grava km_inicial = km_final. Um erro por linha — o primeiro encontrado.
 */
export function normalizarCandidatasObras(
  placemarks: PlacemarkBruto[],
  tipo: TipoObra
): ResultadoCandidatas {
  const relatorio: ItemRelatorio[] = [];
  const candidatas: CandidataObra[] = [];

  placemarks.forEach((p, i) => {
    const r = lerCandidata(p, i + 1, tipo);
    if ("erro" in r) relatorio.push(r.erro);
    else {
      candidatas.push(r.ok);
      relatorio.push(...r.avisos);
    }
  });

  relatorio.sort((a, b) => a.linha - b.linha);
  return { total: placemarks.length, candidatas, relatorio };
}

function lerCandidata(p: PlacemarkBruto, linha: number, tipo: TipoObra): Leitura {
  const erro = (codigo: ItemRelatorio["codigo"], mensagem: string): Leitura => ({
    erro: { linha, nome: p.nome, nivel: "erro", codigo, mensagem },
  });
  const aviso = (codigo: ItemRelatorio["codigo"], mensagem: string): ItemRelatorio => ({
    linha,
    nome: p.nome,
    nivel: "aviso",
    codigo,
    mensagem,
  });

  const nome = p.nome.trim();
  if (nome === "") return erro("obrigatorio_ausente", "Placemark sem nome — a obra precisa de um.");

  if (AUSENTE.test(p.dados.Rodovia ?? "")) {
    return erro("obrigatorio_ausente", "Campo obrigatório ausente: Rodovia.");
  }
  const rod = lerRodovia(p.dados.Rodovia);
  if (!rod) return erro("rodovia_ilegivel", `Rodovia "${p.dados.Rodovia}" fora do padrão "BR-116/BA".`);

  const porChave = new Map(Object.entries(p.dados).map(([r, v]) => [chave(r), v] as const));

  let km_inicial: number;
  let km_final: number;
  if (tipo.geometria === "ponto") {
    const bruto = porChave.get(ROTULO_KM_REFERENCIAL);
    if (bruto === undefined || AUSENTE.test(bruto)) {
      return erro("obrigatorio_ausente", "Campo obrigatório ausente: km (referencial PER).");
    }
    const km = lerKm(bruto);
    if (km === null) return erro("km_ilegivel", `Km "${bruto}" ilegível.`);
    km_inicial = km;
    km_final = km;
  } else {
    const brutoIni = porChave.get(ROTULO_KM_INICIAL);
    if (brutoIni === undefined || AUSENTE.test(brutoIni)) {
      return erro("obrigatorio_ausente", "Campo obrigatório ausente: km inicial (PER).");
    }
    km_inicial = lerKm(brutoIni) ?? NaN;
    if (Number.isNaN(km_inicial)) return erro("km_ilegivel", `Km inicial "${brutoIni}" ilegível.`);

    const brutoFim = porChave.get(ROTULO_KM_FINAL);
    if (brutoFim === undefined || AUSENTE.test(brutoFim)) {
      return erro("obrigatorio_ausente", "Campo obrigatório ausente: km final (PER).");
    }
    km_final = lerKm(brutoFim) ?? NaN;
    if (Number.isNaN(km_final)) return erro("km_ilegivel", `Km final "${brutoFim}" ilegível.`);

    if (km_final < km_inicial) {
      return erro("km_final_antes_inicial", `Km final (${km_final}) antes do inicial (${km_inicial}).`);
    }
  }

  const brutoAno = porChave.get(ROTULO_ANO);
  let ano_concessao: number | null = null;
  const origem_per_extra: Record<string, string> = {};
  if (brutoAno !== undefined && !AUSENTE.test(brutoAno)) {
    // Dado real do PER: "8º (set/2033-set/2034)" — ordinal do ano de
    // concessão + período. Extrai o 1º número; o texto completo (o intervalo
    // interessa) vai verbatim para `origem_per` sob o rótulo original.
    const ordinal = brutoAno.trim().match(/^(\d{1,2})\s*[ºo°]/i);
    const ano = ordinal ? Number(ordinal[1]) : lerNumero(brutoAno);
    if (ano === null || ano < 1 || ano > ANO_MAX) {
      return erro("ano_ilegivel", `Ano de concessão "${brutoAno}" ilegível (esperado 1 a ${ANO_MAX}).`);
    }
    ano_concessao = ano;
    if (brutoAno.trim() !== String(ano)) {
      const rotuloOriginal =
        Object.entries(p.dados).find(([r]) => chave(r) === ROTULO_ANO)?.[0] ?? "Ano de concessão";
      origem_per_extra[rotuloOriginal] = brutoAno;
    }
  }

  const sentidoBruto = porChave.get(ROTULO_SENTIDO);
  const sentido = sentidoBruto !== undefined && !AUSENTE.test(sentidoBruto) ? sentidoBruto : null;

  const origem_per: Record<string, string> = {
    ...origem_per_extra,
  };
  for (const [rotulo, valor] of Object.entries(p.dados)) {
    if (ROTULOS_CONSUMIDOS.has(chave(rotulo)) || AUSENTE.test(valor)) continue;
    origem_per[rotulo] = valor;
  }

  const avisos: ItemRelatorio[] = [];
  if (rod.coincidente) {
    // obra_faixa tem um endereço só; o par coincidente fica verbatim em origem_per.
    avisos.push(
      aviso(
        "endereco_conflitante",
        `Leito coincidente (${p.dados.Rodovia}): a faixa usa só o endereço principal ${rod.rodovia}.`
      )
    );
  }

  return {
    ok: {
      linha,
      nome,
      rodovia: rod.rodovia,
      km_inicial,
      km_final,
      sentido,
      ano_concessao,
      origem_per,
    },
    avisos,
  };
}

// ---------------------------------------------------------------------------
// §6.2 — lote sugerido
// ---------------------------------------------------------------------------

export interface LoteParaSugestao {
  id: string;
  codigo: string;
  faixas: readonly FaixaLote[];
}

/** Primeiro lote cuja faixa da rodovia contém o km — `[inicial, final)`. */
export function sugerirLote(
  rodovia: string,
  km: number,
  lotes: readonly LoteParaSugestao[]
): { id: string; codigo: string } | null {
  for (const lote of lotes) {
    const dentro = lote.faixas.some((f) => f.rodovia === rodovia && km >= f.km_inicial && km < f.km_final);
    if (dentro) return { id: lote.id, codigo: lote.codigo };
  }
  return null;
}
