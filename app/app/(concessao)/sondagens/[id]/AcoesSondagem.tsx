"use client";

import { useId, useState, useTransition } from "react";
import { ExcluirIcon, ValidarIcon } from "@/components/icons/acao";
import { useRouter } from "next/navigation";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { conferirSondagemAction, excluirSondagemAction } from "@/app/(operacao)/sondagens/actions";

/**
 * Status + "Marcar como conferida" + excluir (admin) — SPECS §Sondagens §7.
 * A decisão de conferir é do servidor (`podeConferir`); a tela só lista os motivos.
 */

export interface AcoesSondagemProps {
  id: string;
  codigo: string;
  status: "rascunho" | "conferida";
  podeExcluir: boolean;
  /** O que já se sabe que falta para conferir: o botão fica bloqueado e a lista aparece sem clicar. */
  faltas?: string[];
}

export function AcoesSondagem({ id, codigo, status: inicial, podeExcluir, faltas = [] }: AcoesSondagemProps) {
  const router = useRouter();
  const idFaltas = useId();
  const [status, setStatus] = useState(inicial);
  const [motivos, setMotivos] = useState<string[]>([]);
  const [erroExcluir, setErroExcluir] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [pendente, iniciar] = useTransition();
  // O servidor pode devolver a rascunho (edição, anexo removido): a prop nova manda.
  const [ultimaProp, setUltimaProp] = useState(inicial);
  if (inicial !== ultimaProp) {
    setUltimaProp(inicial);
    setStatus(inicial);
  }

  const bloqueado = status === "rascunho" && faltas.length > 0;
  const pendencias = bloqueado ? faltas : motivos;

  function conferir() {
    setMotivos([]);
    iniciar(async () => {
      const r = await conferirSondagemAction(id);
      if (r.ok) {
        setStatus("conferida");
        router.refresh();
      } else {
        setMotivos(r.motivos ?? [r.error ?? "Não foi possível conferir a sondagem."]);
      }
    });
  }

  async function excluir(justificativa: string) {
    setErroExcluir(null);
    const r = await excluirSondagemAction(id, justificativa);
    if (r.ok) router.push("/sondagens");
    else setErroExcluir(r.error ?? "Falha ao excluir a sondagem.");
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span data-testid="sondagem-status">
          {status === "conferida" ? <StatusBadge status="conforme" label="Conferida" /> : <StatusBadge status="rascunho" />}
        </span>
        {status === "rascunho" && (
          <button
            type="button"
            onClick={conferir}
            disabled={pendente || bloqueado}
            aria-busy={pendente}
            aria-describedby={bloqueado ? idFaltas : undefined}
            className="btn btn-fill btn-sm min-h-[44px] inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <ValidarIcon width={20} height={20} />
            {pendente ? "Conferindo…" : "Marcar como conferida"}
          </button>
        )}
        {podeExcluir && (
          <button type="button" onClick={() => setConfirmando(true)} className="btn btn-outline btn-sm min-h-[44px] inline-flex items-center gap-2 whitespace-nowrap">
            <ExcluirIcon width={20} height={20} />
            Excluir
          </button>
        )}
      </div>
      {pendencias.length > 0 && (
        <div id={idFaltas} role={bloqueado ? undefined : "alert"} className="rounded-input bg-status-block-bg px-3 py-2 text-app-body text-forest-ink max-w-md">
          <p className="font-medium">Ainda não dá para conferir:</p>
          <ul className="mt-1 list-disc pl-5 space-y-0.5">
            {pendencias.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}
      {erroExcluir && (
        <p role="alert" className="text-app-body text-status-block-text">
          {erroExcluir}
        </p>
      )}
      <ConfirmDialog
        open={confirmando}
        onOpenChange={setConfirmando}
        titulo={`Excluir a sondagem ${codigo}?`}
        descricao="O furo sai do acervo, do mapa e dos perfis. A exclusão é lógica: o registro fica na auditoria."
        justificativaLabel="Motivo da exclusão"
        confirmarLabel="Excluir sondagem"
        onConfirmar={excluir}
      />
    </div>
  );
}
