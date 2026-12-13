// Vitest alias target para o pacote `server-only` (Next.js runtime-only).
// Em produção, o Next.js substitui por um módulo que throws se importado no
// bundle client. Em testes, no-op — a garantia real vem do "use server"
// boundary e do build Next.js, não do vitest.
export {};
