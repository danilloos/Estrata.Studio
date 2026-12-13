"use client";

import { useMemo, useState } from "react";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { setActiveObraIdAction } from "@/lib/obra/actions";
import {
  contarPorSituacao,
  contarPorTipoToken,
  type ObraEscolha,
} from "@/lib/domain/obra/escolha";
import { iconeDe } from "@/lib/domain/obra/icones";

const ordenarPtBr = (a: string, b: string) => a.localeCompare(b, "pt-BR");

/**
 * Derivados de lista de obras + entrada na obra, comuns a `EscolhaObraPainel`
 * e `PainelGeral` (T-217 item 12). O estado de filtro/vista fica nos
 * componentes: a escrita da URL difere entre as duas telas.
 *
 * `destinoPadrao` é para onde `entrar(id)` leva; `entrar(id, destino)` sobrescreve.
 */
export function useEscolhaObra(obras: ObraEscolha[], destinoPadrao: string) {
  const [entrando, setEntrando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const concessoes = useMemo(
    () =>
      [...new Map(obras.map((o) => [o.projeto_id, o.projeto_nome])).entries()]
        .map(([id, nome]) => ({ id, nome }))
        .sort((a, b) => ordenarPtBr(a.nome, b.nome)),
    [obras],
  );
  const rodovias = useMemo(
    () => [...new Set(obras.flatMap((o) => o.faixas.map((f) => f.rodovia)))].sort(ordenarPtBr),
    [obras],
  );
  const contagem = useMemo(() => contarPorSituacao(obras), [obras]);
  const tipos = useMemo(
    () => contarPorTipoToken(obras).map((t) => ({ ...t, icone: iconeDe(t.token) })),
    [obras],
  );

  async function entrar(id: string, destino: string = destinoPadrao) {
    setEntrando(id);
    setErro(null);
    try {
      const r = await setActiveObraIdAction(id, destino);
      if (r && !r.ok) {
        setErro(r.error);
        setEntrando(null);
      }
    } catch (e) {
      // Redirect do servidor = sucesso (a navegação já está em curso); o resto é falha real.
      if (isRedirectError(e)) return;
      setErro("Não foi possível entrar na obra agora.");
      setEntrando(null);
    }
  }

  return { concessoes, rodovias, contagem, tipos, entrando, erro, entrar };
}
