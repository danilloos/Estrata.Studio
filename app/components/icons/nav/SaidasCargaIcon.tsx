import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Saídas de carga: caminhão com seta maior para a direita na caçamba. Origem: silhueta do caminhão Lucide (truck), ISC, + seta de desenho próprio. */
export function SaidasCargaIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2" />
      <path d="M15 18H9" />
      <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14" />
      <circle cx="17" cy="18" r="2" />
      <circle cx="7" cy="18" r="2" />
      <path d="M4.5 11h7" />
      <path d="m8.5 8 3 3-3 3" />
    </NavIconBase>
  );
}
