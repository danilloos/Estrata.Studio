import { COR_PADRAO } from "@/lib/theme/acento";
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
    // O valor padrão da coluna no banco é outra cor: cliente novo começa na paleta do Estrata.
    cor_acento: COR_PADRAO,
    politica_qualidade_nome: v.politica_qualidade_nome ?? null,
    politica_qualidade_codigo: v.politica_qualidade_codigo ?? null,
  };
}
