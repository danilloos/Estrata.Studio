import { CRITERIOS_PARALISACAO, type TipoSondagem } from "@/lib/domain/sondagem/nbr6484";

/** Rótulos pt-BR do acervo de sondagens (valores = CHECKs da mig 0096). */

export const TIPO_ROTULO: Record<TipoSondagem, string> = {
  spt: "SPT (percussão)",
  trado: "Trado",
  poco_inspecao: "Poço de inspeção",
  pavimento: "Sondagem de pavimento",
  testemunho: "Testemunho de pavimento",
  rotativa: "Rotativa",
  mista: "Mista",
  dcp: "Penetrômetro dinâmico (DCP)",
};

export const ORIGEM_DADO_ROTULO: Record<"concessao" | "acervo_dnit" | "acervo_terceiro", string> = {
  concessao: "Concessão",
  acervo_dnit: "Acervo DNIT (projetos)",
  acervo_terceiro: "Acervo de terceiro",
};

export const STATUS_ROTULO: Record<"rascunho" | "conferida", string> = {
  rascunho: "Rascunho",
  conferida: "Conferida",
};

export const COORD_ORIGEM_ROTULO: Record<"utm" | "latlng" | "malha", string> = {
  utm: "Coordenada UTM",
  latlng: "Latitude/longitude",
  malha: "Km da malha",
};

export const KM_ORIGEM_ROTULO: Record<"informado" | "projetado" | "estimado", string> = {
  informado: "Informado",
  projetado: "Projetado sobre o eixo",
  estimado: "Estimado por correlação (estaca × km)",
};

export const COTA_ORIGEM_ROTULO: Record<"levantamento_rn" | "arbitraria" | "boletim" | "topografia_projeto" | "mdt", string> = {
  levantamento_rn: "Levantamento topográfico (RN)",
  arbitraria: "Cota arbitrária",
  boletim: "Cota do boletim (RN não declarada)",
  topografia_projeto: "Estimada pela topografia do projeto",
  mdt: "Estimada por MDT (30 m)",
};

export type CriterioParalisacao = (typeof CRITERIOS_PARALISACAO)[number]["valor"];
export const CRITERIO_ROTULO = Object.fromEntries(
  CRITERIOS_PARALISACAO.map((c) => [c.valor, c.rotulo])
) as Record<CriterioParalisacao, string>;
