import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Contratos: folha com linhas de texto e linha de assinatura. Desenho próprio. */
export function ContratosIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M8.5 16.2h4v2.3h-4z" {...props}>
      <path d="M5 3.5h14v17H5zM8.5 7.5h7M8.5 10.7h7M15 16.5l1.5 1.5 2-2.5" />
    </NavIconBase>
  );
}
