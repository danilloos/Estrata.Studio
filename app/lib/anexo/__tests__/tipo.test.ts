import { describe, expect, it } from "vitest";
import { detectarMimeArquivo, fotoComMimeReal } from "../tipo";

const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0)]);
const texto = (s: string) => new TextEncoder().encode(s.padEnd(16, " "));

describe("detectarMimeArquivo (T-172 f2)", () => {
  it("reconhece PDF pela assinatura %PDF", () => {
    expect(detectarMimeArquivo(texto("%PDF-1.7"), "laudo.pdf")).toBe("application/pdf");
  });

  it("reconhece PNG, JPEG e WEBP pelo conteúdo", () => {
    expect(detectarMimeArquivo(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), "a.png")).toBe("image/png");
    expect(detectarMimeArquivo(bytes(0xff, 0xd8, 0xff, 0xe0), "a.jpg")).toBe("image/jpeg");
    expect(detectarMimeArquivo(texto("RIFF\u0000\u0000\u0000\u0000WEBP"), "a.webp")).toBe("image/webp");
  });

  it("ZIP só passa como docx/xlsx pela extensão", () => {
    const zip = bytes(0x50, 0x4b, 0x03, 0x04);
    expect(detectarMimeArquivo(zip, "relatorio.DOCX")).toBe(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    );
    expect(detectarMimeArquivo(zip, "planilha.xlsx")).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    expect(detectarMimeArquivo(zip, "pacote.zip")).toBeNull();
  });

  it("recusa HTML disfarçado de PDF (o nome não decide o tipo)", () => {
    expect(detectarMimeArquivo(texto("<html><script>"), "laudo.pdf")).toBeNull();
  });

  it("recusa arquivo vazio ou curto demais", () => {
    expect(detectarMimeArquivo(new Uint8Array(), "a.pdf")).toBeNull();
    expect(detectarMimeArquivo(new Uint8Array([0x25, 0x50]), "a.pdf")).toBeNull();
  });
});

// XML só é reconhecido quando quem chama pede (terceiro argumento): os outros usos seguem recusando XML.
describe("detectarMimeArquivo: XML (nota fiscal)", () => {
  const xml = (s: string) => new TextEncoder().encode(s.padEnd(16, " "));

  it("reconhece XML com prólogo, com raiz de NF-e e com BOM, só quando pedido", () => {
    expect(detectarMimeArquivo(xml('<?xml version="1.0"?>'), "nota.xml", true)).toBe("application/xml");
    expect(detectarMimeArquivo(xml("<nfeProc versao="), "nota.xml", true)).toBe("application/xml");
    expect(detectarMimeArquivo(xml("<NFe xmlns="), "nota.xml", true)).toBe("application/xml");
    const comBom = new Uint8Array([0xef, 0xbb, 0xbf, ...xml("\n <?xml version")]);
    expect(detectarMimeArquivo(comBom, "nota.xml", true)).toBe("application/xml");
  });

  it("sem o pedido, XML segue recusado (resultado antigo)", () => {
    expect(detectarMimeArquivo(xml('<?xml version="1.0"?>'), "nota.xml")).toBeNull();
    expect(detectarMimeArquivo(xml("<nfeProc versao="), "nota.xml", false)).toBeNull();
  });

  it("o nome não decide: HTML com nome .xml e texto solto seguem recusados", () => {
    expect(detectarMimeArquivo(xml("<html><script>"), "nota.xml", true)).toBeNull();
    expect(detectarMimeArquivo(xml("nota fiscal em texto"), "nota.xml", true)).toBeNull();
  });

  it("PDF e imagem continuam com o mesmo resultado quando o XML é pedido", () => {
    expect(detectarMimeArquivo(xml("%PDF-1.7"), "a.xml", true)).toBe("application/pdf");
    expect(detectarMimeArquivo(bytes(0xff, 0xd8, 0xff, 0xe0), "a.jpg", true)).toBe("image/jpeg");
  });
});

// T-214 A-02 — foto: o tipo vem do conteúdo, nunca do `file.type` do browser.
describe("fotoComMimeReal", () => {
  const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
  const arquivo = (conteudo: BlobPart, nome: string, type: string) =>
    new File([conteudo], nome, { type });

  it("PNG de verdade com type mentindo vira image/png", async () => {
    const r = await fotoComMimeReal(arquivo(new Uint8Array(PNG), "a.png", "image/svg+xml"));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.file.type).toBe("image/png");
      expect(r.file.name).toBe("a.png");
      expect(r.file.size).toBe(PNG.length);
    }
  });

  it("SVG declarado como imagem é recusado", async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
    const r = await fotoComMimeReal(arquivo(svg, "x.svg", "image/svg+xml"));
    expect(r).toEqual({ ok: false, error: "Apenas fotos PNG, JPEG ou WEBP são aceitas." });
  });

  it("PDF e HTML com type image/* são recusados", async () => {
    const pdf = await fotoComMimeReal(arquivo("%PDF-1.7 .........", "a.jpg", "image/jpeg"));
    const html = await fotoComMimeReal(arquivo("<html><body>x</body></html>", "a.png", "image/png"));
    expect(pdf.ok).toBe(false);
    expect(html.ok).toBe(false);
  });

  it("aceita JPEG e WEBP", async () => {
    const jpg = await fotoComMimeReal(arquivo(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]), "a.jpg", ""));
    const webp = await fotoComMimeReal(arquivo("RIFF\u0000\u0000\u0000\u0000WEBP", "a.webp", ""));
    expect(jpg.ok && jpg.file.type).toBe("image/jpeg");
    expect(webp.ok && webp.file.type).toBe("image/webp");
  });
});
