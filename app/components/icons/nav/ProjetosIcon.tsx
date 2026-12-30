import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Projetos. Desenho próprio. */
export function ProjetosIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M16 2h5v5h-5z" {...props}>
      <path d="M5.5 18.5h10a3.5 3.5 0 0 0 0-7h-7a3.5 3.5 0 0 1 0-7h7M2.5 16.5h3v4h-3z" />
    </NavIconBase>
  );
}
