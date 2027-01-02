"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatCnpj } from "@/lib/domain/format";
import { inputCls } from "@/components/ui/inputCls";
import { CadastroFlutuante } from "@/components/ui/CadastroFlutuante";
import { ConfirmDialog } from "@/components/ui/Dialog";
import type { CnpjAceitoLinha } from "@/lib/cnpj_aceito/schema";
import { incluirCnpjAceitoAction, removerCnpjAceitoAction, type CnpjAceitoState } from "./actions";

/**
 * Seção "CNPJ aceitos como destinatário da nota fiscal" (0275). `linhas === null` = a leitura falhou.
 * Só o administrador do cliente inclui e remove (`podeEditar`); o administrador da plataforma só vê.
 * Incluir abre o cadastro flutuante (`?novo=cnpj`); gravar com sucesso tira o `?novo` da URL e fecha o painel.
 * Remover pede confirmação.
 */
export function CnpjAceitos({ linhas, podeEditar }: { linhas: readonly CnpjAceitoLinha[] | null; podeEditar: boolean }) {
  const router = useRouter();
  const [estado, setEstado] = useState<CnpjAceitoState>(null);
  const [pending, setPending] = useState(false);
  const [alvo, setAlvo] = useState<CnpjAceitoLinha | null>(null);

  function incluir(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    setPending(true);
    void (async () => {
      try {
        const r = await incluirCnpjAceitoAction(null, fd);
        setEstado(r);
        if (r?.ok) {
          form.reset();
          router.push("/admin/minha-empresa");
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  }

  async function confirmarRemocao(): Promise<string | null> {
    if (!alvo) return null;
    const r = await removerCnpjAceitoAction(alvo.id);
    if (!r.ok) return r.error;
    router.refresh();
    return null;
  }

  return (
    <section className="mt-10" data-testid="cnpj-aceitos">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-app-h2 text-forest-ink">CNPJ aceitos como destinatário da nota fiscal</h2>
          <p className="mt-1 max-w-2xl text-app-body text-lichen">
            Matriz e filiais da empresa. Nota de ligante por arquivo com destinatário fora desta lista é recusada.
          </p>
        </div>
        {podeEditar && (
          <CadastroFlutuante
            title="Incluir CNPJ aceito"
            subtitle="Matriz ou filial que pode aparecer como destinatário da nota fiscal de ligante."
            ctaLabel="Incluir CNPJ"
            chave="cnpj"
            testId="cnpj-aceito-cadastro"
            somenteEscrita={false}
          >
            <form onSubmit={incluir} className="max-w-2xl space-y-4" data-testid="cnpj-aceito-form">
              <div>
                <label htmlFor="cnpj-aceito-cnpj" className="mb-1.5 block font-sans text-[13px] font-semibold text-lichen">
                  CNPJ
                </label>
                <input id="cnpj-aceito-cnpj" name="cnpj" placeholder="12.345.678/0001-90" className={inputCls(false)} />
              </div>
              <div>
                <label htmlFor="cnpj-aceito-razao" className="mb-1.5 block font-sans text-[13px] font-semibold text-lichen">
                  Razão social
                </label>
                <input id="cnpj-aceito-razao" name="razao_social" maxLength={300} className={inputCls(false)} />
              </div>
              {estado && !estado.ok && (
                <p className="text-app-body text-status-block-text" role="alert">
                  {estado.error}
                </p>
              )}
              <button type="submit" disabled={pending} className="btn btn-fill btn-sm whitespace-nowrap disabled:opacity-60">
                {pending ? "Salvando…" : "Incluir"}
              </button>
            </form>
          </CadastroFlutuante>
        )}
      </div>

      {linhas === null ? (
        <p className="mt-4 text-app-body text-status-block-text" role="alert">
          Não foi possível ler a lista agora. Atualize a página.
        </p>
      ) : linhas.length === 0 ? (
        <p className="mt-4 text-app-body text-status-warn-text">
          Nenhum CNPJ aceito. Enquanto a lista estiver vazia, toda nota de ligante por arquivo é recusada.
        </p>
      ) : (
        <ul className="mt-4 max-w-2xl divide-y divide-subtle rounded-lg border border-subtle bg-paper">
          {linhas.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-3 px-4 py-3" data-testid="cnpj-aceito-linha">
              <div>
                <p className="font-mono text-forest-ink">{formatCnpj(l.cnpj)}</p>
                <p className="text-app-label text-lichen">{l.razao_social}</p>
              </div>
              {podeEditar && (
                <button
                  type="button"
                  onClick={() => setAlvo(l)}
                  aria-label={`Remover ${formatCnpj(l.cnpj)}`}
                  className="btn btn-outline btn-sm whitespace-nowrap max-sm:min-h-11"
                >
                  Remover
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={alvo !== null}
        onOpenChange={(o) => {
          if (!o) setAlvo(null);
        }}
        titulo={alvo ? `Remover o CNPJ ${formatCnpj(alvo.cnpj)}` : "Remover CNPJ"}
        descricao="Sem este CNPJ na lista, nota de ligante por arquivo com este destinatário é recusada."
        justificativaOpcional
        confirmarLabel="Confirmar remoção"
        cancelarLabel="Cancelar"
        onConfirmar={confirmarRemocao}
      />
    </section>
  );
}
