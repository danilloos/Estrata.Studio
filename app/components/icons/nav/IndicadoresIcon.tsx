import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Indicadores. Desenho próprio. */
export function IndicadoresIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M12 5.5h3.6v15H12z" {...props}>
      <path d="M3.5 3v17.5H21M7 20.5v-6h3v6M17.5 20.5V11h3v9.5" />
    </NavIconBase>
  );
}
