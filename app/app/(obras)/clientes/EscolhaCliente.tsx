"use client";

import { useTrocarCliente } from "@/lib/hooks/useTrocarCliente";
import { MotivoAssuncaoDialog } from "@/components/platform/MotivoAssuncaoDialog";
import { EsperaMarca } from "@/components/brand/MarcaEmMovimento";
import { Logo } from "@/components/obras/MarcaCliente";
import type { ClienteComMarca } from "@/lib/platform/queries";

interface EscolhaClienteProps {
  origemId: string;
  ultimoId: string | null;
  clientes: ClienteComMarca[];
  /** Tela de origem do login (já saneada), levada até a escolha de obra. */
  proximo?: string;
}

/**
 * T-209 (D2) — tela de escolha de cliente que o Master Admin vê depois de
 * cada login. A origem vem primeiro; o último cliente usado ganha destaque.
 * Nada é assumido sem um clique.
 */
export function EscolhaCliente({ origemId, ultimoId, clientes, proximo }: EscolhaClienteProps) {
  const { trocar, pending, erro, alvo, confirmarMotivo, cancelarMotivo } = useTrocarCliente(origemId, proximo);

  const ordenados = [...clientes].sort((a, b) => {
    if (a.id === origemId) return -1;
    if (b.id === origemId) return 1;
    return a.nome.localeCompare(b.nome, "pt-BR");
  });

  return (
    <main className="min-h-full bg-parchment px-6 py-12">
      <div className="mx-auto max-w-2xl">
        <h1 className="font-display text-app-h1 text-forest-ink">Escolha o cliente</h1>
        <p className="mt-1 text-app-body text-lichen">
          Você entra como Master Admin. Tudo o que fizer fica registrado na auditoria do cliente.
        </p>

        <ul className="mt-6 grid list-none gap-3 p-0">
          {ordenados.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                disabled={pending}
                onClick={() => trocar(c.id, c.nome)}
                className="flex w-full items-center justify-between gap-3 rounded-card bg-paper p-5 text-left elev-lattice hover:bg-white disabled:opacity-60"
              >
                <span className="flex min-w-0 items-center gap-4">
                  <Logo url={c.logoUrl} nome={c.nome} tamanho="cartao" decorativa />
                  <span className="flex min-w-0 flex-col gap-1.5">
                    <span className="text-app-body font-medium text-forest-ink">{c.nome}</span>
                    {c.concessoes.length > 0 && (
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-lichen">
                        {c.concessoes.map((p) => (
                          <Logo key={p.id} url={p.logoUrl} nome={p.nome} tamanho="mini" />
                        ))}
                      </span>
                    )}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  {c.id === origemId && (
                    <span className="text-app-label text-lichen">Origem</span>
                  )}
                  {c.id === ultimoId && (
                    <span className="text-app-label text-lichen">Último acesso</span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>

        {alvo && (
          <MotivoAssuncaoDialog
            clienteNome={alvo.nome}
            pending={pending}
            erro={erro}
            onConfirmar={confirmarMotivo}
            onCancelar={cancelarMotivo}
          />
        )}

        {pending && !alvo && <EsperaMarca texto="Abrindo o cliente" className="fixed inset-0 z-95 bg-parchment" />}

        {erro && !alvo && (
          <p role="alert" className="mt-4 text-app-body text-forest-ink">
            {erro}
          </p>
        )}
      </div>
    </main>
  );
}
