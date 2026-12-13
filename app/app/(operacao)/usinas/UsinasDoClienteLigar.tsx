"use client";

/**
 * UsinasDoClienteLigar — usinas do cliente que ainda não atendem a obra ativa,
 * com o botão de ligar (T-250, DECISÃO-73). A RLS limita a admin do cliente ou
 * gestor da obra; a action devolve a frase de erro.
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ligarUsinaAction } from "./actions";
import type { UsinaDisponivel } from "@/lib/usina/schema";

export function UsinasDoClienteLigar({ usinas }: { usinas: readonly UsinaDisponivel[] }) {
  const router = useRouter();
  const [ligando, setLigando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  if (usinas.length === 0) return null;

  const ligar = async (id: string) => {
    setLigando(id);
    setErro(null);
    try {
      const r = await ligarUsinaAction(id);
      if (r?.ok) router.refresh();
      else setErro((r && "error" in r && r.error) || "Falha ao ligar a usina à obra.");
    } finally {
      setLigando(null);
    }
  };

  return (
    <section className="bg-paper border border-subtle rounded-lg p-4" data-testid="usinas-do-cliente">
      <h2 className="font-sans font-semibold text-forest-ink text-sm">Outras usinas do cliente</h2>
      <p className="text-app-label text-lichen mt-0.5 mb-3">
        Usinas já cadastradas que ainda não atendem esta obra.
      </p>
      <ul className="divide-y divide-subtle">
        {usinas.map((u) => (
          <li key={u.id} className="flex items-center justify-between gap-3 py-2">
            <span className="text-app-body text-forest-ink">
              {u.nome}
              {u.codigo && <span className="ml-2 font-mono text-app-label text-lichen">{u.codigo}</span>}
            </span>
            <button
              type="button"
              onClick={() => void ligar(u.id)}
              disabled={ligando !== null}
              className="btn btn-sm disabled:opacity-60"
            >
              {ligando === u.id ? "Ligando…" : "Ligar a esta obra"}
            </button>
          </li>
        ))}
      </ul>
      {erro && (
        <p className="text-app-body text-status-block-text mt-2" role="alert">
          {erro}
        </p>
      )}
    </section>
  );
}
