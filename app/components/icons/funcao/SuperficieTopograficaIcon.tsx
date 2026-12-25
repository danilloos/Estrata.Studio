import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Superfície topográfica (F01, M37): malha de triângulos. Origem: desenho próprio. */
export function SuperficieTopograficaIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M3 16 7 6l9-2 5 8-7 8z" />
      <path d="M3 16l8.5-4" />
      <path d="M7 6l4.5 6" />
      <path d="M16 4l-4.5 8" />
      <path d="M21 12l-9.5 0" />
      <path d="M14 20l-2.5-8" />
    </NavIconBase>
  );
}
