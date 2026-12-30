import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Ligantes (conta de ligante). Desenho próprio: tanque com o nível registrado. */
export function LigantesIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M5.5 13h13v7.5h-13z" {...props}>
      <path d="M5.5 5h13v15.5h-13zM12 2v3M3 20.5h18" />
    </NavIconBase>
  );
}
