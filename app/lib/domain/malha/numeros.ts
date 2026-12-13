/**
 * Leitura dos valores textuais do KMZ de malha (T-169 f2).
 *
 * Spec — SPECS-Pavicycle.studio.md §T-169-Malha §2. Achados no KMZ real da
 * concessão: vírgula decimal ("83,900"), unidade embutida ("614,7 m"), "—" como
 * ausente, estaca "422+500" no <name>. Tudo aqui é puro e devolve `null` para
 * ausente OU ilegível — quem decide se isso é erro é o chamador (marcos.ts).
 */

const AUSENTE = /^\s*(—|-|)\s*$/;

function arredondar3(x: number): number {
  return Math.round(x * 1000) / 1000;
}

/**
 * "83,900" · "83.900" · "614,7 m" · "1.234,5". Com ponto E vírgula, o ponto é
 * separador de milhar (convenção pt-BR); só com ponto, é decimal ("83.900" é
 * km 83,9 — o KMZ nunca escreve km com milhar).
 */
export function lerNumero(valor: string | undefined): number | null {
  if (valor === undefined || AUSENTE.test(valor)) return null;
  const m = valor.trim().match(/^(-?[\d.,]+)\s*[A-Za-zµ²³%]*$/);
  if (!m) return null;
  let s = m[1];
  if (s.includes(".") && s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Km de concessão: estaca "422+500" ou número. Negativo é ilegível. */
export function lerKm(valor: string | undefined): number | null {
  if (valor === undefined) return null;
  const estaca = valor.trim().match(/^(\d+)\s*\+\s*(\d{1,3})$/);
  if (estaca) return arredondar3(Number(estaca[1]) + Number(estaca[2]) / 1000);
  const n = lerNumero(valor);
  return n === null || n < 0 ? null : arredondar3(n);
}

export function lerSimNao(valor: string | undefined): boolean | null {
  const v = valor?.trim().toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
  if (v === "sim") return true;
  if (v === "nao") return false;
  return null;
}

export interface RodoviaLida {
  /** "BR-116/BA" — rodovia + UF é a identidade (o km reinicia na divisa). */
  rodovia: string;
  uf: string;
  /** Segundo endereço do leito coincidente ("A+B/UF" → "B/UF"), §2.1. */
  coincidente: string | null;
}

export function lerRodovia(valor: string | undefined): RodoviaLida | null {
  const m = valor?.trim().match(/^(.+)\/([A-Za-z]{2})$/);
  if (!m) return null;
  const partes = m[1].split("+").map((p) => p.trim());
  if (partes.length > 2 || partes.some((p) => p === "")) return null;
  const uf = m[2].toUpperCase();
  return {
    rodovia: `${partes[0]}/${uf}`,
    uf,
    coincidente: partes[1] ? `${partes[1]}/${uf}` : null,
  };
}
