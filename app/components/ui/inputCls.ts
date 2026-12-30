import clsx from "clsx";

/**
 * Classes de input de formulário — T-116 (2026-09-04).
 *
 * Extraído de cópias locais espalhadas por `*FormPanel.tsx`. A auditoria
 * `/ponytail-audit` reportou "27 cópias idênticas"; a medição real achou
 * **dois estilos genuinamente distintos** (13 + 9 arquivos) e 5 one-offs
 * legítimos. Os dois estilos ficam como exports separados de propósito:
 * unificá-los mudaria o render de 13 ou de 9 telas, o que é decisão de
 * Design System, não de deduplicação. Os 5 one-offs (`JazidaFormPanel`/
 * `PontosColetaPanel` com `rounded-input`/`border-data`, `FichaStatusActions`
 * textarea sem argumento, `GradeFicha` com assinatura própria de severidade,
 * `NfeFormPanel` com `text-body-sm`) continuam locais — são variação real,
 * não cópia.
 *
 * Se um dia o DS unificar os dois, colapsar aqui resolve os 22 callers.
 */

/**
 * Estilo compacto (13 callers): sem fundo próprio. O foco é o contorno de 3px do `globals.css`.
 */
export function inputCls(hasError: boolean): string {
  return clsx(
    "w-full px-3 py-2 border rounded-md text-app-body text-forest-ink",
    "focus:border-accent-500 transition-colors",
    hasError ? "border-status-block-dot" : "border-input"
  );
}

/**
 * Estilo de campo completo (9 callers): fundo `bg-paper`, placeholder e
 * estado `disabled` tratados, borda `border-input`.
 */
export function inputClsPaper(hasError: boolean): string {
  return clsx(
    "block w-full",
    "bg-paper border rounded-md",
    "px-3 py-2 text-app-body text-forest-ink",
    "placeholder:text-lichen",
    "focus:border-accent-500",
    "disabled:opacity-60",
    hasError ? "border-status-block-dot" : "border-input"
  );
}

/**
 * T-217 achado 11 — admin (`app/(admin)/admin/**`): 10 cópias locais com a
 * MESMA string (`const inputCls = "..."`). Estilo `rounded-input`
 * distinto dos dois acima. As variantes com
 * string diferente (`LimitesAceitePanel`, `NovaFichaWizard`, `TarefaFormPanel`)
 * ficam locais.
 */
export const inputClsData = "mt-1 w-full px-3 py-2 rounded-input border border-input text-app-body";
