# Profit

Assistente financeiro pelo app e pelo WhatsApp: registra, responde perguntas e entrega documentos.

## Rodar

Precisa de Node 22.18 ou mais novo.

```
npm install
npm run dev
```

Abra http://localhost:3000 e crie uma conta. Os dados ficam em `.data/`. `npm test` roda os testes.

## Demonstração

```
npm run build
npm run demo
```

Depois inicie a configuração `profit-demo` (`.claude/launch.json`) e abra http://localhost:3200. Entre com `demo@profit.test` e senha `demonstracao`. Os dados são inventados e ficam em `.data/demo`, separados dos seus. Rode `npm run demo` com esse servidor parado.

As fotos são do Unsplash; os créditos estão em `public/img/CREDITOS.md`.

## Banco no Supabase

As tabelas já estão no projeto Profit. Em um projeto novo, o app cria tudo no primeiro acesso.

1. No painel do Supabase, abra o projeto e clique em Connect.
2. Copie o endereço de **Transaction pooler** (porta 6543) e troque `[YOUR-PASSWORD]` pela senha do banco. Se não lembrar, redefina em Database, Settings. Codifique caracteres especiais da senha (`@` vira `%40`).
3. Cole em `DATABASE_URL`, no `.env.local` e na Vercel.

Com `DATABASE_URL` preenchida, `npm run dev` usa o banco de verdade.

## Compartilhar com outras pessoas

- **Pelo site:** em Perfil, toque em **Enviar o link do app**, que manda sempre o endereço público. Os outros endereços da Vercel (`profit-jbprojects2.vercel.app`, `profit-git-…`) pedem login da Vercel e não abrem para quem é de fora. Cada pessoa cria a própria conta com e-mail e senha, e uma não vê os dados da outra. Não há recuperação de senha.
- **Pelo WhatsApp:** conecte um número exclusivo à Uazapi e use `UAZAPI_MODE=publico`. Não faça isso com um número pessoal.

## WhatsApp pela Uazapi

**Modo pessoal (padrão):** com UAZAPI_MODE vazia, o Profit só responde na conversa do dono do número consigo mesmo. As mensagens de outras pessoas nem saem da Uazapi, e o número não aparece no site. As opções vêm escritas, e você responde com o título. O que você anotar nessa conversa também é lido e guardado pelo Profit.

**Modo público:** com UAZAPI_MODE=publico, quem manda a primeira mensagem ganha uma conta, criada pelo número. "abrir o app" devolve um link de acesso de 10 minutos. Quem já tem conta com e-mail vincula o número em Perfil, e os dados da conta automática vão junto.

1. No modo público, use um **número só para o Profit**. Toda pessoa que escrever para ele recebe resposta e ganha uma conta.
2. Na Uazapi, crie a instância e conecte o número pelo QR code.
3. Preencha `UAZAPI_URL`, `UAZAPI_TOKEN` (o da instância, não o `admintoken`) e `WHATSAPP_PUBLIC_NUMBER`.
4. Publique o app. Mudou o modo? Mude no .env.local e na Vercel. Depois rode `npm run uazapi -- https://seu-dominio`. O webhook fica em `/api/uazapi`.

A Uazapi não é a API oficial do WhatsApp, e o número pode ser bloqueado. Arquivos recebidos ficam 2 dias em um endereço público nos servidores dela. A alternativa oficial está abaixo.

## Áudio e comprovantes

No chat do app e no WhatsApp, a pessoa manda um áudio, a foto de um comprovante ou um PDF. O Profit grava direto, com um ou vários lançamentos, e mostra o que registrou. "Desfazer" reverte tudo o que veio naquela mensagem. Se faltar o valor ou não der para saber se entrou ou saiu, ele pergunta. Se já houver um lançamento igual, ele avisa.

- Com `GEMINI_API_KEY` preenchida (chave grátis em https://aistudio.google.com/apikey), usa o Gemini do Google para áudio, imagem e PDF. No plano grátis o Google pode usar o conteúdo enviado para melhorar os produtos dele. Sem essa chave, usa o AI Gateway da Vercel: Microsoft (com OpenAI de reserva) para áudio e OpenAI para imagem e PDF, com pedido de não treinar com os dados. Os arquivos passam pela Vercel e por esses provedores.
- Na Vercel não precisa de chave: a credencial é a do próprio projeto (OIDC, ligada por padrão). No computador, preencha `AI_GATEWAY_API_KEY` se quiser testar.
- O plano gratuito inclui US$ 5 por mês, só para alguns modelos. A Vercel exige um cartão cadastrado para liberar esse crédito. Acabou o crédito, a leitura para e o resto do app continua. Comprar créditos encerra o benefício mensal gratuito.
- Cada pessoa pode enviar até 30 arquivos a cada 15 minutos.
- "planejar a semana" mostra quanto sobra por dia depois das contas.

## Avisos automáticos

Cada pessoa liga os seus em Perfil ou escrevendo "avisos" na conversa. "parar avisos" desliga tudo.

- **Contas a vencer:** na véspera, no dia, no primeiro dia de atraso e depois a cada sete dias.
- **Resumo da semana:** às segundas.

Saem só pela Uazapi; a API da Meta exigiria modelos aprovados. No modo pessoal, só o dono do número recebe. O agendamento está em `vercel.json`: todo dia às 8h de Brasília, com até 15 minutos de variação no plano gratuito da Vercel. Na Vercel, em Schedules, dá para ver cada execução e rodar na hora com Run Schedule. Uma execução que falha não é repetida. A execução diária também consulta o banco, mesmo com a Uazapi fora do ar, para o Supabase gratuito não pausar o projeto por falta de uso.

## App no celular

O Profit pode ser instalado pelo navegador, com ícone na tela inicial e tela cheia, sem loja de aplicativos. Atualizações chegam sozinhas a cada publicação.

- **Android e computador:** abra o endereço no Chrome ou no Edge e toque em Instalar, no cartão em Perfil ou no menu do navegador.
- **iPhone:** abra no Safari, toque em Compartilhar e em Adicionar à Tela de Início.
- Segurar o ícone mostra atalhos para Assistente e Contas.
- Sem internet, aparece uma página de aviso. Nenhum dado financeiro fica guardado no aparelho.
- `npm run icons` recria os ícones em `public/icons`.

Para publicar na Play Store ou na App Store, é preciso empacotar o app e ter conta de desenvolvedor em cada loja.

## Publicar na Vercel

1. Em vercel.com, importe o repositório `profit` do GitHub.
2. Em Environment Variables, cadastre os nomes de `.env.example` que você usa.
3. Publique e ligue o webhook com o endereço final.

## WhatsApp pela API oficial da Meta (alternativa)

Usa a WhatsApp Cloud API oficial da Meta. Você precisa de uma conta Meta Business, um número e o app publicado em HTTPS.

1. Em developers.facebook.com, crie um app do tipo Business e adicione o produto WhatsApp.
2. Publique o Profit como um projeto Next.js, com um Postgres em `DATABASE_URL`. O usuário do banco precisa poder criar papéis (`CREATEROLE`); o esquema nasce no primeiro acesso.
3. Preencha as variáveis de `.env.example`:
   - `WHATSAPP_PHONE_NUMBER_ID` e `WHATSAPP_ACCESS_TOKEN`: painel do WhatsApp no app da Meta. Use um token permanente de usuário do sistema.
   - `WHATSAPP_APP_SECRET`: configurações básicas do app.
   - `WHATSAPP_VERIFY_TOKEN`: uma senha longa que você inventa.
   - `WHATSAPP_PUBLIC_NUMBER`: o número que as pessoas chamam.
4. Na Meta, aponte o webhook para `https://SEU-DOMINIO/api/whatsapp`, informe o mesmo `WHATSAPP_VERIFY_TOKEN` e assine o campo `messages`.
5. No Profit, abra Perfil e toque em Conectar WhatsApp.

## O que dá para pedir

- **Registrar:** "paguei 85 no Pix para a padaria", ou Menu, Registrar.
- **Consultar:** resumo, a pagar, a receber (com baixa por botão), últimos lançamentos.
- **Perguntar:** "quanto gastei com mercado em novembro?", "posso gastar 200?", "quem me deve?".
- **Documentos:** extrato, resumo, listas a pagar e a receber e relatório completo, em PDF, imagem ou planilha; registro de cada lançamento; comprovantes que você enviou. O PDF explica os números em frases. A planilha só traz dados: a primeira aba é o documento escolhido, e as outras trazem sempre todo o histórico: Painel (indicadores do mês e do período, balanço resumido e dois gráficos), Balanço patrimonial, Resultado mensal (receitas e despesas por categoria em cada mês), Fluxo de caixa, Gastos por categoria, Onde gastou, Lançamentos e Em aberto. As abas somam a partir de Lançamentos com fórmulas.
- **Análises:** período de um mês, 3, 6 ou 12 meses, tudo ou meses escolhidos; gráfico do saldo desde o primeiro lançamento, que mostra cada dia ao tocar ou arrastar; mês a mês; categorias que se abrem em onde gastou (Mercado, Padaria…); relatório do período em PDF e planilha.
- **Menu lateral:** botão no alto de cada tela, com as seções, os documentos completos e a saída da conta.

## Como funciona

- `lib/assistant.ts` conduz a conversa; `lib/menu.ts` tem os menus; `lib/questions.ts`, as perguntas; `lib/parser.ts`, a leitura das frases.
- `lib/documents.ts` gera os arquivos. `lib/whatsapp.ts` recebe e envia pela Meta.
- `lib/finance.ts` calcula saldos e alertas. `lib/db.ts` isola cada usuário com políticas de linha do Postgres.

Frases digitadas e perguntas são entendidas por regras. IA só lê áudio e comprovante, como descrito acima.

## Limites atuais

- A leitura de áudio e comprovante depende do crédito do AI Gateway. Sem ela, o app guarda o arquivo e pede o valor por escrito. Sem a IA liberada, o microfone do app usa só o ditado do navegador, e o áudio não é guardado; a cada ditado o app confere se a IA já pode assumir. O ditado não existe em todos os navegadores e pode enviar a voz ao fabricante dele.
- Arquivos têm limite de 4 MB e áudios gravados no app, de 90 segundos.
- Fora os avisos que a pessoa ligou, o assistente só responde quando ela escreve.
- Os documentos são registros pessoais, não documentos bancários.
- Compra no crédito sai do saldo na data da compra. Não há parcelamento, conta recorrente, pagamento parcial nem recuperação de senha.
- A tela relê os dados a cada 8 segundos para mostrar o que chegou pelo WhatsApp.
