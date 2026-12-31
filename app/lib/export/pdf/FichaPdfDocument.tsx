/**
 * FichaPdfDocument — PDF genérico data-driven para Ficha (T-40.C).
 *
 * Renderiza a partir do FichaSpec + FichaDetalheRow, sem lógica FE-específica.
 *
 * Estrutura (espelha spec §8):
 *   1. Header com o nome do produto + unique_id + fe_code + titulo spec.
 *   2. Identificação (unidade/obra/rodovia/estaca/contrato).
 *   3. Datas (coleta/ensaio) + responsáveis.
 *   4. Resultados principais (outputs_principais do spec).
 *   5. Bandas (agruparPorBanda) — inputs + outputs por prefixo.
 *   6. Auditoria (criado_por/validado_por/status/parecer).
 *
 * **Por que genérico:** Wave 1 tem 7 FEs com 100+ campos cada. Fazer
 * layout PDF por-FE seria 7× o trabalho para a mesma fidelidade visual.
 * A versão genérica cobre 80% do caso de uso (relatório de auditoria);
 * Excel template-based cobre os 20% restantes (relatório oficial para
 * fiscalização com fidelidade total ao .xlsx legado).
 *
 * **Spec referência:** SPECS-Pavicycle.studio.md §M5-Fichas §8.
 *
 * **T-40.C (2026-08-05).**
 */

import React from "react";
import {
  Document,
  Page,
  View,
  Text,
  Image,
  StyleSheet,
} from "@react-pdf/renderer";
import type { FichaSpec } from "@/lib/domain/ficha_catalogo/_types";
import type { FichaDetalheRow } from "@/lib/ficha/schema";
import {
  prefixToBanda,
  type BandaGrupo,
} from "@/lib/domain/ficha_catalogo/_bandas";
import type { Campo } from "@/lib/domain/ficha_catalogo/_types";
import { formatDecimalAte } from "@/lib/domain/format";
import { contar } from "@/lib/domain/testemunho/envio";
import { FICHA_STATUS_LABEL } from "@/lib/ficha/status";
import { palavraDaSaida, rotuloDaOpcao, rotuloDaSaida } from "@/lib/domain/ficha_catalogo/_rotulos";
import { FICHA_PARECER_LABEL } from "@/lib/ficha/status";
import { rotuloFaixa, rotuloPista } from "@/lib/trecho/status";
import { paletaDoAcento } from "@/lib/theme/acento";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import { ENDOSSO_FABRICANTE, NOME_PRODUTO } from "@/lib/brand";
import { blocosDaTabela, linhasDeCampos, linhasInteiras, pesosDasColunas, type CampoImpresso } from "./diagramacao";
import { FONTE_LAUDO } from "./fontes";
import type { BlocoAssinatura } from "@/lib/ficha/assinatura";
import { MARCA_NAO_VALIDADO, textoDaFaixa, type MarcaNaoValidado } from "@/lib/ficha/emissao";
import { montarTabelaLogPdf, type TabelaLogPdf } from "./tabela_log";
import { montarTabelaGradePdf, type TabelaGradePdf } from "./tabela_grade";
import { GraficoGranulometriaPdf } from "./GraficoGranulometriaPdf";
import { pontosGranulometria } from "@/lib/domain/ficha_catalogo/FE09_granulometria_agregados";

// ----------------------------------------------------------------------------
// Helpers (pure — testáveis sem React)
// ----------------------------------------------------------------------------

/**
 * Agrupa campos por banda (prefixo) — para o PDF fica em ordem:
 *   1. Cabeçalho (atributos sem prefixo)
 *   2. Demais bandas em ordem de primeiro-aparecimento no spec.
 *
 * Diferente do GradeFicha (que colapsa), o PDF mostra todas as bandas
 * sempre (output final = relatório estático).
 */
export function agruparPorBandaPDF(
  atributos: readonly Campo[],
  resultadoBruto: readonly Campo[]
): readonly BandaGrupo[] {
  const grupos: BandaGrupo[] = [];
  const pushCampo = (campo: Campo) => {
    const banda = campo.banda ?? prefixToBanda(campo.name);
    let g = grupos.find((x) => x.banda === banda);
    if (!g) {
      g = { banda, campos: [] };
      grupos.push(g);
    }
    g = { banda, campos: [...g.campos, campo] };
    grupos[grupos.findIndex((x) => x.banda === banda)] = g;
  };
  // Campo `oculto` é dado do sistema (ex.: UUID da FE02 de referência): não entra no laudo.
  for (const a of atributos) if (!a.oculto) pushCampo(a);
  for (const r of resultadoBruto) if (!r.oculto) pushCampo(r);
  // Cabeçalho primeiro (estável).
  grupos.sort((a, b) => {
    if (a.banda === "Cabeçalho") return -1;
    if (b.banda === "Cabeçalho") return 1;
    return 0;
  });
  return grupos;
}

const ISO_DATA = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;

/**
 * Formata valor para exibição compacta no PDF.
 * Números: até 4 casas decimais sem trailing zeros.
 */
export function formatarValorPDF(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "—";
    return formatDecimalAte(value);
  }
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  // T-247: data ISO solta (atributo de data) sai em dd/mm/aaaa, como o resto do laudo.
  if (typeof value === "string" && ISO_DATA.test(value)) return formatarData(value);
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/**
 * Atributos que o laudo já mostra em "Identificação" e "Datas" (T-247): a banda "Detalhes" não os repete.
 * Só some o que tem exatamente o mesmo valor da coluna da ficha; se diferirem, os dois aparecem.
 */
const COLUNAS_DO_CABECALHO = [
  "obra",
  "contrato",
  "rodovia",
  "pista",
  "faixa",
  "data_coleta",
  "data_ensaio",
] as const;

function normalizarParaComparar(valor: unknown): string {
  const t = String(valor ?? "").trim();
  return ISO_DATA.test(t) ? t.slice(0, 10) : t;
}

export function camposRepetidosNoCabecalho(ficha: FichaDetalheRow): ReadonlySet<string> {
  const atributos = ficha.atributos ?? {};
  const repetidos = new Set<string>();
  for (const nome of COLUNAS_DO_CABECALHO) {
    const coluna = normalizarParaComparar((ficha as unknown as Record<string, unknown>)[nome]);
    if (coluna !== "" && normalizarParaComparar(atributos[nome]) === coluna) repetidos.add(nome);
  }
  return repetidos;
}

/**
 * Formata data ISO para pt-BR (dd/mm/aaaa).
 */
export function formatarData(isoStr: string | null): string {
  if (!isoStr) return "—";
  const d = new Date(isoStr);
  // `new Date('not-a-date')` não lança — retorna Date com getTime()=NaN.
  if (Number.isNaN(d.getTime())) return isoStr;
  return d.toLocaleDateString("pt-BR");
}

// ----------------------------------------------------------------------------
// Estilos
// ----------------------------------------------------------------------------

// T-89 (rebranding): paleta Lattice via CHART_COLORS — react-pdf não lê CSS
// var (mesma restrição do Recharts), então os hex vêm da fonte única em
// lib/theme/chart-colors.ts em vez de repetir o teal do tema antigo aqui.
export const styles = StyleSheet.create({
  page: {
    padding: 32,
    paddingBottom: 44,
    fontSize: 9,
    fontFamily: FONTE_LAUDO,
    color: CHART_COLORS.forestInk,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    borderBottomWidth: 2,
    borderBottomColor: CHART_COLORS.forestInk,
    paddingBottom: 8,
    marginBottom: 12,
  },
  headerLeft: { flex: 1, paddingRight: 12, flexDirection: "column", gap: 2 },
  // T-100: bounding box fixo (aspect ratio preservado via objectFit) — logos
  // de cliente variam muito de proporção, não dá pra confiar no intrínseco.
  logo: { width: 100, height: 32, objectFit: "contain", objectPosition: "0%", marginBottom: 2 },
  headerRight: { flexDirection: "column", alignItems: "flex-end", gap: 2 },
  brand: { fontSize: 16, fontWeight: 700, color: CHART_COLORS.forestInk },
  subtitle: { fontSize: 8, color: CHART_COLORS.lichen },
  uniqueId: {
    fontWeight: 700,
    fontSize: 10,
    color: CHART_COLORS.forestInk,
  },
  // Código da ficha.
  feCode: {
    fontWeight: 700,
    fontSize: 8,
    color: CHART_COLORS.forestInk,
    backgroundColor: CHART_COLORS.azulClaro,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 2,
  },
  titleSection: {
    marginBottom: 12,
  },
  title: {
    fontSize: 14,
    fontWeight: 700,
    color: CHART_COLORS.forestInk,
    marginBottom: 2,
  },
  norma: { fontSize: 8, color: CHART_COLORS.lichen },
  section: { marginBottom: 10 },
  sectionTitle: {
    fontSize: 10,
    fontWeight: 700,
    color: CHART_COLORS.forestInk,
    marginBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: CHART_COLORS.dataBorder,
    paddingBottom: 2,
  },
  // Par rótulo/valor: dois pares curtos dividem a linha (`linhasDeCampos`); texto longo ocupa a linha inteira, alinhado à esquerda.
  dupla: { flexDirection: "row", gap: 18 },
  row: {
    flexDirection: "row",
    gap: 8,
    paddingVertical: 2,
    borderBottomWidth: 0.5,
    borderBottomColor: CHART_COLORS.dataBorder,
  },
  label: { flex: 1, color: CHART_COLORS.stone },
  value: { maxWidth: "50%", color: CHART_COLORS.forestInk, fontWeight: 700, textAlign: "right" },
  rotuloLargo: { width: "30%", color: CHART_COLORS.stone },
  valorLargo: { flex: 1, color: CHART_COLORS.forestInk, fontWeight: 700 },
  bandaHeader: {
    backgroundColor: CHART_COLORS.parchment,
    paddingHorizontal: 6,
    paddingVertical: 3,
    fontWeight: 700,
    fontSize: 8,
    color: CHART_COLORS.forestInk,
    marginTop: 6,
    marginBottom: 2,
    borderRadius: 2,
  },
  pageLandscape: {
    padding: 32,
    paddingBottom: 44,
    fontSize: 8,
    fontFamily: FONTE_LAUDO,
    color: CHART_COLORS.forestInk,
  },
  tabela: { marginTop: 2, marginBottom: 14 },
  sectionTitleSolto: { fontSize: 11, fontWeight: 700 },
  meia: { flex: 1 },
  footerTexto: { flex: 1, paddingRight: 12 },
  faixa: { flexDirection: "row", gap: 16 },
  tabelaCabecalho: {
    flexDirection: "row",
    backgroundColor: CHART_COLORS.parchment,
    borderBottomWidth: 1,
    borderBottomColor: CHART_COLORS.dataBorder,
  },
  tabelaLinha: {
    flexDirection: "row",
    borderBottomWidth: 0.5,
    borderBottomColor: CHART_COLORS.dataBorder,
  },
  tabelaTh: { flex: 1, paddingVertical: 3, paddingHorizontal: 2.5, fontSize: 7, fontWeight: 700 },
  tabelaTd: { flex: 1, paddingVertical: 3, paddingHorizontal: 2.5, fontSize: 7.5 },
  numero: { textAlign: "right" },
  // Tabela interna de um campo (réplicas, peneiras): leituras à direita, como os outros valores do laudo.
  grade: { marginTop: 4, marginBottom: 6 },
  // Uma leitura por linha: meia folha, para o número não ficar longe do nome.
  gradeEstreita: { width: "50%" },
  gradeTitulo: { color: CHART_COLORS.stone, marginBottom: 2 },
  gradeRotulo: { flex: 2, paddingVertical: 2, paddingHorizontal: 3, color: CHART_COLORS.stone },
  gradeValor: { flex: 1, paddingVertical: 2, paddingRight: 3, textAlign: "right", fontWeight: 700 },
  tabelaTdReprovado: { color: CHART_COLORS.blockDark, fontWeight: 700 },
  // 0228: espaço no alto para a faixa (a faixa é absoluta e o conteúdo não pode ficar sob ela).
  paginaComFaixa: { paddingTop: 52 },
  faixaNaoValidado: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    paddingVertical: 6,
    paddingHorizontal: 32,
    backgroundColor: "#B42318",
    color: "#FFFFFF",
    fontWeight: 700,
    fontSize: 9,
    textAlign: "center",
  },
  marcaDaguaCamada: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: "center",
    alignItems: "center",
  },
  // Clara o bastante para não atrapalhar a leitura do que está por cima.
  marcaDagua: {
    fontSize: 72,
    fontWeight: 700,
    color: "#B42318",
    opacity: 0.1,
    transform: "rotate(-30deg)",
  },
  footer: {
    position: "absolute",
    bottom: 16,
    left: 32,
    right: 32,
    flexDirection: "row",
    justifyContent: "space-between",
    borderTopWidth: 0.5,
    borderTopColor: CHART_COLORS.dataBorder,
    paddingTop: 4,
    fontSize: 7,
    color: CHART_COLORS.stone,
  },
});

/** Tinta do cliente em títulos e réguas; vazia = cores do Estrata. Só cor: nada muda de tamanho nem de lugar. */
export function tintaDoCliente(cor: string | null | undefined) {
  const paleta = paletaDoAcento(cor);
  if (!paleta) return { texto: {}, regua: {}, fundo: {} };
  const rgb = ({ r, g, b }: { r: number; g: number; b: number }) => `rgb(${r}, ${g}, ${b})`;
  const tom = rgb(paleta[700]);
  return { texto: { color: tom }, regua: { borderBottomColor: tom }, fundo: { backgroundColor: rgb(paleta[50]) } };
}
type Tinta = ReturnType<typeof tintaDoCliente>;

// ----------------------------------------------------------------------------
// Documento
// ----------------------------------------------------------------------------

export interface FichaPdfDocumentProps {
  readonly spec: FichaSpec;
  readonly ficha: FichaDetalheRow;
  /** Concessionária dona do laudo (`tenant.nome`), em toda folha. Obrigatória: sem o nome o documento não sai (DECISÃO-516). */
  readonly tenantNome: string;
  /**
   * Data URI (`data:image/...;base64,...`) da logo do tenant (T-100).
   * SEMPRE data URI, nunca URL remota — `renderPdf` já resolveu os bytes
   * antes de montar o documento, então o `<Image>` do react-pdf nunca
   * depende de rede durante a renderização (uma URL de logo fora do ar
   * quebraria TODO laudo do cliente, não só a exibição da logo).
   */
  readonly tenantLogoUrl?: string;
  /** Código (não o UUID) da FE02 de referência da FE04, resolvido no servidor. */
  readonly fe02RefCodigo?: string;
  /** Ensaio de onde veio a densidade máxima da mistura (código e dia da validação), resolvido no servidor. */
  readonly origemGmm?: string;
  /** Só no PDF emitido antes da validação: faixa e marca d'água "NÃO VALIDADO" em toda página. Ausente = laudo de sempre. */
  readonly marca?: MarcaNaoValidado;
  /** `tenant.cor_acento`. O contraste é ajustado aqui; situação e marca NÃO VALIDADO não mudam de cor. */
  readonly corAcento?: string | null;
  /** Quem assinou o laudo, ou a nota da ficha decidida antes da assinatura (0259). Última coisa do documento. */
  readonly assinatura?: BlocoAssinatura;
}

export function FichaPdfDocument({
  spec,
  ficha,
  tenantNome,
  tenantLogoUrl,
  fe02RefCodigo,
  origemGmm,
  marca,
  corAcento,
  assinatura,
}: FichaPdfDocumentProps) {
  const tinta = tintaDoCliente(corAcento);
  const blocoAssinatura = assinatura && (
    <View style={[styles.section, { marginTop: 10 }]} wrap={false}>
      <Text style={[styles.sectionTitle, tinta.texto, tinta.regua]}>Assinatura eletrônica</Text>
      {linhasImpressas(assinatura.pares.map((p) => par(p.rotulo, p.valor)))}
      <Text style={styles.subtitle}>{assinatura.nota}</Text>
    </View>
  );
  const atributos = spec.atributos;
  const resultadoBruto = spec.resultado_bruto;
  const resultadoCalc = ficha.resultado_calc ?? {};
  const atributosValues = ficha.atributos ?? {};
  const brutoValues = ficha.resultado_bruto ?? {};
  const repetidos = camposRepetidosNoCabecalho(ficha);
  const grupos = agruparPorBandaPDF(atributos, resultadoBruto)
    .map((g) => ({ ...g, campos: g.campos.filter((c) => !repetidos.has(c.name)) }))
    .filter((g) => g.campos.length > 0);
  const outputsPrincipais = spec.outputs_principais ?? [];
  // T-247: cada ficha de log (FE04 furos, FE18, FE21, FE24) vira uma tabela em página paisagem.
  const contextoLog = { ...atributosValues, ...brutoValues, ...resultadoCalc };
  const tabelasLog = resultadoBruto
    .filter((c) => c.tipo === "table_log_rows" && !c.oculto)
    .map((campo) => ({
      campo,
      tabela: montarTabelaLogPdf(campo, brutoValues[campo.name], contextoLog, ficha.limites_aplicados ?? {}),
    }))
    .filter((t) => t.tabela.linhas.length > 0);
  const pontosGrafico = ficha.fe_code === "FE09" ? pontosGranulometria(resultadoCalc, brutoValues) : [];
  const tabelaDoCampo = (nome: string) => tabelasLog.find((t) => t.campo.name === nome)?.tabela;

  return (
    <Document
      title={`Ficha ${ficha.codigo_exibicao ?? ficha.unique_id ?? ficha.fe_code} — ${spec.titulo}`}
      author={NOME_PRODUTO}
      subject={spec.norma_principal}
    >
      <Page size="A4" style={marca ? [styles.page, styles.paginaComFaixa] : styles.page}>
        {marca && camadaDaMarca(marca)}
        {/* Header — o cliente vem primeiro: o laudo é dele. PaviTrack.Studio
            e o fabricante (vdc.studio) assinam embaixo, como endosso (DS §7 impressão). */}
        <View style={[styles.headerRow, tinta.regua]}>
          <View style={styles.headerLeft}>
            {tenantLogoUrl && <Image src={tenantLogoUrl} style={styles.logo} />}
            <Text style={[styles.brand, tinta.texto]}>{tenantNome}</Text>
            <Text style={styles.subtitle}>
              {ENDOSSO_FABRICANTE}
            </Text>
            <Text style={styles.subtitle}>Controle tecnológico de pavimento</Text>
          </View>
          <View style={styles.headerRight}>
            <Text style={[styles.feCode, tinta.texto, tinta.fundo]}>{ficha.fe_code}{ficha.variante ? ` · ${ficha.variante}` : ""}</Text>
            <Text style={styles.uniqueId}>{ficha.codigo_exibicao ?? ficha.unique_id ?? `Ficha ${ficha.fe_code}`}</Text>
            <Text style={styles.subtitle}>v{ficha.versao} · {FICHA_STATUS_LABEL[ficha.status]}</Text>
          </View>
        </View>

        {/* Título da FE */}
        <View style={styles.titleSection}>
          <Text style={[styles.title, tinta.texto]}>{spec.titulo}</Text>
          <Text style={styles.norma}>Norma: {spec.norma_principal}</Text>
        </View>

        {/* Identificação */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, tinta.texto, tinta.regua]}>Identificação</Text>
          {linhasImpressas([
            par("Unidade", ficha.unidade),
            par("Obra", ficha.obra),
            par("Rodovia", ficha.rodovia ?? VAZIO),
            par("Estaca / km", ficha.estaca_km),
            par("Contrato", ficha.contrato),
            ficha.pista && par("Pista", rotuloPista(ficha.pista)),
            ficha.faixa && par("Faixa", rotuloFaixa(ficha.faixa)),
            ficha.amostra_laudo && par("Amostra", ficha.amostra_laudo),
            fe02RefCodigo && par("FE02 de referência", fe02RefCodigo),
            origemGmm && par("Origem da densidade máxima", origemGmm),
            ficha.registro_num && par("Registro", ficha.registro_num),
          ])}
        </View>

        {/* Datas + Responsáveis */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, tinta.texto, tinta.regua]}>Datas e responsáveis</Text>
          {linhasImpressas([
            par("Data da coleta", formatarData(ficha.data_coleta)),
            par("Data do ensaio", formatarData(ficha.data_ensaio)),
            ficha.coletado_por && par("Coletado por", ficha.coletado_por),
            ficha.ensaiado_por && par("Ensaiado por", ficha.ensaiado_por),
            ficha.validado_por && par("Validado por", ficha.validado_por),
            ficha.validado_em && par("Validado em", formatarData(ficha.validado_em)),
            ficha.parecer && par("Parecer", FICHA_PARECER_LABEL[ficha.parecer]),
          ])}
        </View>

        {/* Resultados principais */}
        {outputsPrincipais.length > 0 && (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, tinta.texto, tinta.regua]}>Resultados principais</Text>
            {linhasImpressas(
              outputsPrincipais.map((nome) => ({
                chave: nome,
                rotulo: rotuloDaSaida(spec, nome),
                valor: palavraDaSaida(nome, resultadoCalc[nome]) ?? formatarValorPDF(resultadoCalc[nome]),
              }))
            )}
          </View>
        )}

        {pontosGrafico.length > 0 && (
          <View style={styles.section} wrap={false}>
            <Text style={[styles.sectionTitle, tinta.texto, tinta.regua]}>Distribuição granulométrica</Text>
            <GraficoGranulometriaPdf pontos={pontosGrafico} />
          </View>
        )}

        {/* Bandas (inputs). Soltas na página, sem um bloco em volta: dentro dele, o react-pdf não passa para a folha
            seguinte o primeiro grupo que não cabe e escreve as linhas umas sobre as outras. */}
        {grupos.map((grupo, g) => {
          // Campo com tabela interna corta a sequência: os pares de antes e de depois dela não se misturam.
          const linhas: React.ReactNode[] = [];
          let pares: CampoImpresso[] = [];
          const descarregar = () => {
            linhas.push(...linhasImpressas(pares));
            pares = [];
          };
          let antesDaTabela = Infinity;
          for (const campo of grupo.campos) {
            const valor =
              campo.name in atributosValues
                ? atributosValues[campo.name]
                : campo.name in brutoValues
                ? brutoValues[campo.name]
                : campo.name in resultadoCalc
                ? resultadoCalc[campo.name]
                : null;
            const grade = montarTabelaGradePdf(campo, valor);
            if (grade && grade.linhas.length > 0) {
              descarregar();
              antesDaTabela = Math.min(antesDaTabela, linhas.length);
              linhas.push(tabelaGrade(campo, grade));
              continue;
            }
            const registros = tabelaDoCampo(campo.name)?.linhas.length;
            const texto = grade
              ? "Nenhuma leitura"
              : campo.tipo === "table_log_rows"
              ? registros ? `${contar(registros, "registro", "registros")}, na tabela do fim do laudo` : "Nenhum registro"
              : rotuloDaOpcao(campo, valor) ?? palavraDaSaida(campo.name, valor) ?? formatarValorPDF(valor);
            pares.push({ chave: campo.name, rotulo: rotuloComUnidade(campo), valor: texto });
          }
          descarregar();
          // Título nunca fica sozinho no fim da folha: anda junto com as três primeiras linhas (ou até a primeira
          // tabela, que já é alta); o resto quebra entre linhas.
          const juntas = antesDaTabela < 3 ? antesDaTabela + 1 : 3;
          return (
            <View key={grupo.banda}>
              <View wrap={false}>
                {g === 0 && <Text style={[styles.sectionTitle, tinta.texto, tinta.regua]}>Detalhes do ensaio</Text>}
                <Text style={[styles.bandaHeader, tinta.texto]}>{grupo.banda}</Text>
                {linhas.slice(0, juntas)}
              </View>
              {linhas.slice(juntas)}
            </View>
          );
        })}

        {tabelasLog.length === 0 && blocoAssinatura}

        {/* Footer */}
        {rodape(ficha, tenantNome)}
      </Page>
      {tabelasLog.length > 0 && (
        <Page size="A4" orientation="landscape" style={marca ? [styles.pageLandscape, styles.paginaComFaixa] : styles.pageLandscape}>
          {marca && camadaDaMarca(marca)}
          {/* Folha solta tem de dizer de quem é e de qual ficha: repete em toda página de tabela. */}
          <View style={[styles.headerRow, tinta.regua]} fixed>
            <View style={styles.headerLeft}>
              <Text style={[styles.sectionTitleSolto, tinta.texto]}>{tenantNome}</Text>
              <Text>{spec.titulo}</Text>
            </View>
            <Text style={styles.uniqueId}>{ficha.codigo_exibicao ?? ficha.unique_id ?? ficha.fe_code}</Text>
          </View>
          {tabelasLog.map(({ campo, tabela }) => tabelaLog(campo, tabela, tinta))}
          {blocoAssinatura}
          {rodape(ficha, tenantNome)}
        </Page>
      )}
    </Document>
  );
}

/** Leituras de um campo em tabela, sem partir entre folhas (a maior do catálogo tem 17 linhas). */
function tabelaGrade(campo: Campo, tabela: TabelaGradePdf) {
  return (
    <View key={campo.name} style={tabela.colunas.length === 1 ? [styles.grade, styles.gradeEstreita] : styles.grade} wrap={false}>
      <Text style={styles.gradeTitulo}>{rotuloComUnidade(campo)}</Text>
      <View style={styles.tabelaCabecalho}>
        <Text style={styles.gradeRotulo} />
        {tabela.colunas.map((c) => (
          <Text key={c} style={styles.gradeValor}>{c}</Text>
        ))}
      </View>
      {tabela.linhas.map((l) => (
        <View key={l.rotulo} style={styles.tabelaLinha}>
          <Text style={styles.gradeRotulo}>{l.rotulo}</Text>
          {l.valores.map((v, i) => (
            <Text key={i} style={styles.gradeValor}>{v}</Text>
          ))}
        </View>
      ))}
    </View>
  );
}

/**
 * Tabela de um campo de log (T-247), nas páginas em paisagem do fim do laudo.
 * O cabeçalho da tabela é `fixed`: repete em toda página quando as linhas passam de uma folha.
 */
function tabelaLog(campo: Campo, tabela: TabelaLogPdf, tinta: Tinta) {
  const pesos = pesosDasColunas(tabela.colunas, tabela.linhas);
  const { blocos, faixas } = blocosDaTabela(tabela.colunas.length, tabela.linhas);
  // Tabela de poucas colunas ocupa só o seu bloco ou, com muitas linhas, segue no bloco ao lado.
  const faixa = (chave: number | string, n: number, bloco: (b: number) => React.ReactNode, fixa = false) => (
    <View key={chave} style={styles.faixa} fixed={fixa} wrap={false}>
      {Array.from({ length: blocos }, (_, b) => (b < n ? bloco(b) : <View key={b} style={styles.meia} />))}
    </View>
  );
  const coluna = (i: number) => (tabela.numericas[i] ? [{ flex: pesos[i] }, styles.numero] : [{ flex: pesos[i] }]);
  return (
    <React.Fragment key={campo.name}>
      <Text minPresenceAhead={90} style={[styles.sectionTitle, tinta.texto, tinta.regua]}>{campo.label}</Text>
      <View style={styles.tabela}>
        {faixa(
          "cabecalho",
          faixas[0].length,
          (b) => (
            <View key={b} style={[styles.tabelaCabecalho, styles.meia]}>
              {tabela.colunas.map((rotulo, i) => (
                <Text key={i} style={[styles.tabelaTh, ...coluna(i)]}>
                  {rotulo}
                </Text>
              ))}
            </View>
          ),
          true
        )}
        {faixas.map((linhas, r) =>
          faixa(r, linhas.length, (b) => (
            <View key={b} style={[styles.tabelaLinha, styles.meia]}>
              {linhas[b].map((texto, c) => (
                <Text
                  key={c}
                  style={[styles.tabelaTd, ...coluna(c), ...(texto === "Reprovado" ? [styles.tabelaTdReprovado] : [])]}
                >
                  {texto}
                </Text>
              ))}
            </View>
          ))
        )}
      </View>
    </React.Fragment>
  );
}

/**
 * Marca do PDF emitido antes da validação (0228), para o alto de CADA página (retrato e paisagem): primeiro a marca
 * d'água diagonal clara (desenhada antes do conteúdo, fica atrás dele) e depois a faixa com situação, quem emitiu e quando.
 * Ambas `fixed`: repetem em toda página que o conteúdo gerar.
 */
function camadaDaMarca(marca: MarcaNaoValidado) {
  return [
    <View key="marca-dagua" style={styles.marcaDaguaCamada} fixed>
      <Text style={styles.marcaDagua}>{MARCA_NAO_VALIDADO}</Text>
    </View>,
    <View key="marca-faixa" style={styles.faixaNaoValidado} fixed>
      <Text>{textoDaFaixa(marca)}</Text>
    </View>,
  ];
}

/** Rodapé de toda folha: de quem é o documento, qual ficha e a página. */
function rodape(ficha: FichaDetalheRow, tenantNome: string) {
  const interna = ficha.codigo_exibicao && ficha.unique_id ? ` (ref. interna: ${ficha.unique_id})` : "";
  return (
    <View style={styles.footer} fixed>
      <Text style={styles.footerTexto}>
        {tenantNome} · {NOME_PRODUTO} · {ficha.codigo_exibicao ?? ficha.unique_id ?? ficha.id}
        {interna} · v{ficha.versao}
      </Text>
      <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
    </View>
  );
}

const VAZIO = "—";
export const par = (rotulo: string, valor: string): CampoImpresso => ({ chave: rotulo, rotulo, valor });

/** Unidade do catálogo entra no rótulo quando ele ainda não a traz. */
export function rotuloComUnidade(campo: Pick<Campo, "label" | "unidade">): string {
  return !campo.unidade || campo.label.includes(campo.unidade) ? campo.label : `${campo.label} (${campo.unidade})`;
}

/** Campos no papel: dois curtos por linha, texto longo na linha inteira. Falso e vazio ficam de fora. */
export function linhasImpressas(campos: readonly (CampoImpresso | false | null | undefined | "")[]) {
  const linhas = linhasDeCampos(campos.filter((c): c is CampoImpresso => Boolean(c)));
  const inteiras = linhasInteiras(linhas);
  return linhas.map((linha, i) =>
    inteiras[i] ? (
      <View key={linha[0].chave} style={styles.row} wrap={false}>
        <Text style={styles.rotuloLargo}>{linha[0].rotulo}</Text>
        <Text style={styles.valorLargo}>{linha[0].valor}</Text>
      </View>
    ) : (
      <View key={linha[0].chave} style={styles.dupla} wrap={false}>
        {linha.map((c) => (
          <View key={c.chave} style={[styles.row, styles.meia]}>
            <Text style={styles.label}>{c.rotulo}</Text>
            <Text style={styles.value}>{c.valor}</Text>
          </View>
        ))}
        {linha.length === 1 && <View style={styles.meia} />}
      </View>
    )
  );
}
