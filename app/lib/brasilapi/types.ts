/**
 * Types TypeScript do response da BrasilAPI (T-BrasilAPI).
 *
 * Derivados do schema real validado via fetch ao endpoint
 * `https://brasilapi.com.br/api/cnpj/v1/{cnpj}`.
 *
 * Mantemos apenas os campos úteis para o PaviCycle — o response completo da
 * BrasilAPI tem 40+ campos (QSA completo, regime tributário histórico, etc.).
 * Desde a T-260 (DECISÃO-87 D16) o jsonb `dados_brasilapi` guarda só os
 * campos de `BRASILAPI_CAMPOS_GRAVADOS` (`lib/domain/brasilapi.ts`).
 *
 * Fonte: https://brasilapi.com.br/docs
 */

// ----------------------------------------------------------------------------
// CNPJ — /api/cnpj/v1/{cnpj}
// ----------------------------------------------------------------------------

/**
 * Response do endpoint CNPJ da BrasilAPI.
 * Campos selecionados do response completo — os relevantes para cadastro
 * de fornecedor/usina/empreiteira no PaviCycle.
 */
export interface CnpjResponse {
  /** Razão social oficial (Receita Federal). */
  razao_social: string;
  /** Nome fantasia (comercial). Pode ser vazio. */
  nome_fantasia: string;
  /** CNPJ apenas dígitos (14). */
  cnpj: string;
  /** Capital social em reais. */
  capital_social: number;
  /** Porte (ex.: "DEMAIS", "MICRO EMPRESA"). */
  porte: string;
  /** Descrição da situação cadastral (ex.: "ATIVA", "BAIXADA", "SUSPENSA"). */
  descricao_situacao_cadastral: string;
  /** Data da situação cadastral (YYYY-MM-DD). */
  data_situacao_cadastral: string;
  /** Situação especial (falência, recuperação judicial) — null se nenhuma. */
  situacao_especial: string | null;
  /** Data da situação especial. */
  data_situacao_especial: string | null;
  /**
   * Endereço — campos FLAT na raiz do payload (T-62: o cnpj/v1 da BrasilAPI
   * NÃO aninha endereço; formato aninhado anterior era um tipo inventado que
   * quebrava o lookup em runtime com TypeError e falso "Falha de rede").
   */
  descricao_tipo_de_logradouro: string;
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  municipio: string;
  codigo_municipio: number;
  codigo_municipio_ibge: number;
  uf: string;
  cep: string;
  /** Código CNAE da atividade principal. */
  cnae_fiscal: number;
  /** Descrição da atividade principal. */
  cnae_fiscal_descricao: string;
  /** Atividades secundárias. */
  cnaes_secundarios: Array<{
    codigo: number;
    descricao: string;
  }>;
  /** DDD + telefone principal. */
  ddd_telefone_1: string;
  /** DDD + telefone secundário. */
  ddd_telefone_2: string;
  /** E-mail (null se não informado). */
  email: string | null;
  /** Data de início da atividade (YYYY-MM-DD). */
  data_inicio_atividade: string;
  /** Matriz (1) ou filial (2). */
  descricao_identificador_matriz_filial: string;
}

// ----------------------------------------------------------------------------
// CEP — /api/cep/v2/{cep}
// ----------------------------------------------------------------------------

/**
 * Response do endpoint CEP v2 da BrasilAPI.
 */
export interface CepResponse {
  /** CEP (8 dígitos). */
  cep: string;
  /** Tipo do logradouro (ex.: "Avenida", "Rua"). */
  street: string;
  /** Bairro. */
  neighborhood: string;
  /** Cidade. */
  city: string;
  /** Sigla do estado. */
  state: string;
  /** Latitude (string — BrasilAPI retorna como string). */
  location?: {
    type: string;
    coordinates: {
      longitude: string;
      latitude: string;
    };
  };
  /** DDD da região. */
  ddd?: string;
}

// ----------------------------------------------------------------------------
// Erros normalizados
// ----------------------------------------------------------------------------

export type BrasilApiErro =
  | "nao_encontrado"
  | "rate_limit"
  | "indisponivel"
  | "timeout"
  | "nao_autenticado";

export interface BrasilApiErroResult {
  erro: BrasilApiErro;
  mensagem: string;
}
