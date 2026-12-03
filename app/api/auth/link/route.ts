import { startSession } from '../../../../lib/auth.ts';
import { useLoginLink } from '../../../../lib/links.ts';

export async function POST(req: Request) {
  const token = String((await req.formData()).get('t') ?? '');
  const userId = await useLoginLink(token);
  if (userId) await startSession(userId);
  return new Response(null, { status: 303, headers: { location: userId ? '/' : '/entrar' } });
}
