// Leitura do XML da NF-e (modelo 55), nota solta (<NFe>) ou com protocolo (<nfeProc>). Nada é gravado.
//
// Leiaute conferido em 2027-01-02 no Portal Nacional da NF-e (https://www.nfe.fazenda.gov.br/portal/):
//  - esquemas XML: "Schemas XML NF-e - Pacote de Liberação nº 010i v.1.03" (PL_010i_v1.03, NF-e 4.00;
//    leiauteNFe_v4.00.xsd e tiposBasico_v4.00.xsd): nomes das tags de ide, emit, det/prod/imposto, total/ICMSTot,
//    transp e protNFe/infProt; Id da infNFe = "NFe" + chave.
//  - "Manual de Orientação do Contribuinte - MOC - versão 7.0" (Novembro de 2020): Visão Geral (raiz nfeProc da
//    distribuição, tabela 6-2) e Anexo I, item 4.4.1 (cStat: 100 autorizada, 101 cancelamento homologado,
//    110 uso denegado, 150 autorizada fora de prazo, 151 cancelamento fora de prazo; 301, 302 e 303 uso denegado).
// Limites da fonte: a lista de códigos acima é a do MOC 7.0; situação fora dela é recusada, não adivinhada.
// CONFERIR: o esquema 010i admite CNPJ e chave alfanuméricos (NT 2026.004); aqui são recusados com frase clara,
// porque as colunas do banco (0274) só aceitam dígitos. Regra do dígito verificador alfanumérico NÃO conferida.
//
// Não se usa biblioteca de XML: o leitor compartilhado é `../xml/ler`, endurecido (sem DOCTYPE, profundidade limitada).

import { filho, filhos, lerXml, type NoXml } from "../xml/ler";
import { partesDaChave, validarChave } from "./chave";
import type { ItemLido, NotaLida, ResultadoNfe } from "./tipos";

export type { NotaLida, ResultadoNfe } from "./tipos";

const TAMANHO_MAXIMO_BYTES = 1_048_576; // 1 MB
const PROFUNDIDADE_MAXIMA = 50;

const ORIENTACAO_UTF8 = "Envie o arquivo original baixado do emissor ou do portal.";
/** Frase do XML que não é UTF-8 válido (quem decodifica os bytes usa a mesma). */
export const MSG_XML_NAO_UTF8 = `O XML não está em UTF-8. ${ORIENTACAO_UTF8}`;

class Recusa extends Error {}

// --- números em texto decimal --------------------------------------------------------------------

/** "12,5" e "1.234,50" (vírgula decimal) ou "12.5" (ponto decimal) viram "12.5" e "1234.50". `null` se não for número. */
function normalizarDecimal(bruto: string): string | null {
  let x = bruto.trim();
  if (x.includes(",")) x = x.replace(/\./g, "").replace(",", ".");
  return /^\d+(\.\d+)?$/.test(x) ? x : null;
}

/** Soma decimais exatos (BigInt); o resultado tem tantas casas quantas a maior entrada. `null` se a lista é vazia. */
function somarDecimais(valores: string[]): string | null {
  if (valores.length === 0) return null;
  const casas = Math.max(...valores.map((v) => (v.split(".")[1] ?? "").length));
  let soma = 0n;
  for (const v of valores) {
    const [i, f = ""] = v.split(".");
    soma += BigInt(i + f.padEnd(casas, "0"));
  }
  const d = soma.toString().padStart(casas + 1, "0");
  return casas === 0 ? d : `${d.slice(0, -casas)}.${d.slice(-casas)}`;
}

const KG = new Set(["KG", "KGS"]);
const TONELADA = new Set(["T", "TN", "TON", "TONS", "TONELADA", "TONELADAS"]);

function unidadeNormalizada(u: string | null): string {
  return (u ?? "").trim().toUpperCase().replace(/\./g, "");
}

/**
 * Soma a quantidade dos itens em toneladas. Só aceita unidade kg ou t (maiúscula ou minúscula, vírgula ou ponto na
 * quantidade). Lista vazia, outra unidade ou quantidade ilegível em qualquer item: `null` (a pessoa informa).
 */
export function somarToneladas(itens: { unidade: string | null; quantidade: string | null }[]): string | null {
  if (itens.length === 0) return null;
  // Tudo em kg com 10 casas: tonelada vira x1000 (exato), sem divisão.
  let totalKg10 = 0n;
  for (const it of itens) {
    const u = unidadeNormalizada(it.unidade);
    const q = it.quantidade === null ? null : normalizarDecimal(it.quantidade);
    if (q === null || (!KG.has(u) && !TONELADA.has(u))) return null;
    const [i, f = ""] = q.split(".");
    const kg10 = BigInt(i) * 10n ** 10n + BigInt(f.padEnd(10, "0").slice(0, 10));
    totalKg10 += TONELADA.has(u) ? kg10 * 1000n : kg10;
  }
  // kg x 10^10 -> t: o ponto decimal anda 3 casas.
  const d = totalKg10.toString().padStart(14, "0");
  const inteiro = d.slice(0, -13);
  const frac = d.slice(-13).replace(/0+$/, "");
  return frac ? `${inteiro}.${frac}` : inteiro;
}

// --- leitura de campos ----------------------------------------------------------------------------

function texto(no: NoXml | undefined, nome: string): string | null {
  const t = no ? filho(no, nome)?.texto.trim() : undefined;
  return t ? t : null;
}

/** Primeiro descendente com o nome dado (em largura não importa: cada grupo de imposto traz o valor uma vez). */
function achar(no: NoXml | undefined, nome: string): NoXml | undefined {
  if (!no) return undefined;
  for (const f of no.filhos) {
    if (f.nome === nome) return f;
    const d = achar(f, nome);
    if (d) return d;
  }
  return undefined;
}

class Leitor {
  readonly naoLidos: string[] = [];

  /** Decimal da tag filha. Ausente = null sem aviso; presente e ilegível = null com aviso. */
  dec(no: NoXml | undefined, nome: string, rotulo: string): string | null {
    const t = texto(no, nome);
    if (t === null) return null;
    const n = normalizarDecimal(t);
    if (n === null) this.naoLidos.push(rotulo);
    return n;
  }

  /** Igual a `dec`, mas para um descendente em qualquer nível (valores dentro dos grupos de imposto). */
  decFundo(no: NoXml | undefined, nome: string, rotulo: string): string | null {
    const achado = achar(no, nome);
    if (!achado || !achado.texto.trim()) return null;
    const n = normalizarDecimal(achado.texto);
    if (n === null) this.naoLidos.push(rotulo);
    return n;
  }
}

const FRETE: Record<string, string> = {
  "0": "0 - Remetente (CIF)",
  "1": "1 - Destinatário ou remetente (FOB)",
  "2": "2 - Terceiros",
  "3": "3 - Transporte próprio do remetente",
  "4": "4 - Transporte próprio do destinatário",
  "9": "9 - Sem ocorrência de transporte",
};

const SITUACAO_AUTORIZADA = new Set(["100", "150"]);
const SITUACAO_CANCELADA = new Set(["101", "151"]);
const SITUACAO_DENEGADA = new Set(["110", "301", "302", "303"]);

const DATA_HORA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

/** Frase do que o arquivo é, quando a raiz não é nota. */
function recusarOutroDocumento(raiz: NoXml): never {
  const n = raiz.nome;
  if (/^(procEventoNFe|evento|envEvento|retEnvEvento|retEvento)$/.test(n)) {
    const tp = achar(raiz, "tpEvento")?.texto.trim();
    const qual = tp === "110111" ? "cancelamento da nota" : tp ? `tipo ${tp}` : "sem tipo informado";
    throw new Recusa(`O arquivo é um evento de NF-e (${qual}), não a nota fiscal. Envie o XML da nota.`);
  }
  if (/^(cteProc|CTe|cteOSProc|CTeOS|procCTe)$/.test(n)) throw new Recusa("O arquivo é um CT-e (conhecimento de transporte), não uma NF-e.");
  if (/^(mdfeProc|MDFe)$/.test(n)) throw new Recusa("O arquivo é um MDF-e (manifesto de transporte), não uma NF-e.");
  if (/nfse/i.test(n)) throw new Recusa("O arquivo é uma NFS-e (nota fiscal de serviço), não uma NF-e de produto.");
  if (n === "resNFe") throw new Recusa("O arquivo é um resumo de NF-e, sem itens. Envie o XML completo da nota.");
  throw new Recusa(`O arquivo não é uma NF-e: o elemento raiz é <${n}>.`);
}

function verificarCodificacao(t: string): void {
  const m = /^﻿?\s*<\?xml[^>]*?encoding\s*=\s*["']([^"']+)["']/i.exec(t.slice(0, 300));
  if (m && m[1].toUpperCase().replace("_", "-") !== "UTF-8") {
    throw new Recusa(`O XML declara ${m[1]} e não está em UTF-8. ${ORIENTACAO_UTF8}`);
  }
}

function lerItem(det: NoXml, indice: number, l: Leitor): ItemLido {
  const n = Number(det.attrs.nItem);
  const numero_item = Number.isInteger(n) && n > 0 ? n : indice + 1;
  const prod = filho(det, "prod");
  const imposto = filho(det, "imposto");
  const r = (campo: string) => `itens[${numero_item}].${campo}`;
  return {
    numero_item,
    codigo: texto(prod, "cProd"),
    descricao: texto(prod, "xProd"),
    ncm: texto(prod, "NCM"),
    cfop: texto(prod, "CFOP"),
    unidade: texto(prod, "uCom"),
    quantidade: l.dec(prod, "qCom", r("quantidade")),
    valor_unitario: l.dec(prod, "vUnCom", r("valor_unitario")),
    valor_total: l.dec(prod, "vProd", r("valor_total")),
    valor_icms: l.decFundo(filho(imposto ?? det, "ICMS"), "vICMS", r("valor_icms")),
    valor_ipi: l.decFundo(filho(imposto ?? det, "IPI"), "vIPI", r("valor_ipi")),
    valor_pis: l.decFundo(filho(imposto ?? det, "PIS"), "vPIS", r("valor_pis")),
    valor_cofins: l.decFundo(filho(imposto ?? det, "COFINS"), "vCOFINS", r("valor_cofins")),
  };
}

function ler(t: string): NotaLida {
  if (!t.trim()) throw new Recusa("O arquivo está vazio.");
  if (t.length > TAMANHO_MAXIMO_BYTES || new TextEncoder().encode(t).length > TAMANHO_MAXIMO_BYTES) {
    throw new Recusa("O arquivo XML passa de 1 MB; uma nota fiscal comum é bem menor. Confira se é o arquivo certo.");
  }
  verificarCodificacao(t);
  const raiz = lerXml(t, { recusarDoctype: true, profundidadeMaxima: PROFUNDIDADE_MAXIMA });

  let nfe: NoXml | undefined;
  let prot: NoXml | undefined;
  if (raiz.nome === "nfeProc") {
    nfe = filho(raiz, "NFe");
    prot = filho(raiz, "protNFe");
  } else if (raiz.nome === "NFe") nfe = raiz;
  else recusarOutroDocumento(raiz);
  const inf = nfe ? filho(nfe, "infNFe") : undefined;
  if (!inf) throw new Recusa("O XML não tem os dados da nota (infNFe).");

  // Situação do protocolo, quando há.
  const infProt = prot ? filho(prot, "infProt") : undefined;
  const cStat = texto(infProt, "cStat");
  if (cStat !== null) {
    if (SITUACAO_CANCELADA.has(cStat)) throw new Recusa(`A nota está cancelada (situação ${cStat}). Notas canceladas não entram.`);
    if (SITUACAO_DENEGADA.has(cStat)) throw new Recusa(`A nota foi denegada (situação ${cStat}): o uso não foi autorizado. Notas denegadas não entram.`);
    if (!SITUACAO_AUTORIZADA.has(cStat)) throw new Recusa(`A situação do protocolo (${cStat}) não é de nota autorizada; a nota não entra.`);
  }

  // Chave de acesso: vem do Id da infNFe.
  const id = inf.attrs.Id ?? "";
  const chave = id.startsWith("NFe") ? id.slice(3) : "";
  if (/^\d{6}[0-9A-Z]{12}\d{26}$/.test(chave) && !/^\d{44}$/.test(chave)) {
    throw new Recusa("A chave de acesso tem letras (CNPJ alfanumérico); esse formato ainda não é aceito aqui. Digite a nota à mão.");
  }
  if (!/^\d{44}$/.test(chave)) throw new Recusa("O XML não traz uma chave de acesso de 44 dígitos no Id da nota.");
  if (!validarChave(chave)) throw new Recusa("A chave de acesso tem dígito verificador inválido; o arquivo está errado ou foi alterado.");
  const chProt = texto(infProt, "chNFe");
  if (chProt !== null && chProt !== chave) throw new Recusa("A chave do protocolo é diferente da chave da nota; o arquivo está inconsistente.");

  const l = new Leitor();
  const ide = filho(inf, "ide");
  const modelo = texto(ide, "mod");
  if (modelo === "65") throw new Recusa("O arquivo é uma NFC-e (modelo 65, cupom de consumidor), não uma NF-e modelo 55.");
  if (modelo !== "55") throw new Recusa(`O modelo do documento (${modelo ?? "não informado"}) não é NF-e modelo 55.`);

  const numeroBruto = texto(ide, "nNF");
  if (numeroBruto === null) throw new Recusa("A nota não traz o número (nNF).");
  const numero = numeroBruto.replace(/^0+(?=\d)/, "");
  const serie = texto(ide, "serie");

  const emit = filho(inf, "emit");
  const cnpjBruto = texto(emit, "CNPJ");
  let emitente_cnpj: string | null = null;
  if (/^\d{14}$/.test(cnpjBruto ?? "")) emitente_cnpj = cnpjBruto;
  else l.naoLidos.push("emitente_cnpj");

  // Destinatário: grupo ausente = os dois nulos sem aviso; grupo presente sem CNPJ de 14 dígitos (CPF, letras) = aviso.
  const dest = filho(inf, "dest");
  const destBruto = texto(dest, "CNPJ");
  const destinatario_cnpj = /^\d{14}$/.test(destBruto ?? "") ? destBruto : null;
  if (dest && destinatario_cnpj === null) l.naoLidos.push("destinatario_cnpj");

  const partes = partesDaChave(chave);
  if (
    !partes ||
    partes.modelo !== modelo ||
    partes.numero !== numero ||
    (serie !== null && partes.serie !== serie.replace(/^0+(?=\d)/, "")) ||
    (emitente_cnpj !== null && partes.cnpj !== emitente_cnpj)
  ) {
    throw new Recusa("A chave de acesso não confere com o modelo, a série, o número ou o CNPJ da nota; o arquivo está inconsistente.");
  }

  const dhEmi = texto(ide, "dhEmi");
  const emissaoOk = dhEmi !== null && DATA_HORA.test(dhEmi);
  if (dhEmi !== null && !emissaoOk) l.naoLidos.push("data_emissao");

  // Itens.
  const dets = filhos(inf, "det");
  if (dets.length === 0) throw new Recusa("A nota não tem nenhum item (det).");
  const itens = dets.map((d, i) => lerItem(d, i, l));
  if (new Set(itens.map((it) => it.numero_item)).size !== itens.length) {
    throw new Recusa("O XML traz dois itens com o mesmo número. Confira o arquivo.");
  }
  const quantidade_t = somarToneladas(itens);
  if (quantidade_t === null) l.naoLidos.push("quantidade_t");

  // Totais.
  const tot = filho(filho(inf, "total") ?? inf, "ICMSTot");
  const totais = {
    valor_produtos: l.dec(tot, "vProd", "valor_produtos"),
    valor_frete: l.dec(tot, "vFrete", "valor_frete"),
    valor_seguro: l.dec(tot, "vSeg", "valor_seguro"),
    valor_desconto: l.dec(tot, "vDesc", "valor_desconto"),
    valor_outros: l.dec(tot, "vOutro", "valor_outros"),
    valor_icms: l.dec(tot, "vICMS", "valor_icms"),
    valor_icms_st: l.dec(tot, "vST", "valor_icms_st"),
    valor_ipi: l.dec(tot, "vIPI", "valor_ipi"),
    valor_pis: l.dec(tot, "vPIS", "valor_pis"),
    valor_cofins: l.dec(tot, "vCOFINS", "valor_cofins"),
    valor_total: l.dec(tot, "vNF", "valor_total"),
  };

  // Transporte.
  const transp = filho(inf, "transp");
  const transporta = transp ? filho(transp, "transporta") : undefined;
  const veic = transp ? filho(transp, "veicTransp") : undefined;
  const modFrete = texto(transp, "modFrete");
  const frete_modalidade = modFrete === null ? null : FRETE[modFrete] ?? null;
  if (modFrete !== null && frete_modalidade === null) l.naoLidos.push("frete_modalidade");
  const docTransp = texto(transporta, "CNPJ") ?? texto(transporta, "CPF");
  const transportador_documento = docTransp !== null && /^(\d{11}|\d{14})$/.test(docTransp) ? docTransp : null;
  if (docTransp !== null && transportador_documento === null) l.naoLidos.push("transportador_documento");
  const ufVeic = texto(veic, "UF");
  const veiculo_uf = ufVeic !== null && /^[A-Z]{2}$/.test(ufVeic) ? ufVeic : null;
  if (ufVeic !== null && veiculo_uf === null) l.naoLidos.push("veiculo_uf");
  const vols = transp ? filhos(transp, "vol") : [];
  const somaVol = (tag: string, rotulo: string): string | null => {
    const vals: string[] = [];
    for (const v of vols) {
      const x = l.dec(v, tag, rotulo);
      if (x !== null) vals.push(x);
    }
    return somarDecimais(vals);
  };

  return {
    cabecalho: {
      chave_acesso: chave,
      numero,
      serie,
      modelo,
      data_nf: emissaoOk ? dhEmi.slice(0, 10) : null,
      data_emissao: emissaoOk ? dhEmi : null,
      natureza_operacao: texto(ide, "natOp"),
      quantidade_t,
      autorizada: cStat !== null,
      homologacao: texto(ide, "tpAmb") === "2",
    },
    emitente: { emitente_cnpj, emitente_nome: texto(emit, "xNome") },
    destinatario: { destinatario_cnpj, destinatario_nome: texto(dest, "xNome") },
    totais,
    transporte: {
      frete_modalidade,
      transportador_nome: texto(transporta, "xNome"),
      transportador_documento,
      veiculo_placa: texto(veic, "placa")?.toUpperCase() ?? null,
      veiculo_uf,
      peso_liquido_kg: somaVol("pesoL", "peso_liquido_kg"),
      peso_bruto_kg: somaVol("pesoB", "peso_bruto_kg"),
      volumes: somaVol("qVol", "volumes"),
    },
    itens,
    camposNaoLidos: l.naoLidos,
  };
}

/** Lê o texto do XML de uma NF-e. Recusa o que não é NF-e modelo 55 autorizada ou solta, com frase do motivo. Não lança. */
export function lerNfeXml(t: string): ResultadoNfe {
  try {
    return { ok: true, nota: ler(t) };
  } catch (e) {
    if (e instanceof Recusa) return { ok: false, erro: e.message };
    // Erros do leitor compartilhado já vêm em português ("XML malformado: ...", "XML recusado: ...").
    if (e instanceof Error && e.message.startsWith("XML ")) return { ok: false, erro: e.message };
    return { ok: false, erro: "Não foi possível ler o arquivo XML." };
  }
}
