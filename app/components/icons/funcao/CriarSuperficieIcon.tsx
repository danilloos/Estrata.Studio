import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Criar superfície (F08): malha reduzida com sinal de mais. Origem: desenho próprio. */
export function CriarSuperficieIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M3 15 6.5 6.5 13.5 5l4 5.5L12 18z" />
      <path d="M3 15l7.5-3.5" />
      <path d="M6.5 6.5l4 5" />
      <path d="M17.5 10.5l-7 1" />
      <path d="M12 18l-1.5-6.5" />
      <path d="M18.5 16v5" />
      <path d="M16 18.5h5" />
    </NavIconBase>
  );
}
