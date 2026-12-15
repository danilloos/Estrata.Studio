"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { restaurarContaComTokenAction } from "@/lib/conta/actions";
import { definirSenhaComTokenAction, linkSenhaValidoAction } from "@/lib/neon/auth-actions";
import { NOME_PRODUTO } from "@/lib/brand";
import { clienteDoConviteAction } from "@/lib/lgpd/actions";
import { MSG_ACEITE_OBRIGATORIO } from "@/lib/lgpd/termos";
import { AceiteTermos, type AceiteEstado, type ClienteAceite } from "@/components/legal/AceiteTermos";

const SENHA_MIN = 8;

/**
 * Define a nova senha a partir de um link de auth (recuperação OU convite).
 *
 * O link traz `?token=` de uso único emitido pelo app (§Migracao-Neon §3);
 * o submit troca token + senha nova numa Server Action, que já abre a
 * sessão. Mecânica idêntica pros 2 casos — só a copy muda, via `modo`.
 * Reusado por `/convite` (T-79).
 *
 * `modo="restauracao"` (T-181, SPECS §Conta-Cancelamento §5.3) reaproveita o
 * mesmo form: pede também o e-mail e o nome e chama
 * `restaurarContaComTokenAction`. O e-mail é digitado de novo porque a conta
 * cancelada não o guarda em claro — só na conclusão (T-191c).
 *
 * Sem token na URL, ou token expirado/usado (o servidor recusa), mostra
 * erro explícito em vez de deixar o form falhar em silêncio.
 */
export function NovaSenhaForm({
  modo = "recuperacao",
}: {
  modo?: "recuperacao" | "convite" | "restauracao";
}) {
  const router = useRouter();
  const restauracao = modo === "restauracao";
  const [sessaoValida, setSessaoValida] = useState<boolean | null>(null);
  const [email, setEmail] = useState("");
  const [nome, setNome] = useState("");
  const [senha, setSenha] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  // T-259/T-269: no convite, o aceite da política do cliente e a declaração de 18+ são obrigatórios.
  const [aceite, setAceite] = useState<AceiteEstado>({ politica: false, maior18: false });
  const [clienteConvite, setClienteConvite] = useState<ClienteAceite | null>(null);
  // Recuperação de conta que nunca definiu senha: só o servidor sabe (token → conta sem senha). Quando ele recusa
  // por falta de aceite, a tela passa a oferecer as caixas; sem isso o usuário ficaria sem saída.
  const [aceiteExigido, setAceiteExigido] = useState(false);
  const pedeAceite = modo === "convite" || aceiteExigido;
  const [pending, setPending] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState(false);

  const [token, setToken] = useState<string | null>(null);

  // Redirecionamento depois do sucesso: cancelado se a tela sair antes (senão arrasta o usuário para `/`).
  const redirecionar = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(redirecionar.current), []);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("token");
    if (t) window.history.replaceState(null, "", window.location.pathname);
    setToken(t);
    if (!t) {
      setSessaoValida(false);
    } else if (modo === "restauracao") {
      setSessaoValida(true);
    } else {
      // P-11: confere o token (sem consumi-lo) antes de mostrar o formulário. Falha de rede: mostra o form
      // e deixa o envio dizer o que houve.
      void linkSenhaValidoAction(t).then(setSessaoValida).catch(() => setSessaoValida(true));
    }
    if (t && modo === "convite") void clienteDoConviteAction(t).then(setClienteConvite).catch(() => setClienteConvite(null));
  }, [modo]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErro(null);

    if (restauracao && !email.trim()) {
      setErro("Informe o e-mail da conta.");
      return;
    }
    if (restauracao && nome.trim().length < 2) {
      setErro("Informe seu nome (2 a 120 caracteres).");
      return;
    }
    if (senha.length < SENHA_MIN) {
      setErro(`A senha precisa ter pelo menos ${SENHA_MIN} caracteres.`);
      return;
    }
    if (senha !== confirmacao) {
      setErro("As senhas não coincidem.");
      return;
    }

    if (pedeAceite && !(aceite.politica && aceite.maior18)) {
      setErro(MSG_ACEITE_OBRIGATORIO);
      return;
    }

    setPending(true);
    try {
      const r = restauracao
        ? await restaurarContaComTokenAction(token ?? "", senha, nome.trim(), email.trim())
        : await definirSenhaComTokenAction(token ?? "", senha, pedeAceite ? aceite : undefined);
      if (!r.ok) {
        if (modo === "recuperacao" && !aceiteExigido && r.error === MSG_ACEITE_OBRIGATORIO && token) {
          setAceiteExigido(true);
          void clienteDoConviteAction(token).then(setClienteConvite).catch(() => setClienteConvite(null));
        }
        setErro(r.error);
        return;
      }
      setSucesso(true);
      redirecionar.current = setTimeout(() => router.push("/"), 1500);
    } finally {
      setPending(false);
    }
  }

  if (sessaoValida === null) {
    return <p className="text-[12.5px] text-lichen">Verificando link…</p>;
  }

  if (!sessaoValida) {
    return (
      <div data-nova-senha-link-invalido>
        <h2 className="text-[15px] font-bold text-forest-ink leading-tight mb-2">
          Link inválido ou expirado
        </h2>
        <p className="text-[12.5px] text-lichen">
          {modo === "convite" ? (
            "Peça ao administrador do seu cliente pra reenviar o convite."
          ) : restauracao ? (
            <>
              Peça um novo link em{" "}
              <a href="/restaurar-conta" className="text-accent-700 underline">
                restaurar conta
              </a>
              .
            </>
          ) : (
            <>
              Peça um novo link em{" "}
              <a href="/recuperar-senha" className="text-accent-700 underline">
                recuperar senha
              </a>
              .
            </>
          )}
        </p>
      </div>
    );
  }

  if (sucesso) {
    return (
      <div data-nova-senha-sucesso>
        <h2 className="text-[15px] font-bold text-forest-ink leading-tight mb-2">
          {modo === "convite" ? "Conta ativada" : restauracao ? "Conta restaurada" : "Senha alterada"}
        </h2>
        <p className="text-[12.5px] text-lichen">
          Entrando…
        </p>
      </div>
    );
  }

  return (
    <div data-nova-senha-form>
      <h2 className="text-[15px] font-bold text-forest-ink leading-tight mb-[3px]">
        {modo === "convite"
          ? `Bem-vindo ao ${NOME_PRODUTO}`
          : restauracao
          ? "Restaurar conta"
          : "Definir nova senha"}
      </h2>
      <p className="text-[12.5px] text-lichen mb-5">
        {modo === "convite"
          ? `Escolha uma senha com pelo menos ${SENHA_MIN} caracteres pra ativar sua conta.`
          : restauracao
          ? `Confirme o e-mail da conta, informe seu nome e escolha uma senha com pelo menos ${SENHA_MIN} caracteres.`
          : `Escolha uma senha com pelo menos ${SENHA_MIN} caracteres.`}
      </p>

      <form onSubmit={handleSubmit} className="flex flex-col" noValidate>
        {restauracao && (
          <>
            <label
              htmlFor="nova-senha-email"
              className="block text-[11.5px] font-semibold uppercase tracking-[0.04em] text-forest-ink mb-1.5"
            >
              E-mail
            </label>
            <input
              id="nova-senha-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={pending}
              className="w-full px-3 py-[11px] border border-black/15 rounded-md text-[14px] text-forest-ink mb-3.5 bg-paper disabled:opacity-60"
            />
            <label
              htmlFor="nova-senha-nome"
              className="block text-[11.5px] font-semibold uppercase tracking-[0.04em] text-forest-ink mb-1.5"
            >
              Nome
            </label>
            <input
              id="nova-senha-nome"
              type="text"
              autoComplete="name"
              maxLength={120}
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              disabled={pending}
              className="w-full px-3 py-[11px] border border-black/15 rounded-md text-[14px] text-forest-ink mb-3.5 bg-paper disabled:opacity-60"
            />
          </>
        )}
        <label
          htmlFor="nova-senha"
          className="block text-[11.5px] font-semibold uppercase tracking-[0.04em] text-forest-ink mb-1.5"
        >
          Nova senha
        </label>
        <input
          id="nova-senha"
          type="password"
          autoComplete="new-password"
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
          disabled={pending}
          className="w-full px-3 py-[11px] border border-black/15 rounded-md text-[14px] text-forest-ink mb-3.5 bg-paper disabled:opacity-60"
          placeholder="••••••••"
        />

        <label
          htmlFor="nova-senha-confirmacao"
          className="block text-[11.5px] font-semibold uppercase tracking-[0.04em] text-forest-ink mb-1.5"
        >
          Confirmar senha
        </label>
        <input
          id="nova-senha-confirmacao"
          type="password"
          autoComplete="new-password"
          value={confirmacao}
          onChange={(e) => setConfirmacao(e.target.value)}
          disabled={pending}
          className="w-full px-3 py-[11px] border border-black/15 rounded-md text-[14px] text-forest-ink mb-[22px] bg-paper disabled:opacity-60"
          placeholder="••••••••"
        />

        {pedeAceite && <AceiteTermos valor={aceite} onChange={setAceite} cliente={clienteConvite} disabled={pending} />}

        {erro && (
          <p role="alert" data-error className="text-[12.5px] text-status-block-dot mb-3 -mt-3">
            {erro}
          </p>
        )}

        <button
          type="submit"
          disabled={pending}
          data-submit-button
          className="w-full py-3 rounded-sm bg-forest-ink text-white text-[14px] font-bold disabled:opacity-70 hover:bg-forest-ink transition-colors"
        >
          {pending
            ? "Salvando…"
            : modo === "convite"
            ? "Ativar conta"
            : restauracao
            ? "Restaurar conta"
            : "Salvar nova senha"}
        </button>
      </form>
    </div>
  );
}
