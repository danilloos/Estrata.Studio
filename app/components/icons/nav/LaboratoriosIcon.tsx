import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Laboratórios: Frasco de laboratório com nível do líquido. Origem: Lucide (flask-conical), ISC. */
export function LaboratoriosIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2" />
      <path d="M6.453 15h11.094" />
      <path d="M8.5 2h7" />
    </NavIconBase>
  );
}
