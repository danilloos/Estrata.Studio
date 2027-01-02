// PDFs de exemplo INVENTADOS para os testes, gerados na hora com @react-pdf/renderer: empresa, CNPJ e chave são
// fictícios (a chave tem dígito verificador válido). Nenhuma nota real.
import React from "react";
import { Document, Image, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import { montarChave } from "@/lib/domain/nfe/__tests__/exemplo";

export const CHAVE = montarChave();
const CHAVE_IMPRESSA = CHAVE.replace(/(\d{4})(?=\d)/g, "$1 ");

const estilos = StyleSheet.create({
  pagina: { padding: 20, fontSize: 8 },
  caixa: { marginBottom: 2 },
  rotulo: { fontSize: 5 },
  linha: { flexDirection: "row", marginBottom: 2 },
  celula: { width: 45, fontSize: 6 },
  celulaLonga: { width: 170, fontSize: 6 },
});

const h = React.createElement;

function caixa(rotulo: string, valor: string, k: string) {
  return h(View, { key: k, style: estilos.caixa }, h(Text, { style: estilos.rotulo }, rotulo), h(Text, null, valor));
}

function linhaItem(cels: string[], k: string) {
  return h(
    View,
    { key: k, style: estilos.linha },
    ...cels.map((c, i) => h(Text, { key: i, style: i === 1 ? estilos.celulaLonga : estilos.celula }, c)),
  );
}

export interface OpcoesPdf {
  /** Linha do quadro de produtos: código, descrição, unidade, quantidade, valor unitário, valor total. */
  item?: { cod: string; desc: string; un: string; qtd: string; vun: string; vtot: string };
  senha?: string;
  homologacao?: boolean;
  chave?: string;
}

/** DANFE inventado, com os rótulos do Anexo II do MOC 7.0 (caixa com rótulo em cima e valor embaixo). */
export async function pdfDanfe(o: OpcoesPdf = {}): Promise<Buffer> {
  const item = o.item ?? { cod: "CAP5070", desc: "Cimento asfaltico de petroleo CAP 50/70", un: "T", qtd: "30,5000", vun: "3.000,0000", vtot: "91.500,00" };
  const corpo = [
    h(Text, { key: "can" }, "RECEBEMOS DE DISTRIBUIDORA EXEMPLO DE LIGANTES LTDA OS PRODUTOS E/OU SERVIÇOS CONSTANTES DA NOTA FISCAL ELETRÔNICA INDICADA ABAIXO"),
    h(Text, { key: "dan" }, "DANFE"),
    caixa("CHAVE DE ACESSO", o.chave ? o.chave.replace(/(\d{4})(?=\d)/g, "$1 ") : CHAVE_IMPRESSA, "ch"),
    caixa("NATUREZA DA OPERAÇÃO", "Venda de producao do estabelecimento", "nat"),
    h(Text, { key: "dest" }, "DESTINATÁRIO/REMETENTE"),
    caixa("RAZÃO SOCIAL", "Concessionaria Exemplo", "rs"),
    caixa("CNPJ/CPF", "11.444.777/0001-61", "rscnpj"),
    caixa("DATA DA EMISSÃO", "15/12/2026", "dt"),
    h(Text, { key: "calc" }, "CÁLCULO DO IMPOSTO"),
    caixa("BASE DE CÁLCULO DO ICMS", "91.500,00", "bc"),
    caixa("VALOR DO ICMS", "0,00", "vi"),
    caixa("VALOR DO ICMS ST", "12,34", "vst"),
    caixa("VALOR TOTAL DOS PRODUTOS", "91.500,00", "vp"),
    caixa("VALOR DO FRETE", "1.500,00", "vf"),
    caixa("VALOR DO SEGURO", "10,00", "vs"),
    caixa("DESCONTO", "5,00", "vd"),
    caixa("OUTRAS DESPESAS ACESSÓRIAS", "7,00", "vo"),
    caixa("VALOR DO IPI", "0,00", "vipi"),
    caixa("VALOR TOTAL DA NOTA", "91.500,00", "vt"),
    h(Text, { key: "tr" }, "TRANSPORTADOR/VOLUMES TRANSPORTADOS"),
    caixa("RAZÃO SOCIAL", "Transportes Exemplo Ltda", "trs"),
    caixa("FRETE POR CONTA DE", "0-Remetente", "fr"),
    caixa("PLACA DO VEÍCULO", "ABC1D23", "pl"),
    caixa("UF", "SP", "uf"),
    caixa("CNPJ/CPF", "11.444.777/0001-61", "cn"),
    caixa("QUANTIDADE DE VOLUMES", "1", "qv"),
    caixa("PESO BRUTO", "45.000,000", "pb"),
    caixa("PESO LÍQUIDO", "30.500,000", "pli"),
    h(Text, { key: "prod" }, "DADOS DOS PRODUTOS/SERVIÇOS"),
    linhaItem(["CÓDIGO", "DESCRIÇÃO DOS PRODUTOS/SERVIÇOS", "NCM/SH", "CST", "CFOP", "UNIDADE", "QUANTIDADE", "VALOR UNITÁRIO", "VALOR TOTAL"], "cab"),
    linhaItem([item.cod, item.desc, "27132000", "000", "5102", item.un, item.qtd, item.vun, item.vtot], "it1"),
    h(Text, { key: "ad" }, "DADOS ADICIONAIS"),
    h(Text, { key: "ic" }, o.homologacao ? "NF-E EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO - SEM VALOR FISCAL" : "INFORMAÇÕES COMPLEMENTARES"),
  ];
  const doc = h(Document, { userPassword: o.senha, ownerPassword: o.senha }, h(Page, { size: "A4", style: estilos.pagina }, ...corpo));
  return renderToBuffer(doc);
}

// PNG 1x1 (cinza): a página tem só uma imagem e nenhum texto.
const PNG_1X1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

export async function pdfSoImagem(): Promise<Buffer> {
  return renderToBuffer(h(Document, null, h(Page, { size: "A4" }, h(Image, { src: { data: PNG_1X1, format: "png" }, style: { width: 200, height: 200 } }))));
}

/** PDF com `n` páginas de texto qualquer (sem chave de nota). */
export async function pdfPaginas(n: number): Promise<Buffer> {
  const paginas = Array.from({ length: n }, (_, i) => h(Page, { key: i, size: "A4" }, h(Text, null, `Pagina ${i + 1} de texto qualquer`)));
  return renderToBuffer(h(Document, null, ...paginas));
}

/** PDF com texto, mas sem nenhuma chave de acesso (um documento que não é DANFE). */
export async function pdfSemChave(): Promise<Buffer> {
  return renderToBuffer(h(Document, null, h(Page, { size: "A4" }, h(Text, null, "Boleto de cobranca de exemplo, sem nota fiscal."))));
}
