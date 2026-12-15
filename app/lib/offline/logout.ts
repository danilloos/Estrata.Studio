/**
 * Logout manual protegido (T-214 B-02, endurecido na T-262 / DECISÃO-98).
 *
 * Registro da pessoa ainda não enviado (pendente ou enviando) BLOQUEIA o logout:
 * sair apagaria o registro de campo. Só registro com erro PERMANENTE (status
 * "error": o servidor recusou e não adianta reenviar) pode ser descartado, e só
 * se a pessoa digitar "DESCARTAR"; o descarte vai para o log do servidor.
 * Usado pelo Topbar e pelo menu da conta em `/obras`.
 */

import { logoutAction, registrarDescarteAction, type ResumoDescarte } from "@/lib/logout";
import { limparMarcasCopia } from "./copia";
import { limparCachesOffline, openOfflineStore, type OfflineStore } from "./db";
import type { OfflineOp } from "./protocol";
import { origemOffline } from "./origem";
import { apagarRascunhosDoUsuario } from "@/lib/rascunho/armazenamento";
import { contextoRascunho } from "@/lib/rascunho/contexto";

export const PALAVRA_DESCARTE = "DESCARTAR";

/** Mensagem do bloqueio, com a contagem. */
export function mensagemSaidaBloqueada(n: number): string {
  const registros = n === 1 ? "1 registro ainda não foi enviado" : `${n} registros ainda não foram enviados`;
  return `${registros}. Conecte-se à internet e espere o envio para sair.`;
}

/** Texto do pedido de descarte (registros com erro permanente). */
export function mensagemPedidoDescarte(n: number): string {
  const registros = n === 1 ? "1 registro foi recusado pelo servidor" : `${n} registros foram recusados pelo servidor`;
  return `${registros} e não pode ser enviado. Se você sair, será apagado deste aparelho. Para sair mesmo assim, digite ${PALAVRA_DESCARTE}.`;
}

export interface SaidaUi {
  /** Mostra o aviso de bloqueio. */
  avisar: (mensagem: string) => void;
  /** Pede a palavra de descarte; devolve o que a pessoa digitou (null = cancelou). */
  pedirDescarte: (mensagem: string) => string | null;
  /** Grava no servidor o resumo do descarte. */
  registrarDescarte: (resumo: ResumoDescarte) => Promise<unknown>;
  /** Há internet? Sair precisa do servidor; sem ela nada é apagado (padrão: online). */
  online?: () => boolean;
}

export const MSG_SAIR_SEM_INTERNET = "Sem internet. Conecte-se para sair da conta.";

/**
 * Prepara o logout. Devolve `false` quando a saída está bloqueada ou a pessoa
 * desistiu (nada é apagado). Devolve `true` com a fila da pessoa, os caches do
 * service worker e as marcas da cópia local limpos.
 */
export async function sairComFilaProtegida(ui: SaidaUi, store?: OfflineStore): Promise<boolean> {
  // O logout precisa do servidor: offline, apagar a fila ou os caches deixaria a
  // pessoa logada e sem os registros (passe visual T259v, D4).
  if (ui.online && !ui.online()) {
    ui.avisar(MSG_SAIR_SEM_INTERNET);
    return false;
  }
  // Só os registros de quem está saindo: os de outra pessoa (mantidos pelo
  // logout por inatividade) não entram na conta nem são apagados aqui.
  const userId = origemOffline()?.userId;
  const meu = (op: OfflineOp) => !userId || !op.origem || op.origem.userId === userId;
  let meus: OfflineOp[] = [];
  let s: OfflineStore | null = null;
  try {
    s = store ?? (await openOfflineStore());
    meus = (await s.all()).filter(meu);
  } catch {
    // IndexedDB indisponível — não há fila a proteger.
  }

  const naoEnviados = meus.filter((op) => op.status !== "error").length;
  if (naoEnviados > 0) {
    ui.avisar(mensagemSaidaBloqueada(naoEnviados));
    return false;
  }

  const comErro = meus.filter((op) => op.status === "error");
  if (comErro.length > 0) {
    const digitado = ui.pedirDescarte(mensagemPedidoDescarte(comErro.length));
    if (digitado?.trim() !== PALAVRA_DESCARTE) return false;
    const tipos: Record<string, number> = {};
    for (const op of comErro) tipos[op.kind] = (tipos[op.kind] ?? 0) + 1;
    try {
      await ui.registrarDescarte({ total: comErro.length, tipos });
    } catch {
      // o registro no servidor é melhor-esforço: a pessoa já confirmou o descarte
    }
  }

  if (s) for (const op of meus) await s.delete(op.id);
  if (!store) {
    await limparCachesOffline();
    limparMarcasCopia();
  }
  return true;
}

/**
 * Logout manual do app: protege a fila, limpa o aparelho e encerra a sessão. `userId` é o usuário da sessão que
 * está saindo, entregue pelo servidor à casca da tela (Topbar, cabeçalho de `/obras`); sem ele cai no contexto
 * do rascunho/da fila. Sem nenhum dos dois, nenhum rascunho é apagado.
 */
export async function sairManual(userId?: string | null): Promise<void> {
  const ok = await sairComFilaProtegida({
    avisar: (m) => window.alert(m),
    pedirDescarte: (m) => window.prompt(m),
    registrarDescarte: registrarDescarteAction,
    online: () => navigator.onLine,
  });
  if (!ok) return;
  // Rascunhos do aparelho saem com a pessoa (só no "Sair"; a saída por inatividade os mantém).
  apagarRascunhosDoUsuario(userId ?? contextoRascunho()?.userId ?? origemOffline()?.userId ?? null);
  await logoutAction();
}
