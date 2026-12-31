import Link from "next/link";
import { descreverPendencia, type Pendencia } from "@/lib/domain/malha/pendencias";
import type { PendenciasConcessao } from "@/lib/malha/queries";

/** Nomes listados por pendência antes de resumir o resto em "e mais N". */
const MAX_NOMES = 5;

const LINK_CLS = "inline-flex min-h-11 items-center lg:min-h-0 text-app-label text-forest-ink underline hover:text-lichen";

/**
 * Pendências de configuração por concessão na visão geral do `/admin`
 * (T-168b, SPECS §T-168b §5). Só apresenta: o motor e a leitura já deram o
 * resultado pronto; cada pendência leva à etapa do wizard que a resolve.
 */
export function PendenciasImplantacao({ concessoes }: { concessoes: PendenciasConcessao[] | null }) {
  return (
    <section
      aria-labelledby="pendencias-titulo"
      data-testid="pendencias-implantacao"
      className="mt-6 rounded-card bg-paper p-5 elev-lattice"
    >
      <h2 id="pendencias-titulo" className="font-display text-app-h2 text-forest-ink">
        Pendências de configuração
      </h2>

      {concessoes === null ? (
        <p className="mt-3 text-app-body text-status-warn-text">
          Não foi possível verificar as pendências agora.
        </p>
      ) : concessoes.length === 0 ? (
        <div className="mt-3">
          <p className="text-app-body text-lichen">Nenhuma concessão cadastrada.</p>
          <Link href="/admin/implantacao" className={LINK_CLS}>
            Começar a implantação
          </Link>
        </div>
      ) : (
        <div className="mt-3 space-y-4">
          {concessoes.map((c) => (
            <BlocoConcessao key={c.id} concessao={c} />
          ))}
        </div>
      )}
    </section>
  );
}

function BlocoConcessao({ concessao }: { concessao: PendenciasConcessao }) {
  const { id, nome } = concessao;
  return (
    <div data-testid="pendencias-concessao" data-concessao-id={id}>
      <h3 className="font-display text-app-card text-forest-ink">{nome}</h3>
      {!concessao.verificado ? (
        <p className="mt-1 text-app-body text-status-warn-text">
          Não foi possível verificar esta concessão agora.{" "}
          <Link href={`/admin/implantacao?concessao=${id}`} className={LINK_CLS}>
            Abrir implantação
          </Link>
        </p>
      ) : concessao.pendencias.length === 0 ? (
        <p className="mt-1 text-app-body text-status-ok-text">Configuração completa.</p>
      ) : (
        <ul className="mt-1 space-y-2">
          {concessao.pendencias.map((p) => (
            <li key={p.tipo} data-pendencia={p.tipo}>
              <p className="text-app-body text-status-warn-text">{descreverPendencia(p)}</p>
              <ListaDeNomes pendencia={p} />
              {p.tipo === "laboratorio_sem_responsavel" ? (
                <LaboratoriosSemResponsavel laboratorios={p.laboratorios} />
              ) : (
                <Link href={p.etapa === null ? "/laboratorios" : `/admin/implantacao?concessao=${id}&etapa=${p.etapa}`} className={LINK_CLS}>
                  Resolver
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Cada laboratório leva ao próprio cadastro, onde o responsável é marcado. */
function LaboratoriosSemResponsavel({ laboratorios }: { laboratorios: { id: string; nome: string }[] }) {
  const resto = laboratorios.length - MAX_NOMES;
  return (
    <ul className="flex flex-wrap gap-x-4">
      {laboratorios.slice(0, MAX_NOMES).map((l) => (
        <li key={l.id}>
          <Link href={`/laboratorios/${l.id}`} className={LINK_CLS}>
            Marcar em {l.nome}
          </Link>
        </li>
      ))}
      {resto > 0 && (
        <li>
          <Link href="/laboratorios" className={LINK_CLS}>
            Ver mais {resto}
          </Link>
        </li>
      )}
    </ul>
  );
}

function ListaDeNomes({ pendencia }: { pendencia: Pendencia }) {
  const nomes =
    "lotes" in pendencia ? pendencia.lotes : "obras" in pendencia ? pendencia.obras : null;
  if (!nomes || nomes.length === 0) return null;
  const resto = nomes.length - MAX_NOMES;
  const texto = nomes.slice(0, MAX_NOMES).join(", ") + (resto > 0 ? ` e mais ${resto}` : "");
  return <p className="text-app-label text-lichen">{texto}</p>;
}
