/**
 * Minimização da resposta da BrasilAPI (T-260, DECISÃO-87 D16, LGPD art. 6º III).
 *
 * O cnpj/v1 devolve 40+ campos, entre eles o quadro de sócios (QSA), e-mail e telefone. O app grava em
 * `dados_brasilapi` (usina, empreiteira, fornecedor) só o que usa: razão social, nome fantasia, endereço da empresa,
 * situação cadastral e CNAE principal. A mesma lista vive no banco (`fn_brasilapi_reduzir`, migration
 * 0144) — teste de paridade em `lib/__tests__/brasilapi_campos_paridade_sql.test.ts`.
 */

export const BRASILAPI_CAMPOS_GRAVADOS = [
  "razao_social",
  "nome_fantasia",
  // Endereço da EMPRESA (T260b: tipo de logradouro e complemento entram; não é dado de pessoa).
  "descricao_tipo_de_logradouro",
  "logradouro",
  "numero",
  "complemento",
  "bairro",
  "municipio",
  "uf",
  "cep",
  "descricao_situacao_cadastral",
  "cnae_fiscal",
  "cnae_fiscal_descricao",
] as const;

/** Cópia só com os campos permitidos; nulo quando a entrada não é objeto ou não tem nenhum deles. */
export function reduzirDadosBrasilapi(dados: unknown): Record<string, unknown> | null {
  if (dados === null || typeof dados !== "object" || Array.isArray(dados)) return null;
  const origem = dados as Record<string, unknown>;
  const reduzido = Object.fromEntries(
    BRASILAPI_CAMPOS_GRAVADOS.filter((k) => Object.prototype.hasOwnProperty.call(origem, k)).map((k) => [k, origem[k]])
  );
  return Object.keys(reduzido).length > 0 ? reduzido : null;
}
