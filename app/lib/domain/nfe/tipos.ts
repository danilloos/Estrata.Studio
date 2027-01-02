// Tipos da nota fiscal eletrônica lida de arquivo. Os nomes de campo repetem as colunas de
// `nota_fiscal` e `nota_fiscal_item` (migration 0274) sempre que há coluna.
//
// Números saem como texto decimal com ponto (ex.: "30.5000"), sem `number`, para não perder casas.
// `null` = o arquivo não traz o campo, ou traz e não deu para ler (nesse caso o nome vai em `camposNaoLidos`).

export interface CabecalhoLido {
  /** 44 dígitos, com dígito verificador conferido. */
  chave_acesso: string;
  /** Número da nota (nNF), sem zeros à esquerda. */
  numero: string;
  serie: string | null;
  /** Sempre "55" (NF-e); outro modelo é recusado. */
  modelo: string;
  /** Data da emissão, AAAA-MM-DD, como está no documento (sem mudar de fuso). */
  data_nf: string | null;
  /** Data e hora da emissão com fuso, como no documento (dhEmi). */
  data_emissao: string | null;
  natureza_operacao: string | null;
  /** Soma dos itens em kg ou t, em toneladas. `null` se algum item tem outra unidade ou quantidade ilegível. */
  quantidade_t: string | null;
  /** `true` só com protocolo de autorização (situação 100 ou 150); a nota solta vem `false`. */
  autorizada: boolean;
  /** Nota emitida em ambiente de homologação (sem valor fiscal). */
  homologacao: boolean;
}

export interface EmitenteLido {
  /** 14 dígitos; `null` se o emitente é pessoa física (CPF) ou o CNPJ não é numérico. */
  emitente_cnpj: string | null;
  emitente_nome: string | null;
}

export interface DestinatarioLido {
  /** 14 dígitos; `null` se o destinatário é pessoa física (CPF), o CNPJ não é numérico ou o documento não traz o grupo. */
  destinatario_cnpj: string | null;
  destinatario_nome: string | null;
}

export interface TotaisLidos {
  valor_produtos: string | null;
  valor_frete: string | null;
  valor_seguro: string | null;
  valor_desconto: string | null;
  valor_outros: string | null;
  valor_icms: string | null;
  valor_icms_st: string | null;
  valor_ipi: string | null;
  valor_pis: string | null;
  valor_cofins: string | null;
  valor_total: string | null;
}

export interface TransporteLido {
  /** Código e rótulo da modalidade do frete (modFrete), ex.: "0 - Remetente (CIF)". */
  frete_modalidade: string | null;
  transportador_nome: string | null;
  /** CNPJ (14) ou CPF (11), só dígitos. */
  transportador_documento: string | null;
  veiculo_placa: string | null;
  veiculo_uf: string | null;
  /** Soma dos volumes, em kg. */
  peso_liquido_kg: string | null;
  peso_bruto_kg: string | null;
  volumes: string | null;
}

export interface ItemLido {
  numero_item: number;
  codigo: string | null;
  descricao: string | null;
  ncm: string | null;
  cfop: string | null;
  /** Unidade comercial (uCom), como no documento. */
  unidade: string | null;
  quantidade: string | null;
  valor_unitario: string | null;
  valor_total: string | null;
  valor_icms: string | null;
  valor_ipi: string | null;
  valor_pis: string | null;
  valor_cofins: string | null;
}

export interface NotaLida {
  cabecalho: CabecalhoLido;
  emitente: EmitenteLido;
  destinatario: DestinatarioLido;
  totais: TotaisLidos;
  transporte: TransporteLido;
  itens: ItemLido[];
  /**
   * Campos que o arquivo traz mas não deu para ler, ou que não se pode concluir: `itens[2].quantidade`,
   * `quantidade_t`, `emitente_cnpj`. Campo simplesmente ausente do documento não entra aqui.
   */
  camposNaoLidos: string[];
}

export type ResultadoNfe = { ok: true; nota: NotaLida } | { ok: false; erro: string };
