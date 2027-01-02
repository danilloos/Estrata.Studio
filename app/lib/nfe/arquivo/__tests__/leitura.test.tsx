// @vitest-environment node
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { montarChave, nfeXml } from "@/lib/domain/nfe/__tests__/exemplo";
import { lerArquivoNfe, PDF_MAX_BYTES, PDF_MAX_PAGINAS, XML_MAX_BYTES } from "../leitura";
import { CHAVE, pdfDanfe, pdfPaginas, pdfSemChave, pdfSoImagem } from "./pdf_exemplo";

const enc = (s: string) => Buffer.from(s, "utf8");

describe("lerArquivoNfe: PDF com texto", () => {
  it("lê o DANFE: tipo pelo conteúdo, nota, hash e soImagem falso", async () => {
    const bytes = await pdfDanfe();
    const r = await lerArquivoNfe(bytes, "nota.pdf");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tipo).toBe("pdf");
    expect(r.soImagem).toBe(false);
    expect(r.hash).toBe(createHash("sha256").update(bytes).digest("hex"));
    expect(r.nota.cabecalho).toMatchObject({
      chave_acesso: CHAVE,
      numero: "1234",
      serie: "1",
      modelo: "55",
      data_nf: "2026-12-15",
      natureza_operacao: "Venda de producao do estabelecimento",
      quantidade_t: "30.5",
      homologacao: false,
    });
    expect(r.nota.emitente).toEqual({ emitente_cnpj: "11222333000181", emitente_nome: "DISTRIBUIDORA EXEMPLO DE LIGANTES LTDA" });
    expect(r.nota.totais).toMatchObject({ valor_produtos: "91500.00", valor_frete: "1500.00", valor_total: "91500.00", valor_icms_st: "12.34" });
    expect(r.nota.transporte).toMatchObject({ frete_modalidade: "0 - Remetente (CIF)", transportador_documento: "11444777000161", veiculo_placa: "ABC1D23", peso_bruto_kg: "45000.000" });
    expect(r.nota.itens).toHaveLength(1);
    expect(r.nota.itens[0]).toMatchObject({ codigo: "CAP5070", unidade: "T", quantidade: "30.5000", valor_unitario: "3000.0000", valor_total: "91500.00" });
    expect(r.nota.camposNaoLidos).toEqual([]);
  });

  it("o tipo vem do conteúdo, não do nome", async () => {
    const r = await lerArquivoNfe(await pdfDanfe(), "nota.xml");
    expect(r.ok && r.tipo).toBe("pdf");
  });

  it("mesmo arquivo dá o mesmo hash; arquivo diferente dá outro", async () => {
    const a = await pdfDanfe();
    const r1 = await lerArquivoNfe(a, "a.pdf");
    const r2 = await lerArquivoNfe(Buffer.from(a), "outro-nome.pdf");
    const r3 = await lerArquivoNfe(await pdfDanfe({ item: { cod: "X", desc: "Outro", un: "T", qtd: "1,0000", vun: "10,0000", vtot: "10,00" } }), "a.pdf");
    expect(r1.ok && r2.ok && r3.ok).toBe(true);
    if (r1.ok && r2.ok && r3.ok) {
      expect(r1.hash).toBe(r2.hash);
      expect(r1.hash).not.toBe(r3.hash);
      expect(r1.hash).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("não altera os bytes recebidos", async () => {
    const bytes = await pdfDanfe();
    const antes = createHash("sha256").update(bytes).digest("hex");
    await lerArquivoNfe(bytes, "a.pdf");
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(antes);
  });

  it("quantidade em kg vira tonelada; quantidade com ponto decimal também é lida", async () => {
    const kg = await lerArquivoNfe(await pdfDanfe({ item: { cod: "A", desc: "Ligante", un: "KG", qtd: "30.500,000", vun: "3,0000", vtot: "91.500,00" } }), "a.pdf");
    expect(kg.ok && kg.nota.cabecalho.quantidade_t).toBe("30.5");
    const ponto = await lerArquivoNfe(await pdfDanfe({ item: { cod: "A", desc: "Ligante", un: "T", qtd: "30.5000", vun: "3000.0000", vtot: "91500.00" } }), "a.pdf");
    expect(ponto.ok && ponto.nota.cabecalho.quantidade_t).toBe("30.5");
    expect(ponto.ok && ponto.nota.itens[0].valor_total).toBe("91500.00");
  });

  it("DANFE de homologação é marcado", async () => {
    const r = await lerArquivoNfe(await pdfDanfe({ homologacao: true }), "a.pdf");
    expect(r.ok && r.nota.cabecalho.homologacao).toBe(true);
  });

  it("PDF com texto mas sem chave de acesso: recusa com frase clara", async () => {
    const r = await lerArquivoNfe(await pdfSemChave(), "boleto.pdf");
    expect(r).toEqual({ ok: false, erro: expect.stringMatching(/chave de acesso/) });
  });

  it("chave de NFC-e (modelo 65): recusa", async () => {
    const r = await lerArquivoNfe(await pdfDanfe({ chave: montarChave({ mod: "65" }) }), "a.pdf");
    expect(r).toEqual({ ok: false, erro: expect.stringMatching(/modelo 65|NFC-e/) });
  });
});

describe("lerArquivoNfe: PDF que não dá para ler (preencher à mão)", () => {
  it("PDF só de imagem: ok, soImagem, nota vazia com os campos avisados", async () => {
    const bytes = await pdfSoImagem();
    const r = await lerArquivoNfe(bytes, "scan.pdf");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tipo).toBe("pdf");
    expect(r.soImagem).toBe(true);
    expect(r.hash).toBe(createHash("sha256").update(bytes).digest("hex"));
    expect(r.nota.cabecalho.chave_acesso).toBe("");
    expect(r.nota.itens).toEqual([]);
    expect(r.nota.camposNaoLidos).toEqual(expect.arrayContaining(["chave_acesso", "numero", "data_nf", "emitente_cnpj", "quantidade_t", "valor_total", "itens"]));
  });

  it("PDF com senha: mesma saída de preencher à mão", async () => {
    const r = await lerArquivoNfe(await pdfDanfe({ senha: "segredo-de-teste" }), "a.pdf");
    expect(r.ok && r.soImagem).toBe(true);
    expect(r.ok && r.nota.cabecalho.chave_acesso).toBe("");
  });

  it("PDF com páginas demais: mesma saída de preencher à mão, sem ler o texto", async () => {
    const r = await lerArquivoNfe(await pdfPaginas(PDF_MAX_PAGINAS + 1), "grande.pdf");
    expect(r.ok && r.soImagem).toBe(true);
  });

  it("PDF com o limite de páginas exato ainda é aberto (e recusado por não ter chave)", async () => {
    const r = await lerArquivoNfe(await pdfPaginas(PDF_MAX_PAGINAS), "limite.pdf");
    expect(r.ok).toBe(false);
  });

  it("PDF quebrado: recusa com frase clara", async () => {
    const r = await lerArquivoNfe(enc("%PDF-1.7\nisto nao e um pdf de verdade\n%%EOF"), "a.pdf");
    expect(r).toEqual({ ok: false, erro: expect.stringMatching(/corrompid|não foi possível abrir/i) });
  });
});

describe("lerArquivoNfe: XML", () => {
  it("XML passa pelo mesmo ponto de entrada: tipo xml, nota, hash, soImagem falso", async () => {
    const bytes = enc(nfeXml());
    const r = await lerArquivoNfe(bytes, "nota.xml");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tipo).toBe("xml");
    expect(r.soImagem).toBe(false);
    expect(r.hash).toBe(createHash("sha256").update(bytes).digest("hex"));
    expect(r.nota.cabecalho).toMatchObject({ chave_acesso: montarChave(), numero: "1234", quantidade_t: "30.5", autorizada: true });
  });

  it("o nome não decide: XML com nome .pdf é lido como XML", async () => {
    const r = await lerArquivoNfe(enc(nfeXml()), "nota.pdf");
    expect(r.ok && r.tipo).toBe("xml");
  });

  it("XML sem prólogo, começando na raiz, também é reconhecido", async () => {
    const r = await lerArquivoNfe(enc(nfeXml({ cStat: false }).replace(/^<\?xml[^>]*\?>/, "")), "nota.xml");
    expect(r.ok && r.tipo).toBe("xml");
  });

  it("XML hostil (DOCTYPE com entidade) é recusado com a frase do leitor de XML", async () => {
    const xml = nfeXml().replace("?>", '?><!DOCTYPE a [<!ENTITY x "y">]>');
    const r = await lerArquivoNfe(enc(xml), "nota.xml");
    expect(r.ok).toBe(false);
  });

  it("XML de outra coisa (evento de cancelamento) é recusado", async () => {
    const r = await lerArquivoNfe(enc('<?xml version="1.0" encoding="UTF-8"?><procEventoNFe versao="1.00"><evento/></procEventoNFe>'), "e.xml");
    expect(r.ok).toBe(false);
  });

  it("XML em Latin-1 sem declaração de codificação é recusado, em vez de gravar acento quebrado", async () => {
    const xml = nfeXml({ cStat: false }).replace(/^<\?xml[^>]*\?>/, "").replace("Venda de producao", "Venda de produção");
    const r = await lerArquivoNfe(Buffer.from(xml, "latin1"), "nota.xml");
    expect(r).toEqual({
      ok: false,
      erro: "O XML não está em UTF-8. Envie o arquivo original baixado do emissor ou do portal.",
    });
  });

  it("XML em UTF-8 com acento segue valendo", async () => {
    const xml = nfeXml().replace("Venda de producao", "Venda de produção");
    const r = await lerArquivoNfe(enc(xml), "nota.xml");
    expect(r.ok && r.nota.cabecalho.natureza_operacao).toBe("Venda de produção do estabelecimento");
  });

  it("XML acima de 1 MB é recusado antes de ler", async () => {
    const r = await lerArquivoNfe(enc(`<?xml version="1.0"?><a>${"x".repeat(XML_MAX_BYTES)}</a>`), "grande.xml");
    expect(r).toEqual({ ok: false, erro: expect.stringMatching(/1 MB/) });
  });
});

describe("lerArquivoNfe: arquivo que não serve", () => {
  it("texto qualquer, HTML e arquivo de planilha: nem PDF nem XML", async () => {
    for (const [bytes, nome] of [
      [enc("nota fiscal em texto"), "nota.pdf"],
      [enc("<html><script>alert(1)</script></html>"), "nota.xml"],
      [Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), "nota.xlsx"],
    ] as const) {
      const r = await lerArquivoNfe(bytes, nome);
      expect(r).toEqual({ ok: false, erro: expect.stringMatching(/PDF nem XML/) });
    }
  });

  it("arquivo vazio", async () => {
    expect(await lerArquivoNfe(Buffer.alloc(0), "a.pdf")).toEqual({ ok: false, erro: expect.stringMatching(/vazio/) });
  });

  it("PDF acima de 8 MB é recusado sem abrir", async () => {
    const grande = Buffer.concat([enc("%PDF-1.7\n"), Buffer.alloc(PDF_MAX_BYTES)]);
    const r = await lerArquivoNfe(grande, "grande.pdf");
    expect(r).toEqual({ ok: false, erro: expect.stringMatching(/8 MB/) });
  });

  it("a leitura do PDF não busca nada de fora (sem rede)", async () => {
    const fetchEspiao = vi.spyOn(globalThis, "fetch");
    await lerArquivoNfe(await pdfDanfe(), "a.pdf");
    expect(fetchEspiao).not.toHaveBeenCalled();
    fetchEspiao.mockRestore();
  });
});
