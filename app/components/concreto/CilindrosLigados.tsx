import Link from "next/link";
import { ancoraCilindro, rotuloPosicao } from "@/lib/domain/concreto/moldagem";
import type { CilindroDaFicha } from "@/lib/concreto/queries";
import type { Divergencia } from "@/lib/domain/concreto/divergencia";
import { AvisoDivergencia } from "./AvisoDivergencia";

/**
 * Na ficha de rompimento: os cilindros de concreto moldado ligados a ela, cada um com link para a moldagem e, se o cadastro
 * foi corrigido e hoje difere desta ficha, o aviso (por id do cilindro).
 */
export function CilindrosLigados({
  cilindros,
  divergencias = {},
}: {
  cilindros: readonly CilindroDaFicha[];
  divergencias?: Readonly<Record<string, readonly Divergencia[]>>;
}) {
  if (cilindros.length === 0) return null;
  return (
    <section aria-labelledby="titulo-cilindros-ligados" className="p-4 lg:p-6 max-w-[1400px] mx-auto" data-testid="cilindros-ligados">
      <h2 id="titulo-cilindros-ligados" className="font-display text-app-card text-forest-ink">
        Cilindros de concreto moldado ligados
      </h2>
      <ul className="mt-2 space-y-1">
        {cilindros.map((c) => (
          <li key={c.id} className="text-app-body">
            <Link href={`/concreto/${c.moldagemId}#${ancoraCilindro(c.numero)}`} className="font-mono font-semibold text-forest-ink underline">
              {c.codigo}
            </Link>{" "}
            <span className="text-lichen">· {rotuloPosicao(c.posicao)}</span>
            <AvisoDivergencia divergencias={divergencias[c.id] ?? []} />
          </li>
        ))}
      </ul>
    </section>
  );
}
