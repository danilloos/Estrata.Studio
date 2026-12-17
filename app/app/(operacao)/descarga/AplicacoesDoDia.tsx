"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CLASSE_ESPERA, esperaProps, useHidratado } from "@/lib/hooks/useHidratado";
import { inputCls } from "@/components/ui/inputCls";
import { fecharAplicacaoAction } from "@/lib/descarga/actions";
import type { AplicacaoAberta } from "@/lib/descarga/schema";
import { AREA_EM_ABERTO } from "@/lib/trecho/format";
import { areaDaAplicacao } from "@/lib/domain/carga/descarga";
import { APLICACAO_ESQUECIDA_HORAS, aplicacaoEsquecida, horasAbertas } from "@/lib/domain/carga/aplicacao_aberta";
import { formatDate, formatDecimal } from "@/lib/domain/format";
import { parseNumeroPtBr } from "@/lib/form/parse-form-value";

/**
 * Aplicações do dia abertas pela descarga (T-250 6b, DECISÃO-91): soma das descargas e área "em aberto";
 * "Fechar aplicação" pede a área ou comprimento × largura e fecha (fechada não recebe mais descarga). A
 * página só mostra para quem registra descarga; o botão segue `podeFechar` (0204, P6: quem abriu, gestor e administrador;
 * a mesma função `podeFecharAplicacao` da action). Sem `<form>`.
 */

const BOTAO = "min-h-[48px] px-3 rounded-md font-semibold text-app-body";

function Item({ a, agora }: { a: AplicacaoAberta; agora?: string }) {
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
      {esquecida(a, agora) && (
        <p className="font-semibold text-status-warn-text">Aberta há {horasAbertas(a.abertaEm!, agora!)} horas. Feche informando a área.</p>
      )}
      {a.podeFechar === false ? (
        <p className="text-app-label text-lichen" data-testid="so-quem-abriu">Só quem abriu a aplicação, o gestor ou o administrador a fecha.</p>
      ) : !aberto ? (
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

const esquecida = (a: AplicacaoAberta, agora?: string) => !!agora && !!a.abertaEm && aplicacaoEsquecida(a.abertaEm, agora);

/**
 * Fatia 4 (DECISÃO-223): aberta há MAIS de 12 horas fica em destaque ("Aberta há N horas. Feche informando a área.").
 * Só aviso: nada fecha sozinho e a esquecida continua aceitando o fechamento com a área. `aplicacoes` = as que a
 * descarga soma (hoje, ou de outro dia do mesmo mês e do próprio apontador); `anteriores` = as que só se fecham (outro
 * mês, ou de outro apontador em outro dia). `agora` vem do servidor (ISO); sem ele nada é destacado.
 */
export function AplicacoesDoDia({ aplicacoes, anteriores = [], agora }: { aplicacoes: AplicacaoAberta[]; anteriores?: AplicacaoAberta[]; agora?: string }) {
  const todas = [...anteriores, ...aplicacoes];
  if (todas.length === 0) return null;
  const velhas = todas.filter((a) => esquecida(a, agora));
  const demais = todas.filter((a) => !esquecida(a, agora));
  return (
    <div className="space-y-4">
      {velhas.length > 0 && (
        <section aria-label={`Abertas há mais de ${APLICACAO_ESQUECIDA_HORAS} horas`} className="space-y-2 rounded-md border-2 border-status-warn-text bg-status-warn-bg p-3">
          <h2 className="font-sans font-bold text-status-warn-text text-lg">Abertas há mais de {APLICACAO_ESQUECIDA_HORAS} horas — feche ({velhas.length})</h2>
          <ul className="space-y-2">
            {velhas.map((a) => <Item key={a.id} a={a} agora={agora} />)}
          </ul>
        </section>
      )}
      {demais.length > 0 && (
        <section aria-label="Aplicações abertas" className="space-y-2">
          <h2 className="font-sans font-bold text-forest-ink text-lg">Aplicações abertas ({demais.length})</h2>
          <ul className="space-y-2">
            {demais.map((a) => <Item key={a.id} a={a} agora={agora} />)}
          </ul>
        </section>
      )}
    </div>
  );
}
