/**
 * EmptyState (T-87a) — DS §10.3 "Nenhuma ficha ainda".
 *
 * Estado obrigatório por tela (DS §Interactions): vazio, carregando, erro,
 * permissão reduzida. Este cobre o primeiro.
 */
export function EmptyState({
  titulo,
  descricao,
  acao,
}: {
  titulo: string;
  descricao?: string;
  acao?: React.ReactNode;
}) {
  return (
    <div
      data-empty-state
      className="flex flex-col items-center text-center gap-2 py-14 px-6"
    >
      <p className="font-display text-app-card text-forest-ink">{titulo}</p>
      {descricao && (
        <p className="text-app-body text-lichen max-w-md">{descricao}</p>
      )}
      {acao && <div className="mt-2 flex items-center gap-2.5">{acao}</div>}
    </div>
  );
}
