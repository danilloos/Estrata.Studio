import { obrasQuePossoGerir, podeGerirLigante } from "@/lib/auth";
import { lerOpcoesPedido } from "./queries";
import type { OpcoesPedido } from "./schema";

/**
 * O que o formulário de novo pedido oferece a esta sessão: as usinas em que ela gere a conta e, nelas, as obras que ela
 * gere (o banco só aceita pedido de quem é gestor da obra). Nada a oferecer, ou erro de leitura: nulo, e a tela não mostra o botão.
 */
export async function opcoesParaPedido(soUsinaId?: string): Promise<OpcoesPedido | null> {
  const r = await lerOpcoesPedido();
  if (!r.ok) return null;
  const usinas: OpcoesPedido["usinas"] = [];
  for (const u of r.usinas) {
    if ((soUsinaId && u.id !== soUsinaId) || !(await podeGerirLigante(u.id))) continue;
    const obras = await obrasQuePossoGerir(u.obras);
    if (obras.length > 0) usinas.push({ ...u, obras });
  }
  return usinas.length > 0 ? { usinas, ligantes: r.ligantes, fornecedores: r.fornecedores } : null;
}
