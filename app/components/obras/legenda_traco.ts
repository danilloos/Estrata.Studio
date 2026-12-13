/**
 * Grupo "Traçado" da legenda (T-281, desenho §5.6d): só os estilos que existem na tela.
 */
import { pontoMarcador, type ObraEscolha } from "@/lib/domain/obra/escolha";
import { estiloDaFaixa } from "@/lib/domain/obra/estilo_linha";

export type EstiloTraco =
  "duplicacao" | "duplicacao_sem_lado" | "faixa_adicional" | "vias_marginais" | "sem_lado" | "demais" | "provisoria";

/** Ordem de exibição. */
export const ORDEM_TRACO: readonly EstiloTraco[] = [
  "duplicacao", "duplicacao_sem_lado", "faixa_adicional", "vias_marginais", "sem_lado", "demais", "provisoria",
];

export const ROTULO_TRACO: Record<EstiloTraco, string> = {
  duplicacao: "Duplicação: pista existente (contínua) e pista nova (tracejada)",
  duplicacao_sem_lado: "Duplicação sem lado informado: pistas centradas no eixo",
  faixa_adicional: "Faixa adicional: linha média, do lado da faixa",
  vias_marginais: "Vias marginais: linha fina, do lado da marginal",
  sem_lado: "Lado não informado: linha no eixo",
  demais: "Demais obras: linha no eixo da rodovia",
  provisoria: "Acesso com localização provisória: linha mais clara",
};

const COM_LADO = new Set(["duplicacao", "faixa_adicional", "vias_marginais"]);

export function estilosPresentes(obras: readonly ObraEscolha[]): EstiloTraco[] {
  const achados = new Set<EstiloTraco>();
  for (const o of obras) {
    if (o.localizacao === "provisoria" && pontoMarcador(o)) achados.add("provisoria");
    for (const fx of o.faixas) {
      if (!fx.linha || fx.linha.length < 2) continue;
      for (const e of estiloDaFaixa(o.tipo_chave, fx.sentido, fx.linha, o.lado_pista_nova ?? null)) {
        if (!e.ladoInformado) achados.add(o.tipo_chave === "duplicacao" ? "duplicacao_sem_lado" : "sem_lado");
        else achados.add(COM_LADO.has(o.tipo_chave ?? "") ? (o.tipo_chave as EstiloTraco) : "demais");
      }
    }
  }
  return ORDEM_TRACO.filter((e) => achados.has(e));
}
