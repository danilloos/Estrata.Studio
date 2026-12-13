/**
 * Único ponto que lê os endereços dos serviços de login e de dados.
 *
 * Cada endereço tem um nome neutro (`AUTH_BASE_URL`, `DATA_API_URL`, `AUTH_ORIGIN`) e o nome antigo
 * (`NEON_AUTH_BASE_URL`, `NEON_DATA_API_URL`, `NEON_AUTH_ORIGIN`), que continua valendo. Precedência: o nome antigo
 * vale primeiro. Motivo: a instalação hospedada só tem os nomes antigos e nunca muda de comportamento, mesmo que outra
 * ferramenta defina um nome genérico no mesmo ambiente. Custo se errado: quem define os dois e espera o neutro vencer
 * precisa apagar o antigo.
 *
 * Sem `server-only` de propósito: o middleware (Edge) também usa. Nada aqui lê o ambiente na carga do módulo.
 */

type Env = Record<string, string | undefined>;

function primeiro(env: Env, ...nomes: string[]): string | undefined {
  for (const n of nomes) {
    const v = env[n]?.trim();
    if (v) return v;
  }
  return undefined;
}

const semBarraFinal = (v: string) => v.replace(/\/+$/, "");

/** Endereço do serviço de login (termina no caminho base, por exemplo `/auth`). Null se não configurado. */
export function enderecoAuth(env: Env = process.env): string | null {
  const v = primeiro(env, "NEON_AUTH_BASE_URL", "AUTH_BASE_URL");
  return v ? semBarraFinal(v) : null;
}

/** Endereço da API de dados (raiz do PostgREST ou a Data API hospedada). Null se não configurado. */
export function enderecoDataApi(env: Env = process.env): string | null {
  const v = primeiro(env, "NEON_DATA_API_URL", "DATA_API_URL");
  return v ? semBarraFinal(v) : null;
}

/** Origem enviada ao serviço de login no cabeçalho `Origin`. Undefined: quem chama usa o endereço da aplicação. */
export function origemAuth(env: Env = process.env): string | undefined {
  const v = primeiro(env, "NEON_AUTH_ORIGIN", "AUTH_ORIGIN");
  return v ? semBarraFinal(v) : undefined;
}
