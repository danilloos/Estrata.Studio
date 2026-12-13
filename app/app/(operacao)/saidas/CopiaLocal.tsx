"use client";

import { useEffect } from "react";
import { gravarMarcasCopia, guardarPaginasOffline, lerMarcasCopia, urlsParaGuardar } from "@/lib/offline/copia";

/**
 * Cópia local (T-250 fatia 5, DECISÃO-83): com sinal, pede ao service worker para guardar as páginas dos
 * lotes abertos da usina (lotes, caminhões e motoristas, termômetros, faixas de temperatura e obras de
 * destino vêm nelas). Roda ao abrir a tela e quando a conexão volta. Não mostra nada.
 */
export function CopiaLocal({ urls }: { urls: string[] }) {
  const chave = urls.join("|");
  useEffect(() => {
    const lista = chave ? chave.split("|") : [];
    const guardar = () => {
      if (!navigator.onLine) return;
      // 5b: sem a página atual e sem as guardadas há menos de 10 min.
      const agora = Date.now();
      const novas = urlsParaGuardar(lista, window.location.pathname + window.location.search, agora, lerMarcasCopia());
      if (novas.length > 0 && guardarPaginasOffline(novas)) gravarMarcasCopia(novas, agora);
    };
    guardar();
    window.addEventListener("online", guardar);
    return () => window.removeEventListener("online", guardar);
  }, [chave]);
  return null;
}
