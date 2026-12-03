import { currentUser } from '../lib/auth.ts';
import { publicNumber } from '../lib/uazapi.ts';
import Auth from '../components/Auth.tsx';
import Profit from '../components/Profit.tsx';

export default async function Page() {
  return (await currentUser()) ? <Profit /> : <Auth whatsapp={publicNumber()} />;
}
