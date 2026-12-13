import { permanentRedirect } from "next/navigation";

/**
 * /pendencias → 308 para a aba "Pendências da obra" de `/minhas-tarefas` (T-275 M2).
 *
 * "Tarefas" virou uma fila só com duas abas. A rota fica como redirect
 * permanente (mesmo padrão de `/ensaios_campo` → `/ensaios`) para não quebrar
 * link nem favorito; a query string é preservada.
 */
export default async function PendenciasPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = new URLSearchParams({ aba: "pendencias" });
  for (const [chave, valor] of Object.entries(await props.searchParams)) {
    for (const v of Array.isArray(valor) ? valor : valor === undefined ? [] : [valor]) {
      params.append(chave, v);
    }
  }
  permanentRedirect(`/minhas-tarefas?${params}`);
}
