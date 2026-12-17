"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { gerarEixosPrincipaisAction } from "@/lib/cadastro/eixo/actions";

/** Gera os eixos principais da concessão a partir dos marcos. Só entra na tela para quem administra. */
export function GerarEixosBotao({ projetoId }: { projetoId: string }) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [aviso, setAviso] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);

  function gerar() {
    setAviso(null);
    iniciar(async () => {
      const r = await gerarEixosPrincipaisAction(projetoId);
      if (r.ok) {
        setAviso({ tipo: "ok", texto: `Eixos gerados: ${r.criados} novos, ${r.atualizados} atualizados.` });
        router.refresh();
      } else {
        setAviso({ tipo: "erro", texto: r.error });
      }
    });
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <button type="button" className="btn btn-primary btn-sm" onClick={gerar} disabled={pendente} aria-busy={pendente}>
        {pendente ? "Gerando…" : "Gerar eixos principais"}
      </button>
      {aviso && (
        <p
          role={aviso.tipo === "erro" ? "alert" : "status"}
          className={`text-app-label ${aviso.tipo === "erro" ? "text-status-block-text" : "text-lichen"}`}
        >
          {aviso.texto}
        </p>
      )}
    </div>
  );
}
