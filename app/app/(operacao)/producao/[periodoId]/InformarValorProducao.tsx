"use client";

import { useState } from "react";
import { EditarIcon, SalvarIcon } from "@/components/icons/acao";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { inputCls } from "@/components/ui/inputCls";
import { Modal } from "@/components/ui/Modal";
import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import { definirValorProducaoAction } from "./actions";

/**
 * "Informar valor" / "Alterar valor" numa linha da lista de produção. A lista só monta este botão para quem vê valor
 * (`podeVerValor`) e com o período aberto; a action e o banco conferem de novo.
 */
export function InformarValorProducao({
  producaoId,
  periodoId,
  valorAtual,
}: {
  producaoId: string;
  periodoId: string;
  valorAtual: number | null;
}) {
  const podeEscrever = usePodeEscrever();
  const [aberto, setAberto] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, setPendente] = useState(false);
  if (!podeEscrever) return null;

  const rotulo = valorAtual === null ? "Informar valor" : "Alterar valor";

  function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setPendente(true);
    void (async () => {
      try {
        const r = await definirValorProducaoAction(null, fd);
        if (r?.ok) {
          setAberto(false);
          setErro(null);
        } else {
          setErro(r?.error ?? "Não foi possível gravar o valor.");
        }
      } catch {
        setErro("Sem conexão com o servidor. Tente de novo.");
      } finally {
        setPendente(false);
      }
    })();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        className="btn btn-outline btn-sm min-h-[44px] inline-flex items-center gap-2 whitespace-nowrap"
        data-testid={`producao-valor-abrir-${producaoId}`}
      >
        <EditarIcon width={20} height={20} />
        {rotulo}
      </button>
      <Modal
        open={aberto}
        onOpenChange={(v) => {
          setAberto(v);
          if (!v) setErro(null);
        }}
        titulo={rotulo}
        descricao="O valor por unidade entra no valor acumulado do período quando ele fecha."
        maxW="lg"
      >
        <form onSubmit={enviar} className="space-y-4" noValidate>
          <input type="hidden" name="producaoId" value={producaoId} />
          <input type="hidden" name="periodoId" value={periodoId} />
          <FieldGroup label="Valor unitário (R$)" htmlFor={`valor-${producaoId}`} size="md">
            <input
              id={`valor-${producaoId}`}
              name="valor_unitario"
              inputMode="decimal"
              required
              defaultValue={valorAtual === null ? "" : String(valorAtual).replace(".", ",")}
              className={inputCls(!!erro)}
            />
          </FieldGroup>
          {erro && (
            <p role="alert" className="text-app-body text-status-block-text">
              {erro}
            </p>
          )}
          <button
            type="submit"
            disabled={pendente}
            className="btn btn-fill min-h-[44px] inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60"
            data-testid="producao-valor-salvar"
          >
            <SalvarIcon width={20} height={20} />
            {pendente ? "Gravando…" : "Gravar valor"}
          </button>
        </form>
      </Modal>
    </>
  );
}
