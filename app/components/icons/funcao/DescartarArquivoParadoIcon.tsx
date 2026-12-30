import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Descartar arquivo com carga parada (F04). Desenho próprio. */
export function DescartarArquivoParadoIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M14.5 2.7 19.8 8h-5.3z" {...props}>
      <path d="M5 8v-4.5h4M12.5 3.5H15l4 4V10M19 13v3M19 18.5v2h-2.5M13.5 20.5h-3M7.5 20.5H5v-2.5M5 15v-3.5M9.5 11.5l5 5M14.5 11.5l-5 5" />
    </NavIconBase>
  );
}
