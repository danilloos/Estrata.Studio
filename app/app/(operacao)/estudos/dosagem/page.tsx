import { permanentRedirect } from "next/navigation";

/**
 * /estudos/dosagem (sem id) → 308 para a lista em `/estudos`.
 *
 * Só existiam `/estudos/dosagem/novo` e `/estudos/dosagem/[id]`; o endereço sem
 * id dava 404. Mesmo padrão de `/pendencias`; a query string é preservada.
 */
export default async function DosagemIndexPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = new URLSearchParams();
  for (const [chave, valor] of Object.entries(await props.searchParams)) {
    for (const v of Array.isArray(valor) ? valor : valor === undefined ? [] : [valor]) {
      params.append(chave, v);
    }
  }
  const query = params.toString();
  permanentRedirect(query ? `/estudos?${query}` : "/estudos");
}
