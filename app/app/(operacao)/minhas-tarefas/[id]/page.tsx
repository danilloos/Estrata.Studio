import { redirect } from "next/navigation";

/**
 * Deep-link (rework 0043): a página de detalhe virou modal flutuante sobre
 * o kanban — a rota redireciona preservando o destino dos links antigos e
 * dos e-mails (menção/atribuição apontam direto pra ?tarefa=<id>).
 */
export default async function TarefaDetalheRedirectPage(
  props: {
    params: Promise<{ id: string }>;
  }
) {
  const params = await props.params;
  redirect(`/minhas-tarefas?tarefa=${params.id}`);
}
