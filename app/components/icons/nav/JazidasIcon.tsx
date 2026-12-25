import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Jazidas e pedreiras: cava em bancadas. Origem: desenho próprio. */
export function JazidasIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M3 5h4v5h3v5h4v-5h3V5h4" />
      <path d="M3 20h18" />
    </NavIconBase>
  );
}
