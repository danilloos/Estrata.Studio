import { getActiveObraContext, podeGerirAplicacao } from "@/lib/auth";
import { listAplicacoesPendentes } from "@/lib/descarga/queries";
import { formatDecimalAte } from "@/lib/domain/format";

/**
 * 0204 (fatia 6): aviso ao apontador (e a quem não cadastra aplicação à mão) sobre os cadastros que ele enviou e o gestor
 * ainda não decidiu — ou já decidiu. O cadastro manual passou a ser só do gestor; o que chegou da fila offline depois da
 * trava vira pendência. O gestor não vê este aviso (decide na tela de aplicações). A leitura é filtrada pelo banco: quem
 * não é gestor vê só os próprios.
 */
export async function PendentesDoCampo() {
  const { obraId } = await getActiveObraContext();
  if (await podeGerirAplicacao(obraId)) return null;
  const itens = await listAplicacoesPendentes(obraId, false);
  if (itens.length === 0) return null;
  const rotulo = (p: (typeof itens)[number]) =>
    `${p.rodovia ?? "—"} km ${p.kmInicial === null ? "—" : formatDecimalAte(p.kmInicial, 3)}`;
  const abertas = itens.filter((p) => p.status === "pendente");
  return (
    <section className="space-y-2 rounded-md bg-status-warn-bg text-status-warn-text p-3 text-app-body" aria-label="Cadastros enviados ao gestor" data-testid="pendentes-campo">
      {abertas.length > 0 && (
        <p role="status" className="font-semibold">
          {abertas.length === 1
            ? "1 cadastro de aplicação seu aguarda a decisão do gestor."
            : `${abertas.length} cadastros de aplicação seus aguardam a decisão do gestor.`}{" "}
          O cadastro manual agora é só do gestor; na pista, a aplicação nasce da descarga.
        </p>
      )}
      <ul className="space-y-1">
        {itens.filter((p) => p.status !== "pendente").map((p) => (
          <li key={p.id}>
            {rotulo(p)}: {p.status === "aceita" ? "aceito pelo gestor" : "descartado pelo gestor"}
            {p.justificativa ? ` — ${p.justificativa}` : ""}
          </li>
        ))}
      </ul>
    </section>
  );
}
