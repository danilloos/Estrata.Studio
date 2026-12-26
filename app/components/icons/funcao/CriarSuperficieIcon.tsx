import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Criar superfície (F08). Desenho próprio. */
export function CriarSuperficieIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M17.4 13.8h2.4v2.6h2.6v2.4h-2.6v2.6h-2.4v-2.6h-2.6v-2.4h2.6z" {...props}>
      <path d="M11.5 19.5l-9-5L8.5 4.5l6 2.5 4.5 4M8.5 4.5l3 15 3-12.5" />
    </NavIconBase>
  );
}
