/**
 * Contrato mínimo de cliente de dados aceito por helpers compartilhados
 * (`resolveTenantId`, `derivarGeometriaFaixa`) — vale tanto para o cliente do
 * usuário (Data API, `lib/supabase-server`) quanto para o privilegiado
 * (conexão direta, `lib/supabase-admin`). SPECS §Migracao-Neon.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
export type QueryClient = {
  from: (tabela: string) => any;
  rpc: (fn: string, args?: Record<string, unknown>) => any;
};
