import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Minha empresa: prédio com a placa da marca. Desenho próprio. */
export function MinhaEmpresaIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M7 7h5v5H7z" {...props}>
      <path d="M4 20.5v-17h11v17M15 10.5h5v10M1.5 20.5h21M9.5 20.5V16" />
    </NavIconBase>
  );
}
