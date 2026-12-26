import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Tentar de novo (A17). Desenho próprio. */
export function TentarDeNovoIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M21.2 2.6v7.2H14z" {...props}>
      <path d="M19.8 14.8A8.3 8.3 0 1 1 18 6.3" />
    </NavIconBase>
  );
}
