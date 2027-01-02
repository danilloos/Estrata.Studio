"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { inputCls } from "@/components/ui/inputCls";
import { ligarEmpresaAction } from "@/lib/contratos/actions";
import type { Empresa, TipoEmpresa } from "@/lib/contratos/schema";

/**
 * Empresa da pessoa (0270). Quem está ligada a uma empreiteira ou usina lê os contratos dela, com preço, e não cadastra nada.
 * Só o administrador do cliente liga; quem não administra só vê a empresa atual.
 */
export function EmpresaDoUsuario({
  userId,
  empresas,
  atual,
  podeAdministrar,
}: {
  userId: string;
  empresas: Empresa[];
  atual: { tipo: TipoEmpresa; id: string } | null;
  podeAdministrar: boolean;
}) {
  const router = useRouter();
  const [valor, setValor] = useState(atual ? `${atual.tipo}:${atual.id}` : "");
  const [pendente, setPendente] = useState(false);
  const [resultado, setResultado] = useState<{ ok: true } | { ok: false; error: string } | null>(null);
  const nomeAtual = atual ? empresas.find((e) => e.id === atual.id)?.nome : undefined;

  function salvar() {
    setPendente(true);
    setResultado(null);
    void (async () => {
      try {
        const r = await ligarEmpresaAction(userId, valor);
        setResultado(r);
        if (r.ok) router.refresh();
      } catch {
        setResultado({ ok: false, error: "Sem conexão com o servidor. Tente de novo." });
      } finally {
        setPendente(false);
      }
    })();
  }

  return (
    <section aria-labelledby="usuario-empresa" className="max-w-2xl space-y-3 rounded-card bg-paper p-4 elev-lattice">
      <h2 id="usuario-empresa" className="font-display text-app-h2 text-forest-ink">
        Empresa da pessoa
      </h2>
      <p className="text-app-body text-lichen">Quem está ligado a uma empresa lê os contratos dela, com os preços, e não cadastra nem altera nada.</p>
      {podeAdministrar ? (
        <>
          <FieldGroup label="Empresa" htmlFor="usuario-empresa-select" size="md">
            <select id="usuario-empresa-select" value={valor} onChange={(e) => setValor(e.target.value)} className={inputCls(false)}>
              <option value="">Sem empresa</option>
              <optgroup label="Empreiteiras">
                {empresas
                  .filter((e) => e.tipo === "empreiteira")
                  .map((e) => (
                    <option key={e.id} value={`empreiteira:${e.id}`}>
                      {e.nome}
                    </option>
                  ))}
              </optgroup>
              <optgroup label="Usinas">
                {empresas
                  .filter((e) => e.tipo === "usina")
                  .map((e) => (
                    <option key={e.id} value={`usina:${e.id}`}>
                      {e.nome}
                    </option>
                  ))}
              </optgroup>
            </select>
          </FieldGroup>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={salvar} disabled={pendente} className="btn btn-fill min-h-[44px] whitespace-nowrap disabled:opacity-60">
              {pendente ? "Salvando…" : "Salvar empresa"}
            </button>
            {resultado?.ok && (
              <p role="status" className="text-app-body text-status-ok-text">
                Salvo.
              </p>
            )}
          </div>
          {resultado && !resultado.ok && (
            <p role="alert" className="text-app-body text-status-block-text">
              {resultado.error}
            </p>
          )}
        </>
      ) : (
        <p className="text-app-body text-forest-ink">{nomeAtual ?? "Sem empresa"}</p>
      )}
    </section>
  );
}
