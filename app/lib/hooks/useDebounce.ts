/**
 * Hook genérico de debounce (T-40.B Phase 1).
 *
 * Atrasa a propagação de um valor até que o usuário pare de mudá-lo por
 * `delayMs` milissegundos. Caso clássico: auto-save de formulário — só
 * dispara o save 1500ms após a última tecla para evitar uma request por
 * keystroke.
 *
 * Inspirado em Dan Abramov (overreacted.io "Making setInterval Declarative")
 * — adaptado para value-debounce com cleanup no unmount.
 *
 * **Contrato:**
 *   - Render inicial devolve o `value` original (sem delay).
 *   - Mudanças subsequentes só refletem após `delayMs` sem novas mudanças.
 *   - Unmount cancela o timer pendente (sem emitir valor após desfilar).
 *   - Mudar `delayMs` entre renders não afeta timer em andamento.
 *
 * **Uso típico** (auto-save 1.5s):
 * ```tsx
 * const debouncedValues = useDebounce(watchedValues, 1500);
 * useEffect(() => {
 *   if (debouncedValues !== initialValues) save(debouncedValues);
 * }, [debouncedValues]);
 * ```
 */
"use client";

import { useEffect, useRef, useState } from "react";

export function useDebounce<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState<T>(value);
  const firstRun = useRef(true);

  useEffect(() => {
    // Skip debounce no mount — devolve o value inicial imediatamente.
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}
