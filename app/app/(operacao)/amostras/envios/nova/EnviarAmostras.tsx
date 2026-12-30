"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { EnviarArquivoIcon, VerDetalheIcon } from "@/components/icons/acao";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { Modal } from "@/components/ui/Modal";
import { inputCls } from "@/components/ui/inputCls";
import { AMOSTRAS_POR_ENVIO, CURTO_MAX, LONGO_MAX } from "@/lib/domain/amostra/amostra";
import { formatDate } from "@/lib/domain/format";
import { contar } from "@/lib/domain/testemunho/envio";
import { despacharAmostrasAction } from "../../actions";

interface AmostraProntaParaEnvio {
  id: string;
  codigo: string;
  laboratorioId: string;
  laboratorio: string;
  detalhe: string;
  obra: string | null;
}

/** Um envio vai para um laboratório só: a lista mostra as amostras destinadas ao escolhido. */
export function EnviarAmostras({ hoje, amostras }: { hoje: string; amostras: AmostraProntaParaEnvio[] }) {
  const router = useRouter();
  const laboratorios = [...new Map(amostras.map((a) => [a.laboratorioId, a.laboratorio])).entries()];
  const [campos, setCampos] = useState({ laboratorioId: laboratorios.length === 1 ? laboratorios[0][0] : "", data: hoje, transportadoPor: "", observacao: "" });
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [resumo, setResumo] = useState(false);
  const [enviando, setEnviando] = useState(false);

  const visiveis = amostras.filter((a) => a.laboratorioId === campos.laboratorioId);
  const escolhidas = visiveis.filter((a) => marcadas.includes(a.id));
  const mudar = (campo: keyof typeof campos) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    setCampos((c) => ({ ...c, [campo]: e.target.value }));
    setErros(({ [campo]: _fora, ...resto }) => resto);
  };

  const conferir = (e: React.FormEvent) => {
    e.preventDefault();
    const faltas: Record<string, string> = {};
    if (!campos.laboratorioId) faltas.laboratorioId = "Escolha o laboratório de destino.";
    if (!campos.data) faltas.data = "Informe a data do envio.";
    else if (campos.data > hoje) faltas.data = "A data do envio não pode ser futura.";
    if (!campos.transportadoPor.trim()) faltas.transportadoPor = "Informe quem leva as amostras.";
    if (escolhidas.length === 0) faltas.amostras = "Marque ao menos uma amostra.";
    else if (escolhidas.length > AMOSTRAS_POR_ENVIO) faltas.amostras = `Envie até ${AMOSTRAS_POR_ENVIO} amostras por vez.`;
    setErros(faltas);
    setErroGeral(null);
    if (Object.keys(faltas).length === 0) setResumo(true);
  };

  const despachar = async () => {
    setEnviando(true);
    setErroGeral(null);
    try {
      const r = await despacharAmostrasAction({ ...campos, amostras: escolhidas.map((a) => a.id) });
      if (r.ok) {
        router.push(`/amostras/envios/${r.id}`);
        return;
      }
      setErroGeral(r.error);
    } catch {
      setErroGeral("Sem resposta do servidor. Confira na lista de amostras se o envio foi gravado antes de tentar de novo.");
    }
    setEnviando(false);
  };

  return (
    <form onSubmit={conferir} noValidate className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <section className="space-y-3 rounded-card bg-section-registry elev-lattice p-4 lg:order-2 lg:sticky lg:top-4 lg:p-5" aria-labelledby="t-envio">
        <h2 id="t-envio" className="font-display text-app-card text-forest-ink">
          Envio
        </h2>
        <FieldGroup label="Laboratório de destino" htmlFor="laboratorioId" size="md" error={erros.laboratorioId}>
          <select id="laboratorioId" value={campos.laboratorioId} onChange={mudar("laboratorioId")} className={`${inputCls(!!erros.laboratorioId)} min-h-[44px]`}>
            <option value="">Escolha</option>
            {laboratorios.map(([id, nome]) => (
              <option key={id} value={id}>
                {nome}
              </option>
            ))}
          </select>
        </FieldGroup>
        <FieldGroup label="Data do envio" htmlFor="data" size="md" error={erros.data}>
          <input id="data" type="date" max={hoje} value={campos.data} onChange={mudar("data")} className={`${inputCls(!!erros.data)} min-h-[44px]`} />
        </FieldGroup>
        <FieldGroup label="Quem leva as amostras" htmlFor="transportadoPor" size="md" error={erros.transportadoPor}>
          <input id="transportadoPor" value={campos.transportadoPor} onChange={mudar("transportadoPor")} maxLength={CURTO_MAX} placeholder="Nome da pessoa ou da transportadora" className={`${inputCls(!!erros.transportadoPor)} min-h-[44px]`} />
        </FieldGroup>
        <FieldGroup label="Observação (opcional)" htmlFor="observacao" size="md">
          <textarea id="observacao" rows={2} value={campos.observacao} onChange={mudar("observacao")} maxLength={LONGO_MAX} className={inputCls(false)} />
        </FieldGroup>
        <p className="text-app-body text-forest-ink tnum" aria-live="polite">
          {escolhidas.length === 0 ? "Nenhuma amostra marcada." : contar(escolhidas.length, "amostra marcada", "amostras marcadas")}
        </p>
        <button type="submit" className="btn btn-fill btn-sm inline-flex w-full items-center justify-center gap-2 whitespace-nowrap min-h-[44px]">
          <VerDetalheIcon aria-hidden="true" />
          Conferir envio
        </button>
      </section>

      <section className="space-y-3 rounded-card bg-section-registry elev-lattice p-4 lg:p-5" aria-labelledby="t-amostras">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="t-amostras" className="font-display text-app-card text-forest-ink">
            Amostras
          </h2>
          {visiveis.length > 1 && (
            <button type="button" onClick={() => setMarcadas(escolhidas.length === visiveis.length ? [] : visiveis.map((a) => a.id))} className="btn btn-outline btn-sm whitespace-nowrap min-h-[44px]">
              {escolhidas.length === visiveis.length ? "Desmarcar todas" : "Marcar todas"}
            </button>
          )}
        </div>
        {erros.amostras && (
          <p role="alert" className="text-app-label text-status-block-text">
            {erros.amostras}
          </p>
        )}
        {!campos.laboratorioId ? (
          <p className="text-app-body text-lichen">Escolha o laboratório para ver as amostras destinadas a ele.</p>
        ) : (
          <ul className="divide-y divide-border-subtle">
            {visiveis.map((a) => (
              <li key={a.id}>
                <label className="flex min-h-[44px] cursor-pointer items-center gap-3 py-2">
                  <input
                    type="checkbox"
                    checked={marcadas.includes(a.id)}
                    onChange={(e) => {
                      setMarcadas((m) => (e.target.checked ? [...m, a.id] : m.filter((x) => x !== a.id)));
                      setErros(({ amostras: _fora, ...resto }) => resto);
                    }}
                    className="size-5 shrink-0 accent-accent-500"
                  />
                  <span className="min-w-0 wrap-break-word">
                    <span className="block text-app-body font-semibold text-forest-ink tnum">{a.codigo}</span>
                    <span className="block text-app-label text-lichen">{a.detalhe}</span>
                    {a.obra && <span className="block text-app-label text-lichen">{a.obra}</span>}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Modal open={resumo} onOpenChange={(v) => !enviando && setResumo(v)} titulo="Conferir antes de despachar" descricao="Depois de despachar, só o gestor ou o administrador cancela o envio, com motivo." maxW="xl">
        <div className="space-y-4 text-app-body text-forest-ink">
          <p className="wrap-break-word">
            {contar(escolhidas.length, "amostra", "amostras")} para <strong>{escolhidas[0]?.laboratorio}</strong>, em {formatDate(campos.data)}, com {campos.transportadoPor.trim()}.
          </p>
          <p className="tnum">{escolhidas.map((a) => a.codigo).join(", ")}</p>
          {erroGeral && (
            <p role="alert" className="text-app-label text-status-block-text">
              {erroGeral}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setResumo(false)} disabled={enviando} className="btn btn-outline btn-sm min-h-[44px]">
              Voltar e corrigir
            </button>
            <button type="button" onClick={() => void despachar()} disabled={enviando} aria-busy={enviando} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]">
              <EnviarArquivoIcon aria-hidden="true" />
              {enviando ? "Despachando" : "Despachar envio"}
            </button>
          </div>
        </div>
      </Modal>
    </form>
  );
}
