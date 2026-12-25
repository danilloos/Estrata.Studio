import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Trechos homogêneos: barra dividida em três trechos. Origem: desenho próprio. */
export function TrechosHomogeneosIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <rect x="3" y="8" width="18" height="8" rx="1.5" />
      <path d="M9 8v8" />
      <path d="M15 8v8" />
    </NavIconBase>
  );
}
