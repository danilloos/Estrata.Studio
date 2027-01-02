import { createHash } from "node:crypto";
import { detectarMimeArquivo, MIME_XML } from "@/lib/anexo/tipo";
import { lerNfeDanfe } from "@/lib/domain/nfe/danfe";
import type { NotaLida } from "@/lib/domain/nfe/tipos";
import { lerNfeXml, MSG_XML_NAO_UTF8 } from "@/lib/domain/nfe/xml";
import { extrairTextoPdf, PDF_MAX_PAGINAS } from "./pdf_texto";

export { PDF_MAX_PAGINAS };

/**
 * Leitura de um arquivo de nota fiscal (XML ou PDF do DANFE). Nada é gravado. É o trecho que gasta CPU: roda dentro de uma
 * thread própria (`leitura.worker.ts`, chamada por `lerNoWorker` em `leitura_worker.ts`, que também limita o tempo).
 * Quem chama de fora (ação do servidor) usa `lerNoWorker`. O resultado é só dado (passa por structured clone).
 */

export const XML_MAX_BYTES = 1_048_576; // 1 MB
export const PDF_MAX_BYTES = 8 * 1_048_576; // 8 MB

export type LeituraArquivo =
  | { ok: true; tipo: "xml" | "pdf"; nota: NotaLida; hash: string; soImagem: boolean }
  | { ok: false; erro: string };

const MSG_TIPO = "O arquivo não é PDF nem XML. Envie o XML da nota ou o PDF do DANFE.";
const MSG_PDF_QUEBRADO = "Não foi possível abrir o PDF: o arquivo está corrompido.";

/**
 * O tipo sai do conteúdo, nunca do nome. `soImagem` = nada foi lido do arquivo (PDF sem texto, com senha ou com páginas
 * demais): a nota volta vazia, com todos os campos em `camposNaoLidos`, para a pessoa preencher à mão, e o arquivo segue
 * valendo como original. PDF quebrado, sem chave de acesso válida ou de outro modelo é recusado com frase clara.
 */
export async function lerArquivoNfe(bytes: Buffer | Uint8Array, nome: string): Promise<LeituraArquivo> {
  if (bytes.length === 0) return { ok: false, erro: "O arquivo está vazio." };
  const mime = detectarMimeArquivo(bytes.subarray(0, 16), nome, true);
  if (mime !== "application/pdf" && mime !== MIME_XML) return { ok: false, erro: MSG_TIPO };
  const tipo = mime === MIME_XML ? "xml" : "pdf";
  if (tipo === "xml" && bytes.length > XML_MAX_BYTES) return { ok: false, erro: "O XML passa de 1 MB. Confira se é mesmo o XML de uma nota." };
  if (tipo === "pdf" && bytes.length > PDF_MAX_BYTES) return { ok: false, erro: "O PDF passa de 8 MB. Envie o XML da nota ou um PDF menor." };
  const hash = createHash("sha256").update(bytes).digest("hex");

  if (tipo === "xml") {
    let xml: string;
    try {
      xml = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return { ok: false, erro: MSG_XML_NAO_UTF8 };
    }
    const r = lerNfeXml(xml);
    return r.ok ? { ok: true, tipo, nota: r.nota, hash, soImagem: false } : { ok: false, erro: r.erro };
  }

  let texto;
  try {
    texto = await extrairTextoPdf(bytes);
  } catch {
    return { ok: false, erro: MSG_PDF_QUEBRADO };
  }
  if (!texto.ok && texto.motivo === "invalido") return { ok: false, erro: MSG_PDF_QUEBRADO };
  // Com senha, com páginas demais ou sem texto (só imagem): a pessoa preenche à mão; o arquivo fica guardado.
  if (!texto.ok || texto.texto.replace(/\s/g, "").length < 10) {
    return { ok: true, tipo, nota: lerNfeDanfe(""), hash, soImagem: true };
  }
  const nota = lerNfeDanfe(texto.texto);
  if (nota.cabecalho.chave_acesso === "") {
    return {
      ok: false,
      erro: "Não achei neste PDF a chave de acesso da nota (44 dígitos, com dígito verificador correto). Confira se é o DANFE da NF-e ou envie o XML.",
    };
  }
  if (nota.cabecalho.modelo !== "55") {
    return { ok: false, erro: `A chave de acesso é de modelo ${nota.cabecalho.modelo}; só aceitamos NF-e modelo 55.` };
  }
  return { ok: true, tipo, nota, hash, soImagem: false };
}
