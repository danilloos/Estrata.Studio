import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Copiar (A20). Desenho próprio. */
export function CopiarIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M8.2 8.2H21V21H8.2z" {...props}>
      <path d="M15.5 5.5v-2h-12v12h2" />
    </NavIconBase>
  );
}
