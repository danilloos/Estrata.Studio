/**
 * Normalização dos marcos do KMZ + relatório por linha (T-169 f2).
 *
 * Spec — SPECS-Pavicycle.studio.md §T-169-Malha §2 e §2.2.
 *   - `erro` bloqueia a linha (fica fora de `marcos`); um erro por linha — o
 *     primeiro encontrado — para o relatório não virar parede de texto.
 *   - `aviso` não bloqueia: a linha é gravada e o aviso só informa.
 * `linha` = posição do placemark no arquivo (1-based), que é o que o usuário
 * consegue achar no Google Earth.
 */
import { CAMPOS_OBRIGATORIOS, campoPorRotulo } from "./campos";
import type { PlacemarkBruto } from "./kml";
import { lerKm, lerNumero, lerRodovia, lerSimNao } from "./numeros";

export type CodigoProblema =
  | "obrigatorio_ausente"
  | "rodovia_ilegivel"
  | "uf_divergente"
  | "km_ilegivel"
  | "coincidente_sem_km"
  | "geometria_invalida"
  | "duplicado"
  | "endereco_conflitante"
  | "salto_km"
  | "espacamento_irregular"
  | "distancia_anomala"
  // Códigos do perfil de obras PER (T-169 f6, lib/domain/malha/obras.ts).
  | "km_final_antes_inicial"
  | "ano_ilegivel";

export interface ItemRelatorio {
  linha: number;
  nome: string;
  nivel: "erro" | "aviso";
  codigo: CodigoProblema;
  mensagem: string;
}

export interface MarcoNormalizado {
  linha: number;
  rodovia: string;
  uf: string;
  km: number;
  rodovia_coincidente: string | null;
  km_coincidente: number | null;
  lon: number;
  lat: number;
  atributos: Record<string, string | number | boolean>;
  extras: Record<string, string>;
}

export interface ResultadoNormalizacao {
  total: number;
  marcos: MarcoNormalizado[];
  relatorio: ItemRelatorio[];
}

/** Espaçamento nominal 100 m ± 10 m (§2.2), em km. */
const PASSO_MIN_KM = 0.09;
const PASSO_MAX_KM = 0.11;
/** Marco a mais disto do anterior (com numeração de 100 m) está mal posicionado. */
const DISTANCIA_MAX_M = 500;

const ROTULOS_OBRIGATORIOS = new Set(CAMPOS_OBRIGATORIOS.map((c) => c.rotulo));
const AUSENTE = /^\s*(—|-|)\s*$/;

type Leitura = { ok: MarcoNormalizado } | { erro: ItemRelatorio };

export function normalizarMarcos(placemarks: PlacemarkBruto[]): ResultadoNormalizacao {
  const relatorio: ItemRelatorio[] = [];
  const candidatos: MarcoNormalizado[] = [];

  placemarks.forEach((p, i) => {
    const r = lerMarco(p, i + 1);
    if ("erro" in r) relatorio.push(r.erro);
    else candidatos.push(r.ok);
  });

  const marcos = removerConflitos(candidatos, relatorio);
  relatorio.push(...avisosDeSequencia(marcos));
  relatorio.sort((a, b) => a.linha - b.linha);

  return { total: placemarks.length, marcos, relatorio };
}

function lerMarco(p: PlacemarkBruto, linha: number): Leitura {
  const erro = (codigo: CodigoProblema, mensagem: string): Leitura => ({
    erro: { linha, nome: p.nome, nivel: "erro", codigo, mensagem },
  });

  for (const campo of ["Rodovia", "UF"]) {
    if (AUSENTE.test(p.dados[campo] ?? "")) {
      return erro("obrigatorio_ausente", `Campo obrigatório ausente: ${campo}.`);
    }
  }

  const rod = lerRodovia(p.dados.Rodovia);
  if (!rod) {
    return erro("rodovia_ilegivel", `Rodovia "${p.dados.Rodovia}" fora do padrão "BR-116/BA".`);
  }
  if (p.dados.UF.trim().toUpperCase() !== rod.uf) {
    return erro("uf_divergente", `UF "${p.dados.UF}" diferente da UF da rodovia (${rod.uf}).`);
  }

  // Sem campo Km, a estaca vem do <name> do placemark ("422+500").
  const kmBruto = AUSENTE.test(p.dados.Km ?? "") ? p.nome : p.dados.Km;
  const km = lerKm(kmBruto);
  if (km === null) return erro("km_ilegivel", `Km "${kmBruto}" ilegível.`);

  let kmCoincidente: number | null = null;
  if (rod.coincidente) {
    kmCoincidente = lerKm(p.dados["Km coincidente"]);
    if (kmCoincidente === null) {
      return erro(
        "coincidente_sem_km",
        `Leito coincidente (${p.dados.Rodovia}) exige "Km coincidente" — km de concessão da ${rod.coincidente}.`
      );
    }
  }

  const { lon, lat } = p;
  if (
    p.geometria !== "Point" ||
    lon === null ||
    lat === null ||
    Math.abs(lon) > 180 ||
    Math.abs(lat) > 90
  ) {
    return erro("geometria_invalida", `Marco precisa ser um ponto com coordenada válida (veio: ${p.geometria ?? "sem geometria"}).`);
  }

  const { atributos, extras } = separarCampos(p.dados);
  return {
    ok: {
      linha,
      rodovia: rod.rodovia,
      uf: rod.uf,
      km,
      rodovia_coincidente: rod.coincidente,
      km_coincidente: kmCoincidente,
      lon,
      lat,
      atributos,
      extras,
    },
  };
}

/** Reconhecidos → `atributos` (chave canônica, tipado); o resto → `extras` verbatim. */
function separarCampos(dados: Record<string, string>) {
  const atributos: Record<string, string | number | boolean> = {};
  const extras: Record<string, string> = {};

  for (const [rotulo, valor] of Object.entries(dados)) {
    if (ROTULOS_OBRIGATORIOS.has(rotulo) || AUSENTE.test(valor)) continue;
    const campo = campoPorRotulo(rotulo);
    if (!campo) {
      extras[rotulo] = valor;
      continue;
    }
    const lido =
      campo.tipo === "numero" ? lerNumero(valor) : campo.tipo === "sim_nao" ? lerSimNao(valor) : valor;
    // Valor reconhecido mas ilegível não some: fica verbatim em extras.
    if (lido === null) extras[rotulo] = valor;
    else atributos[campo.chave] = lido;
  }
  return { atributos, extras };
}

const endereco = (rodovia: string, km: number) => `${rodovia}|${km}`;

/**
 * Principal repetido = `duplicado` (a 1ª ocorrência fica). Endereço
 * coincidente que colide com o principal de outro marco, ou com outro
 * coincidente, = `endereco_conflitante` no marco coincidente.
 */
function removerConflitos(candidatos: MarcoNormalizado[], relatorio: ItemRelatorio[]) {
  const principais = new Set<string>();
  const unicos: MarcoNormalizado[] = [];
  for (const m of candidatos) {
    const chave = endereco(m.rodovia, m.km);
    if (principais.has(chave)) {
      relatorio.push(problema(m, "erro", "duplicado", `${m.rodovia} km ${m.km} repetido no arquivo.`));
    } else {
      principais.add(chave);
      unicos.push(m);
    }
  }

  const coincidentes = new Set<string>();
  return unicos.filter((m) => {
    if (!m.rodovia_coincidente || m.km_coincidente === null) return true;
    const chave = endereco(m.rodovia_coincidente, m.km_coincidente);
    if (principais.has(chave) || coincidentes.has(chave)) {
      relatorio.push(
        problema(
          m,
          "erro",
          "endereco_conflitante",
          `${m.rodovia_coincidente} km ${m.km_coincidente} já é endereço de outro marco.`
        )
      );
      return false;
    }
    coincidentes.add(chave);
    return true;
  });
}

function avisosDeSequencia(marcos: MarcoNormalizado[]): ItemRelatorio[] {
  const porRodovia = new Map<string, MarcoNormalizado[]>();
  for (const m of marcos) {
    const lista = porRodovia.get(m.rodovia);
    if (lista) lista.push(m);
    else porRodovia.set(m.rodovia, [m]);
  }

  const avisos: ItemRelatorio[] = [];
  for (const lista of porRodovia.values()) {
    const ordenados = [...lista].sort((a, b) => a.km - b.km);
    ordenados.slice(1).forEach((b, i) => {
      const a = ordenados[i];
      const passo = Math.round((b.km - a.km) * 1000) / 1000;
      const ultimo = i === ordenados.length - 2;

      if (passo > PASSO_MAX_KM) {
        avisos.push(problema(b, "aviso", "salto_km", `Salto de numeração: km ${a.km} → ${b.km}.`));
        return;
      }
      // O último marco da rodovia pode ser curto (fim de trecho, ex. 428+930).
      if (passo < PASSO_MIN_KM && !ultimo) {
        avisos.push(
          problema(b, "aviso", "espacamento_irregular", `Marcos a ${Math.round(passo * 1000)} m de numeração (esperado 100 m).`)
        );
      }
      const metros = distanciaMetros(a, b);
      if (metros > DISTANCIA_MAX_M) {
        avisos.push(
          problema(b, "aviso", "distancia_anomala", `A ${Math.round(metros)} m do marco anterior (km ${a.km}).`)
        );
      }
    });
  }
  return avisos;
}

function problema(
  m: MarcoNormalizado,
  nivel: ItemRelatorio["nivel"],
  codigo: CodigoProblema,
  mensagem: string
): ItemRelatorio {
  return { linha: m.linha, nome: String(m.km), nivel, codigo, mensagem };
}

/** Haversine — suficiente para 100 m entre marcos. */
export function distanciaMetros(a: { lon: number; lat: number }, b: { lon: number; lat: number }): number {
  const R = 6_371_008.8;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
