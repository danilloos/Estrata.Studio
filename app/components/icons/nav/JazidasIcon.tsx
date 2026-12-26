import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Jazidas e pedreiras. Desenho próprio. */
export function JazidasIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M15.7 18.6 19 13.8l3.3 4.8z" {...props}>
      <path d="M2 4h5v5h4.5v5.5H15v6h7.5" />
    </NavIconBase>
  );
}
