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
  Font,
} from "@react-pdf/renderer";
import type { FichaSpec } from "@/lib/domain/ficha_catalogo/_types";
import type { FichaDetalheRow } from "@/lib/ficha/schema";
import {
  prefixToBanda,
  type BandaGrupo,
} from "@/lib/domain/ficha_catalogo/_bandas";
import type { Campo } from "@/lib/domain/ficha_catalogo/_types";
import { formatDecimalAte } from "@/lib/domain/format";
import { FICHA_STATUS_LABEL } from "@/lib/ficha/status";
import { palavraDaSaida, rotuloDaOpcao, rotuloDaSaida } from "@/lib/domain/ficha_catalogo/_rotulos";
import { FICHA_PARECER_LABEL } from "@/lib/ficha/status";
import { rotuloFaixa, rotuloPista } from "@/lib/trecho/status";
import { paletaDoAcento } from "@/lib/theme/acento";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import { ENDOSSO_FABRICANTE, NOME_PRODUTO } from "@/lib/brand";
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
    fontSize: 9,
    fontFamily: "Helvetica",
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
  headerLeft: { flexDirection: "column", gap: 2 },
  // T-100: bounding box fixo (aspect ratio preservado via objectFit) — logos
  // de cliente variam muito de proporção, não dá pra confiar no intrínseco.
  logo: { width: 100, height: 32, objectFit: "contain", marginBottom: 2 },
  headerRight: { flexDirection: "column", alignItems: "flex-end", gap: 2 },
  brand: { fontSize: 16, fontFamily: "Helvetica-Bold", color: CHART_COLORS.forestInk },
  subtitle: { fontSize: 8, color: CHART_COLORS.lichen },
  uniqueId: {
    fontFamily: "Helvetica-Bold",
    fontSize: 10,
    color: CHART_COLORS.forestInk,
  },
  // Código da ficha.
  feCode: {
    fontFamily: "Helvetica-Bold",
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
    fontFamily: "Helvetica-Bold",
    color: CHART_COLORS.forestInk,
    marginBottom: 2,
  },
  norma: { fontSize: 8, color: CHART_COLORS.lichen, fontStyle: "italic" },
  section: { marginBottom: 10 },
  sectionTitle: {
    fontSize: 9,
    fontFamily: "Helvetica-Bold",
    color: CHART_COLORS.forestInk,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: CHART_COLORS.dataBorder,
    paddingBottom: 2,
  },
  row: {
    flexDirection: "row",
    paddingVertical: 2,
    borderBottomWidth: 0.5,
    borderBottomColor: CHART_COLORS.dataBorder,
  },
  label: {
    flex: 1,
    color: CHART_COLORS.stone,
    fontFamily: "Helvetica",
  },
  value: {
    flex: 1,
    color: CHART_COLORS.forestInk,
    fontFamily: "Helvetica-Bold",
    textAlign: "right",
  },
  grid2: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 4,
  },
  gridItem: {
    flexGrow: 1,
    minWidth: "48%",
    borderWidth: 0.5,
    borderColor: CHART_COLORS.dataBorder,
    padding: 4,
    borderRadius: 2,
  },
  gridLabel: {
    fontSize: 7,
    color: CHART_COLORS.lichen,
    textTransform: "uppercase",
    letterSpacing: 0.3,
  },
  gridValue: {
    fontSize: 11,
    fontFamily: "Helvetica-Bold",
    color: CHART_COLORS.forestInk,
    marginTop: 1,
  },
  outputRow: {
    flexDirection: "row",
    paddingVertical: 3,
    borderBottomWidth: 0.5,
    borderBottomColor: CHART_COLORS.dataBorder,
  },
  bandaHeader: {
    backgroundColor: CHART_COLORS.parchment,
    paddingHorizontal: 6,
    paddingVertical: 3,
    fontFamily: "Helvetica-Bold",
    fontSize: 8,
    color: CHART_COLORS.forestInk,
    marginTop: 6,
    marginBottom: 2,
    borderRadius: 2,
  },
  pageLandscape: {
    padding: 32,
    paddingBottom: 48,
    fontSize: 8,
    fontFamily: "Helvetica",
    color: CHART_COLORS.forestInk,
  },
  tabela: { marginTop: 2 },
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
  tabelaTh: { flex: 1, padding: 3, fontSize: 6.5, fontFamily: "Helvetica-Bold" },
  tabelaTd: { flex: 1, padding: 3, fontSize: 7 },
  // Tabela interna de um campo (réplicas, peneiras): leituras à direita, como os outros valores do laudo.
  grade: { marginTop: 4, marginBottom: 6 },
  gradeTitulo: { color: CHART_COLORS.stone, marginBottom: 2 },
  gradeRotulo: { flex: 2, paddingVertical: 2, paddingHorizontal: 3, color: CHART_COLORS.stone },
  gradeValor: { flex: 1, paddingVertical: 2, textAlign: "right", fontFamily: "Helvetica-Bold" },
  tabelaTdReprovado: { color: CHART_COLORS.blockDark, fontFamily: "Helvetica-Bold" },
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
    fontFamily: "Helvetica-Bold",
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
    fontFamily: "Helvetica-Bold",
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
    color: CHART_COLORS.mist,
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
  /**
   * Nome do cliente dono do laudo. Vem do `tenant` da ficha, nunca de
   * constante — até 2026-08-20 o cabeçalho tinha o nome de uma empresa
   * fixo no código, o que fazia o documento assinado de QUALQUER
   * cliente sair com o nome dessa empresa. Opcional só para não quebrar
   * chamada antiga; sem valor, o cabeçalho omite a linha em vez de chutar.
   */
  readonly tenantNome?: string;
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
}: FichaPdfDocumentProps) {
  const tinta = tintaDoCliente(corAcento);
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
            {tenantNome && <Text style={[styles.brand, tinta.texto]}>{tenantNome}</Text>}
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
          <ItemRow label="Unidade" value={ficha.unidade} />
          <ItemRow label="Obra" value={ficha.obra} />
          <ItemRow label="Rodovia" value={ficha.rodovia ?? "—"} />
          <ItemRow label="Estaca / km" value={ficha.estaca_km} />
          <ItemRow label="Contrato" value={ficha.contrato} />
          {ficha.pista && <ItemRow label="Pista" value={rotuloPista(ficha.pista)} />}
          {ficha.faixa && <ItemRow label="Faixa" value={rotuloFaixa(ficha.faixa)} />}
          {ficha.amostra_laudo && <ItemRow label="Amostra" value={ficha.amostra_laudo} />}
          {fe02RefCodigo && <ItemRow label="FE02 de referência" value={fe02RefCodigo} />}
          {origemGmm && <ItemRow label="Origem da densidade máxima" value={origemGmm} />}
          {ficha.registro_num && (
            <ItemRow label="Registro" value={ficha.registro_num} />
          )}
        </View>

        {/* Datas + Responsáveis */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, tinta.texto, tinta.regua]}>Datas & Responsáveis</Text>
          <ItemRow label="Data coleta" value={formatarData(ficha.data_coleta)} />
          <ItemRow label="Data ensaio" value={formatarData(ficha.data_ensaio)} />
          {ficha.coletado_por && (
            <ItemRow label="Coletado por" value={ficha.coletado_por} />
          )}
          {ficha.ensaiado_por && (
            <ItemRow label="Ensaiado por" value={ficha.ensaiado_por} />
          )}
          {ficha.validado_por && (
            <ItemRow label="Validado por" value={ficha.validado_por} />
          )}
          {ficha.validado_em && (
            <ItemRow label="Validado em" value={formatarData(ficha.validado_em)} />
          )}
          {ficha.parecer && (
            <ItemRow label="Parecer" value={FICHA_PARECER_LABEL[ficha.parecer]} />
          )}
        </View>

        {/* Resultados principais */}
        {outputsPrincipais.length > 0 && (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, tinta.texto, tinta.regua]}>Resultados principais</Text>
            {outputsPrincipais.map((name) => {
              const value = resultadoCalc[name];
              return (
                <View
                  key={name}
                  style={styles.outputRow}
                  wrap={false}
                >
                  <Text style={styles.label}>
                    {rotuloDaSaida(spec, name)}
                  </Text>
                  <Text style={styles.value}>
                    {palavraDaSaida(name, value) ?? formatarValorPDF(value)}
                  </Text>
                </View>
              );
            })}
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
          const linhas = grupo.campos.map((campo) => {
            const valor =
              campo.name in atributosValues
                ? atributosValues[campo.name]
                : campo.name in brutoValues
                ? brutoValues[campo.name]
                : campo.name in resultadoCalc
                ? resultadoCalc[campo.name]
                : null;
            const grade = montarTabelaGradePdf(campo, valor);
            if (grade && grade.linhas.length > 0) return tabelaGrade(campo, grade);
            const log = campo.tipo === "table_log_rows";
            const resumoLog = tabelaDoCampo(campo.name)
              ? `${tabelaDoCampo(campo.name)?.linhas.length} registro(s), na tabela do fim do laudo`
              : "Nenhum registro";
            return (
              <View key={campo.name} style={styles.row} wrap={false}>
                <Text style={styles.label}>{campo.label}</Text>
                <Text style={styles.value}>
                  {grade ? "Nenhuma leitura" : log ? resumoLog : rotuloDaOpcao(campo, valor) ?? palavraDaSaida(campo.name, valor) ?? formatarValorPDF(valor)}
                </Text>
              </View>
            );
          });
          // Título nunca fica sozinho no fim da folha: anda junto com as três primeiras linhas (ou até a primeira
          // tabela, que já é alta); o resto quebra entre linhas.
          const tabela = grupo.campos.findIndex((c) => c.tableConfig);
          const juntas = tabela >= 0 && tabela < 3 ? tabela + 1 : 3;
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

        {/* Footer */}
        <View style={styles.footer} fixed>
          <Text>
            {NOME_PRODUTO} · {ficha.codigo_exibicao ?? ficha.unique_id ?? ficha.id}
            {ficha.codigo_exibicao && ficha.unique_id ? ` (ref. interna: ${ficha.unique_id})` : ""}
            {" "}· v{ficha.versao}
          </Text>
          <Text render={({ pageNumber, totalPages }) =>
            `${pageNumber} / ${totalPages}`
          } />
        </View>
      </Page>
      {tabelasLog.map(({ campo, tabela }) => paginaTabelaLog(campo, tabela, ficha, tinta, marca))}
    </Document>
  );
}

/** Leituras de um campo em tabela, sem partir entre folhas (a maior do catálogo tem 17 linhas). */
function tabelaGrade(campo: Campo, tabela: TabelaGradePdf) {
  return (
    <View key={campo.name} style={styles.grade} wrap={false}>
      <Text style={styles.gradeTitulo}>{campo.label}</Text>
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
 * Página em paisagem com a tabela de um campo de log (T-247). Função, não componente: devolve o `<Page>` direto.
 * O cabeçalho da tabela é `fixed`: repete em toda página quando as linhas passam de uma folha.
 */
function paginaTabelaLog(campo: Campo, tabela: TabelaLogPdf, ficha: FichaDetalheRow, tinta: Tinta, marca?: MarcaNaoValidado) {
  return (
    <Page
      key={campo.name}
      size="A4"
      orientation="landscape"
      style={marca ? [styles.pageLandscape, styles.paginaComFaixa] : styles.pageLandscape}
    >
      {marca && camadaDaMarca(marca)}
      <Text style={[styles.sectionTitle, tinta.texto, tinta.regua]}>
        {campo.label} — {ficha.codigo_exibicao ?? ficha.unique_id ?? ficha.fe_code}
      </Text>
      <View style={styles.tabela}>
        <View style={styles.tabelaCabecalho} fixed>
          {tabela.colunas.map((rotulo, i) => (
            <Text key={i} style={styles.tabelaTh}>
              {rotulo}
            </Text>
          ))}
        </View>
        {tabela.linhas.map((linha, r) => (
          <View key={r} style={styles.tabelaLinha} wrap={false}>
            {linha.map((texto, c) => (
              <Text
                key={c}
                style={texto === "Reprovado" ? [styles.tabelaTd, styles.tabelaTdReprovado] : styles.tabelaTd}
              >
                {texto}
              </Text>
            ))}
          </View>
        ))}
      </View>
      <View style={styles.footer} fixed>
        <Text>
          {NOME_PRODUTO} · {ficha.codigo_exibicao ?? ficha.unique_id ?? ficha.id} · v{ficha.versao}
        </Text>
        <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
      </View>
    </Page>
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

interface ItemRowProps {
  readonly label: string;
  readonly value: string;
}

function ItemRow({ label, value }: ItemRowProps) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}
