/**
 * Tipos compartilhados do domínio PaviCycle.
 *
 * Estes tipos SÃO a interface entre o motor de regras (lib/domain/) e a UI
 * (componentes/ui/ — especificamente CalcPopover em T-05). O motor retorna
 * `CalcResultado`; o CalcPopover o consome diretamente como props.
 *
 * Domínio permanece puro TS — não importa nada de UI. A UI importa daqui.
 * `StatusBadgeStatus` mora aqui (e `components/ui/StatusBadge` o reexporta)
 * para que `lib/` o use sem importar de `components/`.
 */

/** Status aceitos pelo StatusBadge — 17 valores em 4 tons (ver StatusBadge.tsx). */
export type StatusBadgeStatus =
  | "valido"
  | "liberado"
  | "conforme"
  | "sincronizado"
  | "concluida"
  | "aprovado"
  | "atencao"
  | "pendente"
  | "em-execucao"
  | "em_andamento"
  | "bloqueado"
  | "nao-conforme"
  | "reprovado"
  | "rascunho"
  | "planejada"
  | "obsoleto"
  | "nao_iniciada";

/**
 * Variável de entrada exibida no CalcPopover.
 * `label` é o nome do campo (ex.: "Massa CAP"), `value` é o valor formatado
 * pt-BR pronto para exibição (ex.: "5.200 kg", "5,20%").
 */
export interface VarEntrada {
  label: string;
  value: string;
}

/**
 * Saída de um cálculo de domínio — contrato direto com CalcPopover.
 *
 * - `value`: valor final formatado pt-BR (ex.: "5,20%", "5.200 kg", "0,20 p.p.")
 * - `formula`: string legível para humanos (renderizada em monoespaço no popover)
 * - `vars`: variáveis de entrada que justificam o `value`
 * - `norm`: norma técnica de referência (texto livre, ex.: o nome da regra); se ausente, o popover
 *   omite o badge (regra sem norma vinculada).
 */
export interface CalcResultado {
  value: string;
  formula: string;
  vars: VarEntrada[];
  norm?: string;
}

/**
 * Status de lote/usinagem emitidos pelas regras de decisão.
 * Subset de StatusBadgeStatus (compatible por estrutura, sem import).
 * - "valido"     → dentro da tolerância
 * - "atencao"    → próximo do limite (warning, não bloqueia)
 * - "bloqueado"  → fora da tolerância
 */
export type StatusLote = "valido" | "atencao" | "bloqueado";

/**
 * Resultado de uma regra de decisão (que produz status + cálculo).
 * Combina o `CalcResultado` (memória de cálculo) com a decisão de status
 * e um texto explicativo curto para a UI (faixa de tolerância, painel de
 * bloqueio, etc.).
 */
export interface DecisaoRegra {
  status: StatusLote;
  calc: CalcResultado;
  detalhe: string;
}
