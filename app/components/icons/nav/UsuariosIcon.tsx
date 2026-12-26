import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Usuários. Desenho próprio. */
export function UsuariosIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M17.2 5.4a2.9 2.9 0 1 0 .01 0zM16.6 12.8h1.6A3.8 3.8 0 0 1 22 16.6v4.8h-4.6V18c0-2-.3-3.6-.8-5.2z" {...props}>
      <path d="M9 4a3.4 3.4 0 1 0 .01 0M2.5 20.5V18A4.5 4.5 0 0 1 7 13.5h4a4.5 4.5 0 0 1 4.5 4.5v2.5z" />
    </NavIconBase>
  );
}
