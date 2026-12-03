// Aponta o webhook da instância para o app publicado: npm run uazapi -- https://seu-dominio
import { openToAll, uazapi, uazapiReady } from '../lib/uazapi.ts';

if (!uazapiReady()) {
  console.error('Preencha UAZAPI_URL e UAZAPI_TOKEN em .env.local.');
  process.exit(1);
}
const status = await uazapi('/instance/status');
if (!status.ok) {
  console.error(`A Uazapi respondeu ${status.status}. Confira o endereço e o token.`);
  process.exit(1);
}
console.log('WhatsApp conectado:', Boolean((await status.json()).status?.connected));

const site = process.argv[2];
if (!site) {
  console.log('Para ligar o webhook: npm run uazapi -- https://seu-dominio');
} else if (!/^https:\/\/[^/]+\/?$/.test(site)) {
  console.error('Informe o endereço completo, começando com https:// e sem caminho.');
  process.exit(1);
} else {
  const url = `${site.replace(/\/$/, '')}/api/uazapi`;
  // No modo pessoal, as mensagens de outras pessoas nem saem da Uazapi.
  const excludeMessages = ['wasSentByApi', 'isGroupYes', ...(openToAll() ? [] : ['fromMeNo'])];
  console.log(openToAll() ? 'Modo público: responde a qualquer pessoa.' : 'Modo pessoal: só a conversa consigo mesmo.');
  const res = await uazapi('/webhook', { enabled: true, url, events: ['messages'], excludeMessages });
  console.log(res.ok ? `Webhook ligado em ${url}` : `A Uazapi recusou o webhook: ${res.status}`);
  if (!res.ok) process.exit(1);
}
