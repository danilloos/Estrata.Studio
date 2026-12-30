import type { AuditoriaRow } from "./schema";

/**
 * Auditoria: duas linhas para a mesma ação. Com o ato atômico do banco (0190 `definir_vinculo_projeto`, 0191
 * `definir_administrador_cliente`) o evento legível e a linha técnica do gatilho nascem na MESMA transação: mesmo instante
 * (`ts` é o relógio da transação), mesmo autor, mesmo alvo. A tela junta as duas: a linha técnica vira detalhe do evento
 * ("ver registro técnico") em vez de uma segunda linha solta. NADA é apagado nem escondido do banco; só a lista da tela muda.
 *
 * Como casa com segurança (todas as condições valem ao mesmo tempo):
 *  - vínculo: a linha técnica é de `projeto_membership`, tem o MESMO `ts` e o MESMO autor (não nulo) do evento, e o usuário
 *    e o projeto dentro dela (`antes`/`depois`) são o alvo (`entidade_id` do evento) e o `projeto_id` do evento;
 *  - administrador: a linha técnica é UPDATE de `app_user` do MESMO alvo, mesmo `ts` e mesmo autor (não nulo), e a marca
 *    `is_tenant_admin` é a que mudou (uma edição só de nome no mesmo instante não é absorvida);
 *  - uma linha técnica serve a UM evento só (a primeira que a reivindica), e o casamento só acontece entre linhas da MESMA
 *    página: se a gêmea cair em outra página ou não existir, a linha técnica continua aparecendo.
 */
export interface LinhaAgrupada {
  linha: AuditoriaRow;
  /** Linhas técnicas do gatilho absorvidas por este evento (vazio nas demais linhas). */
  tecnicas: AuditoriaRow[];
}

const EVENTOS_VINCULO = new Set(["vinculo_projeto_incluido", "vinculo_projeto_papel_alterado", "vinculo_projeto_removido", "laboratorio_do_usuario_alterado"]);
const EVENTOS_ADMIN = new Set(["administrador_promovido", "administrador_rebaixado"]);

function texto(v: unknown): string | null {
  return typeof v === "string" && v ? v : null;
}

function ehGemeaDeVinculo(evento: AuditoriaRow, t: AuditoriaRow): boolean {
  if (t.entidade_tipo !== "projeto_membership" || t.ts !== evento.ts || !t.user_id || t.user_id !== evento.user_id) return false;
  const corpo = (t.depois ?? t.antes) as Record<string, unknown> | null;
  return texto(corpo?.user_id) === evento.entidade_id && texto(corpo?.projeto_id) === texto(evento.depois?.projeto_id);
}

function ehGemeaDeAdministrador(evento: AuditoriaRow, t: AuditoriaRow): boolean {
  if (t.entidade_tipo !== "app_user" || t.acao !== "UPDATE" || t.ts !== evento.ts) return false;
  if (!t.user_id || t.user_id !== evento.user_id || t.entidade_id !== evento.entidade_id) return false;
  return Boolean(t.antes?.is_tenant_admin) !== Boolean(t.depois?.is_tenant_admin);
}

export function agruparGemeas(linhas: readonly AuditoriaRow[]): LinhaAgrupada[] {
  const absorvidas = new Set<string>();
  const porEvento = new Map<string, AuditoriaRow[]>();
  for (const e of linhas) {
    if (e.acao !== "EVENTO") continue;
    const tipo = texto(e.depois?.evento);
    if (!tipo || !(EVENTOS_VINCULO.has(tipo) || EVENTOS_ADMIN.has(tipo))) continue;
    const casa = EVENTOS_VINCULO.has(tipo) ? ehGemeaDeVinculo : ehGemeaDeAdministrador;
    const gemea = linhas.find((t) => t.acao !== "EVENTO" && !absorvidas.has(t.id) && casa(e, t));
    if (gemea) {
      absorvidas.add(gemea.id);
      porEvento.set(e.id, [gemea]);
    }
  }
  return linhas.filter((l) => !absorvidas.has(l.id)).map((l) => ({ linha: l, tecnicas: porEvento.get(l.id) ?? [] }));
}
