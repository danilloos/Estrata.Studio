import "server-only";

/**
 * Rate limit em memória, janela fixa, chaveado por `user.id` (T-137 —
 * achado `/code-audit` 2026-09-06: os 4 route handlers de `/api` não tinham
 * nenhum limite. Os 2 exports geram xlsx/PDF em processo, síncronos, na
 * instância `plan: free` do Render — 1 worker; um usuário autenticado em
 * loop derruba o serviço para todo mundo).
 *
 * **Por que por `user.id` e não por IP:** atrás do proxy do Render, o IP de
 * todo mundo chega igual (o do proxy) — chavear por IP colapsaria todos os
 * tenants num único balde. `user.id` já está disponível em todo call site
 * (os 4 handlers fazem `getUser()` antes de qualquer trabalho).
 *
 * **Por que em memória e não Postgres/Redis:** o serviço roda **1 instância**
 * (`render.yaml` não declara `numInstances`). Memória compartilhada entre
 * requests da mesma instância já resolve o caso real. **Isto para de valer
 * no dia em que o serviço escalar horizontalmente** — memória por instância
 * vira N limites independentes, não 1 limite global. Trocar por um backend
 * compartilhado (Postgres via RPC atômica, ou Redis) nesse dia, não antes —
 * YAGNI enquanto for 1 processo.
 *
 * **Expurgo (T-191b):** chave que nunca se repete (e-mail distinto por request
 * num endpoint público) deixaria o balde vencido no mapa para sempre. Ao criar
 * um balde, no máximo 1×/min, os vencidos saem — sem timer, sem custo no
 * caminho quente de chave repetida.
 */

interface Balde {
  contagem: number;
  expiraEm: number;
}

const baldes = new Map<string, Balde>();

const INTERVALO_EXPURGO_MS = 60_000;
let ultimoExpurgo = 0;

function expurgarVencidos(agora: number): void {
  if (agora - ultimoExpurgo < INTERVALO_EXPURGO_MS) return;
  ultimoExpurgo = agora;
  for (const [chave, balde] of baldes) if (balde.expiraEm <= agora) baldes.delete(chave);
}

/** Só para teste: quantos baldes o mapa guarda. */
export const _tamanhoBaldesParaTeste = (): number => baldes.size;

/**
 * `true` se a chave excedeu `limite` requisições na janela `janelaMs`.
 * Efeito colateral: incrementa a contagem da chave (chamar 1× por request).
 */
export function estourouLimite(
  chave: string,
  limite: number,
  janelaMs: number
): boolean {
  const agora = Date.now();
  const balde = baldes.get(chave);

  if (!balde || balde.expiraEm <= agora) {
    expurgarVencidos(agora);
    baldes.set(chave, { contagem: 1, expiraEm: agora + janelaMs });
    return false;
  }

  balde.contagem += 1;
  return balde.contagem > limite;
}

/**
 * Resposta 429 padrão dos 4 handlers — corpo mínimo, sem vazar a contagem
 * interna (informação que só interessa a quem está abusando).
 */
export function respostaRateLimit(): Response {
  return new Response(
    JSON.stringify({ error: "Muitas requisições. Tente novamente em instantes." }),
    {
      status: 429,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "Retry-After": "60",
      },
    }
  );
}
