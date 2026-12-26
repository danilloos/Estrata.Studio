import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Equipamentos. Desenho próprio. */
export function EquipamentosIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M8 4h8l1.3 4.5H6.7z" {...props}>
      <path d="M4 9.5h16M12 9.5v3M7 12.5h10l1.5 8h-13zM10 16.5h4" />
    </NavIconBase>
  );
}
