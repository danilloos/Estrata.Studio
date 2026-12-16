"use client";

import { useState } from "react";
import Link from "next/link";
import { solicitarRestauracaoAction } from "@/lib/conta/actions";
import { useHidratado } from "@/lib/hooks/useHidratado";

/**
 * Pede o link para restaurar uma conta cancelada — SPECS-Pavicycle.studio.md
 * §Conta-Cancelamento §5.2.
 *
 * Anti-enumeração: a action responde `ok` exista ou não conta cancelada com
 * o e-mail, então a tela mostra SEMPRE a mesma mensagem.
 */
export function RestaurarContaForm() {
  const pronto = useHidratado();
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErro(null);
    if (!email.trim()) {
      setErro("Informe o e-mail.");
      return;
    }
    setPending(true);
    try {
      const r = await solicitarRestauracaoAction(email);
      if (!r.ok) {
        setErro(r.error);
        return;
      }
      setEnviado(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <div data-restaurar-conta-form>
      <h2 className="text-[15px] font-bold text-forest-ink leading-tight mb-[3px]">
        Restaurar conta cancelada
      </h2>
      <p className="text-[12.5px] text-lichen mb-5">
        Informe o e-mail da conta cancelada — enviamos um link pra restaurá-la.
      </p>

      {enviado ? (
        <p role="status" data-restaurar-conta-sucesso className="text-[12.5px] text-lichen">
          Se houver uma conta cancelada com este e-mail, enviamos um link para restaurá-la.
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col" noValidate>
          <label
            htmlFor="restaurar-email"
            className="block text-[11.5px] font-semibold uppercase tracking-[0.04em] text-forest-ink mb-1.5"
          >
            E-mail
          </label>
          <input
            id="restaurar-email"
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
            {pending ? "Enviando…" : "Enviar link"}
          </button>
        </form>
      )}

      <p className="text-center mt-4 text-[11.5px]">
        <Link href="/login" className="text-accent-700 underline hover:no-underline">
          Voltar ao login
        </Link>
      </p>
    </div>
  );
}
