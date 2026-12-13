/**
 * Estado de conexão do navegador (eventos `online`/`offline`). Um só hook para a fila (`useOfflineQueue`),
 * o formulário de saída e o ticket offline (T-250 fatia 5b, SEC-2: sem efeito repetido). Antes de montar,
 * assume conectado (igual ao SSR).
 */
import { useEffect, useState } from "react";

export function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    if (typeof navigator !== "undefined") setOnline(navigator.onLine !== false);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}
