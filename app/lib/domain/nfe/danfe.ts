// Leitura do texto de um DANFE (a versão impressa da NF-e, modelo 55). Função pura: texto entra, NotaLida sai.
//
// Fonte conferida em 2027-01-02, Portal Nacional da NF-e (https://www.nfe.fazenda.gov.br/portal/):
// "Manual de Orientação do Contribuinte - MOC - versão 7.0" (Outubro de 2020), Anexo II "Manual de Especificações
// Técnicas do DANFE e Código de Barras": seção 3.1.1 (chave de acesso impressa em onze blocos de quatro dígitos, máscara
// "9999 9999 ... 9999"), seção 3.1.10 (modalidade do frete), seção 3.1 (DANFE de homologação traz a frase "SEM VALOR
// FISCAL") e a tabela 3.8.1 (nome de cada campo e quadro, ordem das colunas do quadro "Dados dos Produtos/Serviços"):
// NATUREZA DA OPERAÇÃO, DATA DA EMISSÃO, CÁLCULO DO IMPOSTO (BASE DE CÁLCULO DO ICMS, VALOR DO ICMS, BASE DE CÁLCULO DO
// ICMS ST, VALOR DO ICMS ST, VALOR TOTAL DOS PRODUTOS, VALOR DO FRETE, VALOR DO SEGURO, DESCONTO, OUTRAS DESPESAS
// ACESSÓRIAS, VALOR DO IPI, VALOR TOTAL DA NOTA), TRANSPORTADOR/VOLUMES TRANSPORTADOS (RAZÃO SOCIAL, FRETE POR CONTA DE,
// CÓDIGO ANTT, PLACA DO VEÍCULO, UF, CNPJ/CPF, QUANTIDADE DE VOLUMES, PESO BRUTO, PESO LÍQUIDO), DADOS DOS
// PRODUTOS/SERVIÇOS (CÓDIGO, DESCRIÇÃO DOS PRODUTOS/SERVIÇOS, NCM/SH, CST, CFOP, UNIDADE, QUANTIDADE, VALOR UNITÁRIO,
// DESCONTO, VALOR TOTAL, ...). O manual fixa nomes e ordem, não o desenho: cada emissor põe rótulo e valor onde quer.
//
// CONFERIR (não conferido na fonte oficial):
//  - a frase do canhoto "RECEBEMOS DE <emitente> OS PRODUTOS E/OU SERVIÇOS ...": o manual só traz "RECEBEMOS DE..." cortado;
//    o trecho "OS PRODUTOS" que fecha o nome do emitente é do texto usual do canhoto, não do manual.
//  - o DANFE não tem campo próprio de PIS e COFINS, de protocolo de autorização nem de hora da emissão: esses campos
//    ficam em branco (`autorizada` sempre falso, `data_emissao` nulo) sem aviso, porque o documento não os traz.
//  - colunas de imposto do quadro de produtos são opcionais e mudam de ordem entre emissores: não são lidas
//    (valor_icms, valor_ipi, valor_pis e valor_cofins de cada item ficam nulos; os totais vêm do quadro de cálculo).
//
// O texto vem de `lib/nfe/arquivo/pdf_texto.ts`: uma linha por "\n" e, na mesma linha, células separadas por "\t".
// A extração por rótulo é aproximada por natureza: campo duvidoso fica em branco e entra em `camposNaoLidos`, nunca é chutado.

import { partesDaChave, validarChave } from "./chave";
import type { ItemLido, NotaLida } from "./tipos";
import { somarToneladas } from "./xml";

// --- texto em segmentos ---------------------------------------------------------------------------

interface Seg {
  raw: string;
  /** Rótulo normalizado: caixa alta, sem acento, espaços colapsados. */
  k: string;
  linha: number;
}

function normalizar(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .replace(/ ?\/ ?/g, "/")
    .replace(/:$/, "")
    .trim();
}

function segmentar(texto: string): Seg[] {
  const segs: Seg[] = [];
  texto.split("\n").forEach((linha, n) => {
    for (const cel of linha.split("\t")) {
      const raw = cel.replace(/\s+/g, " ").trim();
      if (raw) segs.push({ raw, k: normalizar(raw), linha: n });
    }
  });
  return segs;
}

// Nomes de campo e de quadro da tabela 3.8.1 do Anexo II (já normalizados). Serve para saber onde um valor termina.
const ROTULOS = new Set(
  [
    "NATUREZA DA OPERAÇÃO", "DATA DA EMISSÃO", "CHAVE DE ACESSO", "DESTINATÁRIO/REMETENTE", "RAZÃO SOCIAL", "NOME/RAZÃO SOCIAL", "CNPJ", "ENDEREÇO",
    "BAIRRO/DISTRITO", "CEP", "MUNICÍPIO", "FONE/FAX", "UF", "INSCRIÇÃO ESTADUAL", "DATA DA ENTRADA/SAÍDA", "HORA DA ENTRADA/SAÍDA",
    "FATURA/DUPLICATAS", "FATURA", "CÁLCULO DO IMPOSTO", "BASE DE CÁLCULO DO ICMS", "VALOR DO ICMS", "BASE DE CÁLCULO DO ICMS ST",
    "VALOR DO ICMS ST", "VALOR TOTAL DOS PRODUTOS", "VALOR DO FRETE", "VALOR DO SEGURO", "DESCONTO", "OUTRAS DESPESAS ACESSÓRIAS",
    "VALOR DO IPI", "VALOR TOTAL DA NOTA", "TRANSPORTADOR/VOLUMES TRANSPORTADOS", "FRETE POR CONTA DE", "CÓDIGO ANTT",
    "PLACA DO VEÍCULO", "CNPJ/CPF", "QUANTIDADE DE VOLUMES", "ESPÉCIE", "MARCA", "NUMERAÇÃO", "PESO BRUTO", "PESO LÍQUIDO",
    "DADOS DOS PRODUTOS/SERVIÇOS", "CÁLCULO DO ISSQN", "INSCRIÇÃO MUNICIPAL", "VALOR TOTAL DOS SERVIÇOS", "BASE DE CÁLCULO DO ISSQN",
    "VALOR DO ISSQN", "DADOS ADICIONAIS", "INFORMAÇÕES COMPLEMENTARES", "RESERVADO AO FISCO",
  ].map(normalizar),
);

const eRotulo = (s: Seg | undefined): boolean => !!s && ROTULOS.has(s.k);

/** Valor do rótulo: texto (pode ser vazio = o documento não preenche) ou `NAO` (rótulo ausente ou valor ilegível). */
const NAO = Symbol("nao lido");

/**
 * Acha o rótulo em [de, ate) e devolve o valor. Dois desenhos: rótulo e valor um depois do outro (o valor é o segmento
 * seguinte) ou uma linha de rótulos lado a lado seguida de uma linha de valores (o k-ésimo valor é do k-ésimo rótulo;
 * se a conta não fecha, nada é lido).
 */
function valorDoRotulo(segs: Seg[], rotulo: string, de: number, ate: number): string | typeof NAO {
  const alvo = normalizar(rotulo);
  let i = -1;
  for (let j = de; j < ate; j++) {
    if (segs[j].k === alvo) {
      i = j;
      break;
    }
  }
  if (i < 0) return NAO;
  let ini = i;
  while (ini > 0 && segs[ini - 1].linha === segs[i].linha && eRotulo(segs[ini - 1])) ini--;
  let fim = i;
  while (fim + 1 < segs.length && segs[fim + 1].linha === segs[i].linha && eRotulo(segs[fim + 1])) fim++;
  if (fim > ini) {
    const valores: Seg[] = [];
    for (let j = fim + 1; j < segs.length && segs[j].linha === segs[fim + 1].linha; j++) valores.push(segs[j]);
    if (valores.length !== fim - ini + 1 || valores.some(eRotulo)) return NAO;
    return valores[i - ini].raw;
  }
  const prox = segs[i + 1];
  if (!prox || eRotulo(prox)) return "";
  return prox.raw;
}

// --- números --------------------------------------------------------------------------------------

/**
 * "1.234,50" e "12,5" (vírgula decimal) ou "12.5" (ponto decimal, sem vírgula) viram texto com ponto. `null` se não é número
 * ou se é ambíguo: ponto sem vírgula com três casas ("1.500") pode ser milhar ou decimal e não se adivinha.
 */
function decimal(bruto: string): string | null {
  const x = bruto.replace(/^R\$\s*/i, "").trim();
  if (/^\d{1,3}(\.\d{3})+,\d+$/.test(x) || /^\d+,\d+$/.test(x)) return x.replace(/\./g, "").replace(",", ".");
  if (/^\d+$/.test(x)) return x;
  if (/^\d+\.\d+$/.test(x) && !/^\d+\.\d{3}$/.test(x)) return x;
  return null;
}

const FRETE: Record<string, string> = {
  "0": "0 - Remetente (CIF)",
  "1": "1 - Destinatário ou remetente (FOB)",
  "2": "2 - Terceiros",
  "3": "3 - Transporte próprio do remetente",
  "4": "4 - Transporte próprio do destinatário",
  "9": "9 - Sem ocorrência de transporte",
};

// --- chave de acesso ------------------------------------------------------------------------------

/** Primeira sequência de 44 dígitos (em onze blocos de quatro ou colada) com dígito verificador válido. */
function acharChave(texto: string): string | null {
  for (const m of texto.matchAll(/(?<!\d)(?:\d{4}[ \t]?){10}\d{4}(?!\d)/g)) {
    const chave = m[0].replace(/\D/g, "");
    if (validarChave(chave)) return chave;
  }
  return null;
}

// --- leitura --------------------------------------------------------------------------------------

// Uma linha do quadro de produtos: código, descrição, NCM (8), CST (2 ou 3), CFOP (4), unidade, quantidade, valor
// unitário, e em seguida o que vier (desconto, valor total, bases e impostos, conforme as colunas do emissor).
const LINHA_ITEM = /^(\S+)\s+(.+?)\s+(\d{8})\s+(\d{2,3})\s+(\d{4})\s+(\S+)\s+(\d[\d.,]*)\s+(\d[\d.,]*)\s+(\d[\d.,]*)(?:\s|$)/;

function lerItens(segs: Seg[], de: number, naoLidos: string[]): ItemLido[] {
  const itens: ItemLido[] = [];
  const linhas = new Map<number, string[]>();
  for (let j = de; j < segs.length; j++) {
    const cels = linhas.get(segs[j].linha);
    if (cels) cels.push(segs[j].raw);
    else linhas.set(segs[j].linha, [segs[j].raw]);
  }
  for (const cels of linhas.values()) {
    const m = LINHA_ITEM.exec(cels.join(" "));
    if (!m) continue;
    const n = itens.length + 1;
    const [, codigo, descricao, ncm, , cfop, unidade, qtd, vun, terceiro] = m;
    const quantidade = decimal(qtd);
    const valor_unitario = decimal(vun);
    const candidato = decimal(terceiro);
    // O terceiro número só é o valor total se bate com quantidade x valor unitário (senão é desconto ou outra coluna).
    let valor_total: string | null = null;
    if (quantidade !== null && valor_unitario !== null && candidato !== null) {
      const esperado = Number(quantidade) * Number(valor_unitario);
      if (Math.abs(esperado - Number(candidato)) <= Math.max(0.05, Number(candidato) * 0.005)) valor_total = candidato;
    }
    if (quantidade === null) naoLidos.push(`itens[${n}].quantidade`);
    if (valor_unitario === null) naoLidos.push(`itens[${n}].valor_unitario`);
    if (valor_total === null) naoLidos.push(`itens[${n}].valor_total`);
    itens.push({
      numero_item: n,
      codigo,
      descricao,
      ncm,
      cfop,
      unidade,
      quantidade,
      valor_unitario,
      valor_total,
      valor_icms: null,
      valor_ipi: null,
      valor_pis: null,
      valor_cofins: null,
    });
  }
  return itens;
}

function indice(segs: Seg[], rotulo: string): number {
  const alvo = normalizar(rotulo);
  return segs.findIndex((s) => s.k === alvo);
}

/** Lê o texto de um DANFE. Não lança: o que não achar fica em branco e entra em `camposNaoLidos`. */
export function lerNfeDanfe(texto: string): NotaLida {
  const naoLidos: string[] = [];
  const segs = segmentar(texto);
  const fim = segs.length;

  // Campo obrigatório de ler (qualquer branco é aviso) e campo de quadro (vazio é "o documento não preenche").
  const obrigatorio = (campo: string, v: string | null): string | null => {
    if (v === null) naoLidos.push(campo);
    return v;
  };
  const quadro = (campo: string, rotulo: string, de: number, ate: number, conv: (v: string) => string | null = (v) => v): string | null => {
    const v = valorDoRotulo(segs, rotulo, de, ate);
    if (v === NAO) {
      naoLidos.push(campo);
      return null;
    }
    if (v === "") return null;
    const r = conv(v);
    if (r === null) naoLidos.push(campo);
    return r;
  };

  // Chave e o que dela se tira.
  const chave = acharChave(texto);
  const partes = chave ? partesDaChave(chave) : null;
  if (!chave || !partes) {
    naoLidos.push("chave_acesso", "numero", "serie");
  }
  const emitente_cnpj = obrigatorio("emitente_cnpj", partes ? partes.cnpj : null);

  // Nome do emitente: o canhoto diz "RECEBEMOS DE <nome> OS PRODUTOS ..." (CONFERIR, ver cabeçalho).
  const canhoto = /RECEBEMOS DE\s+(.{2,120}?)\s+OS PRODUTOS/i.exec(texto.replace(/\s+/g, " "));
  const emitente_nome = obrigatorio("emitente_nome", canhoto ? canhoto[1].trim() : null);

  // Quadros do DANFE (pelos títulos da tabela 3.8.1); sem o título, o quadro vai do começo ao fim do texto.
  const iCalc = indice(segs, "CÁLCULO DO IMPOSTO");
  const iTransp = indice(segs, "TRANSPORTADOR/VOLUMES TRANSPORTADOS");
  const iProd = indice(segs, "DADOS DOS PRODUTOS/SERVIÇOS");
  const totaisDe = iCalc >= 0 ? iCalc : 0;
  const totaisAte = iTransp >= 0 ? iTransp : iProd >= 0 ? iProd : fim;
  const transpDe = iTransp;
  const transpAte = iProd >= 0 ? iProd : fim;

  const dataBruta = valorDoRotulo(segs, "DATA DA EMISSÃO", 0, fim);
  const data_nf = obrigatorio(
    "data_nf",
    dataBruta === NAO ? null : (() => {
      const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dataBruta);
      if (!m) return null;
      const d = new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])));
      return d.getUTCFullYear() === Number(m[3]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[1])
        ? `${m[3]}-${m[2]}-${m[1]}`
        : null;
    })(),
  );
  const natBruta = valorDoRotulo(segs, "NATUREZA DA OPERAÇÃO", 0, fim);
  const natureza_operacao = obrigatorio("natureza_operacao", natBruta === NAO || natBruta === "" ? null : natBruta);

  const total = (campo: string, rotulo: string) => quadro(campo, rotulo, totaisDe, totaisAte, decimal);
  const totais = {
    valor_produtos: total("valor_produtos", "VALOR TOTAL DOS PRODUTOS"),
    valor_frete: total("valor_frete", "VALOR DO FRETE"),
    valor_seguro: total("valor_seguro", "VALOR DO SEGURO"),
    valor_desconto: total("valor_desconto", "DESCONTO"),
    valor_outros: total("valor_outros", "OUTRAS DESPESAS ACESSÓRIAS"),
    valor_icms: total("valor_icms", "VALOR DO ICMS"),
    valor_icms_st: total("valor_icms_st", "VALOR DO ICMS ST"),
    valor_ipi: total("valor_ipi", "VALOR DO IPI"),
    valor_pis: null,
    valor_cofins: null,
    valor_total: total("valor_total", "VALOR TOTAL DA NOTA"),
  };

  // Destinatário: só dentro do quadro DESTINATÁRIO/REMETENTE, até o próximo título de quadro.
  const iDest = indice(segs, "DESTINATÁRIO/REMETENTE");
  const fimDest = [indice(segs, "FATURA/DUPLICATAS"), indice(segs, "FATURA"), iCalc, iTransp, iProd].filter((j) => j > iDest);
  const destAte = fimDest.length > 0 ? Math.min(...fimDest) : fim;
  const emDest = (rotulos: string[], conv: (v: string) => string | null): string | null => {
    if (iDest >= 0) {
      for (const r of rotulos) {
        const v = valorDoRotulo(segs, r, iDest, destAte);
        if (v !== NAO && v !== "") return conv(v);
      }
    }
    return null;
  };
  const destinatario_cnpj = emDest(["CNPJ/CPF", "CNPJ"], (v) => {
    const d = v.replace(/\D/g, "");
    return d.length === 14 ? d : null;
  });
  const destinatario_nome = emDest(["NOME/RAZÃO SOCIAL", "RAZÃO SOCIAL"], (v) => v);
  if (destinatario_cnpj === null) naoLidos.push("destinatario_cnpj");
  if (destinatario_nome === null) naoLidos.push("destinatario_nome");

  // Transporte: só dentro do quadro do transportador.
  const emTransp = (campo: string, rotulo: string, conv: (v: string) => string | null, de = transpDe) =>
    transpDe < 0 ? (naoLidos.push(campo), null) : quadro(campo, rotulo, de, transpAte, conv);
  const iPlaca = transpDe < 0 ? -1 : segs.findIndex((s, j) => j >= transpDe && j < transpAte && s.k === normalizar("PLACA DO VEÍCULO"));
  const transporte = {
    frete_modalidade: emTransp("frete_modalidade", "FRETE POR CONTA DE", (v) => {
      const m = /^([0-4]|9)(?!\d)/.exec(v);
      return m ? FRETE[m[1]] : null;
    }),
    transportador_nome: emTransp("transportador_nome", "RAZÃO SOCIAL", (v) => v),
    transportador_documento: emTransp("transportador_documento", "CNPJ/CPF", (v) => {
      const d = v.replace(/\D/g, "");
      return d.length === 11 || d.length === 14 ? d : null;
    }),
    veiculo_placa: emTransp("veiculo_placa", "PLACA DO VEÍCULO", (v) => {
      const p = v.toUpperCase().replace(/[\s-]/g, "");
      return /^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(p) ? p : null;
    }),
    // A primeira UF depois da placa é a do veículo; a outra UF do quadro é a do endereço do transportador.
    veiculo_uf: emTransp("veiculo_uf", "UF", (v) => (/^[A-Za-z]{2}$/.test(v) ? v.toUpperCase() : null), iPlaca >= 0 ? iPlaca + 1 : transpDe),
    peso_liquido_kg: emTransp("peso_liquido_kg", "PESO LÍQUIDO", decimal),
    peso_bruto_kg: emTransp("peso_bruto_kg", "PESO BRUTO", decimal),
    volumes: emTransp("volumes", "QUANTIDADE DE VOLUMES", (v) => (/^\d+$/.test(v) ? v : null)),
  };

  // Itens e quantidade em toneladas (kg ou t; outra unidade a pessoa informa).
  const itens = lerItens(segs, iProd >= 0 ? iProd : 0, naoLidos);
  if (itens.length === 0) naoLidos.push("itens");
  const quantidade_t = somarToneladas(itens);
  if (quantidade_t === null) naoLidos.push("quantidade_t");

  return {
    cabecalho: {
      chave_acesso: chave ?? "",
      numero: partes?.numero ?? "",
      serie: partes?.serie ?? null,
      modelo: partes?.modelo ?? "55",
      data_nf,
      data_emissao: null,
      natureza_operacao,
      quantidade_t,
      autorizada: false,
      homologacao: /SEM VALOR FISCAL/i.test(texto),
    },
    emitente: { emitente_cnpj, emitente_nome },
    destinatario: { destinatario_cnpj, destinatario_nome },
    totais,
    transporte,
    itens,
    camposNaoLidos: naoLidos,
  };
}
