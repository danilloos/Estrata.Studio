import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Insumos padrão. Desenho próprio. */
export function InsumosIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M2.8 3.2h18.4v4.6H2.8z" {...props}>
      <path d="M4.8 8v12.5h14.4V8M9.5 12.5h5" />
    </NavIconBase>
  );
}
