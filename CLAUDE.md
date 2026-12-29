@AGENTS.md

# Profit

Assistente financeiro pessoal em português, pelo app e pelo WhatsApp. O nome visível para o usuário é **Finn Pro** (desde 18/12/2026; antes FinançasPro); o repositório e o código continuam como `profit`. Logo gerado por `node scripts/icons.ts`. Next.js (App Router), React, TypeScript, Postgres. Textos da interface, comentários e documentação em português do Brasil.

**Este arquivo tem no máximo 200 linhas.** Guarde aqui regras e o que não dá para descobrir lendo o código. Assunto longo vai para outro arquivo, citado em "Onde está cada coisa".

## Regra de commits

- Ao terminar cada funcionalidade nova ou correção pedida, faça um commit e envie ao GitHub (`git push`), sem esperar novo pedido.
- Antes do commit: `npm run typecheck` e `npm test` passando. Mudou tela ou rota? Também `npm run build`.
- Use só o `git`. Não use o GitHub CLI (`gh`).
- Um commit por funcionalidade, com mensagem em português no formato `tipo: o que mudou`. Tipos: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`.
- Confira `git status` e o diff antes. Nunca inclua `.env.local`, `.data/`, chaves, tokens ou dados de clientes.
- Nunca use `push --force` nem reescreva o histórico enviado sem pedido explícito.
- Se o push falhar, avise e deixe o commit local. Não contorne a falha.

## Comandos

- `npm run dev`: desenvolvimento em http://localhost:3000, dados em `.data/pg` se `DATABASE_URL` estiver vazia.
- `npm run typecheck`, `npm test`, `npm run build`.
- `npm run demo`: apaga e recria só a conta fictícia em `.data/demo`. Pare o servidor `profit-demo` antes.
- `npm run uazapi`: mostra se o WhatsApp está conectado. Com `-- https://dominio`, liga o webhook.

Servidores em `.claude/launch.json`: `profit` (3000), `profit-teste` (3100, banco em memória), `profit-demo` (3200, dados fictícios). Os dois últimos precisam de `npm run build`. Para testar, use-os; nunca `.data/pg` nem o Supabase. Eles definem `PROFIT_DATA_DIR`, que vence a `DATABASE_URL` do `.env.local`; não inverta essa ordem em `lib/db.ts`.

## Onde está cada coisa

- `README.md`: instalação, Supabase, Uazapi, Meta, Vercel, demonstração e limites conhecidos.
- `.env.example`: todas as variáveis, com explicação.
- `lib/assistant.ts`: conversa. `lib/parser.ts`, `lib/questions.ts`, `lib/menu.ts`: frases, perguntas e menus.
- `lib/ai.ts`: leitura de áudio e comprovante. `lib/spoken.ts`: fala para texto, com valor por extenso. `components/recorder.ts`, `dictation.ts` e `shrink.ts`: gravação, ditado e redução de fotos. Gravar e ditar ao mesmo tempo deixa o ditado mudo; não junte os dois.
- `lib/channel.ts`: regras do WhatsApp (cadastro automático, vínculo, link de acesso). `lib/uazapi.ts` e `lib/whatsapp.ts` (Meta) só traduzem cada API.
- `lib/notices.ts`: avisos automáticos. `app/api/avisos` e `vercel.json`: agendamento diário.
- `lib/months.ts` e `components/Months.tsx`: aba Extrato, tudo separado por mês (lançamentos por dia, contas pelo vencimento, comprovantes pelo mês do lançamento ligado; solto, pelo dia do envio). Deslizar troca de mês. `app/api/transactions/[id]/anexo`: anexa ou troca o comprovante de um lançamento, sem IA.
- `lib/finance.ts`: lançamentos, trilha e saldos. `lib/documents.ts`: PDF, imagem e planilha. `lib/report.ts`: contas por período, iguais na tela e nos documentos. `lib/xlsx.ts`: gera a planilha com abas, formatos, fórmulas e gráficos. `lib/workbook.ts`: as abas da planilha completa (sempre todo o histórico). Confira mudanças nela abrindo no Excel, que existe nesta máquina.
- Documentos: o PDF explica em frases; a planilha só traz dados, e toda planilha leva o histórico completo depois da aba do documento. As abas somam a partir de "Lançamentos" com fórmulas e guardam o valor já calculado.
- `components/Chart.tsx`: gráfico de linha com toque, mouse e teclado. `touch-action: pan-y` deixa a tela rolar na vertical.
- `lib/db.ts`: conexão, esquema e isolamento. `lib/auth.ts`, `lib/links.ts`: sessões e links de acesso.
- `app/manifest.ts`, `public/sw.js`, `public/offline.html`, `components/Pwa.tsx` e `Install.tsx`: app instalável. O service worker só serve a página sem internet; não guarde páginas nem respostas da API nele.
- `components/` e `app/globals.css`: telas. `tests/profit.test.ts`: testes.

## Regras do código

- Imports relativos levam extensão (`./db.ts`, `./ui.tsx`). Testes e scripts rodam direto no Node, sem compilar, então evite sintaxe que exige transformação, como `enum`. Em `lib/`, módulos do Next são importados com `.js` (`next/headers.js`).
- Dinheiro é sempre inteiro em centavos. Use `money` e `parseBRL`, de `lib/format.ts`.
- IA só em `lib/ai.ts`, e só para ouvir áudio e ler comprovante. Com `GEMINI_API_KEY`, usa o Gemini (escolha do dono em 05/12/2026, ciente de que o plano grátis do Google pode usar o conteúdo); sem ela, o AI Gateway da Vercel, sempre com `disallowPromptTraining`. A tela avisa qual dos dois lê o arquivo. O que ela devolve passa por `toDrafts` e é gravado direto, a pedido do dono: não crie etapa de Confirmar. A rede de segurança é o Desfazer, que reverte a mensagem inteira. Frases digitadas são entendidas por regras, e saldos são calculados, nunca gerados.
- Use modelos grátis (crédito gratuito do AI Gateway ou plano grátis do Gemini); trocar por modelo pago exige pedido explícito.
- Criar, editar, quitar e excluir lançamentos passa por `lib/finance.ts`, que grava a trilha em `events`.
- App e WhatsApp usam o mesmo `handleMessage`. Opções novas respeitam os limites: título de 20 caracteres em botão e 24 em lista, descrição de 72, 10 linhas.

## Banco e segurança

- Supabase: projeto `Profit`, usado só como Postgres. O app não usa a API pública nem as chaves `anon`.
- Dados financeiros passam por `withUser`, que ativa o isolamento por usuário. `system` é só para contas, sessões e vínculo do WhatsApp.
- Toda tabela nova liga RLS e não dá acesso a `anon` nem `authenticated`.
- Mudança no esquema entra como nova versão em `lib/db.ts`, depois de `UPGRADE`, sem editar as anteriores. A versão é reconhecida pela última tabela que cria. Aplique a mesma mudança no Supabase e avise antes de qualquer comando destrutivo.
- O webhook da Uazapi só aceita eventos com o token da instância. Não registre o corpo do evento em log, pois ele contém o token.
- O número atual da Uazapi é pessoal. O modo pessoal é o padrão; não ligue `UAZAPI_MODE=publico` sem pedido explícito. O Profit nunca pode responder às próprias mensagens (`wasSentByApi`, `track_source` e o freio em `lib/channel.ts`).
- Aviso automático só para quem ligou, desligado por padrão, com saída fácil ("parar avisos"). Não crie mensagem não solicitada.
- Conta criada pelo WhatsApp não tem senha (`password_hash` nulo).
- Segredos ficam em `.env.local` ou na Vercel. Não peça nem repita chaves na conversa.

## Interface

- Celular primeiro. Cores vêm das variáveis em `:root`.
- Menu de baixo: Início, Extrato, Assistente, Contas, Análises. O Perfil abre pelo avatar no Início e pelo menu lateral. O olho no Início esconde os saldos (`Hidden`, `Money` e `Count` em `components/ui.tsx`), salvo no aparelho. No Início, Falar fica entre Assistente e Extrato: abre o Assistente já ouvindo, e o microfone precisa ser pedido dentro do toque (iPhone).
- `.shell` fica presa à janela com `position: fixed`. Só `.screen`, `.log` e as folhas rolam. Não volte a usar `100dvh` nela.
- Nada flutua sobre o conteúdo a partir do menu inferior. A entrada (`components/Auth.tsx`) cabe em uma tela.
- Ao mexer no layout, confira 280×653, 320×480, 320×568, 360×640, 375×667, 412×915, 568×320, e larguras 768 e 1280: sem rolagem lateral, sem botão cortado, menu visível.
- Movimento respeita `prefers-reduced-motion`, com a opção em Perfil (`useMotion`). Entradas animam só `transform`, nunca a partir de `opacity: 0`.
- Cada categoria de `lib/types.ts` tem um ícone próprio em `public/img/cat/` (SVG 88×88, fundo de cor única), ligado em `ART`, de `components/ui.tsx`. Categoria nova precisa de ícone; um teste confere. O selo no canto do ícone mostra a situação: certo, relógio ou alerta.
- Fotos ficam em `public/img/`, de licença livre, com registro em `public/img/CREDITOS.md`. Não apresente pessoas das fotos como clientes.
