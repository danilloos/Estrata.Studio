/**
 * Rota legada — `/estoque-ligante` foi absorvida pelo drill-down de usina
 * (T-98 item 4): saldos e ajustes vivem em `/usinas/[id]`. Redirect 308
 * permanente, mesmo padrão de `/patios-fresado` → `/rap` (T-97) e
 * `/ensaios_campo` → `/ensaios` (T-95).
 */

import { permanentRedirect } from "next/navigation";

export default function EstoqueLigantePage() {
  permanentRedirect("/usinas");
}
