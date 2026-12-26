import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Produção. Desenho próprio. */
export function ProducaoIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M6.8 15.5h2.4v3H6.8zM10.8 13.5h2.4v5h-2.4zM14.8 11.8h2.4v6.7h-2.4z" {...props}>
      <path d="M3.5 5.5h17v15h-17zM3.5 9.5h17M8 3v4M16 3v4" />
    </NavIconBase>
  );
}
