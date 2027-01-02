/**
 * Só o texto de um PDF, com `pdfjs-dist` (Mozilla, Apache-2.0). Nada é desenhado, nada é executado e nada vem de fora:
 * sem `eval`, sem JavaScript do PDF, sem fontes, mapas de caracteres ou worker buscados por endereço (o código do
 * worker do pdf.js é carregado como módulo, na mesma thread: esta função já roda dentro de uma thread própria).
 *
 * Saída: uma linha por "\n" (itens de texto na mesma altura) e, dentro da linha, células separadas por "\t" quando há um
 * vão maior que uma letra entre dois trechos. É o formato que `lerNfeDanfe` espera.
 */

/** Acima disso o PDF não é aberto: uma nota não tem tantas folhas e o tempo de leitura cresce com elas. */
export const PDF_MAX_PAGINAS = 30;
/** Teto de texto lido, por segurança (um DANFE tem poucos milhares de caracteres). */
const TEXTO_MAX = 300_000;

export type TextoPdf = { ok: true; texto: string } | { ok: false; motivo: "senha" | "paginas" | "invalido" };

interface Trecho {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

const eTrecho = (x: unknown): x is Trecho => typeof x === "object" && x !== null && typeof (x as { str?: unknown }).str === "string";

export async function extrairTextoPdf(bytes: Uint8Array): Promise<TextoPdf> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // Registra o código do worker como módulo: sem isto o pdf.js tenta abri-lo por endereço.
  // @ts-expect-error o arquivo do worker não traz declaração de tipos
  await import("pdfjs-dist/legacy/build/pdf.worker.mjs");

  const tarefa = pdfjs.getDocument({
    data: new Uint8Array(bytes), // o pdf.js toma posse do buffer; a cópia preserva os bytes de quem chamou
    useWorkerFetch: false,
    disableFontFace: true,
    useSystemFonts: false,
    enableXfa: false,
    disableAutoFetch: true,
    disableStream: true,
    stopAtErrors: false,
    verbosity: 0,
  });
  try {
    let doc;
    try {
      doc = await tarefa.promise;
    } catch (e) {
      return { ok: false, motivo: (e as { name?: string })?.name === "PasswordException" ? "senha" : "invalido" };
    }
    if (doc.numPages > PDF_MAX_PAGINAS) return { ok: false, motivo: "paginas" };

    let texto = "";
    for (let n = 1; n <= doc.numPages && texto.length < TEXTO_MAX; n++) {
      let itens: unknown[];
      try {
        itens = (await (await doc.getPage(n)).getTextContent()).items;
      } catch {
        continue; // página que não abre: o que vier das outras ainda vale
      }
      texto += `${linhas(itens.filter(eTrecho))}\n`;
    }
    return { ok: true, texto: texto.slice(0, TEXTO_MAX) };
  } finally {
    await tarefa.destroy();
  }
}

/** Junta os trechos de uma página em linhas: nova linha quando a altura muda; "\t" quando há vão largo na mesma linha. */
function linhas(itens: Trecho[]): string {
  let saida = "";
  let anterior: Trecho | null = null;
  let espaco = false;
  for (const t of itens) {
    if (t.str.trim() === "") {
      espaco = true;
      continue;
    }
    if (anterior === null) {
      saida = t.str;
    } else {
      const mudouLinha = Math.abs(t.transform[5] - anterior.transform[5]) > Math.max(1, anterior.height * 0.4);
      if (mudouLinha) {
        saida += `\n${t.str}`;
      } else {
        const vao = t.transform[4] - (anterior.transform[4] + anterior.width);
        const h = Math.max(anterior.height, 1);
        saida += (vao > h * 0.8 ? "\t" : vao > h * 0.1 || espaco ? " " : "") + t.str;
      }
    }
    anterior = t;
    espaco = false;
  }
  return saida;
}
