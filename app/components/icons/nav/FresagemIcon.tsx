import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Fresagem: fresadora (corpo, braço, tambor) sobre o degrau do pavimento. Origem: desenho próprio. */
export function FresagemIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M6 3h12a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" />
      <path d="M10 8v4" />
      <circle cx="10" cy="15.5" r="3.5" />
      <path d="M10 15.5h.01" />
      <path d="M2 19h13v-4h7" />
    </NavIconBase>
  );
}
