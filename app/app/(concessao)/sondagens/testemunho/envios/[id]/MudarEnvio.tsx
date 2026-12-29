"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AnularIcon, DevolverIcon, ValidarIcon } from "@/components/icons/acao";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { MOTIVO_ENVIO_MAX } from "@/lib/domain/testemunho/envio";
import { darCienciaAction } from "@/app/(operacao)/recebimento/actions";
import { cancelarEnvioAction, retirarDoEnvioAction } from "@/app/(operacao)/sondagens/testemunho/envios/actions";

const botao = "btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]";

/** Executa a mudança: devolve a frase da recusa (o diálogo fica aberto com o texto) ou atualiza a página. */
function useMudanca() {
  const router = useRouter();
  return async (chamada: Promise<{ ok: true } | { ok: false; error: string }>) => {
    try {
      const r = await chamada;
      if (!r.ok) return r.error;
    } catch {
      return "Sem resposta do servidor. Atualize a página e confira antes de tentar de novo.";
    }
    router.refresh();
    return null;
  };
}

/** Tira um testemunho do envio despachado. Só para gestor e administrador; o banco confere de novo. */
export function RetirarDoEnvio({ envioId, sondagemId, codigo }: { envioId: string; sondagemId: string; codigo: string }) {
  const [aberto, setAberto] = useState(false);
  const mudar = useMudanca();
  return (
    <>
      <button type="button" onClick={() => setAberto(true)} className={botao} aria-label={`Retirar ${codigo} do envio`}>
        <DevolverIcon aria-hidden="true" />
        Retirar
      </button>
      <ConfirmDialog
        open={aberto}
        onOpenChange={setAberto}
        titulo={`Retirar ${codigo} do envio`}
        descricao="O testemunho volta a ficar disponível para outro envio. O motivo fica no histórico. Depois, imprima a guia de novo."
        justificativaLabel="Motivo da retirada"
        justificativaMax={MOTIVO_ENVIO_MAX}
        confirmarLabel="Retirar do envio"
        cancelarLabel="Voltar"
        onConfirmar={(motivo) => mudar(retirarDoEnvioAction(envioId, sondagemId, motivo))}
      />
    </>
  );
}

/** O gestor registra que viu a peça danificada ou que não chegou; o aviso sai da página inicial. */
export function DarCiencia({ envioId, recebimentoId, codigo }: { envioId: string; recebimentoId: string; codigo: string }) {
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const mudar = useMudanca();
  async function dar() {
    setEnviando(true);
    setErro(await mudar(darCienciaAction(envioId, recebimentoId)));
    setEnviando(false);
  }
  return (
    <div className="space-y-1">
      <button type="button" onClick={dar} disabled={enviando} aria-busy={enviando} className={botao} aria-label={`Dar ciência de ${codigo}`}>
        <ValidarIcon aria-hidden="true" />
        Dar ciência
      </button>
      {erro && (
        <p role="alert" className="max-w-xs text-app-label text-status-block-text">
          {erro}
        </p>
      )}
    </div>
  );
}

export function CancelarEnvio({ envioId, codigo }: { envioId: string; codigo: string }) {
  const [aberto, setAberto] = useState(false);
  const mudar = useMudanca();
  return (
    <>
      <button type="button" onClick={() => setAberto(true)} className={botao}>
        <AnularIcon aria-hidden="true" />
        Cancelar envio
      </button>
      <ConfirmDialog
        open={aberto}
        onOpenChange={setAberto}
        titulo={`Cancelar o envio ${codigo}`}
        descricao="Todos os testemunhos voltam a ficar disponíveis. O número da guia não é usado de novo e o motivo fica no histórico."
        justificativaLabel="Motivo do cancelamento"
        justificativaMax={MOTIVO_ENVIO_MAX}
        confirmarLabel="Confirmar cancelamento"
        cancelarLabel="Voltar"
        onConfirmar={(motivo) => mudar(cancelarEnvioAction(envioId, motivo))}
      />
    </>
  );
}
