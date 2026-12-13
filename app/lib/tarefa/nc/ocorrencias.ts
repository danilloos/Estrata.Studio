/**
 * Ocorrências da NC de localização (T-250 4b-b/4b-c, DECISÃO-82). Puro: recebe o que a RLS deixou ler.
 * - Abertura = a saída da ORIGEM da NC (`tarefa.origem_id = 'localizacao:<saída>'`, migration 0139).
 * - Ocorrências = só os comentários gerados pelo banco (`PREFIXO_OCORRENCIA_LOCALIZACAO`, paridade com a
 *   0139); chat comum não entra.
 * Link: `/saidas?ticket=<id>` quando a saída é visível para quem consulta; senão o ticket público `/c/<código>`.
 */
import { ALFABETO_CARGA } from "@/lib/domain/carga/codigo";

/** Início do comentário que `fn_nc_localizacao` grava (paridade: `lib/__tests__/saida_gps_paridade_sql.test.ts`). */
export const PREFIXO_OCORRENCIA_LOCALIZACAO = "Ocorrência de localização: ";
const PREFIXO_ORIGEM = "localizacao:";

const CODIGO_NO_TEXTO = new RegExp(`(?<![${ALFABETO_CARGA}])[${ALFABETO_CARGA}]{4}-[${ALFABETO_CARGA}]{4}(?![${ALFABETO_CARGA}])`);

export interface OcorrenciaNc {
  id: string;
  quando: string;
  texto: string;
  codigo: string | null;
  href: string | null;
  /** A carga que abriu a NC (não tem comentário: está na descrição). */
  abertura: boolean;
}

/** Leitura das ocorrências: erro é erro (4b-c), não lista vazia. */
export type OcorrenciasResultado = { ok: true; itens: OcorrenciaNc[] } | { ok: false };

export function codigoCargaNoTexto(texto: string): string | null {
  return CODIGO_NO_TEXTO.exec(texto)?.[0] ?? null;
}

/** Id da saída que abriu a NC de localização, pelo `origem_id` gravado no banco. */
export function aberturaDaOrigem(origemId: string | null): string | null {
  return origemId?.startsWith(PREFIXO_ORIGEM) ? origemId.slice(PREFIXO_ORIGEM.length) : null;
}

/** T-250 6b: prefixos do `origem_id` das NCs da descarga (0143): localização e recusa na pista. */
const PREFIXOS_ORIGEM_DESCARGA = ["descarga-localizacao:", "descarga:"] as const;

/** Id da descarga que abriu a NC (localização ou recusa), pelo `origem_id` gravado no banco. */
export function aberturaDescargaDaOrigem(origemId: string | null): string | null {
  const p = PREFIXOS_ORIGEM_DESCARGA.find((x) => origemId?.startsWith(x));
  return p && origemId ? origemId.slice(p.length) : null;
}

type Registro = { id: string; codigo: string; data_hora: string };

/**
 * Monta a lista. Saídas ligadas (`saida_carga.nc_localizacao_id`) linkam para o ticket do fiscal; descargas
 * ligadas (6b, `descarga_carga.nc_localizacao_id`/`nc_id`) para o detalhe `/descarga/<id>`; código invisível
 * pela RLS, para o ticket público.
 */
export function montarOcorrencias(
  comentarios: { id: string; conteudo: string; criado_em: string }[],
  saidas: Registro[],
  aberturaSaidaId: string | null,
  descargas: Registro[] = [],
  aberturaDescargaId: string | null = null
): OcorrenciaNc[] {
  const porCodigo = new Map(saidas.map((s) => [s.codigo, s]));
  const descargaPorCodigo = new Map(descargas.map((d) => [d.codigo, d]));
  const link = (codigo: string | null) => {
    if (!codigo) return null;
    const d = descargaPorCodigo.get(codigo);
    if (d) return `/descarga/${d.id}`;
    const s = porCodigo.get(codigo);
    return s ? `/saidas?ticket=${s.id}` : `/c/${codigo}`;
  };
  const abertura = saidas.find((s) => s.id === aberturaSaidaId) ?? descargas.find((d) => d.id === aberturaDescargaId);
  const ehDescarga = !!abertura && abertura.id === aberturaDescargaId;
  const itens: OcorrenciaNc[] = abertura
    ? [{
        id: `${ehDescarga ? "descarga" : "saida"}:${abertura.id}`, quando: abertura.data_hora,
        texto: ehDescarga ? `Descarga da carga ${abertura.codigo}: 1ª inconforme (abriu a NC).` : `Carga ${abertura.codigo}: 1ª carga inconforme (abriu a NC).`,
        codigo: abertura.codigo, href: link(abertura.codigo), abertura: true,
      }]
    : [];
  for (const c of comentarios) {
    if (!c.conteudo.startsWith(PREFIXO_OCORRENCIA_LOCALIZACAO)) continue;
    const codigo = codigoCargaNoTexto(c.conteudo);
    itens.push({ id: c.id, quando: c.criado_em, texto: c.conteudo, codigo, href: link(codigo), abertura: false });
  }
  return itens.sort((a, b) => a.quando.localeCompare(b.quando));
}
