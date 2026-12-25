import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Descartar arquivo com carga parada (F04): folha de contorno pontilhado com X. Origem: Lucide (file-x), ISC, com contorno pontilhado de desenho próprio. */
export function DescartarArquivoParadoIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <g strokeLinecap="butt" strokeDasharray="3 2.5">
        <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" />
      </g>
      <path d="M14 2v5a1 1 0 0 0 1 1h5" />
      <path d="m14.5 12.5-5 5" />
      <path d="m9.5 12.5 5 5" />
    </NavIconBase>
  );
}
