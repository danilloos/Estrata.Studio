import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Plano de controle: Lista de verificação. Origem: Lucide (list-checks), ISC. */
export function PlanoControleIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M13 5h8" />
      <path d="M13 12h8" />
      <path d="M13 19h8" />
      <path d="m3 17 2 2 4-4" />
      <path d="m3 7 2 2 4-4" />
    </NavIconBase>
  );
}
