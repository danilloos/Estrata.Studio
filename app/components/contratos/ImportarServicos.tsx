"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Dropzone } from "@/components/ui/Dropzone";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { FormPanel } from "@/components/ui/FormPanel";
import { inputCls } from "@/components/ui/inputCls";
import { analisarServicosAction, importarServicosAction } from "@/lib/contratos/actions";
import { formatDate } from "@/lib/domain/format";

/**
 * Importação de serviços e preços em duas etapas: conferir (nada é gravado) e gravar. A data-base é obrigatória e vai junto com o
 * arquivo nas duas etapas; a gravação reenvia o mesmo arquivo e o servidor lê e confere de novo. Enquanto houver problema, não grava.
 */

type Analise = Extract<Awaited<ReturnType<typeof analisarServicosAction>>, { ok: true }>;
type Estado =
  | { fase: "inicial"; erro?: string }
  | { fase: "conferindo"; arquivo: File }
  | { fase: "previa"; arquivo: File; analise: Analise; erro?: string }
  | { fase: "gravando"; arquivo: File; analise: Analise }
  | { fase: "concluido"; criados: number; precos: number };

const int = (n: number) => n.toLocaleString("pt-BR");
const plural = (n: number, um: string, varios: string) => `${int(n)} ${n === 1 ? um : varios}`;

export function ImportarServicos({ contratoId }: { contratoId: string }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [dataBase, setDataBase] = useState("");
  const [estado, setEstado] = useState<Estado>({ fase: "inicial" });

  function montar(arquivo: File): FormData {
    const fd = new FormData();
    fd.set("contratoId", contratoId);
    fd.set("dataBase", dataBase);
    fd.set("arquivo", arquivo);
    return fd;
  }

  async function conferir(arquivo: File) {
    if (!dataBase) {
      setEstado({ fase: "inicial", erro: "Informe a data-base dos preços antes de escolher o arquivo." });
      return;
    }
    setEstado({ fase: "conferindo", arquivo });
    try {
      const r = await analisarServicosAction(montar(arquivo));
      setEstado(r.ok ? { fase: "previa", arquivo, analise: r } : { fase: "inicial", erro: r.error });
    } catch {
      setEstado({ fase: "inicial", erro: "Sem conexão com o servidor. Tente de novo." });
    }
  }

  async function gravar(arquivo: File, analise: Analise) {
    setEstado({ fase: "gravando", arquivo, analise });
    try {
      const r = await importarServicosAction(montar(arquivo));
      if (r.ok) {
        setEstado({ fase: "concluido", criados: r.criados, precos: r.precos });
        router.refresh();
      } else setEstado({ fase: "previa", arquivo, analise, erro: r.error });
    } catch {
      setEstado({ fase: "previa", arquivo, analise, erro: "Sem conexão com o servidor. Confira os serviços do contrato antes de tentar de novo." });
    }
  }

  const recomecar = () => setEstado({ fase: "inicial" });
  const fechar = () => {
    setAberto(false);
    setEstado({ fase: "inicial" });
  };

  return (
    <FormPanel
      title="Importar serviços e preços"
      subtitle="Planilha .xlsx com as colunas codigo, descricao, unidade, quantidade, preco e, se houver, aditivo."
      ctaLabel="Importar planilha"
      ctaVariant="outline"
      open={aberto}
      onOpenChange={setAberto}
      somenteEscrita={false}
      testId="contrato-importar"
    >
      <div className="max-w-2xl space-y-4">
        {estado.fase === "inicial" && (
          <section className="space-y-4">
            <FieldGroup label="Data-base dos preços" htmlFor="importar-data-base" size="md">
              <input
                id="importar-data-base"
                type="date"
                value={dataBase}
                onChange={(e) => setDataBase(e.target.value)}
                className={inputCls(false)}
              />
            </FieldGroup>
            <Dropzone
              accept=".xlsx"
              label="Arraste a planilha .xlsx aqui ou clique para selecionar"
              hint="Serviço que já existe ganha só o preço novo; serviço novo é cadastrado."
              onFiles={(f) => f[0] && void conferir(f[0])}
            />
            {estado.erro && (
              <p role="alert" className="rounded-input bg-status-block-bg px-3 py-2 text-app-body text-status-block-text">
                {estado.erro}
              </p>
            )}
          </section>
        )}

        {estado.fase === "conferindo" && (
          <p role="status" className="text-app-body text-lichen">
            Conferindo {estado.arquivo.name}…
          </p>
        )}

        {(estado.fase === "previa" || estado.fase === "gravando") && (
          <Previa
            analise={estado.analise}
            arquivo={estado.arquivo.name}
            dataBase={dataBase}
            gravando={estado.fase === "gravando"}
            erro={estado.fase === "previa" ? estado.erro : undefined}
            onGravar={() => void gravar(estado.arquivo, estado.analise)}
            onVoltar={recomecar}
          />
        )}

        {estado.fase === "concluido" && (
          <section aria-live="polite" className="space-y-3">
            <h2 className="font-display text-app-h2 text-forest-ink">Importação concluída</h2>
            <p className="text-app-body text-lichen">
              {plural(estado.criados, "serviço cadastrado", "serviços cadastrados")} e {plural(estado.precos, "preço gravado", "preços gravados")}.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={fechar} className="btn btn-fill btn-sm min-h-[44px] whitespace-nowrap">
                Fechar
              </button>
              <button type="button" onClick={recomecar} className="btn btn-outline btn-sm min-h-[44px] whitespace-nowrap">
                Importar outro arquivo
              </button>
            </div>
          </section>
        )}
      </div>
    </FormPanel>
  );
}

function Previa({
  analise,
  arquivo,
  dataBase,
  gravando,
  erro,
  onGravar,
  onVoltar,
}: {
  analise: Analise;
  arquivo: string;
  dataBase: string;
  gravando: boolean;
  erro?: string;
  onGravar: () => void;
  onVoltar: () => void;
}) {
  return (
    <section aria-labelledby="importar-previa" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="importar-previa" className="font-display text-app-h2 text-forest-ink">
          Conferência do arquivo
        </h2>
        <p className="text-app-label text-lichen">
          {arquivo} · preços de {formatDate(dataBase)} · nada foi gravado ainda
        </p>
      </div>

      <ul className="space-y-1 text-app-body text-forest-ink">
        <li>{plural(analise.novos, "serviço novo", "serviços novos")}</li>
        <li>{plural(analise.precos, "preço novo", "preços novos")}</li>
      </ul>

      {analise.problemas.length > 0 && (
        <div className="space-y-2">
          <p className="text-app-body font-semibold text-status-block-text">Problemas encontrados: {int(analise.problemas.length)}</p>
          <p className="text-app-label text-lichen">Corrija a planilha e envie de novo. Enquanto houver problema, não dá para gravar.</p>
          <div className="max-h-[320px] overflow-auto rounded-card border border-data">
            <table aria-label="Problemas da planilha" className="w-full text-left text-app-cell">
              <thead className="sticky top-0 bg-paper">
                <tr>
                  <th scope="col" className="px-3 py-2">Linha</th>
                  <th scope="col" className="px-3 py-2">Problema</th>
                </tr>
              </thead>
              <tbody>
                {analise.problemas.map((p, i) => (
                  <tr key={i} className="border-t border-data">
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
          disabled={gravando || analise.problemas.length > 0}
          className="btn btn-fill btn-sm min-h-[44px] whitespace-nowrap disabled:opacity-60"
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
