"use server";

import { redirect } from "next/navigation";
import { listAccessibleObras, requireUser, setActiveObraId } from "@/lib/auth";
import { proximoCaminhoSeguro } from "@/lib/domain/obra/escolha";
import { telaDeEntrada } from "@/lib/nav";
import { carregarPontosMateriais } from "./pontos_queries";
import type { PontoMaterial } from "@/lib/domain/obra/pontos";

/** Carga sob demanda dos pontos de material (T-212). Só leitura, sem argumento; a RLS limita o que volta. */
export async function carregarPontosAction(): Promise<{ ok: true; pontos: PontoMaterial[] } | { ok: false }> {
  await requireUser();
  const pontos = await carregarPontosMateriais();
  return pontos ? { ok: true, pontos } : { ok: false };
}

/**
 * Server Action — grava obra ativa no cookie e redireciona para nextPath.
 *
 * Chamada pelo painel `/obras`, pelo `/painel` e pelo ContextSwitcher no clique do usuário
 * (movida de `app/(auth)/login/actions.ts` na AUD-C — action de várias rotas mora em `lib/`, §SEC-5 item 2). Como "use server" não pode
 * retornar valores para o client normalmente, capturamos o redirect com
 * try/catch — Next.js joga um erro especial para o redirect.
 *
 * Retornamos `{ ok: true }` (no happy path não chega aqui porque redirect throwa),
 * ou `{ ok: false, error }` em caso de falha.
 */
export async function setActiveObraIdAction(
  obraId: string,
  nextPath: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!obraId || typeof obraId !== "string") {
    return { ok: false, error: "ID da obra inválido." };
  }

  let papel: string;
  try {
    // Autorização: só grava obra que o usuário realmente acessa
    // (membership no projeto pai ou tenant admin — RLS já filtra a lista).
    const obras = await listAccessibleObras();
    if (!obras) {
      return { ok: false, error: "Sessão expirada. Faça login novamente." };
    }
    const obra = obras.find((o) => o.id === obraId);
    if (!obra) {
      return { ok: false, error: "Você não tem acesso a esta obra." };
    }
    papel = obra.role;

    await setActiveObraId(obraId);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao gravar cookie.",
    };
  }

  // Redirect joga um erro especial para o catch no Next.js 14.2 — precisamos
  // chamar fora do try/catch, senão capturamos o redirect como erro.
  // Defesa em profundidade: nextPath vem do cliente (open redirect); /obras e /login viram /home.
  const destino = proximoCaminhoSeguro(nextPath);
  redirect(destino === "/home" ? telaDeEntrada(papel) : destino);
}
