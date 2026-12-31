/**
 * Formatadores pt-BR para valores de domínio.
 *
 * Centraliza a formatação para que as regras (lib/domain/usinagem/regras.ts)
 * não reimplementem Intl.NumberFormat em cada arquivo. Sempre pt-BR:
 * - decimal: vírgula (5,20)
 * - milhares: ponto (5.200)
 * - percentual: sufixo "%" (5,20%)
 * - pontos percentuais: sufixo " p.p." (0,20 p.p.)
 */

/**
 * Fuso das obras (T-201). Bahia e Sergipe seguem o horário de Brasília
 * (UTC-3, sem horário de verão). O servidor roda em UTC: sem fuso explícito,
 * "hoje" vira o dia seguinte depois das 21h.
 */
export const FUSO_PADRAO = "America/Sao_Paulo";

/** Deslocamento de Brasília (sem horário de verão desde 2019): `${dia}T00:00:00${OFFSET_BRASILIA}`. */
export const OFFSET_BRASILIA = "-03:00";

/** Data de hoje (yyyy-mm-dd) no fuso da obra, não no do servidor. */
export function hojeLocal(agora: Date = new Date(), fuso: string = FUSO_PADRAO): string {
  // en-CA formata como yyyy-mm-dd.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: fuso,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(agora);
}

/** 1º dia (yyyy-mm-dd) do mês `mesesAtras` antes do mês corrente, no fuso da obra. */
export function inicioDoMesLocal(
  mesesAtras: number = 0,
  agora: Date = new Date(),
  fuso: string = FUSO_PADRAO
): string {
  const [ano, mes] = hojeLocal(agora, fuso).split("-").map(Number);
  return new Date(Date.UTC(ano, mes - 1 - mesesAtras, 1)).toISOString().slice(0, 10);
}

const fmtDecimal = (min: number, max: number) =>
  new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: min,
    maximumFractionDigits: max,
  });

const fmtInt = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 0,
});

/**
 * Número decimal puro: 5.2 → "5,20". Caso especial: 0/NaN/Infinity → "—".
 */
export function formatDecimal(
  valor: number,
  casas: number = 2
): string {
  if (!Number.isFinite(valor)) return "—";
  return fmtDecimal(casas, casas).format(valor);
}

/**
 * Decimal pt-BR com no máximo `casas` casas e sem zeros à direita: 59.3333 → "59,3333", 65 → "65".
 * Resumo da ficha (tela e PDF): só exibição, o valor guardado não muda.
 */
export function formatDecimalAte(valor: number, casas: number = 4): string {
  if (!Number.isFinite(valor)) return "—";
  // Negativo que arredonda para zero não sai "-0".
  return fmtDecimal(0, casas).format(valor).replace(/^-(?=[0,]+$)/, "");
}

/**
 * Massa em kg com separador de milhar: 5200 → "5.200 kg".
 */
export function formatMassa(kg: number): string {
  if (!Number.isFinite(kg)) return "—";
  return `${fmtInt.format(kg)} kg`;
}

/**
 * Percentual: 5.2 → "5,20%". Aceita valor já em escala 0-100.
 */
export function formatPercent(valor: number, casas: number = 2): string {
  if (!Number.isFinite(valor)) return "—";
  return `${formatDecimal(valor, casas)}%`;
}

/**
 * Decimal de precisão VARIÁVEL (1 a 3 casas): 5.2 → "5,2", 5.234 → "5,234".
 * Distinto de `formatDecimal`, que fixa as casas (5.2 → "5,20").
 *
 * T-116 (2026-09-04): extraído de 4 cópias byte-idênticas que viviam sob três
 * nomes diferentes (`formatMassa`/`formatMass`/`formatVolume` em
 * `LoteListagem`/`LoteDetalhe`/`NfeListagem`/`NfeDetalhe`) — todas para
 * massa/volume em toneladas, onde zeros à direita poluem a leitura.
 */
export function formatDecimalVariavel(valor: number): string {
  if (!Number.isFinite(valor)) return "—";
  return fmtDecimal(1, 3).format(valor);
}

/**
 * Percentual de precisão variável: 5.2 → "5,2%", 5.234 → "5,234%".
 *
 * T-116: extraído de 4 cópias byte-idênticas (`LoteListagem`, `LoteDetalhe`,
 * `lib/ensaio/queries.ts`, `lib/lote/queries.ts`) — usado em teor de ligante
 * e grau de compactação, onde a casa significativa varia por ensaio.
 */
export function formatPercentVariavel(valor: number): string {
  if (!Number.isFinite(valor)) return "—";
  return `${formatDecimalVariavel(valor)}%`;
}

/**
 * Pontos percentuais: 0.2 → "0,20 p.p.". Distinto de `%` para evitar
 * ambiguidade na tolerância (Δ p.p. ≠ Δ %).
 */
export function formatPontosPercentuais(
  valor: number,
  casas: number = 2
): string {
  if (!Number.isFinite(valor)) return "—";
  return `${formatDecimal(valor, casas)} p.p.`;
}

/**
 * Duração em horas: 8.5 → "8,50 h".
 */
export function formatHoras(horas: number): string {
  if (!Number.isFinite(horas)) return "—";
  return `${formatDecimal(horas, 2)} h`;
}

/**
 * ISO date/datetime → "dd/mm/aaaa". Aceita "2026-07-29" ou
 * "2026-07-29T10:30:00Z" (descarta a parte de tempo). null → null;
 * valor não-parseável → devolve como está (fallback das 9 duplicatas
 * extraídas em T-62, mesmo contrato).
 */
export function formatDate(iso: string | null): string | null {
  if (!iso) return null;
  const [datePart] = iso.split("T");
  const [y, m, d] = datePart.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

/**
 * ISO datetime → "dd/mm/aaaa hh:mm" no fuso do runtime (ou em `fuso`, ex.: `FUSO_PADRAO`, quando a tela promete Brasília).
 * null → null; inválido → devolve como está (contrato das 4 duplicatas
 * extraídas em T-62).
 */
export function formatTimestamp(iso: string | null, fuso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("pt-BR", {
    ...(fuso ? { timeZone: fuso } : {}),
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * CNPJ: 14 dígitos → "11.222.333/0001-91". Entrada com menos de 14 dígitos
 * ou não-numérica volta como está (degrada graciosa — CNPJ vem da BrasilAPI
 * ou de cadastro manual). Cópia canônica (T-98 item 4); as 5 cópias privadas
 * anteriores (UsinaListagem, FornecedorListagem, EmpreiteiraListagem,
 * NfeDetalhe, LaboratorioListagem) seguem pendentes de /ponytail-review.
 */
export function formatCnpj(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length !== 14) return raw;
  return digits.replace(
    /^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,
    "$1.$2.$3/$4-$5"
  );
}

/**
 * Minúsculas e sem acento: "Praça" → "praca". Só isso; trim/espaços ficam com
 * quem chama (T-217 achado 11: base das buscas por texto).
 */
export function semAcento(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/**
 * ISO date "yyyy-mm-dd" para forms. Contrato herdado das 7 cópias dos schemas:
 * regex + `Date.parse` (aceita 30/02 por rollover; `z.string().date()`
 * recusaria, por isso não foi trocado — mudaria o que o form aceita).
 */
export function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
}

/** Tamanho de arquivo: "512 B", "12.3 KB", "2.40 MB"; null vira "". */
export function formatBytes(bytes: number | null): string {
  if (bytes === null || bytes === undefined) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** T-208 — "1 obra renomeada." / "12 obras renomeadas." (pt-BR, singular só no 1). */
export function formatObrasRenomeadas(n: number): string {
  return n === 1 ? "1 obra renomeada." : `${fmtInt.format(n)} obras renomeadas.`;
}

/**
 * Formata KM absoluto para a notação rodoviária padrão "km+metro[,decimal]".
 *
 *   123.450   → "123+450"
 *   123.4505  → "123+450,500"
 *   50.0      → "50+000"
 *   0         → "0+000"
 *
 * Parte inteira = km; parte fracionária × 1000 = metro com até 3 casas
 * decimais (milímetro). Separador decimal é vírgula (pt-BR).
 */
export function formatKm(km: number): string {
  if (!Number.isFinite(km) || km < 0) return "—";
  const kmInt = Math.floor(km);
  let metros = (km - kmInt) * 1000;
  // Edge case: arredondamento de milímetros pode elevar metros a 1000+,
  // empurrando para o próximo km.
  if (metros >= 999.9995) {
    metros -= 1000;
  }
  const safeKmInt = metros >= 1000 ? kmInt + 1 : kmInt;
  // Arredonda metros para 3 casas decimais (precisão milimétrica).
  const roundedMetros = Math.round(metros * 1000) / 1000;
  const metrosInt = Math.floor(roundedMetros);
  const metrosDec = roundedMetros - metrosInt;
  const intStr = String(metrosInt).padStart(3, "0");
  const decStr = metrosDec > 0 ? "," + metrosDec.toFixed(3).slice(2) : "";
  return `${safeKmInt}+${intStr}${decStr}`;
}

/**
 * Nome de arquivo seguro para chave de storage: só `[A-Za-z0-9_.-]`, sem `..`,
 * sem ponto no início, até 120 caracteres. Vazio vira "arquivo" (sondagem, NF-e).
 */
export function nomeSeguro(nome: string): string {
  const limpo = nome.replace(/[^\w.\-]/g, "_").replace(/\.{2,}/g, ".").slice(-120);
  return limpo.replace(/^\.+/, "") || "arquivo";
}

/**
 * Escapa os curingas do LIKE/ILIKE (`%`, `_`) e a barra de escape, para o
 * texto do usuário casar literal (T-224 F4 B-15; sondagem por executora, QR).
 */
export function escaparLike(s: string): string {
  return s.replace(/[\\%_]/g, "\\$&");
}
