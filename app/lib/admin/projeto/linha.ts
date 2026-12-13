import type { ProjetoFormValues } from "../schema";

/**
 * Colunas gravadas ao criar um projeto (concessão). Fonte única: `criarProjetoAction`
 * e o comando de primeira instalação (`lib/instalacao/primeira.ts`) montam o insert daqui.
 */
export function linhaNovoProjeto(tenantId: string, v: ProjetoFormValues) {
  return {
    tenant_id: tenantId,
    nome: v.nome,
    codigo: v.codigo,
    status: v.status,
  };
}
