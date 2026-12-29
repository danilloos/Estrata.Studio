"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AnularIcon, DevolverIcon, EditarIcon, ValidarIcon } from "@/components/icons/acao";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { MOTIVO_ENVIO_MAX } from "@/lib/domain/testemunho/envio";
import { DECISAO_PECA_ROTULO, DECISOES_PECA, MOTIVO_EVENTO_MAX, type DecisaoPeca } from "@/lib/domain/testemunho/laudo";
import { darCienciaAction, decidirPecaAction } from "@/app/(operacao)/recebimento/actions";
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

const EFEITO_DECISAO: Record<DecisaoPeca, string> = {
  ensaiar: "O laboratório segue com os ensaios e o laudo mostra a decisão.",
  nova_extracao: "Este testemunho não terá laudo. O laudo sai do novo testemunho.",
};

/** O gestor decide sobre a peça que chegou danificada, com motivo. Pode mudar depois: cada decisão fica no histórico. */
export function DecidirPeca({ envioId, recebimentoId, codigo, atual }: { envioId: string; recebimentoId: string; codigo: string; atual: DecisaoPeca | null }) {
  const [aberto, setAberto] = useState(false);
  const [escolha, setEscolha] = useState<DecisaoPeca | null>(atual);
  const mudar = useMudanca();
  const acao = atual ? "Mudar decisão" : "Decidir";
  const Icone = atual ? EditarIcon : ValidarIcon;
  function abrir(sim: boolean) {
    setEscolha(atual);
    setAberto(sim);
  }
  return (
    <>
      <button type="button" onClick={() => abrir(true)} className={botao} aria-label={`${acao} sobre ${codigo}`}>
        <Icone aria-hidden="true" />
        {acao}
      </button>
      <ConfirmDialog
        open={aberto}
        onOpenChange={abrir}
        titulo={`Decidir sobre ${codigo}`}
        descricao="A peça chegou danificada ao laboratório. A decisão e o motivo ficam no histórico e aparecem no laudo."
        extraFields={
          <fieldset>
            <legend className="text-app-label font-medium text-lichen">O que fazer com a peça</legend>
            {DECISOES_PECA.map((d) => (
              <label key={d} className="flex min-h-[44px] cursor-pointer items-start gap-2 py-2 text-app-body text-forest-ink">
                <input type="radio" name="decisao" value={d} checked={escolha === d} onChange={() => setEscolha(d)} className="size-5 flex-none" />
                <span>
                  {DECISAO_PECA_ROTULO[d]}
                  <span className="block text-app-label text-lichen">{EFEITO_DECISAO[d]}</span>
                </span>
              </label>
            ))}
          </fieldset>
        }
        justificativaLabel="Motivo da decisão"
        justificativaMax={MOTIVO_EVENTO_MAX}
        confirmarLabel="Confirmar decisão"
        cancelarLabel="Voltar"
        onConfirmar={(motivo) => (escolha ? mudar(decidirPecaAction(envioId, recebimentoId, escolha, motivo)) : "Escolha ensaiar assim mesmo ou pedir nova extração.")}
      />
    </>
  );
}

/** O gestor registra que viu a peça que não chegou; o aviso sai da página inicial. A danificada pede decisão, não ciência. */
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
