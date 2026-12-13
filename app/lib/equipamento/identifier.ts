/**
 * Parser de identificador de equipamento (task QR-equipamento 2026-08-24).
 *
 * Módulo PURO (sem "server-only") — usado tanto nas queries (server) quanto
 * no dispatcher de leitura do /campo (client): um mesmo QR lido pela câmera
 * decide se é ticket de lote (fluxo aplicação) ou equipamento (fluxo ficha).
 */

/** Casa URL de detalhe do equipamento (`…/equipamentos/{uuid}`) — o formato
 *  codificado no QR impresso (equipamentos/[id]/page.tsx). */
const EQUIPAMENTO_URL_RE =
  /\/equipamentos\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;

/** Casa código legado do trigger da 0026 (`EQ-000042`). */
const EQUIPAMENTO_CODIGO_RE = /^EQ-\d{1,6}$/i;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface EquipamentoIdentifier {
  id?: string;
  codigo?: string;
}

/**
 * Reconhece URL de equipamento, código EQ-XXXXXX ou UUID cru. Devolve null
 * para qualquer outra coisa (ex.: ticket de lote — fluxo original do /campo).
 */
export function parseEquipamentoIdentifier(
  valor: string
): EquipamentoIdentifier | null {
  const v = valor.trim();
  if (!v) return null;
  const url = v.match(EQUIPAMENTO_URL_RE);
  if (url) return { id: url[1].toLowerCase() };
  if (EQUIPAMENTO_CODIGO_RE.test(v)) return { codigo: v.toUpperCase() };
  if (UUID_RE.test(v)) return { id: v.toLowerCase() };
  return null;
}
