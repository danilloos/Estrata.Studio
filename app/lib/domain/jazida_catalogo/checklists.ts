import type { EtapaInvestigacao, JazidaItemKey } from "./matriz";

/**
 * Checklists documentais por etapa da investigação.
 *
 * Transcrição verbatim dos checklists do §5 de
 * `INSTRUCOES_ANALISE_VIABILIDADE_JAZIDAS.md` (acervo BD GPV):
 * Etapa 1 (11 requisitos) · Etapa 2 (17) · Etapa 3 (14) · Etapa 4 (6).
 *
 * Cada linha pode vincular (`itemKeys`) a itens da matriz de evidências
 * (`./matriz.ts`) quando o requisito documental cobre exatamente aquele
 * item — o motor de viabilidade (T-120) usa o vínculo para cruzar
 * "requisito da IN presente?" com "evidência cadastrada?".
 * Linhas sem vínculo são requisitos de processo/registro que não têm
 * contraparte na matriz (ex.: Planilha Mestra, autorização de prosseguimento).
 *
 * `condicional: true` marca requisitos que só se aplicam em situações
 * específicas (ex.: malha "poço sim, poço não", Anexo 2C para misturas) —
 * a ausência NÃO gera não conformidade por si só.
 *
 * Espelha `SPECS-Pavicycle.studio.md §Jazidas` (roadmap T-119).
 */

export interface ChecklistEtapaRow {
  /** Requisito textual verbatim da IN (§5). */
  readonly requisito: string;
  /**
   * Itens da matriz de evidências cobertos por este requisito, quando houver
   * contraparte exata. Ausente = requisito de processo sem item de matriz.
   */
  readonly itemKeys?: readonly JazidaItemKey[];
  /** Requisito condicional: só aplicável em situações específicas. */
  readonly condicional?: boolean;
}

// ----------------------------------------------------------------------------
// Etapa 1 — Investigação preliminar (11 requisitos, IN §5.1)
// ----------------------------------------------------------------------------

export const CHECKLIST_ETAPA_1: readonly ChecklistEtapaRow[] = [
  { requisito: "Ficha de inspeção de campo" },
  { requisito: "Descrição de acesso" },
  { requisito: "Planta geral ou croqui de localização" },
  { requisito: "KMZ da ocorrência ou acesso", itemKeys: ["kmz"] },
  { requisito: "Croqui da área investigada" },
  { requisito: "Malha aproximada de 30 m" },
  { requisito: "Coordenadas GPS", itemKeys: ["coordenadas"] },
  { requisito: "Condições ambientais e restrições" },
  { requisito: "Área e volume estimado", itemKeys: ["volumes"] },
  { requisito: "Planilha Mestra iniciada" },
  { requisito: "Autorização ou indicação de prosseguimento" },
];

// ----------------------------------------------------------------------------
// Etapa 2 — Investigação de detalhe (17 requisitos, IN §5.2)
// ----------------------------------------------------------------------------

export const CHECKLIST_ETAPA_2: readonly ChecklistEtapaRow[] = [
  { requisito: "5 poços representativos ou justificativa de ajuste", itemKeys: ["pocos"] },
  { requisito: "Poço central e quatro poços intermediários", itemKeys: ["pocos"] },
  { requisito: "Poços 60 cm x 60 cm ou método justificado", itemKeys: ["pocos"] },
  { requisito: "Piquete e estaca testemunha" },
  { requisito: "3 amostras por horizonte aproveitável", itemKeys: ["amostras_lacres"] },
  { requisito: "Amostra mínima de 60 kg", itemKeys: ["amostras_lacres"] },
  { requisito: "Lacre numerado e guarda", itemKeys: ["amostras_lacres"] },
  { requisito: "Granulometria", itemKeys: ["ensaios_caracterizacao"] },
  { requisito: "LL, LP e IP", itemKeys: ["ensaios_caracterizacao"] },
  { requisito: "Equivalente de areia", itemKeys: ["ensaios_caracterizacao"] },
  { requisito: "Sedimentação", itemKeys: ["ensaios_caracterizacao"] },
  { requisito: "Compactação" },
  { requisito: "ISC/CBR e expansão", itemKeys: ["isc_cbr"] },
  {
    requisito: "Proctor Intermediário e Modificado",
    itemKeys: ["proctor_intermediario", "proctor_modificado"],
  },
  { requisito: "Anexo 2A ou 2B preenchido", itemKeys: ["anexo_2a", "anexo_2b"] },
  { requisito: "Anexo 3 atualizado", itemKeys: ["anexo_3"] },
  { requisito: "Planilha Mestra atualizada" },
];

// ----------------------------------------------------------------------------
// Etapa 3 — Caracterização (14 requisitos, IN §5.3)
// ----------------------------------------------------------------------------

export const CHECKLIST_ETAPA_3: readonly ChecklistEtapaRow[] = [
  { requisito: "Levantamento topográfico", itemKeys: ["topografia"] },
  { requisito: "Coordenadas e cotas da malha", itemKeys: ["coordenadas", "cotas"] },
  { requisito: "Investigação dos poços da malha", itemKeys: ["pocos"] },
  {
    requisito: 'Justificativa para "poço sim, poço não", se usada',
    itemKeys: ["pocos"],
    condicional: true,
  },
  { requisito: "Ensaios completos nos materiais aprovados" },
  { requisito: "Classificação HRB", itemKeys: ["hrb"] },
  { requisito: "Classificação MCT", itemKeys: ["mct"] },
  { requisito: "Resumo estatístico dos ensaios" },
  { requisito: "Volumes por horizonte", itemKeys: ["volumes"] },
  { requisito: "Limpeza e decapagem quantificadas", itemKeys: ["limpeza_decapagem"] },
  { requisito: "Relatório fotográfico" },
  { requisito: "Observações ambientais" },
  { requisito: "Relatório consolidado com etapas anteriores", itemKeys: ["relatorio_tecnico"] },
  { requisito: "Anexos 2A/2B, 3 e 5 atualizados", itemKeys: ["anexo_2a", "anexo_2b", "anexo_3", "anexo_5"] },
];

// ----------------------------------------------------------------------------
// Etapa 4 — Guarda de amostras (6 requisitos, IN §5.4)
// ----------------------------------------------------------------------------

export const CHECKLIST_ETAPA_4: readonly ChecklistEtapaRow[] = [
  { requisito: "Amostras guardadas por 1 ano", itemKeys: ["amostras_lacres"] },
  { requisito: "Etiquetas e sacos fechados", itemKeys: ["amostras_lacres"] },
  { requisito: "Lacre numerado", itemKeys: ["amostras_lacres"] },
  { requisito: "Massa adotada de 60 kg", itemKeys: ["amostras_lacres"] },
  {
    requisito: "Anexo 2C para misturas, se aplicável",
    itemKeys: ["anexo_2c"],
    condicional: true,
  },
  {
    requisito: "Registro de destinação ou descarte, se aplicável",
    condicional: true,
  },
];

/** Checklists por etapa, indexados 1..4 (etapas da IN). */
export const CHECKLISTS: Readonly<Record<EtapaInvestigacao, readonly ChecklistEtapaRow[]>> = {
  1: CHECKLIST_ETAPA_1,
  2: CHECKLIST_ETAPA_2,
  3: CHECKLIST_ETAPA_3,
  4: CHECKLIST_ETAPA_4,
};

export function getChecklistEtapa(etapa: EtapaInvestigacao): readonly ChecklistEtapaRow[] {
  return CHECKLISTS[etapa];
}
