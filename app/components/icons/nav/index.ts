import type { ComponentType, SVGProps } from "react";
import { HomeIcon } from "./HomeIcon";
import { IndicadoresIcon } from "./IndicadoresIcon";
import { MapasIcon } from "./MapasIcon";
import { TarefasIcon } from "./TarefasIcon";
import { NaoConformidadesIcon } from "./NaoConformidadesIcon";
import { NotasFiscaisIcon } from "./NotasFiscaisIcon";
import { UsinagemIcon } from "./UsinagemIcon";
import { SaidasCargaIcon } from "./SaidasCargaIcon";
import { LigantesIcon } from "./LigantesIcon";
import { PilhasRapIcon } from "./PilhasRapIcon";
import { DensidadesIcon } from "./DensidadesIcon";
import { FresagemIcon } from "./FresagemIcon";
import { DescargaIcon } from "./DescargaIcon";
import { AplicacaoIcon } from "./AplicacaoIcon";
import { ProducaoIcon } from "./ProducaoIcon";
import { FichasEnsaioIcon } from "./FichasEnsaioIcon";
import { AmostrasIcon } from "./AmostrasIcon";
import { EtiquetasIcon } from "./EtiquetasIcon";
import { RecebimentoIcon } from "./RecebimentoIcon";
import { EnsaiosIcon } from "./EnsaiosIcon";
import { ConcretoMoldadoIcon } from "./ConcretoMoldadoIcon";
import { EstudosIcon } from "./EstudosIcon";
import { DimensionamentoIcon } from "./DimensionamentoIcon";
import { JazidasIcon } from "./JazidasIcon";
import { SondagensIcon } from "./SondagensIcon";
import { MonitoracaoPavimentoIcon } from "./MonitoracaoPavimentoIcon";
import { CadastroRodoviarioIcon } from "./CadastroRodoviarioIcon";
import { UsinasIcon } from "./UsinasIcon";
import { EmpreiteirasIcon } from "./EmpreiteirasIcon";
import { CaminhoesIcon } from "./CaminhoesIcon";
import { FornecedoresIcon } from "./FornecedoresIcon";
import { LaboratoriosIcon } from "./LaboratoriosIcon";
import { EquipamentosIcon } from "./EquipamentosIcon";
import { AdminHomeIcon } from "./AdminHomeIcon";
import { ImplantacaoIcon } from "./ImplantacaoIcon";
import { ProjetosIcon } from "./ProjetosIcon";
import { LotesIcon } from "./LotesIcon";
import { ObrasIcon } from "./ObrasIcon";
import { UsuariosIcon } from "./UsuariosIcon";
import { PermissoesIcon } from "./PermissoesIcon";
import { MinhaEmpresaIcon } from "./MinhaEmpresaIcon";
import { PrivacidadeIcon } from "./PrivacidadeIcon";
import { AuditoriaIcon } from "./AuditoriaIcon";
import { PlanoControleIcon } from "./PlanoControleIcon";
import { CamadasPavimentoIcon } from "./CamadasPavimentoIcon";
import { UnidadesGeotecnicasIcon } from "./UnidadesGeotecnicasIcon";
import { CotaMalhaIcon } from "./CotaMalhaIcon";
import { ConcessoesIcon } from "./ConcessoesIcon";
import { MasterAdminsIcon } from "./MasterAdminsIcon";
import { InsumosIcon } from "./InsumosIcon";
import { TrechosHomogeneosIcon } from "./TrechosHomogeneosIcon";
// F01 e F07 também são os ícones de Superfícies (M37) e Perfil da rodovia (M21): reexporte, sem duplicar.
import { SuperficieTopograficaIcon, PerfilLongitudinalIcon } from "../funcao";

export type { NavIconProps } from "./NavIconBase";
export {
  HomeIcon,
  IndicadoresIcon,
  MapasIcon,
  TarefasIcon,
  NaoConformidadesIcon,
  NotasFiscaisIcon,
  UsinagemIcon,
  SaidasCargaIcon,
  LigantesIcon,
  PilhasRapIcon,
  DensidadesIcon,
  FresagemIcon,
  DescargaIcon,
  AplicacaoIcon,
  ProducaoIcon,
  FichasEnsaioIcon,
  RecebimentoIcon,
  AmostrasIcon,
  EtiquetasIcon,
  EnsaiosIcon,
  ConcretoMoldadoIcon,
  EstudosIcon,
  DimensionamentoIcon,
  JazidasIcon,
  SondagensIcon,
  MonitoracaoPavimentoIcon,
  CadastroRodoviarioIcon,
  UsinasIcon,
  EmpreiteirasIcon,
  CaminhoesIcon,
  FornecedoresIcon,
  LaboratoriosIcon,
  EquipamentosIcon,
  AdminHomeIcon,
  ImplantacaoIcon,
  ProjetosIcon,
  LotesIcon,
  ObrasIcon,
  UsuariosIcon,
  PermissoesIcon,
  MinhaEmpresaIcon,
  PrivacidadeIcon,
  AuditoriaIcon,
  PlanoControleIcon,
  CamadasPavimentoIcon,
  UnidadesGeotecnicasIcon,
  CotaMalhaIcon,
  ConcessoesIcon,
  MasterAdminsIcon,
  InsumosIcon,
  TrechosHomogeneosIcon,
  SuperficieTopograficaIcon as SuperficiesIcon,
  PerfilLongitudinalIcon as PerfilRodoviaIcon,
};

/** Rota do item de menu -> ícone. Uma entrada por item (T-275). */
export const NAV_ICON_BY_HREF: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  "/home": HomeIcon,
  "/qualidade": IndicadoresIcon,
  "/mapas": MapasIcon,
  "/minhas-tarefas": TarefasIcon,
  "/nc": NaoConformidadesIcon,
  "/nfe": NotasFiscaisIcon,
  "/lotes": UsinagemIcon,
  "/saidas": SaidasCargaIcon,
  "/ligantes": LigantesIcon,
  "/rap": PilhasRapIcon,
  "/densidades": DensidadesIcon,
  "/fresagem": FresagemIcon,
  "/descarga": DescargaIcon,
  "/aplicacoes": AplicacaoIcon,
  "/producao": ProducaoIcon,
  "/fichas": FichasEnsaioIcon,
  "/recebimento": RecebimentoIcon,
  "/amostras": AmostrasIcon,
  "/etiquetas": EtiquetasIcon,
  "/ensaios": EnsaiosIcon,
  "/concreto": ConcretoMoldadoIcon,
  "/estudos": EstudosIcon,
  "/dimensionamento": DimensionamentoIcon,
  "/jazidas": JazidasIcon,
  "/sondagens": SondagensIcon,
  "/pavimento": MonitoracaoPavimentoIcon,
  "/cadastro": CadastroRodoviarioIcon,
  "/cadastro/perfil": PerfilLongitudinalIcon,
  "/usinas": UsinasIcon,
  "/empreiteiras": EmpreiteirasIcon,
  "/caminhoes": CaminhoesIcon,
  "/fornecedores": FornecedoresIcon,
  "/laboratorios": LaboratoriosIcon,
  "/equipamentos": EquipamentosIcon,
  // Provisório: reaproveita o ícone de documento fiscal até haver um desenhado para contratos.
  "/contratos": NotasFiscaisIcon,
  "/admin": AdminHomeIcon,
  "/admin/minha-empresa": MinhaEmpresaIcon,
  "/admin/implantacao": ImplantacaoIcon,
  "/admin/projetos": ProjetosIcon,
  "/admin/lotes": LotesIcon,
  "/admin/obras": ObrasIcon,
  "/admin/trechos": TrechosHomogeneosIcon,
  "/admin/superficies": SuperficieTopograficaIcon,
  "/admin/usuarios": UsuariosIcon,
  "/admin/permissoes": PermissoesIcon,
  "/admin/privacidade": PrivacidadeIcon,
  "/admin/auditoria": AuditoriaIcon,
  "/admin/plano-controle": PlanoControleIcon,
  "/admin/pavimento-camadas": CamadasPavimentoIcon,
  "/admin/sondagens/unidades": UnidadesGeotecnicasIcon,
  "/admin/sondagens/cota-malha": CotaMalhaIcon,
  "/admin/clientes": ConcessoesIcon,
  "/admin/master-admins": MasterAdminsIcon,
  "/admin/insumos": InsumosIcon,
};
