import type { FichaLigada } from "@/lib/ficha/repeticao";
import { FICHA_STATUS_LABEL } from "@/lib/ficha/status";

/** Ensaio repetido (0241): qual ficha esta repete e quais a repetiram. Sem ligação, não mostra nada. */
export function RepeticaoDaFicha({ repete, repetidaPor }: { repete: FichaLigada | null; repetidaPor: readonly FichaLigada[] }) {
  if (!repete && repetidaPor.length === 0) return null;
  const elo = (f: FichaLigada) => (
    <a href={`/fichas/${f.id}`} className="underline">{f.codigo ?? "ficha sem código"}</a>
  );
  return (
    <div className="px-6 pt-4 max-w-[1400px] mx-auto space-y-1 text-app-body text-forest-ink" data-testid="ficha-repeticao">
      {repete && <p>Este ensaio repete a ficha {elo(repete)}, por causa de uma não conformidade.</p>}
      {repetidaPor.map((f) => (
        <p key={f.id}>Este ensaio foi repetido na ficha {elo(f)} ({FICHA_STATUS_LABEL[f.status].toLowerCase()}).</p>
      ))}
    </div>
  );
}
