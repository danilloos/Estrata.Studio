import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Monitoração do pavimento: a faixa da pista e, sobre ela, o traço das leituras com o ponto medido. Desenho próprio. */
export function MonitoracaoPavimentoIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M14.3 4.8h3.4v3.4h-3.4z" {...props}>
      <path d="M3 17.5h18v3H3zM3 13.5l5-4 3.5 3 4.5-6 5 5.5" />
    </NavIconBase>
  );
}
