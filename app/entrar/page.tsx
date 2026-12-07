// O acesso só acontece no botão: a prévia de links do WhatsApp abre a página e gastaria o link.
export const metadata = { referrer: 'no-referrer' as const };

export default async function Entrar({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t } = await searchParams;
  return (
    <main className="auth-form">
      <h1>{t ? 'Entrar no FinançasPro' : 'Este link venceu ou já foi usado'}</h1>
      {t ? (
        <form method="post" action="/api/auth/link">
          <input type="hidden" name="t" value={t} />
          <button className="primary wide">Entrar</button>
        </form>
      ) : <><p>No WhatsApp do FinançasPro, escreva &quot;abrir o app&quot; para receber outro.</p><a className="btn wide" href="/">Ir para o início</a></>}
    </main>
  );
}
