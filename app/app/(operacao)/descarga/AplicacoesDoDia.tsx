"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CLASSE_ESPERA, esperaProps, useHidratado } from "@/lib/hooks/useHidratado";
import { inputCls } from "@/components/ui/inputCls";
import { fecharAplicacaoAction } from "@/lib/descarga/actions";
import type { AplicacaoAberta } from "@/lib/descarga/schema";
import { AREA_EM_ABERTO } from "@/lib/trecho/format";
import { areaDaAplicacao } from "@/lib/domain/carga/descarga";
import { formatDate, formatDecimal } from "@/lib/domain/format";
import { parseNumeroPtBr } from "@/lib/form/parse-form-value";

/**
 * Aplicações do dia abertas pela descarga (T-250 6b, DECISÃO-91): soma das descargas e área "em aberto";
 * "Fechar aplicação" pede a área ou comprimento × largura e fecha (fechada não recebe mais descarga). A
 * página só mostra para quem registra descarga (mesma função da action, `podeApontar`). Sem `<form>`.
 */

const BOTAO = "min-h-[48px] px-3 rounded-md font-semibold text-app-body";

function Item({ a }: { a: AplicacaoAberta }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [area, setArea] = useState("");
  const [comp, setComp] = useState("");
  const [larg, setLarg] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const fechando = useRef(false);
  const pronto = useHidratado();
  const calculada = areaDaAplicacao({ area: parseNumeroPtBr(area), comprimento: parseNumeroPtBr(comp), largura: parseNumeroPtBr(larg) });

  async function fechar() {
    // Trava de toque duplo que não espera o próximo desenho da tela (o `pending` só vale depois dele).
    if (fechando.current) return;
    fechando.current = true;
    setErro(null);
    setPending(true);
    try {
      const fd = new FormData();
      fd.set("aplicacao_id", a.id);
      fd.set("area_m2", area);
      fd.set("comprimento_m", comp);
      fd.set("largura_m", larg);
      const r = await fecharAplicacaoAction(null, fd);
      if (!r?.ok) return setErro((r && "error" in r && r.error) || "Falha ao fechar a aplicação.");
      setAberto(false);
      router.refresh();
    } finally {
      fechando.current = false;
      setPending(false);
    }
  }

  return (
    <li className="rounded-md border border-subtle bg-paper p-3 space-y-2 text-app-body">
      <p>{a.data ? `${formatDate(a.data)} · ` : ""}{a.trecho} · {formatDecimal(a.quantidadeT, 3)} t · área {AREA_EM_ABERTO}</p>
      {!aberto ? (
        <button type="button" onClick={() => setAberto(true)} {...esperaProps(pronto)} className={`${BOTAO} w-full border border-subtle ${CLASSE_ESPERA}`}>Fechar aplicação</button>
      ) : (
        <div className="space-y-2">
          <div>
            <label htmlFor={`area-${a.id}`} className="block text-app-label">Área (m²)</label>
            <input id={`area-${a.id}`} inputMode="decimal" value={area} onChange={(e) => setArea(e.target.value)} className={`${inputCls(false)} min-h-[48px]`} />
          </div>
          <p className="text-app-label text-lichen">ou</p>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor={`comp-${a.id}`} className="block text-app-label">Comprimento (m)</label>
              <input id={`comp-${a.id}`} inputMode="decimal" value={comp} onChange={(e) => setComp(e.target.value)} className={`${inputCls(false)} min-h-[48px]`} />
            </div>
            <div>
              <label htmlFor={`larg-${a.id}`} className="block text-app-label">Largura (m)</label>
              <input id={`larg-${a.id}`} inputMode="decimal" value={larg} onChange={(e) => setLarg(e.target.value)} className={`${inputCls(false)} min-h-[48px]`} />
            </div>
          </div>
          <p className="text-app-body font-semibold">Área: {calculada === null ? "—" : `${formatDecimal(calculada, 3)} m²`}</p>
          <p className="text-app-label text-lichen">Fechada, a aplicação não recebe mais descarga.</p>
          <div className="flex gap-2">
            <button type="button" disabled={pending || calculada === null} onClick={() => void fechar()}
              className={`${BOTAO} flex-1 bg-forest-ink text-paper disabled:opacity-50`}>Confirmar fechamento</button>
            <button type="button" onClick={() => setAberto(false)} className={`${BOTAO} border border-subtle`}>Voltar</button>
          </div>
        </div>
      )}
      {erro && <p role="alert" className="text-app-label text-status-block-text">{erro}</p>}
    </li>
  );
}

/** 6c (DECISÃO-92): `anteriores` = abertas de dias anteriores (não fecham sozinhas), em destaque. */
export function AplicacoesDoDia({ aplicacoes, anteriores = [] }: { aplicacoes: AplicacaoAberta[]; anteriores?: AplicacaoAberta[] }) {
  if (aplicacoes.length === 0 && anteriores.length === 0) return null;
  return (
    <div className="space-y-4">
      {anteriores.length > 0 && (
        <section aria-label="Abertas de dias anteriores" className="space-y-2 rounded-md border-2 border-status-warn-text bg-status-warn-bg p-3">
          <h2 className="font-sans font-bold text-status-warn-text text-lg">Abertas de dias anteriores — feche ({anteriores.length})</h2>
          <ul className="space-y-2">
            {anteriores.map((a) => <Item key={a.id} a={a} />)}
          </ul>
        </section>
      )}
      {aplicacoes.length > 0 && (
        <section aria-label="Aplicações abertas hoje" className="space-y-2">
          <h2 className="font-sans font-bold text-forest-ink text-lg">Aplicações abertas hoje ({aplicacoes.length})</h2>
          <ul className="space-y-2">
            {aplicacoes.map((a) => <Item key={a.id} a={a} />)}
          </ul>
        </section>
      )}
    </div>
  );
}
