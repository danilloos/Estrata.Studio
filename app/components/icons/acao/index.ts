import type { ComponentType, SVGProps } from "react";
import { NovoIcon } from "./NovoIcon";
import { SalvarIcon } from "./SalvarIcon";
import { EditarIcon } from "./EditarIcon";
import { ExcluirIcon } from "./ExcluirIcon";
import { DescartarRascunhoIcon } from "./DescartarRascunhoIcon";
import { AnularIcon } from "./AnularIcon";
import { FiltrarIcon } from "./FiltrarIcon";
import { LimparFiltrosIcon } from "./LimparFiltrosIcon";
import { BuscarIcon } from "./BuscarIcon";
import { ExportarPlanilhaIcon } from "./ExportarPlanilhaIcon";
import { ExportarPdfIcon } from "./ExportarPdfIcon";
import { ImprimirIcon } from "./ImprimirIcon";
import { EnviarArquivoIcon } from "./EnviarArquivoIcon";
import { BaixarIcon } from "./BaixarIcon";
import { FecharIcon } from "./FecharIcon";
import { VoltarIcon } from "./VoltarIcon";
import { TentarDeNovoIcon } from "./TentarDeNovoIcon";
import { ValidarIcon } from "./ValidarIcon";
import { ReprovarIcon } from "./ReprovarIcon";
import { CopiarIcon } from "./CopiarIcon";
import { VerDetalheIcon } from "./VerDetalheIcon";
import { AbrirNoMapaIcon } from "./AbrirNoMapaIcon";
import { EnviarLinkIcon } from "./EnviarLinkIcon";
import { ReabrirIcon } from "./ReabrirIcon";
import { DevolverIcon } from "./DevolverIcon";
import { EntrarIcon } from "./EntrarIcon";
import { MenuIcon } from "./MenuIcon";

export type { NavIconProps } from "../nav/NavIconBase";
export {
  NovoIcon,
  SalvarIcon,
  EditarIcon,
  ExcluirIcon,
  DescartarRascunhoIcon,
  AnularIcon,
  FiltrarIcon,
  LimparFiltrosIcon,
  BuscarIcon,
  ExportarPlanilhaIcon,
  ExportarPdfIcon,
  ImprimirIcon,
  EnviarArquivoIcon,
  BaixarIcon,
  FecharIcon,
  VoltarIcon,
  TentarDeNovoIcon,
  ValidarIcon,
  ReprovarIcon,
  CopiarIcon,
  VerDetalheIcon,
  AbrirNoMapaIcon,
  EnviarLinkIcon,
  ReabrirIcon,
  DevolverIcon,
  EntrarIcon,
  MenuIcon,
};

/** Ícones de ação (A01..A27): código do inventário -> ícone. */
export const ACAO_ICON_BY_ID: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  A01: NovoIcon,
  A02: SalvarIcon,
  A03: EditarIcon,
  A04: ExcluirIcon,
  A05: DescartarRascunhoIcon,
  A06: AnularIcon,
  A07: FiltrarIcon,
  A08: LimparFiltrosIcon,
  A09: BuscarIcon,
  A10: ExportarPlanilhaIcon,
  A11: ExportarPdfIcon,
  A12: ImprimirIcon,
  A13: EnviarArquivoIcon,
  A14: BaixarIcon,
  A15: FecharIcon,
  A16: VoltarIcon,
  A17: TentarDeNovoIcon,
  A18: ValidarIcon,
  A19: ReprovarIcon,
  A20: CopiarIcon,
  A21: VerDetalheIcon,
  A22: AbrirNoMapaIcon,
  A23: EnviarLinkIcon,
  A24: ReabrirIcon,
  A25: DevolverIcon,
  A26: EntrarIcon,
  A27: MenuIcon,
};
