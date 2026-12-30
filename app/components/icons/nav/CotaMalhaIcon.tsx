import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Cota da malha. Desenho próprio. */
export function CotaMalhaIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M9.2 9.2h5.6v5.6H9.2z" {...props}>
      <path d="M3.5 3.5h17v17h-17zM9.2 3.5v17M14.8 3.5v17M3.5 9.2h17M3.5 14.8h17" />
    </NavIconBase>
  );
}
