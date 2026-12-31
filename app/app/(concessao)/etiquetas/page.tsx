/** Tela — Catálogo de etiquetas: qual das cinco usar, onde colar, quem imprime, de que tela e o que o QR faz (DECISÃO-515). */

import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { urlDaAplicacao } from "@/lib/app-url";
import { MODELOS_ETIQUETA } from "@/lib/etiquetas/modelos";
import { nomeDaConcessionaria } from "@/lib/testemunho/queries";
import { CSS_EXEMPLO, EtiquetaExemplo } from "@/components/etiquetas/EtiquetaExemplo";
import { ImprimirIcon } from "@/components/icons/acao";
import { DetailField } from "@/components/ui/DetailField";

const botao = "btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]";

export default async function CatalogoEtiquetasPage() {
  await requireUser();
  const concessionaria = await nomeDaConcessionaria();
  return (
    <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <style>{CSS_EXEMPLO}</style>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">Etiquetas</h1>
          <p className="mt-1 text-app-body text-lichen max-w-2xl">
            Cinco modelos de 60 × 40 mm. Antes de imprimir as de verdade, imprima uma de teste e leia o QR com o celular.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/etiquetas/catalogo" className={botao}>
            <ImprimirIcon aria-hidden="true" />
            Catálogo em A4
          </Link>
          <Link href="/etiquetas/teste" className={botao}>
            <ImprimirIcon aria-hidden="true" />
            Uma de teste de cada
          </Link>
        </div>
      </header>

      <ul className="space-y-4 list-none p-0 m-0">
        {MODELOS_ETIQUETA.map((m) => (
          <li key={m.id} className="rounded-card bg-section-registry elev-lattice p-4 lg:p-5" data-testid={`modelo-${m.id}`}>
            <h2 className="font-display text-app-card text-forest-ink">{m.nome}</h2>
            <div className="mt-3 flex flex-wrap items-start gap-5">
              <EtiquetaExemplo modelo={m.id} concessionaria={concessionaria} urlBase={urlDaAplicacao()} />
              <div className="min-w-0 flex-1 basis-72 space-y-3">
                <dl className="grid gap-4 sm:grid-cols-2">
                  <DetailField label="Onde colar" value={m.colar} />
                  <DetailField label="Quem imprime" value={m.imprime} />
                  <DetailField label="O que o QR faz" value={m.qr} />
                  <DetailField label="Em que tela" value={m.tela.nome} />
                </dl>
                <div className="flex flex-wrap gap-2">
                  <Link href={`/etiquetas/teste?modelo=${m.id}`} className={botao}>
                    <ImprimirIcon aria-hidden="true" />
                    Imprimir etiqueta de teste
                  </Link>
                  <Link href={m.tela.href} aria-label={`Abrir a tela ${m.tela.nome}`} className={botao}>
                    Abrir a tela
                  </Link>
                </div>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
