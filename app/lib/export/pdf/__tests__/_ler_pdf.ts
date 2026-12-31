/** Leitura do PDF gerado, para os testes: texto e posição de cada peça, com a fonte embutida decodificada pelo mapa `ToUnicode`. */
import { inflateSync } from "node:zlib";

export interface Peca { readonly texto: string; readonly x: number; readonly y: number }

function descomprimir(bruto: string, ini: number): string | null {
  const fim = bruto.indexOf("endstream", ini);
  if (fim < 0) return null;
  try {
    return inflateSync(Buffer.from(bruto.slice(ini, fim), "latin1")).toString("latin1");
  } catch {
    return null; // imagem ou fluxo sem Flate
  }
}

const utf16 = (hex: string) => (hex.match(/.{4}/g) ?? []).map((h) => String.fromCharCode(parseInt(h, 16))).join("");

/** Nome da fonte na página (`F1`) → letra de cada código de dois bytes. */
function letras(bruto: string): Map<string, Map<string, string>> {
  const fontes = new Map<string, Map<string, string>>();
  for (const [, nome, id] of bruto.matchAll(/\/(F\d+) (\d+) 0 R/g)) {
    if (fontes.has(nome)) continue;
    const obj = bruto.indexOf(`\n${id} 0 obj`);
    const uni = /\/ToUnicode (\d+) 0 R/.exec(bruto.slice(obj, bruto.indexOf("endobj", obj)))?.[1];
    if (!uni) continue;
    const alvo = bruto.indexOf(`\n${uni} 0 obj`);
    const cmap = descomprimir(bruto, bruto.indexOf("stream", alvo) + "stream\n".length) ?? "";
    const mapa = new Map<string, string>();
    for (const [, de, lista] of cmap.matchAll(/<([0-9a-fA-F]{4})> <[0-9a-fA-F]{4}> \[([^\]]*)\]/g)) {
      [...lista.matchAll(/<([0-9a-fA-F]*)>/g)].forEach((h, i) => mapa.set((parseInt(de, 16) + i).toString(16).padStart(4, "0"), utf16(h[1])));
    }
    fontes.set(nome, mapa);
  }
  return fontes;
}

/** Textos de cada página, um por linha desenhada, com a posição (origem no canto inferior esquerdo). */
export function lerPaginas(pdf: Buffer): Peca[][] {
  const bruto = pdf.toString("latin1");
  const fontes = letras(bruto);
  const saida: Peca[][] = [];
  const vezes = (a: number[], b: number[]) => [
    a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
  ];
  for (const m of bruto.matchAll(/stream\r?\n/g)) {
    const fluxo = descomprimir(bruto, m.index + m[0].length);
    if (!fluxo || !/\bT[jJ]\b/.test(fluxo)) continue;
    const pecas: Peca[] = [];
    const pilha: number[][] = [];
    let ctm = [1, 0, 0, 1, 0, 0];
    let tm = ctm;
    let fonte: Map<string, string> | undefined;
    for (const linha of fluxo.split("\n")) {
      if (linha === "q") pilha.push(ctm);
      else if (linha === "Q") ctm = pilha.pop() ?? ctm;
      else if (/ cm$/.test(linha)) ctm = vezes(linha.split(" ").slice(0, 6).map(Number), ctm);
      else if (/ Tm$/.test(linha)) tm = linha.split(" ").slice(0, 6).map(Number);
      else if (/ Tf$/.test(linha)) fonte = fontes.get(/\/(F\d+)/.exec(linha)?.[1] ?? "");
      else if (/T[jJ]$/.test(linha)) {
        const hex = [...linha.matchAll(/<([0-9a-fA-F]*)>/g)].map((h) => h[1]).join("");
        const texto = fonte ? (hex.match(/.{4}/g) ?? []).map((c) => fonte!.get(c.toLowerCase()) ?? "�").join("") : Buffer.from(hex, "hex").toString("latin1");
        const p = vezes(tm, ctm);
        pecas.push({ texto, x: p[4], y: p[5] });
      }
    }
    saida.push(pecas);
  }
  return saida;
}

/** Famílias embutidas ou citadas no arquivo. */
export const fontesDoPdf = (pdf: Buffer) => [...new Set([...pdf.toString("latin1").matchAll(/\/BaseFont \/(?:[A-Z]{6}\+)?([\w-]+)/g)].map((m) => m[1]))];
