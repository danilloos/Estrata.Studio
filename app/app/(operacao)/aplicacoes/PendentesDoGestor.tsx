"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { inputCls } from "@/components/ui/inputCls";
import { resolverAplicacaoPendenteAction } from "@/lib/descarga/actions";
import type { AplicacaoPendente } from "@/lib/descarga/queries";
import type { AplicacaoPendenteDecisao } from "@/lib/descarga/status";
import { formatDate, formatDecimalAte } from "@/lib/domain/format";

/**
 * 0204 (fatia 6): cadastro manual de aplicação enviado por quem não cadastra direto (apontador, fiscal, operador), por
 * exemplo da fila offline que chegou depois da trava. O gestor ou o administrador aceita (a aplicação é criada com o
 * autor original) ou descarta, sempre com justificativa. A página só mostra para quem passa em `podeGerirAplicacao`.
 */

const BOTAO = "min-h-[48px] px-3 rounded-md font-semibold text-app-body";

function Item({ p }: { p: AplicacaoPendente }) {
  const router = useRouter();
  const [justificativa, setJustificativa] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const enviando = useRef(false);

  async function decidir(decisao: AplicacaoPendenteDecisao) {
    if (enviando.current) return;
    enviando.current = true;
    setErro(null);
    setPending(true);
    try {
      const fd = new FormData();
      fd.set("pendente_id", p.id);
      fd.set("decisao", decisao);
      fd.set("justificativa", justificativa);
      const r = await resolverAplicacaoPendenteAction(null, fd);
      if (!r?.ok) return setErro((r && "error" in r && r.error) || "Falha ao decidir o cadastro.");
      router.refresh();
    } finally {
      enviando.current = false;
      setPending(false);
    }
  }

  const vazio = justificativa.trim() === "";
  return (
    <li className="rounded-md border border-subtle bg-paper p-3 space-y-2 text-app-body">
      <p className="font-semibold">
        {p.rodovia ?? "—"} km {p.kmInicial === null ? "—" : formatDecimalAte(p.kmInicial, 3)}
        {p.kmFinal === null ? "" : ` a ${formatDecimalAte(p.kmFinal, 3)}`}
        {p.dataAplicacao ? ` · ${formatDate(p.dataAplicacao)}` : ""}
      </p>
      <p>
        {p.espessuraMm === null ? "" : `${formatDecimalAte(p.espessuraMm, 1)} mm · `}
        {p.areaM2 === null ? "" : `${formatDecimalAte(p.areaM2, 1)} m² · `}
        {p.quantidadeT === null ? "" : `${formatDecimalAte(p.quantidadeT, 3)} t`}
      </p>
      <div>
        <label htmlFor={`pend-${p.id}`} className="block text-app-label">Justificativa</label>
        <textarea id={`pend-${p.id}`} rows={2} maxLength={500} value={justificativa}
          onChange={(e) => setJustificativa(e.target.value)} className={`${inputCls(false)} min-h-[72px]`} />
      </div>
      <div className="flex gap-2">
        <button type="button" disabled={pending || vazio} onClick={() => void decidir("aceitar")}
          className={`${BOTAO} flex-1 bg-forest-ink text-paper disabled:opacity-50`}>Aceitar cadastro</button>
        <button type="button" disabled={pending || vazio} onClick={() => void decidir("descartar")}
          className={`${BOTAO} flex-1 border border-subtle disabled:opacity-50`}>Descartar cadastro</button>
      </div>
      {erro && <p role="alert" className="text-app-label text-status-block-text">{erro}</p>}
    </li>
  );
}

export function PendentesDoGestor({ pendentes }: { pendentes: AplicacaoPendente[] }) {
  if (pendentes.length === 0) return null;
  return (
    <section className="space-y-2 rounded-md border-2 border-status-warn-text bg-status-warn-bg p-3" aria-label="Cadastros manuais esperando decisão" data-testid="pendentes-gestor">
      <h2 className="font-sans font-bold text-status-warn-text text-lg">Cadastros manuais esperando sua decisão ({pendentes.length})</h2>
      <p className="text-app-label">Enviados pelo campo depois que o cadastro manual passou a ser só do gestor. Aceite ou descarte, com justificativa.</p>
      <ul className="space-y-2">
        {pendentes.map((p) => <Item key={p.id} p={p} />)}
      </ul>
    </section>
  );
}
