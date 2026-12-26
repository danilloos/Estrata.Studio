import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Notas fiscais. Desenho próprio. */
export function NotasFiscaisIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M11 13h5v3.2h-5z" {...props}>
      <path d="M5 3.5h14v17l-2.3-1.7-2.4 1.7-2.3-1.7-2.3 1.7-2.4-1.7L5 20.5zM8.5 7.5h7M8.5 10.7h4" />
    </NavIconBase>
  );
}
