"use client";

import { useState } from "react";
import Link from "next/link";
import { solicitarRecuperacaoAction } from "@/lib/neon/auth-actions";
import { NOME_PRODUTO } from "@/lib/brand";
import { useHidratado } from "@/lib/hooks/useHidratado";

/**
 * Form "esqueci minha senha" — dispara `resetPasswordForEmail`.
 *
 * Sempre mostra a MESMA mensagem de sucesso, exista ou não o e-mail na base
 * — enumeração de usuário por resposta diferenciada é falha de segurança
 * clássica (OWASP). `redirectTo` aponta pra `/recuperar-senha/nova`, onde o
 * Supabase já deposita a sessão de recuperação a partir do token na URL.
 */
export function RecuperarSenhaForm() {
  // Antes de carregar, o envio nativo recarregaria a página com o e-mail no endereço (mesmo cuidado do LoginForm).
  const pronto = useHidratado();
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErro(null);
    if (!email) {
      setErro("Informe o e-mail.");
      return;
    }
    setPending(true);
    try {
      const r = await solicitarRecuperacaoAction(email);
      if (!r.ok) {
        setErro(r.error);
        return;
      }
      // Sucesso sempre mostrado, independente do resultado real (anti-enumeração).
      setEnviado(true);
    } finally {
      setPending(false);
    }
  }

  if (enviado) {
    return (
      <div data-recuperar-senha-sucesso>
        <h2 className="text-[15px] font-bold text-forest-ink leading-tight mb-2">
          Verifique seu e-mail
        </h2>
        <p className="text-[12.5px] text-lichen">
          Se <strong className="text-forest-ink">{email}</strong> tiver uma
          conta no {NOME_PRODUTO}, enviamos um link pra redefinir a senha.
          O link expira em 1 hora.
        </p>
        <p className="text-center mt-5 text-[11.5px]">
          <Link href="/login" className="text-accent-700 underline hover:no-underline">
            Voltar ao login
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div data-recuperar-senha-form>
      <h2 className="text-[15px] font-bold text-forest-ink leading-tight mb-[3px]">
        Recuperar senha
      </h2>
      <p className="text-[12.5px] text-lichen mb-5">
        Informe seu e-mail corporativo — enviamos um link pra redefinir.
      </p>

      <form onSubmit={handleSubmit} className="flex flex-col" noValidate>
        <label
          htmlFor="recuperar-email"
          className="block text-[11.5px] font-semibold uppercase tracking-[0.04em] text-forest-ink mb-1.5"
        >
          E-mail
        </label>
        <input
          id="recuperar-email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={pending}
          className="w-full px-3 py-[11px] border border-black/15 rounded-md text-[14px] text-forest-ink mb-3.5 bg-paper disabled:opacity-60"
          placeholder="ana.martins@suaempresa.com.br"
        />

        {erro && (
          <p role="alert" data-error className="text-[12.5px] text-status-block-dot mb-3 -mt-3">
            {erro}
          </p>
        )}

        <button
          type="submit"
          disabled={pending || !pronto}
          data-submit-button
          className="w-full py-3 rounded-sm bg-forest-ink text-white text-[14px] font-bold disabled:opacity-70 hover:bg-forest-ink transition-colors"
        >
          {pending ? "Enviando…" : "Enviar link de recuperação"}
        </button>
      </form>

      <p className="text-center mt-4 text-[11.5px]">
        <Link href="/login" className="text-accent-700 underline hover:no-underline">
          Voltar ao login
        </Link>
      </p>
    </div>
  );
}
