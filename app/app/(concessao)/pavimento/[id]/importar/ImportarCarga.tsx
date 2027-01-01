"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Dropzone } from "@/components/ui/Dropzone";
import { REFERENCIAS_KM } from "@/lib/pavimento/monitoracao/schema";
import type { ReferenciaKm } from "@/lib/pavimento/monitoracao/schema";
import { analisarCargaAction, gravarCargaAction } from "@/lib/pavimento/monitoracao/actions";
import { ROTULO_REFERENCIA } from "../../rotulos";

/**
 * Importação de leituras em duas etapas: analisar (nada é gravado) e conferir a prévia; só então gravar.
 * A gravação reenvia o mesmo arquivo com o hash da análise: o servidor relê e nunca grava o que a pessoa não viu.
 */

type Analise = Extract<Awaited<ReturnType<typeof analisarCargaAction>>, { ok: true }>;
type Estado =
  | { fase: "inicial"; erro?: string }
  | { fase: "analisando"; arquivo: File }
  | { fase: "previa"; arquivo: File; analise: Analise; erro?: string }
  | { fase: "gravando"; arquivo: File; analise: Analise }
  | { fase: "concluido" };

const int = (n: number) => n.toLocaleString("pt-BR");
const plural = (n: number, um: string, varios: string) => `${int(n)} ${n === 1 ? um : varios}`;

export function ImportarCarga({ campanhaId }: { campanhaId: string }) {
  const router = useRouter();
  const [referencia, setReferencia] = useState<ReferenciaKm>("SNV");
  const [estado, setEstado] = useState<Estado>({ fase: "inicial" });

  function montar(arquivo: File, hash?: string): FormData {
    const fd = new FormData();
    fd.set("arquivo", arquivo);
    fd.set("campanhaId", campanhaId);
    fd.set("referencia", referencia);
    if (hash) fd.set("hash", hash);
    return fd;
  }

  async function analisar(arquivo: File) {
    setEstado({ fase: "analisando", arquivo });
    try {
      const r = await analisarCargaAction(montar(arquivo));
      setEstado(r.ok ? { fase: "previa", arquivo, analise: r } : { fase: "inicial", erro: r.error });
    } catch {
      setEstado({ fase: "inicial", erro: "Sem conexão com o servidor. Tente de novo." });
    }
  }

  async function gravar(arquivo: File, analise: Analise) {
    setEstado({ fase: "gravando", arquivo, analise });
    try {
      const r = await gravarCargaAction(montar(arquivo, analise.hash));
      if (r.ok) {
        setEstado({ fase: "concluido" });
        router.refresh();
      } else setEstado({ fase: "previa", arquivo, analise, erro: r.error });
    } catch {
      setEstado({ fase: "previa", arquivo, analise, erro: "Sem conexão com o servidor. Confira as cargas da campanha antes de tentar de novo." });
    }
  }

  const voltar = () => setEstado({ fase: "inicial" });

  return (
    <div className="space-y-5">
      {estado.fase === "inicial" && (
        <section aria-labelledby="imp-arquivo" className="space-y-4">
          <h2 id="imp-arquivo" className="font-display text-app-h2 text-forest-ink">
            Arquivo da planilha
          </h2>
          <fieldset className="space-y-2">
            <legend className="text-app-body font-semibold text-forest-ink">O km escrito na planilha segue qual referência?</legend>
            <p className="text-app-label text-lichen">Vale só para as linhas sem coordenada. Com coordenada, o sistema calcula o km sozinho.</p>
            {REFERENCIAS_KM.map((ref) => (
              <label key={ref} className="flex min-h-[44px] items-center gap-3 text-app-body text-forest-ink">
                <input type="radio" name="referencia" value={ref} checked={referencia === ref} onChange={() => setReferencia(ref)} className="h-5 w-5" />
                <span>{ROTULO_REFERENCIA[ref]}</span>
              </label>
            ))}
          </fieldset>
          <Dropzone
            accept=".xlsx"
            label="Arraste a planilha .xlsx aqui ou clique para selecionar"
            hint="Planilha-modelo preenchida, em formato .xlsx"
            onFiles={(f) => f[0] && void analisar(f[0])}
          />
          {estado.erro && (
            <p role="alert" className="rounded-input bg-status-block-bg px-3 py-2 text-app-body text-status-block-text">
              {estado.erro}
            </p>
          )}
        </section>
      )}

      {estado.fase === "analisando" && (
        <p role="status" className="text-app-body text-lichen">
          Analisando {estado.arquivo.name}…
        </p>
      )}

      {(estado.fase === "previa" || estado.fase === "gravando") && (
        <Previa
          analise={estado.analise}
          arquivo={estado.arquivo.name}
          gravando={estado.fase === "gravando"}
          erro={estado.fase === "previa" ? estado.erro : undefined}
          onGravar={() => void gravar(estado.arquivo, estado.analise)}
          onVoltar={voltar}
        />
      )}

      {estado.fase === "concluido" && (
        <section aria-live="polite" className="space-y-3">
          <h2 className="font-display text-app-h2 text-forest-ink">Carga gravada</h2>
          <p className="text-app-body text-lichen">As leituras já entram no resumo da campanha.</p>
          <div className="flex flex-wrap gap-2">
            <Link href={`/pavimento/${campanhaId}`} className="btn btn-fill btn-sm min-h-[44px] inline-flex items-center whitespace-nowrap">
              Voltar à campanha
            </Link>
            <button type="button" onClick={voltar} className="btn btn-outline btn-sm min-h-[44px] whitespace-nowrap">
              Importar outro arquivo
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

function Previa({
  analise,
  arquivo,
  gravando,
  erro,
  onGravar,
  onVoltar,
}: {
  analise: Analise;
  arquivo: string;
  gravando: boolean;
  erro?: string;
  onGravar: () => void;
  onVoltar: () => void;
}) {
  const semReferencia = analise.semReferencia;
  const cortada = analise.totalProblemas > analise.problemas.length;

  return (
    <section aria-labelledby="imp-previa" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="imp-previa" className="font-display text-app-h2 text-forest-ink">
          Conferência do arquivo
        </h2>
        <p className="text-app-label text-lichen">{arquivo} · nada foi gravado ainda</p>
      </div>

      <ul className="space-y-1 text-app-body text-forest-ink">
        <li>{plural(analise.segmentos, "segmento no arquivo", "segmentos no arquivo")}</li>
        <li>{plural(analise.porKmEscrito, "segmento usou o km escrito", "segmentos usaram o km escrito")} na planilha</li>
        <li>{plural(analise.semLeitura, "segmento sem leitura", "segmentos sem leitura")}</li>
        {Object.entries(analise.porParametro).map(([p, n]) => (
          <li key={p}>{`${p}: ${int(n)}`}</li>
        ))}
      </ul>

      {analise.abasPuladas.length > 0 && (
        <p className="text-app-body text-lichen">Abas que não foram lidas: {analise.abasPuladas.join(", ")}</p>
      )}

      {semReferencia.length > 0 && (
        <p role="alert" className="rounded-input bg-status-block-bg px-3 py-2 text-app-body text-status-block-text">
          A concessão não tem a referência de km para {semReferencia.join(", ")}. Quem resolve é o administrador do cliente: ele cadastra a referência em{" "}
          <Link href="/cadastro" className="font-semibold underline underline-offset-2">
            Cadastro rodoviário
          </Link>
          . Depois, envie o arquivo de novo.
        </p>
      )}

      {analise.problemas.length > 0 && (
        <div className="space-y-2">
          <p className="text-app-body font-semibold text-status-block-text">
            {cortada
              ? `Problemas encontrados: mostrando ${int(analise.problemas.length)} de ${int(analise.totalProblemas)}`
              : `Problemas encontrados: ${int(analise.totalProblemas)}`}
          </p>
          <p className="text-app-label text-lichen">Corrija a planilha e envie de novo. Enquanto houver problema, não dá para gravar.</p>
          <div className="max-h-[420px] overflow-auto rounded-card border border-data">
            <table aria-label="Lista de problemas do arquivo" className="w-full text-left text-app-cell">
              <thead className="sticky top-0 bg-paper">
                <tr>
                  <th scope="col" className="px-3 py-2">Aba</th>
                  <th scope="col" className="px-3 py-2">Linha</th>
                  <th scope="col" className="px-3 py-2">Problema</th>
                </tr>
              </thead>
              <tbody>
                {analise.problemas.map((p, i) => (
                  <tr key={i} className="border-t border-data">
                    <td className="px-3 py-2">{p.aba}</td>
                    <td className="px-3 py-2 tnum">{p.linha}</td>
                    <td className="px-3 py-2">{p.mensagem}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {erro && (
        <p role="alert" className="rounded-input bg-status-block-bg px-3 py-2 text-app-body text-status-block-text">
          {erro}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onGravar}
          disabled={gravando || analise.totalProblemas > 0}
          className="btn btn-fill btn-sm min-h-[44px] whitespace-nowrap"
        >
          {gravando ? "Gravando…" : "Gravar"}
        </button>
        <button type="button" onClick={onVoltar} disabled={gravando} className="btn btn-outline btn-sm min-h-[44px] whitespace-nowrap">
          Escolher outro arquivo
        </button>
      </div>
    </section>
  );
}
