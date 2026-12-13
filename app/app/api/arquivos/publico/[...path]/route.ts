import { NextResponse } from "next/server";
import { IMAGEM_PUBLICA_EXT, lerPublico } from "@/lib/neon/storage";

/**
 * Leitura pública de arquivo (só o prefixo `tenant-logos`) — SPECS
 * §Migracao-Neon §4. Substitui o bucket público do Supabase Storage: o
 * logo do cliente aparece no laudo e no cabeçalho sem sessão.
 *
 * T-177: no Supabase o bucket era outro domínio; aqui a resposta sai na
 * origem do app, sem a CSP do middleware (ele não passa por `/api`). Só
 * imagem raster é servida, com `nosniff` e CSP `sandbox` — HTML/SVG viraria
 * XSS armazenado.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const [bucket, ...resto] = path ?? [];
  if (!bucket || resto.length === 0) return new NextResponse(null, { status: 404 });
  const res = await lerPublico(bucket, resto.join("/")).catch(() => null);
  const tipo = res?.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if (!res || !tipo || !(tipo in IMAGEM_PUBLICA_EXT)) return new NextResponse(null, { status: 404 });
  return new NextResponse(res.body, {
    status: 200,
    headers: {
      "Content-Type": tipo,
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
