import { currentUser } from '../lib/auth.ts';
import Auth from '../components/Auth.tsx';
import Profit from '../components/Profit.tsx';

export default async function Page() {
  return (await currentUser()) ? <Profit /> : <Auth whatsapp={(process.env.WHATSAPP_PUBLIC_NUMBER ?? '').replace(/\D/g, '')} />;
}
