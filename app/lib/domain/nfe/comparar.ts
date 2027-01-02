// Compara a nota lida do arquivo com a nota já gravada. Cálculo puro: só importa de `lib/domain`.
//
// Regras:
//   - valor e quantidade são comparados como número decimal ("10.50" é igual a "10.5");
//   - texto é comparado sem diferença de caixa e de espaços nas pontas;
//   - campo vazio de um lado não é diferença: no arquivo, não há o que comparar; na nota gravada, o "completar" preenche o campo.
// Só entra na lista o campo que os dois lados têm e que diverge. O tipo `NotaGravada` é o formato mínimo (estrutural) de uma linha
// de `nota_fiscal`; `NfeDetalhe` (em `lib/nfe`) e a linha do banco cabem nele sem importação.

import type { NotaLida } from "./tipos";

type Valor = string | number | null | undefined;

export interface NotaGravada {
  numero?: Valor;
  data_nf?: Valor;
  quantidade_t?: Valor;
  chave_acesso?: Valor;
  serie?: Valor;
  modelo?: Valor;
  emitente_cnpj?: Valor;
  emitente_nome?: Valor;
  natureza_operacao?: Valor;
  valor_produtos?: Valor;
  valor_frete?: Valor;
  valor_seguro?: Valor;
  valor_desconto?: Valor;
  valor_outros?: Valor;
  valor_icms?: Valor;
  valor_icms_st?: Valor;
  valor_ipi?: Valor;
  valor_pis?: Valor;
  valor_cofins?: Valor;
  valor_total?: Valor;
  frete_modalidade?: Valor;
  transportador_nome?: Valor;
  transportador_documento?: Valor;
  veiculo_placa?: Valor;
  veiculo_uf?: Valor;
  peso_liquido_kg?: Valor;
  peso_bruto_kg?: Valor;
  volumes?: Valor;
}

export interface Diferenca {
  campo: string;
  /** Valor do arquivo, como foi lido. */
  arquivo: string;
  /** Valor gravado, como está na nota. */
  gravado: string;
}

type Tipo = "texto" | "decimal";

/** Campos comparados, na ordem em que a lista de diferenças sai; `do` tira o valor do arquivo lido. */
const CAMPOS: { campo: keyof NotaGravada; tipo: Tipo; do: (n: NotaLida) => Valor }[] = [
  { campo: "chave_acesso", tipo: "texto", do: (n) => n.cabecalho.chave_acesso },
  { campo: "numero", tipo: "texto", do: (n) => n.cabecalho.numero },
  { campo: "serie", tipo: "texto", do: (n) => n.cabecalho.serie },
  { campo: "modelo", tipo: "texto", do: (n) => n.cabecalho.modelo },
  { campo: "data_nf", tipo: "texto", do: (n) => n.cabecalho.data_nf },
  { campo: "emitente_cnpj", tipo: "texto", do: (n) => n.emitente.emitente_cnpj },
  { campo: "emitente_nome", tipo: "texto", do: (n) => n.emitente.emitente_nome },
  { campo: "natureza_operacao", tipo: "texto", do: (n) => n.cabecalho.natureza_operacao },
  { campo: "quantidade_t", tipo: "decimal", do: (n) => n.cabecalho.quantidade_t },
  { campo: "valor_produtos", tipo: "decimal", do: (n) => n.totais.valor_produtos },
  { campo: "valor_frete", tipo: "decimal", do: (n) => n.totais.valor_frete },
  { campo: "valor_seguro", tipo: "decimal", do: (n) => n.totais.valor_seguro },
  { campo: "valor_desconto", tipo: "decimal", do: (n) => n.totais.valor_desconto },
  { campo: "valor_outros", tipo: "decimal", do: (n) => n.totais.valor_outros },
  { campo: "valor_icms", tipo: "decimal", do: (n) => n.totais.valor_icms },
  { campo: "valor_icms_st", tipo: "decimal", do: (n) => n.totais.valor_icms_st },
  { campo: "valor_ipi", tipo: "decimal", do: (n) => n.totais.valor_ipi },
  { campo: "valor_pis", tipo: "decimal", do: (n) => n.totais.valor_pis },
  { campo: "valor_cofins", tipo: "decimal", do: (n) => n.totais.valor_cofins },
  { campo: "valor_total", tipo: "decimal", do: (n) => n.totais.valor_total },
  { campo: "frete_modalidade", tipo: "texto", do: (n) => n.transporte.frete_modalidade },
  { campo: "transportador_nome", tipo: "texto", do: (n) => n.transporte.transportador_nome },
  { campo: "transportador_documento", tipo: "texto", do: (n) => n.transporte.transportador_documento },
  { campo: "veiculo_placa", tipo: "texto", do: (n) => n.transporte.veiculo_placa },
  { campo: "veiculo_uf", tipo: "texto", do: (n) => n.transporte.veiculo_uf },
  { campo: "peso_liquido_kg", tipo: "decimal", do: (n) => n.transporte.peso_liquido_kg },
  { campo: "peso_bruto_kg", tipo: "decimal", do: (n) => n.transporte.peso_bruto_kg },
  { campo: "volumes", tipo: "decimal", do: (n) => n.transporte.volumes },
];

const texto = (v: Valor): string => (v === null || v === undefined ? "" : String(v).trim());

/** "10.50" e "10.5" viram "10.5"; "0010" vira "10"; o que não é decimal simples segue como texto. */
function decimal(s: string): string {
  const m = /^(-?)(\d+)(?:\.(\d*))?$/.exec(s);
  if (!m) return s.toLowerCase();
  const inteiro = m[2].replace(/^0+(?=\d)/, "");
  const frac = (m[3] ?? "").replace(/0+$/, "");
  const r = frac ? `${inteiro}.${frac}` : inteiro;
  return r === "0" ? "0" : m[1] + r;
}

function chaveDeComparacao(v: string, tipo: Tipo): string {
  return tipo === "decimal" ? decimal(v) : v.toLowerCase();
}

/** Diferenças entre o arquivo e a nota gravada (campo, valor do arquivo, valor gravado). Lista vazia = nada diverge. */
export function compararNotas(lida: NotaLida, gravada: NotaGravada): Diferenca[] {
  const saida: Diferenca[] = [];
  for (const c of CAMPOS) {
    const doArquivo = texto(c.do(lida));
    const daNota = texto(gravada[c.campo]);
    if (doArquivo === "" || daNota === "") continue;
    if (chaveDeComparacao(doArquivo, c.tipo) !== chaveDeComparacao(daNota, c.tipo)) {
      saida.push({ campo: c.campo, arquivo: doArquivo, gravado: daNota });
    }
  }
  return saida;
}
