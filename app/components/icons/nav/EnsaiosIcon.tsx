import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Ensaios: corpo de prova entre os pratos da prensa, com a linha de ruptura. Origem: desenho próprio. */
export function EnsaiosIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M5 3.5h14" />
      <path d="M5 20.5h14" />
      <path d="M8 7v10h8V7z" />
      <path d="M12 7l-1.5 3.5 3 2L12 17" />
    </NavIconBase>
  );
}
