/**
 * Apoio das guardas de termos proibidos (`referencias_cliente_ausentes`,
 * `referencias_terceiros_ausentes`, `ativos_terceiros_ausentes`).
 *
 * Os testes de guarda não podem publicar o que proíbem. Por isso a lista de termos
 * guarda só resumos: cada termo é `[fnv, palavras, sha256]`.
 *   - `sha256`: resumo do termo normalizado (sem acento, minúsculas, palavras separadas
 *     por um espaço único; pontuação e `_` separam palavras).
 *   - `palavras`: quantas palavras o termo tem (tamanho da janela).
 *   - `fnv`: resumo rápido da PRIMEIRA palavra; só filtra, para não calcular SHA-256
 *     em cada janela do repositório.
 * Para incluir um termo novo, calcule os dois resumos do texto normalizado e acrescente
 * a linha à lista; nunca escreva o termo por extenso no teste.
 */
import { createHash } from "node:crypto";

export type Termo = readonly [fnv: number, palavras: number, sha256: string];
export interface Achado {
  linha: number;
  /** Oito primeiros caracteres do resumo do termo achado. */
  termo: string;
}

export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

const PALAVRA = /[\p{L}\p{N}]+/gu;

/** Palavras do texto sem acento, na caixa original, com a linha (1-based) de cada uma. */
export function palavrasDe(texto: string): { orig: string[]; linha: number[] } {
  const limpo = texto.normalize("NFD").replace(/\p{M}/gu, "");
  const orig: string[] = [];
  const linha: number[] = [];
  let atual = 1;
  let ate = 0;
  for (const m of limpo.matchAll(PALAVRA)) {
    const ini = m.index ?? 0;
    for (let k = limpo.indexOf("\n", ate); k !== -1 && k < ini; k = limpo.indexOf("\n", k + 1)) atual++;
    ate = ini;
    orig.push(m[0]);
    linha.push(atual);
  }
  return { orig, linha };
}

const indices = new WeakMap<readonly Termo[], Map<number, Termo[]>>();
function indiceDe(termos: readonly Termo[]): Map<number, Termo[]> {
  let idx = indices.get(termos);
  if (!idx) {
    idx = new Map();
    for (const t of termos) idx.set(t[0], [...(idx.get(t[0]) ?? []), t]);
    indices.set(termos, idx);
  }
  return idx;
}

/**
 * Janelas de palavras do texto cujo resumo está em `termos`.
 * `caso = true` compara na caixa original (sigla que só vale em maiúsculas).
 */
export function acharTermos(
  p: { orig: string[]; linha: number[] },
  termos: readonly Termo[],
  caso = false,
): Achado[] {
  const idx = indiceDe(termos);
  const palavras = caso ? p.orig : p.orig.map((w) => w.toLowerCase());
  const achados: Achado[] = [];
  for (let i = 0; i < palavras.length; i++) {
    const candidatos = idx.get(fnv1a(palavras[i]));
    if (!candidatos) continue;
    for (const [, n, h] of candidatos) {
      if (i + n > palavras.length) continue;
      if (sha256(palavras.slice(i, i + n).join(" ")) === h) achados.push({ linha: p.linha[i], termo: h.slice(0, 8) });
    }
  }
  return achados;
}

export const resumoDe = (s: string): string => sha256(s).slice(0, 8);
