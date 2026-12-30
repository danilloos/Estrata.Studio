"use client";

/**
 * Ligação de um cilindro à ficha de rompimento: ligar a uma ficha aberta (com a posição livre), abrir ficha nova já
 * preenchida pelo cilindro, ou soltar. Quem não pode preencher a ficha só vê o estado.
 */

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { abrirFichaDoCilindroAction, ligarCilindroAction, soltarCilindroAction } from "@/lib/concreto/actions";
import { FE_CODES_CONCRETO, rotuloFichaRompimento, rotuloPosicao, type PosicaoFicha } from "@/lib/domain/concreto/moldagem";
import { inputCls } from "@/components/ui/inputCls";

export interface FichaLigavel {
  id: string;
  rotulo: string;
  feCode: string;
  posicoesLivres: PosicaoFicha[];
}

export interface CilindroAcoesProps {
  cilindro: { id: string; codigo: string };
  ligacao: { fichaId: string; rotulo: string; feCode: string; posicao: PosicaoFicha } | null;
  fichasLivres: FichaLigavel[];
  /** Falha ao ler as fichas abertas: aparece como erro, nunca como "nenhuma ficha". */
  erroFichas: string | null;
  podeLigar: boolean;
}

const campo = `${inputCls(false)} min-h-[44px]`;

export function CilindroAcoes({ cilindro, ligacao, fichasLivres, erroFichas, podeLigar }: CilindroAcoesProps) {
  const router = useRouter();
  const [fichaId, setFichaId] = useState(fichasLivres[0]?.id ?? "");
  const [pending, setPending] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [fichaCriada, setFichaCriada] = useState<string | null>(null);

  const escolhida = fichasLivres.find((f) => f.id === fichaId) ?? fichasLivres[0];

  /** Roda a action, mostra o erro e, no sucesso, atualiza a página (ou segue `depois`). */
  const executar = (acao: () => Promise<{ ok: boolean; error?: string; fichaId?: string }>, depois?: (fichaId: string) => void) => {
    setPending(true);
    setErro(null);
    setFichaCriada(null);
    void (async () => {
      try {
        const r = await acao();
        if (r.ok) {
          if (depois && r.fichaId) depois(r.fichaId);
          else router.refresh();
          return;
        }
        setErro(r.error ?? "Não foi possível concluir.");
        if (r.fichaId) setFichaCriada(r.fichaId);
        router.refresh();
      } finally {
        setPending(false);
      }
    })();
  };

  const dados = (campos: Record<string, string>) => {
    const fd = new FormData();
    fd.set("cilindroId", cilindro.id);
    for (const [k, v] of Object.entries(campos)) fd.set(k, v);
    return fd;
  };

  const mensagem = erro && (
    <div role="alert" className="text-app-label text-status-block-dot" data-testid="cilindro-erro">
      <p>{erro}</p>
      {fichaCriada && (
        <Link href={`/fichas/${fichaCriada}`} className="underline font-semibold">
          Abrir a ficha criada
        </Link>
      )}
    </div>
  );

  if (ligacao) {
    return (
      <div className="space-y-1.5">
        <p className="text-app-body">
          <Link href={`/fichas/${ligacao.fichaId}`} className="font-semibold text-forest-ink underline">
            {ligacao.rotulo}
          </Link>{" "}
          <span className="text-lichen">
            · {rotuloFichaRompimento(ligacao.feCode)} · {rotuloPosicao(ligacao.posicao)}
          </span>
        </p>
        {podeLigar && (
          <button
            type="button"
            disabled={pending}
            onClick={() => executar(() => soltarCilindroAction(null, dados({})))}
            className="btn btn-outline btn-sm min-h-[44px]"
            data-testid="cilindro-soltar"
          >
            Desligar da ficha
          </button>
        )}
        {mensagem}
      </div>
    );
  }

  if (!podeLigar) return <span className="text-lichen">sem ficha</span>;

  return (
    <div className="space-y-3">
      <span className="text-lichen">sem ficha</span>

      {erroFichas ? (
        <p role="alert" className="text-app-label text-status-block-dot">
          {erroFichas}
        </p>
      ) : fichasLivres.length === 0 ? (
        <p className="text-app-label text-lichen">Nenhuma ficha de rompimento aberta aceita este cilindro.</p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            executar(() =>
              ligarCilindroAction(null, dados({ fichaId: escolhida.id, posicao: new FormData(e.currentTarget).get("posicao") as string }))
            );
          }}
          className="flex flex-wrap items-end gap-2"
          data-testid="cilindro-ligar"
        >
          <label className="text-app-label text-lichen">
            Ficha aberta
            <select value={escolhida.id} onChange={(e) => setFichaId(e.target.value)} className={`${campo} block`} data-testid="cilindro-ficha">
              {fichasLivres.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.rotulo} · {rotuloFichaRompimento(f.feCode)}
                </option>
              ))}
            </select>
          </label>
          <label className="text-app-label text-lichen">
            Posição
            <select key={escolhida.id} name="posicao" className={`${campo} block`} data-testid="cilindro-posicao">
              {escolhida.posicoesLivres.map((p) => (
                <option key={p} value={p}>
                  {rotuloPosicao(p)}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" disabled={pending} className="btn btn-fill btn-sm min-h-[44px]">
            Ligar à ficha
          </button>
        </form>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const fe = (new FormData(e.currentTarget).get("feCode") as string) || FE_CODES_CONCRETO[0];
          executar(
            () => abrirFichaDoCilindroAction(null, dados({ feCode: fe })),
            (id) => router.push(`/fichas/${id}`)
          );
        }}
        className="flex flex-wrap items-end gap-2"
        data-testid="cilindro-abrir-ficha"
      >
        <label className="text-app-label text-lichen">
          Tipo da ficha nova
          <select name="feCode" className={`${campo} block`} data-testid="cilindro-fe" defaultValue={FE_CODES_CONCRETO[0]}>
            {FE_CODES_CONCRETO.map((c) => (
              <option key={c} value={c}>
                {rotuloFichaRompimento(c)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={pending} className="btn btn-outline btn-sm min-h-[44px]">
          Abrir ficha nova de rompimento
        </button>
      </form>
      {mensagem}
    </div>
  );
}
