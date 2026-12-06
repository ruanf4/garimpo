export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const [{ iniciarFollowups }, { sincronizarPasta }] = await Promise.all([import("@/lib/vendedor"), import("@/lib/skills")]);
  await sincronizarPasta().catch((e) => console.error("[skills]", e)); // traz skills novas da pasta (ex.: 09-oferta-caixa-rapido)
  iniciarFollowups();
}
