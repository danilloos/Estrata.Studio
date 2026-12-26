import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Enviar link (A23). Desenho próprio. */
export function EnviarLinkIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M21 3 10 13.5 14 21z" {...props}>
      <path d="M21 3 3 10l7 3.5L14 21z" />
    </NavIconBase>
  );
}
