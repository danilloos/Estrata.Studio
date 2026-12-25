import type { ComponentType, SVGProps } from "react";
import { SuperficieTopograficaIcon } from "./SuperficieTopograficaIcon";
import { CargaArquivoIcon } from "./CargaArquivoIcon";
import { MedirArquivoIcon } from "./MedirArquivoIcon";
import { DescartarArquivoParadoIcon } from "./DescartarArquivoParadoIcon";
import { SuperficieAnuladaIcon } from "./SuperficieAnuladaIcon";
import { SecaoCorteIcon } from "./SecaoCorteIcon";
import { PerfilLongitudinalIcon } from "./PerfilLongitudinalIcon";
import { CriarSuperficieIcon } from "./CriarSuperficieIcon";

export type { NavIconProps } from "../nav/NavIconBase";
export {
  SuperficieTopograficaIcon,
  CargaArquivoIcon,
  MedirArquivoIcon,
  DescartarArquivoParadoIcon,
  SuperficieAnuladaIcon,
  SecaoCorteIcon,
  PerfilLongitudinalIcon,
  CriarSuperficieIcon,
};

/** Ícones de função (F01..F08): código do inventário -> ícone. */
export const FUNCAO_ICON_BY_ID: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  F01: SuperficieTopograficaIcon,
  F02: CargaArquivoIcon,
  F03: MedirArquivoIcon,
  F04: DescartarArquivoParadoIcon,
  F05: SuperficieAnuladaIcon,
  F06: SecaoCorteIcon,
  F07: PerfilLongitudinalIcon,
  F08: CriarSuperficieIcon,
};
