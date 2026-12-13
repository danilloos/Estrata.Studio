/**
 * Pagination (T-87a) — DS §Listagem densa "1–50 de 312".
 */
export function Pagination({
  pagina,
  porPagina,
  total,
  onPaginaChange,
}: {
  pagina: number;
  porPagina: number;
  total: number;
  onPaginaChange: (pagina: number) => void;
}) {
  const totalPaginas = Math.max(1, Math.ceil(total / porPagina));
  const de = total === 0 ? 0 : (pagina - 1) * porPagina + 1;
  const ate = Math.min(total, pagina * porPagina);

  return (
    <div
      data-pagination
      className="flex items-center justify-between gap-3 font-mono text-app-eyebrow text-lichen"
    >
      <span className="tnum">
        {de}–{ate} de {total}
      </span>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => onPaginaChange(Math.max(1, pagina - 1))}
          disabled={pagina <= 1}
          className="disabled:opacity-40 disabled:cursor-not-allowed text-saffron"
        >
          ‹ anterior
        </button>
        <span className="tnum text-mist">
          {pagina} / {totalPaginas}
        </span>
        <button
          type="button"
          onClick={() => onPaginaChange(Math.min(totalPaginas, pagina + 1))}
          disabled={pagina >= totalPaginas}
          className="disabled:opacity-40 disabled:cursor-not-allowed text-saffron"
        >
          próxima ›
        </button>
      </div>
    </div>
  );
}
