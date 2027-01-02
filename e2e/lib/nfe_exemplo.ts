/**
 * Notas fiscais INVENTADAS para o roteiro 44 (nota por arquivo): empresa, CNPJ e chave fictícios, gerados na hora, sem arquivo
 * binário no repositório. A chave tem dígito verificador válido (módulo 11, pesos 2 a 9 da direita para a esquerda), calculado
 * aqui por implementação própria. Leiaute do XML: NF-e 4.00 (pacote de esquemas PL_010i_v1.03); rótulos do PDF: DANFE, Anexo II
 * do MOC 7.0. O PDF é montado à mão (texto em Helvetica, uma linha por texto), o mínimo que o leitor de PDF do aplicativo lê.
 */

export const CNPJ_EMITENTE = "11222333000181";
export const EMITENTE_NOME = "Distribuidora Exemplo de Ligantes Ltda";
/** Destinatário das notas de exemplo: o CNPJ e a razão social que o caso cadastra como CNPJ aceito. */
export const CNPJ_DESTINATARIO = "11444777000161";
export const DESTINATARIO_NOME = "Concessionaria Exemplo";

function dv43(c43: string): string {
  let soma = 0;
  let peso = 2;
  for (let i = c43.length - 1; i >= 0; i--) {
    soma += Number(c43[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  return String(resto < 2 ? 0 : 11 - resto);
}

/** Chave de 44 dígitos: UF 35, AAMM 2612, CNPJ, modelo 55, série 001, número, emissão normal, código 12345678 e o dígito verificador. */
export function chaveExemplo(numero: number, cnpjEmitente: string = CNPJ_EMITENTE): string {
  const c43 = `352612${cnpjEmitente}55001${String(numero).padStart(9, "0")}112345678`;
  return c43 + dv43(c43);
}

/**
 * Uma nota de ligante (CAP 50/70) em XML, com protocolo de autorização, um item, ICMS/PIS/COFINS, frete e transportadora.
 * `dest` troca o destinatário (padrão: CNPJ_DESTINATARIO e DESTINATARIO_NOME); `cnpjEmitente` troca o emitente (e a chave de acesso).
 */
export function xmlExemplo(
  numero: number,
  toneladas: string,
  valorUnitario: string,
  dest: { cnpj: string; nome: string } = { cnpj: CNPJ_DESTINATARIO, nome: DESTINATARIO_NOME },
  cnpjEmitente: string = CNPJ_EMITENTE,
): string {
  const chave = chaveExemplo(numero, cnpjEmitente);
  const vProd = (Number(toneladas) * Number(valorUnitario)).toFixed(2);
  const nfe =
    `<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe versao="4.00" Id="NFe${chave}">` +
    `<ide><cUF>35</cUF><cNF>12345678</cNF><natOp>Venda de producao do estabelecimento</natOp><mod>55</mod><serie>1</serie><nNF>${numero}</nNF><dhEmi>2026-12-15T10:30:00-03:00</dhEmi><tpNF>1</tpNF><idDest>1</idDest><cMunFG>3550308</cMunFG><tpImp>1</tpImp><tpEmis>1</tpEmis><cDV>${chave.slice(43)}</cDV><tpAmb>1</tpAmb><finNFe>1</finNFe></ide>` +
    `<emit><CNPJ>${cnpjEmitente}</CNPJ><xNome>${EMITENTE_NOME}</xNome><xFant>Exemplo Ligantes</xFant><enderEmit><xLgr>Rua Exemplo</xLgr><nro>1</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><xMun>Sao Paulo</xMun><UF>SP</UF></enderEmit><IE>111111111111</IE><CRT>3</CRT></emit>` +
    `<dest><CNPJ>${dest.cnpj}</CNPJ><xNome>${dest.nome}</xNome><indIEDest>1</indIEDest></dest>` +
    `<det nItem="1"><prod><cProd>CAP5070</cProd><cEAN>SEM GTIN</cEAN><xProd>Cimento asfaltico de petroleo CAP 50/70</xProd><NCM>27132000</NCM><CFOP>5102</CFOP><uCom>T</uCom><qCom>${toneladas}</qCom><vUnCom>${valorUnitario}</vUnCom><vProd>${vProd}</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>T</uTrib><qTrib>${toneladas}</qTrib><vUnTrib>${valorUnitario}</vUnTrib><indTot>1</indTot></prod>` +
    `<imposto><ICMS><ICMS00><orig>0</orig><CST>00</CST><vBC>${vProd}</vBC><pICMS>0.00</pICMS><vICMS>0.00</vICMS></ICMS00></ICMS><IPI><cEnq>999</cEnq><IPINT><CST>53</CST></IPINT></IPI><PIS><PISAliq><CST>01</CST><vBC>${vProd}</vBC><pPIS>0.65</pPIS><vPIS>594.75</vPIS></PISAliq></PIS><COFINS><COFINSAliq><CST>01</CST><vBC>${vProd}</vBC><pCOFINS>3.00</pCOFINS><vCOFINS>2745.00</vCOFINS></COFINSAliq></COFINS></imposto></det>` +
    `<total><ICMSTot><vBC>${vProd}</vBC><vICMS>0.00</vICMS><vICMSDeson>0.00</vICMSDeson><vFCP>0.00</vFCP><vBCST>0.00</vBCST><vST>12.34</vST><vFCPST>0.00</vFCPST><vFCPSTRet>0.00</vFCPSTRet><vProd>${vProd}</vProd><vFrete>1500.00</vFrete><vSeg>10.00</vSeg><vDesc>5.00</vDesc><vII>0.00</vII><vIPI>0.00</vIPI><vIPIDevol>0.00</vIPIDevol><vPIS>594.75</vPIS><vCOFINS>2745.00</vCOFINS><vOutro>7.00</vOutro><vNF>${vProd}</vNF></ICMSTot></total>` +
    `<transp><modFrete>0</modFrete><transporta><CNPJ>11444777000161</CNPJ><xNome>Transportes Exemplo Ltda</xNome></transporta><veicTransp><placa>ABC1D23</placa><UF>SP</UF></veicTransp><vol><qVol>1</qVol><pesoL>30500.000</pesoL><pesoB>45000.000</pesoB></vol></transp>` +
    `</infNFe></NFe>`;
  const prot =
    `<protNFe versao="4.00"><infProt><tpAmb>1</tpAmb><verAplic>SP_NFE_PL_009</verAplic><chNFe>${chave}</chNFe><dhRecbto>2026-12-15T10:31:00-03:00</dhRecbto><nProt>135260000000001</nProt><digVal>abcd</digVal><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe>`;
  return `<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">${nfe}${prot}</nfeProc>`;
}

/** PDF de uma página, só com texto (ASCII), uma linha por item da lista, de cima para baixo. */
function pdfDeLinhas(linhas: string[]): Buffer {
  const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);
  const fluxo = `BT /F1 8 Tf 12 TL 30 800 Td ${linhas.map((l) => `(${esc(l)}) Tj T*`).join(" ")} ET`;
  const objetos = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${Buffer.byteLength(fluxo, "latin1")} >>\nstream\n${fluxo}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  let saida = "%PDF-1.4\n";
  const posicoes: number[] = [];
  objetos.forEach((o, i) => {
    posicoes.push(Buffer.byteLength(saida, "latin1"));
    saida += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(saida, "latin1");
  saida += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${posicoes.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}`;
  saida += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(saida, "latin1");
}

/** DANFE inventado (rótulo numa linha, valor na linha de baixo), da mesma nota de ligante: 30,5 t de CAP 50/70. */
export function pdfExemplo(numero: number): Buffer {
  const chave = chaveExemplo(numero).replace(/(\d{4})(?=\d)/g, "$1 ");
  return pdfDeLinhas([
    `RECEBEMOS DE ${EMITENTE_NOME.toUpperCase()} OS PRODUTOS E/OU SERVICOS CONSTANTES DA NOTA FISCAL ELETRONICA INDICADA ABAIXO`,
    "DANFE",
    "CHAVE DE ACESSO", chave,
    "NATUREZA DA OPERACAO", "Venda de producao do estabelecimento",
    "DESTINATARIO/REMETENTE",
    "RAZAO SOCIAL", DESTINATARIO_NOME,
    "CNPJ/CPF", "11.444.777/0001-61",
    "DATA DA EMISSAO", "15/12/2026",
    "CALCULO DO IMPOSTO",
    "BASE DE CALCULO DO ICMS", "91.500,00",
    "VALOR DO ICMS", "0,00",
    "VALOR DO ICMS ST", "12,34",
    "VALOR TOTAL DOS PRODUTOS", "91.500,00",
    "VALOR DO FRETE", "1.500,00",
    "VALOR DO SEGURO", "10,00",
    "DESCONTO", "5,00",
    "OUTRAS DESPESAS ACESSORIAS", "7,00",
    "VALOR DO IPI", "0,00",
    "VALOR TOTAL DA NOTA", "91.500,00",
    "TRANSPORTADOR/VOLUMES TRANSPORTADOS",
    "RAZAO SOCIAL", "Transportes Exemplo Ltda",
    "FRETE POR CONTA DE", "0-Remetente",
    "PLACA DO VEICULO", "ABC1D23",
    "UF", "SP",
    "CNPJ/CPF", "11.444.777/0001-61",
    "QUANTIDADE DE VOLUMES", "1",
    "PESO BRUTO", "45.000,000",
    "PESO LIQUIDO", "30.500,000",
    "DADOS DOS PRODUTOS/SERVICOS",
    "CODIGO DESCRICAO DOS PRODUTOS/SERVICOS NCM/SH CST CFOP UNIDADE QUANTIDADE VALOR UNITARIO VALOR TOTAL",
    "CAP5070 Cimento asfaltico de petroleo CAP 50/70 27132000 000 5102 T 30,5000 3.000,0000 91.500,00",
    "DADOS ADICIONAIS",
    "INFORMACOES COMPLEMENTARES",
  ]);
}
