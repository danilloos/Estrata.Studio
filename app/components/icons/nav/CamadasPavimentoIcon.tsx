import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Camadas de pavimento: bloco em faixas de espessuras diferentes, base com grãos. Origem: desenho próprio. */
export function CamadasPavimentoIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <rect x="3" y="4" width="18" height="16" rx="1.5" />
      <path d="M3 8h18" />
      <path d="M3 13h18" />
      <path d="M8 17h.01" />
      <path d="M12 17h.01" />
      <path d="M16 17h.01" />
    </NavIconBase>
  );
}
