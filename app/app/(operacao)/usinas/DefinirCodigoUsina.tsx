"use client";

/**
 * DefinirCodigoUsina — define o código de uma usina que ainda não tem (T-250,
 * DECISÃO-71 P4). A página só renderiza para `podeGerirUsina` e usina sem código.
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SalvarIcon } from "@/components/icons/acao";
import { definirCodigoUsinaAction, sugerirCodigoUsinaAction } from "@/lib/usina/actions";
import { codigoUsinaValido, normalizarCodigoUsina, sugerirCodigoUsina } from "@/lib/domain/usina/codigo";

export function DefinirCodigoUsina({ usinaId, nome }: { usinaId: string; nome: string }) {
  const router = useRouter();
  const sugestao = sugerirCodigoUsina(nome);
  const [codigo, setCodigo] = useState("");
  const [pendente, setPendente] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  // T-250 fatia 3b: o código é único no sistema; o banco devolve um livre (a sugestão local é o reserva).
  const usarSugestao = async () => {
    setCodigo(sugestao);
    try {
      const livre = await sugerirCodigoUsinaAction(sugestao);
      if (livre) setCodigo((atual) => (atual === sugestao ? livre : atual));
    } catch {
      // consulta falhou: fica a sugestão local; o erro de unicidade no Salvar mostra outra
    }
  };

  const salvar = async () => {
    setPendente(true);
    setErro(null);
    try {
      const r = await definirCodigoUsinaAction(usinaId, codigo);
      if (r?.ok) router.refresh();
      else setErro(r.error || "Falha ao definir o código.");
    } catch {
      setErro("Falha ao definir o código.");
    } finally {
      setPendente(false);
    }
  };

  return (
    <div className="mt-1">
      <p className="text-app-label text-status-warn-text">Defina o código antes de abrir lotes</p>
      <div className="mt-1 flex items-center gap-2">
        <input
          aria-label="Código da usina"
          value={codigo}
          maxLength={6}
          placeholder={sugestao}
          onChange={(e) => setCodigo(normalizarCodigoUsina(e.target.value))}
          className="w-28 rounded-md border border-subtle px-2 py-1 font-mono text-app-body"
        />
        <button
          type="button"
          className="btn btn-sm btn-outline disabled:opacity-60"
          disabled={!codigoUsinaValido(sugestao)}
          onClick={() => void usarSugestao()}
        >
          Usar sugestão
        </button>
        <button
          type="button"
          className="btn btn-sm btn-fill inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60"
          disabled={pendente || !codigoUsinaValido(codigo)}
          onClick={() => void salvar()}
        >
          <SalvarIcon width={20} height={20} />
          Salvar
        </button>
      </div>
      {erro && (
        <p className="mt-1 text-app-label text-status-block-text" role="alert">
          {erro}
        </p>
      )}
    </div>
  );
}
