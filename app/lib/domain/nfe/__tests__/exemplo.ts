// Notas de exemplo INVENTADAS para os testes: empresa, CNPJ e chave fictícios. A chave tem dígito
// verificador válido, calculado aqui por implementação própria do teste (independente de ../chave.ts).
// Leiaute conferido no pacote de esquemas PL_010i_v1.03 (NF-e 4.00); ver cabeçalho de ../xml.ts.

export const CNPJ_EMITENTE = "11222333000181";
export const CNPJ_TRANSPORTADORA = "11444777000161";
export const CNPJ_DESTINATARIO = "11444777000161";

/** Dígito verificador (módulo 11, pesos 2 a 9 da direita para a esquerda) dos 43 primeiros dígitos. */
export function dv43(c43: string): string {
  let soma = 0;
  let peso = 2;
  for (let i = c43.length - 1; i >= 0; i--) {
    soma += Number(c43[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  return String(resto < 2 ? 0 : 11 - resto);
}

export function montarChave(o: { cnpj?: string; mod?: string; serie?: string; nnf?: string; cnf?: string } = {}): string {
  const c43 = `35${"2612"}${o.cnpj ?? CNPJ_EMITENTE}${o.mod ?? "55"}${(o.serie ?? "1").padStart(3, "0")}${(o.nnf ?? "1234").padStart(9, "0")}1${o.cnf ?? "12345678"}`;
  return c43 + dv43(c43);
}

export interface ItemExemplo {
  cProd?: string;
  xProd?: string;
  uCom?: string;
  qCom?: string;
  vUnCom?: string;
  vProd?: string;
  vICMS?: string;
  vIPI?: string;
  vPIS?: string;
  vCOFINS?: string;
}

export interface OpcoesNfe {
  chave?: string;
  mod?: string;
  /** Código de situação do protocolo; `false` gera a nota solta, sem protocolo. */
  cStat?: string | false;
  itens?: ItemExemplo[];
  transporte?: boolean;
  tpAmb?: string;
  emitenteSemCnpj?: boolean;
  /** "ausente" = sem o grupo dest; "cpf" = destinatário pessoa física. Padrão: CNPJ de exemplo. */
  destinatario?: "padrao" | "ausente" | "cpf";
  /** Valor do campo vNF e dos totais, em texto, para testar vírgula. */
  vNF?: string;
  encoding?: string;
}

export const ITEM_PADRAO: Required<ItemExemplo> = {
  cProd: "CAP5070",
  xProd: "Cimento asfaltico de petroleo CAP 50/70",
  uCom: "T",
  qCom: "30.5000",
  vUnCom: "3000.0000000000",
  vProd: "91500.00",
  vICMS: "0.00",
  vIPI: "0.00",
  vPIS: "594.75",
  vCOFINS: "2745.00",
};

function item(i: ItemExemplo, n: number): string {
  const x = { ...ITEM_PADRAO, ...i };
  return `<det nItem="${n}"><prod><cProd>${x.cProd}</cProd><cEAN>SEM GTIN</cEAN><xProd>${x.xProd}</xProd><NCM>27132000</NCM><CFOP>5102</CFOP><uCom>${x.uCom}</uCom><qCom>${x.qCom}</qCom><vUnCom>${x.vUnCom}</vUnCom><vProd>${x.vProd}</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>${x.uCom}</uTrib><qTrib>${x.qCom}</qTrib><vUnTrib>${x.vUnCom}</vUnTrib><indTot>1</indTot></prod><imposto><ICMS><ICMS00><orig>0</orig><CST>00</CST><vBC>${x.vProd}</vBC><pICMS>0.00</pICMS><vICMS>${x.vICMS}</vICMS></ICMS00></ICMS><IPI><cEnq>999</cEnq><IPINT><CST>53</CST></IPINT></IPI><PIS><PISAliq><CST>01</CST><vBC>${x.vProd}</vBC><pPIS>0.65</pPIS><vPIS>${x.vPIS}</vPIS></PISAliq></PIS><COFINS><COFINSAliq><CST>01</CST><vBC>${x.vProd}</vBC><pCOFINS>3.00</pCOFINS><vCOFINS>${x.vCOFINS}</vCOFINS></COFINSAliq></COFINS></imposto></det>`;
}

export function nfeXml(o: OpcoesNfe = {}): string {
  const chave = o.chave ?? montarChave();
  const itens = (o.itens ?? [{}]).map((i, k) => item(i, k + 1)).join("");
  const vNF = o.vNF ?? "91500.00";
  const emit = o.emitenteSemCnpj ? `<CPF>12345678909</CPF>` : `<CNPJ>${CNPJ_EMITENTE}</CNPJ>`;
  const dest =
    o.destinatario === "ausente"
      ? ""
      : `<dest>${o.destinatario === "cpf" ? "<CPF>12345678909</CPF>" : `<CNPJ>${CNPJ_DESTINATARIO}</CNPJ>`}<xNome>Concessionaria Exemplo</xNome><indIEDest>1</indIEDest></dest>`;
  const transp = o.transporte === false
    ? `<transp><modFrete>9</modFrete></transp>`
    : `<transp><modFrete>0</modFrete><transporta><CNPJ>${CNPJ_TRANSPORTADORA}</CNPJ><xNome>Transportes Exemplo Ltda</xNome></transporta><veicTransp><placa>ABC1D23</placa><UF>SP</UF></veicTransp><vol><qVol>1</qVol><pesoL>30500.000</pesoL><pesoB>45000.000</pesoB></vol></transp>`;
  const nfe =
    `<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe versao="4.00" Id="NFe${chave}">` +
    `<ide><cUF>35</cUF><cNF>12345678</cNF><natOp>Venda de producao do estabelecimento</natOp><mod>${o.mod ?? "55"}</mod><serie>1</serie><nNF>1234</nNF><dhEmi>2026-12-15T10:30:00-03:00</dhEmi><tpNF>1</tpNF><idDest>1</idDest><cMunFG>3550308</cMunFG><tpImp>1</tpImp><tpEmis>1</tpEmis><cDV>${chave.slice(43)}</cDV><tpAmb>${o.tpAmb ?? "1"}</tpAmb><finNFe>1</finNFe></ide>` +
    `<emit>${emit}<xNome>Distribuidora Exemplo de Ligantes Ltda</xNome><xFant>Exemplo Ligantes</xFant><enderEmit><xLgr>Rua Exemplo</xLgr><nro>1</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><xMun>Sao Paulo</xMun><UF>SP</UF></enderEmit><IE>111111111111</IE><CRT>3</CRT></emit>` +
    dest +
    itens +
    `<total><ICMSTot><vBC>91500.00</vBC><vICMS>0.00</vICMS><vICMSDeson>0.00</vICMSDeson><vFCP>0.00</vFCP><vBCST>0.00</vBCST><vST>12.34</vST><vFCPST>0.00</vFCPST><vFCPSTRet>0.00</vFCPSTRet><vProd>91500.00</vProd><vFrete>1500.00</vFrete><vSeg>10.00</vSeg><vDesc>5.00</vDesc><vII>0.00</vII><vIPI>0.00</vIPI><vIPIDevol>0.00</vIPIDevol><vPIS>594.75</vPIS><vCOFINS>2745.00</vCOFINS><vOutro>7.00</vOutro><vNF>${vNF}</vNF></ICMSTot></total>` +
    transp +
    `</infNFe></NFe>`;
  const prolog = `<?xml version="1.0" encoding="${o.encoding ?? "UTF-8"}"?>`;
  if (o.cStat === false) return prolog + nfe;
  const cStat = o.cStat ?? "100";
  const prot =
    `<protNFe versao="4.00"><infProt><tpAmb>1</tpAmb><verAplic>SP_NFE_PL_009</verAplic><chNFe>${chave}</chNFe><dhRecbto>2026-12-15T10:31:00-03:00</dhRecbto><nProt>135260000000001</nProt><digVal>abcd</digVal><cStat>${cStat}</cStat><xMotivo>Motivo</xMotivo></infProt></protNFe>`;
  return `${prolog}<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">${nfe}${prot}</nfeProc>`;
}
