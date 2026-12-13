import type { CriarTenantValues } from "../schema";

/**
 * Colunas gravadas ao criar uma empresa (tenant). Fonte única: `criarTenantAction`
 * e o comando de primeira instalação (`lib/instalacao/primeira.ts`) montam o insert daqui.
 */
export function linhaNovoTenant(v: CriarTenantValues) {
  return {
    nome: v.nome,
    slug: v.slug,
    cnpj: v.cnpj,
    status: "ativo",
    politica_qualidade_nome: v.politica_qualidade_nome ?? null,
    politica_qualidade_codigo: v.politica_qualidade_codigo ?? null,
  };
}
