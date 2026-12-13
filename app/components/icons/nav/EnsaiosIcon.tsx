import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Ensaios: Balança com um cilindro sobre o prato. Origem: desenho próprio. */
export function EnsaiosIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M3.5 20.5 H20.5 L18 14.5 H6 Z" />
      <path d="M9 6 A3 1.25 0 0 1 15 6 A3 1.25 0 0 1 9 6" />
      <path d="M9 6 V14.5 M15 6 V14.5" />
    </NavIconBase>
  );
}
