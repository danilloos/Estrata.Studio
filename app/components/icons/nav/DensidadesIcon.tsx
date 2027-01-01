import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Densidades: balança com um volume em cada prato. Desenho próprio. */
export function DensidadesIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M3.2 8.5h5.6v5H3.2z" {...props}>
      <path d="M12 3v17.5M7 20.5h10M4 5.5h16M1.5 13.5h9M13.5 13.5h9M16 10.5h4v3h-4z" />
    </NavIconBase>
  );
}
