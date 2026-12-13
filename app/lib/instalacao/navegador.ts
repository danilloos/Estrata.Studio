import { escapeInlineScriptJson } from "@/lib/csp";

/**
 * Configuração que o servidor entrega ao navegador em TEMPO DE EXECUÇÃO, num script
 * inline do layout. Evita depender de variáveis `NEXT_PUBLIC_*` gravadas no build: a
 * mesma imagem serve qualquer instalação.
 */
export interface ConfiguracaoDoNavegador {
  sentryDsn: string;
  maptilerKey: string;
  mapaEstiloUrl?: string;
  mapaEstiloHibridoUrl?: string;
}

const literal = (valor: string | undefined) => escapeInlineScriptJson(JSON.stringify(valor ?? ""));

export function scriptDeConfiguracao(c: ConfiguracaoDoNavegador): string {
  return (
    `window.__SENTRY_DSN__=${literal(c.sentryDsn)};` +
    `window.__MAPTILER_KEY__=${literal(c.maptilerKey)};` +
    `window.__MAPA_ESTILO_URL__=${literal(c.mapaEstiloUrl)};` +
    `window.__MAPA_ESTILO_HIBRIDO_URL__=${literal(c.mapaEstiloHibridoUrl)};`
  );
}
