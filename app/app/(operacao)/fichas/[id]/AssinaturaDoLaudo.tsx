"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ValidarIcon } from "@/components/icons/acao";
import { dataHoraDaDecisao } from "@/lib/ficha/decisao";
import { decididaAntesDaAssinatura, SEM_LEITURA_ASSINATURA, type SituacaoAssinatura } from "@/lib/ficha/assinatura";
import { isFichaStatusTerminal, type FichaStatus } from "@/lib/ficha/status";
import { assinarFichaAction } from "../actions";

/**
 * Assinatura do laudo (0259): quem assinou, o que falta para assinar e quem resolve, e o botão do laboratorista
 * responsável. Quem pode assinar vem do banco (`ficha_assinatura_situacao`), que confere de novo ao gravar.
 */
export interface AssinaturaDoLaudoProps {
  fichaId: string;
  status: FichaStatus;
  /** Versão da ficha que está na tela. */
  versao: number;
  /** `null` = a leitura falhou. */
  situacao: SituacaoAssinatura | null;
  /** Quem está na tela abre o cadastro que falta; os outros veem a quem pedir. */
  podeResolver: boolean;
  /** Ficha com grade: grava o que está na tela antes de assinar. */
  gravacao?: { flush: () => Promise<boolean>; versaoAtual: () => number | undefined; versao: number | null };
}

const LINK = "inline-flex min-h-11 items-center text-app-body font-semibold text-accent-700 underline underline-offset-2";

export function AssinaturaDoLaudo({ fichaId, status, versao, situacao, podeResolver, gravacao }: AssinaturaDoLaudoProps) {
  const router = useRouter();
  const [assinando, setAssinando] = useState(false);
  const [feita, setFeita] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => setFeita(false), [situacao]);

  // Correção gravada numa ficha assinada anula a assinatura no banco: a tela lê de novo.
  const versaoGravada = gravacao?.versao ?? null;
  const assinada = Boolean(situacao?.assinatura);
  const versaoVista = useRef(versaoGravada);
  useEffect(() => {
    if (versaoVista.current === versaoGravada) return;
    versaoVista.current = versaoGravada;
    if (assinada) router.refresh();
  }, [versaoGravada, assinada, router]);

  async function assinar() {
    setErro(null);
    setAssinando(true);
    try {
      if (gravacao && !(await gravacao.flush())) {
        setErro("A ficha ainda não foi gravada. Espere a gravação terminar e assine de novo.");
        return;
      }
      const r = await assinarFichaAction(fichaId, gravacao?.versaoAtual() ?? versao);
      if (r.ok) setFeita(true);
      else setErro(r.error);
      router.refresh();
    } catch {
      setErro("Não foi possível assinar. Confira a conexão e tente de novo.");
    } finally {
      setAssinando(false);
    }
  }

  const antiga = situacao ? decididaAntesDaAssinatura(status, situacao) : null;
  // Repetida ou descartada sem assinatura: nada a mostrar nem a resolver.
  if (situacao && !situacao.assinatura && !antiga && isFichaStatusTerminal(status)) return null;

  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5 space-y-3 min-w-0"
      aria-labelledby="ficha-assinatura-titulo"
      data-testid="ficha-assinatura"
    >
      <h2 id="ficha-assinatura-titulo" className="font-sans font-bold text-forest-ink text-lg">
        Assinatura do laudo
      </h2>
      {situacao === null ? (
        <p role="alert" className="text-app-body text-status-block-text">
          {SEM_LEITURA_ASSINATURA}
        </p>
      ) : situacao.assinatura ? (
        <>
          <p className="text-app-body text-forest-ink break-words" data-testid="ficha-assinatura-quem">
            Assinado por <strong>{situacao.assinatura.nome}</strong>, {situacao.assinatura.funcao}, {situacao.assinatura.laboratorio}, em{" "}
            {dataHoraDaDecisao(situacao.assinatura.em)}.
          </p>
          {status === "em_ensaio" && (
            <p className="text-app-body text-lichen">Corrigir a ficha anula a assinatura, e o laudo precisa ser assinado de novo.</p>
          )}
        </>
      ) : antiga ? (
        <p className="text-app-body text-forest-ink">{antiga}.</p>
      ) : (
        <>
          {situacao.anulada && (
            <p className="text-app-body text-status-warn-text" data-testid="ficha-assinatura-anulada">
              A ficha foi corrigida depois de assinada, e a assinatura foi anulada. O laudo precisa ser assinado de novo.
            </p>
          )}
          {situacao.falta ? (
            <Falta situacao={situacao} podeResolver={podeResolver} />
          ) : (
            <p className="text-app-body text-forest-ink break-words">
              Quem assina: {situacao.responsaveis.join(", ")}.{status !== "em_ensaio" && " O botão Assinar aparece quando a ficha está Em ensaio."}
            </p>
          )}
          <p className="text-app-body text-lichen">Sem a assinatura, a ficha não é validada nem reprovada, e o PDF não sai.</p>
          {feita ? (
            <p role="status" className="text-app-body text-status-ok-text">
              Laudo assinado.
            </p>
          ) : (
            situacao.pode_assinar &&
            status === "em_ensaio" && (
              <div className="space-y-2">
                <p className="text-app-body text-forest-ink">Ao assinar, seu nome, sua função, a data e a hora ficam no laudo.</p>
                <button
                  type="button"
                  className="btn btn-fill inline-flex min-h-11 items-center gap-2 disabled:opacity-50"
                  disabled={assinando}
                  onClick={() => void assinar()}
                  data-testid="ficha-assinar"
                >
                  <ValidarIcon width={20} height={20} />
                  {assinando ? "Assinando…" : "Assinar o laudo"}
                </button>
              </div>
            )
          )}
        </>
      )}
      {erro && (
        <p role="alert" className="text-app-body text-status-block-text" data-testid="ficha-assinatura-erro">
          {erro}
        </p>
      )}
    </section>
  );
}

/** O cadastro que falta: atalho para quem resolve; para os outros, o nome de quem resolve (DECISÃO-523). */
function Falta({ situacao, podeResolver }: { situacao: SituacaoAssinatura; podeResolver: boolean }) {
  const semLaboratorio = situacao.falta === "sem_laboratorio";
  return (
    <div className="rounded-card border border-status-warn-dot/40 bg-status-warn-bg p-3 space-y-1" data-testid="ficha-assinatura-falta">
      <p className="text-app-body text-status-warn-text">
        {semLaboratorio
          ? "Falta ligar um laboratório a esta obra."
          : `Falta marcar o laboratorista responsável no cadastro do laboratório${situacao.laboratorios.length === 1 ? ` ${situacao.laboratorios[0]!.nome}` : ""}.`}
      </p>
      {podeResolver ? (
        semLaboratorio ? (
          <Link href="/laboratorios" className={LINK}>
            Abrir os laboratórios
          </Link>
        ) : (
          <div className="flex flex-wrap gap-x-4">
            {situacao.laboratorios.map((l) => (
              <Link key={l.id} href={`/laboratorios/${l.id}`} className={LINK}>
                Abrir o cadastro de {l.nome}
              </Link>
            ))}
          </div>
        )
      ) : (
        <p className="text-app-body text-status-warn-text break-words">
          {situacao.resolvem.length > 0
            ? `Quem resolve: ${situacao.resolvem.join(", ")}.`
            : `Peça ao administrador${semLaboratorio ? " ou ao gestor da obra" : ""}.`}
        </p>
      )}
    </div>
  );
}
