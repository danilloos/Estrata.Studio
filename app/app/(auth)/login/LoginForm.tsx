"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { entrarAction } from "@/lib/neon/auth-actions";
import { EsperaMarca } from "@/components/brand/MarcaEmMovimento";
import { EntrarIcon } from "@/components/icons/acao";

interface LoginFormProps {
  /** Caminho para redirecionar após login bem-sucedido (default: /home). */
  nextPath: string;
  /** Callback quando login OK — pai redireciona (a escolha de obra é a página /obras). */
  /** T-209: `escolherCliente` = Master Admin, que passa por /clientes. */
  onLoggedIn: (escolherCliente: boolean) => void;
}

/** Folga somada à espera do servidor, para o primeiro clique depois dela não cair no limite por arredondamento. */
const MARGEM_ESPERA_MS = 300;

/**
 * Form de credenciais — Neon Auth via Server Action (§Migracao-Neon §3): a
 * sessão vira cookie HTTP-only gravado pelo servidor.
 *
 * Estados:
 *   - idle: form pronto
 *   - submitting: chamada em curso (useTransition)
 *   - error: credenciais inválidas / rede
 *
 * A11y: inputs com label associado, botão com type=submit, mensagem de erro
 * com role=alert (anunciada por screen readers).
 */
export function LoginForm({ nextPath, onLoggedIn }: LoginFormProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // T-203: antes da hidratação o <form> não tem handler e o Enter faria submit
  // nativo (GET: recarrega em branco e põe a senha na URL). O botão de envio
  // nasce desabilitado no HTML do servidor — com o botão padrão desabilitado o
  // navegador ignora o Enter — e habilita quando o React assume o form.
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  // Espera crescente por e-mail: o botão fica parado até o instante liberado e volta sozinho, sem recarregar.
  const [esperaAte, setEsperaAte] = useState<number | null>(null);
  useEffect(() => {
    if (esperaAte === null) return;
    const t = setTimeout(() => {
      setEsperaAte(null);
      setError(null);
    }, Math.max(0, esperaAte - Date.now()));
    return () => clearTimeout(t);
  }, [esperaAte]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    if (!email || !password) {
      setError("Preencha e-mail e senha.");
      return;
    }

    let r: Awaited<ReturnType<typeof entrarAction>>;
    try {
      r = await entrarAction(email, password);
    } catch {
      // Queda do servidor no meio do envio: sem isto o botão ficava sem resposta nenhuma.
      setError("Não foi possível entrar agora. Tente de novo em alguns segundos.");
      return;
    }
    if (!r.ok) {
      setError(r.error);
      if (r.esperaS) setEsperaAte(Date.now() + r.esperaS * 1000 + MARGEM_ESPERA_MS);
      return;
    }

    // Login OK. Usa transition para esperar o middleware/session refresh.
    startTransition(() => {
      // Depois do refresh de sessão, o pai redireciona; o middleware/layout
      // levam a /obras quando não há obra ativa. Sempre chamamos onLoggedIn
      // para forçar um server round-trip.
      onLoggedIn(r.escolherCliente);
    });
  }

  return (
    <div data-login-form className="relative">
      {pending && <EsperaMarca texto="Abrindo o sistema" className="absolute inset-0 z-10 bg-paper" />}
      <h1 className="text-app-h1 text-forest-ink mb-1">Entrar</h1>
      <p className="text-[14px] text-lichen mb-6">
        Acesse com seu e-mail corporativo.
      </p>

      <form onSubmit={handleSubmit} className="flex flex-col" noValidate>
        <label
          htmlFor="login-email"
          className="block text-[13px] font-semibold text-forest-ink mb-1.5"
        >
          E-mail
        </label>
        <input
          id="login-email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={pending}
          className="w-full px-3 py-[11px] border border-black/15 rounded-md text-[14px] text-forest-ink mb-3.5 bg-paper disabled:opacity-60"
          placeholder="ana.martins@suaempresa.com.br"
        />

        <label
          htmlFor="login-password"
          className="block text-[13px] font-semibold text-forest-ink mb-1.5"
        >
          Senha
        </label>
        <input
          id="login-password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={pending}
          className="w-full px-3 py-[11px] border border-black/15 rounded-md text-[14px] text-forest-ink mb-[22px] bg-paper disabled:opacity-60"
          placeholder="••••••••"
        />

        {error && (
          <p
            role="alert"
            data-error
            className="text-[12.5px] text-status-block-dot mb-3 -mt-3"
          >
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={pending || !hydrated || esperaAte !== null}
          data-submit-button
          className="inline-flex w-full items-center justify-center gap-2 py-3 rounded-sm bg-accent-700 text-paper text-[14px] font-bold disabled:opacity-70 hover:bg-accent-900 transition-colors"
        >
          <EntrarIcon width={20} height={20} />
          {pending ? "Entrando…" : "Entrar"}
        </button>
      </form>

      <p className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
        <Link
          href="/recuperar-senha"
          data-forgot-password-link
          className="text-accent-700 underline hover:no-underline"
        >
          Esqueci minha senha
        </Link>
        <Link
          href="/restaurar-conta"
          data-restore-account-link
          className="text-accent-700 underline hover:no-underline"
        >
          Restaurar conta cancelada
        </Link>
      </p>
    </div>
  );
}
