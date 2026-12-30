import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Plano de controle. Desenho próprio. */
export function PlanoControleIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M2.6 2.6h5.8v5.8H2.6z" {...props}>
      <path d="M11.5 5.5H21M11.5 12H21M11.5 18.5H21M3.5 10h4v4h-4zM3.5 16.5h4v4h-4z" />
    </NavIconBase>
  );
}
