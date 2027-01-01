import Link from "next/link";
import { descreverCadastro, nomes, type CadastroPendente, type TipoCadastro } from "@/lib/domain/cadastro_pendente";

/**
 * Cadastro que trava o trabalho (DECISÃO-523/524): o que falta, o que para por causa disso, e o atalho para quem resolve
 * ou o nome de quem resolve. Vai na página inicial (todos) e na tela travada (só os `tipos` dela).
 */
interface Props {
  /** `null` = a leitura falhou. */
  pendencias: readonly CadastroPendente[] | null;
  obraId: string | null;
}

const LINK = "inline-flex min-h-11 items-center text-app-body font-semibold text-accent-700 underline underline-offset-2";

const FALHA = <p className="text-app-body">Não foi possível conferir os cadastros que faltam. Atualize a página.</p>;

function Resolver({ pendencia, obraId }: { pendencia: CadastroPendente; obraId: string | null }) {
  if (!pendencia.posso_resolver) {
    return (
      <p className="text-app-body break-words">
        {pendencia.resolvem.length > 0 ? `Quem resolve: ${nomes(pendencia.resolvem)}.` : "Peça ao administrador."}
      </p>
    );
  }
  return (
    <div className="flex flex-wrap gap-x-4">
      {descreverCadastro(pendencia, obraId).links.map((l) => (
        <Link key={l.href} href={l.href} className={LINK}>
          {l.texto}
        </Link>
      ))}
    </div>
  );
}

/** Só o atalho ou o nome de quem resolve, para a tela que já diz o que falta. */
export function QuemResolveCadastro({ pendencias, obraId, tipo }: Props & { tipo: TipoCadastro }) {
  if (!pendencias) return FALHA;
  const pendencia = pendencias.find((p) => p.tipo === tipo);
  return pendencia ? <Resolver pendencia={pendencia} obraId={obraId} /> : null;
}

export function CadastrosPendentes({ pendencias, obraId, tipos, titulo }: Props & { tipos?: readonly TipoCadastro[]; titulo?: string }) {
  const lista = pendencias?.filter((p) => !tipos || tipos.includes(p.tipo));
  if (lista?.length === 0) return null;
  return (
    <div className="rounded-card border border-status-warn-dot/40 bg-status-warn-bg px-4 py-3 text-status-warn-text min-w-0" data-testid="cadastros-pendentes">
      {titulo && <h2 className="text-app-body font-semibold">{titulo}</h2>}
      {lista ? (
        <ul className="divide-y divide-status-warn-dot/40">
          {lista.map((p) => {
            const { falta, efeito } = descreverCadastro(p, obraId);
            return (
              <li key={p.tipo} data-cadastro={p.tipo} className="py-2 first:pt-1 last:pb-0">
                <p className="text-app-body break-words">
                  {falta} {efeito}
                </p>
                <Resolver pendencia={p} obraId={obraId} />
              </li>
            );
          })}
        </ul>
      ) : (
        FALHA
      )}
    </div>
  );
}
