# 🧩 Extensão + como o sistema funciona

Este documento responde duas perguntas:

1. **Como transformar isso em extensão?** → já está feito; aqui está como instalar e publicar.
2. **Como o sistema funciona e ele está completo?** → arquitetura, fluxos e checklist honesto.

---

## 1. A extensão já existe no projeto

```
extension/
├─ chrome/     # manifest MV3 para Chrome e Edge
│  ├─ manifest.json
│  ├─ popup.html / popup.css / popup.js      # janela do ícone
│  ├─ options.html / options.css / options.js # configurações
│  ├─ background.js                           # dados, badge, notificações e push
│  ├─ shared.js                               # funções comuns (popup, opções, background)
│  ├─ bridge.js                               # ponte com as abas do site (content script)
│  └─ icons/icon-16/32/48/128.png
└─ firefox/    # mesmos arquivos, manifest MV3 para o Gecko (id + strict_min_version)
```

E os pacotes prontos ficam em `public/`:

- `public/extensao-cafe-chrome.zip` (Chrome, Edge, Brave, Opera)
- `public/extensao-cafe-firefox.zip` (Firefox)

Eles são gerados por `npm run build:ext`. O card "Extensão para o navegador" do site entrega uma cópia deles com um `config.json` contendo o endereço do site (`/api/extension`): instalou, está conectada.

### O que a extensão faz

| Recurso | Detalhe |
| --- | --- |
| Popup | Anel de frescor do café, quem fez e nota, rodízio, botões "Fiz café" e "Tomei um café", números do dia com meta, abas "Cafés de hoje" e "Equipe", selo "ao vivo" |
| Aviso | Banner laranja quando passou do intervalo configurado (1h–6h) |
| Botões | "Registrar café agora" (a feita) e "Tomei um café" (a xícara, com estrelas para avaliar) |
| Badge | Número de feitas do dia no ícone, vermelho quando passou do intervalo |
| Notificação | Ao vivo no Chrome/Edge (push do site): "Ana passou café ☕" na hora, com botão "Tomei um café". No Firefox, conferência a cada minuto. Lembretes de intervalo e de primeiro café; ao tomar um café pelo atalho, pergunta a nota com 👍/👎 |
| Opções | Endereço do site, seu nome, intervalos, primeiro café, aviso de colega, meta de xícaras, clique no ícone, frequência e testes |

---

## 2. Instalar agora (uso interno, 2 minutos por pessoa)

### Chrome / Edge
1. Baixe `extensao-cafe-chrome.zip` e **descompacte** em uma pasta fixa.
2. Abra `chrome://extensions` (ou `edge://extensions`).
3. Ative **Modo do desenvolvedor**.
4. **Carregar sem compactação** → escolha a pasta descompactada.
5. Pronto: baixada pelo site, ela já vem conectada e entra no modo **ao vivo** sozinha. Baixada do repositório, o painel pede o endereço (e oferece o site se ele estiver aberto numa aba).

> Se o Chrome reclamar que a extensão "desaparece" ao reiniciar: ela permanece instalada; só o aviso de modo desenvolvedor aparece. Uso interno = totalmente ok.

### Firefox
1. Baixe `extensao-cafe-firefox.zip` e descompacte.
2. Abra `about:debugging#/runtime/this-firefox`.
3. **Carregar complemento temporário** → selecione o `manifest.json`.
4. No painel, clique em **Permitir acesso**. O endereço já vem preenchido se o zip foi baixado pelo site.

> No Firefox esse modo é **temporário** (some ao fechar o navegador) e exige recarregar. Para uso fixo: publique na AMO (passo 3).

#### ⚠️ Firefox: é preciso liberar o acesso ao site

No Firefox com Manifest V3, **permissões de host não são concedidas na instalação** (nem em add-on temporário). Sem elas, o `fetch` para o site falha como erro de CORS e o popup fica vazio. A extensão detecta isso e mostra o aviso **“Falta liberar o acesso ao site”** com o botão **Permitir acesso** — clique e autorize no diálogo do Firefox.

Se preferir pelo menu: `about:addons` → **Café da Firma** → **Permissões** → ligar o acesso ao site. A mesma verificação aparece na página de opções, acima do botão “Testar conexão”.

Testado com `web-ext lint` (Mozilla): **0 erros, 0 avisos**.

---

## 3. Publicar nas lojas (público ou link não listado)

### Chrome Web Store
1. Conta de desenvolvedor: <https://chrome.google.com/webstore/devconsole> — taxa **única de US$ 5**.
2. **New item** → envie `extensao-cafe-chrome.zip` (o `manifest.json` precisa estar na raiz do zip — nosso script já faz isso).
3. Preencha a ficha: nome, descrição curta/longa, categoria (Productivity), idioma (Português do Brasil), ícone 128px (já temos) e **pelo menos 1 screenshot 1280×800** (ou 640×400).
4. **Visibility**: `Public`, `Unlisted` (só por link) ou `Private` (só e-mails/domínio da empresa — ideal aqui).
5. Justificativa de permissões (vai pedir):
   - `storage` → guardar URL do site, nome e intervalo.
   - `notifications` → avisar quando passar do intervalo.
   - `alarms` → verificação periódica (5 min).
   - `host_permissions: http/https` → o usuário informa a URL do próprio site nas opções, por isso o escopo amplo.
6. Envie para revisão (geralmente de algumas horas a poucos dias).

### Microsoft Edge Add-ons
Reaproveita o **mesmo zip** do Chrome: <https://partner.microsoft.com/dashboard/microsoftedge/>. Gratuito.

### Firefox (AMO)
1. <https://addons.mozilla.org/developers/> → **Submit a New Add-on**.
2. Envie `extensao-cafe-firefox.zip` (versão "On your own" / não listado também é possível).
3. O manifest já traz `browser_specific_settings.gecko.id` e `strict_min_version` — troque o id `cafe-da-firma@extensao.local` por algo seu antes de publicar, ex.: `cafe-da-firma@amad3eu.dev`.
4. Revisão costuma ser rápida para extensões simples como essa.

### Antes de publicar, ajuste
- [ ] `"version"` no `manifest.json` (hoje `1.0.0`) — sempre incremente.
- [ ] `"id"` do Gecko no Firefox.
- [ ] Nome/descrição na ficha da loja (sugestão abaixo).
- [ ] Screenshots 1280×800 do popup e das opções.
- [ ] Política de privacidade (as lojas pedem quando há permissões amplas): a extensão **não coleta dados**, só faz requisições para a URL que o usuário configura e guarda preferências em `storage.local`.

**Descrição sugerida (curta):**
> Registre a feita do café em um clique direto da barra do navegador. Avisa quando passou do intervalo, mostra o último café e o contador do dia.

---

## 4. Como o sistema funciona (resumo)

```
┌──────────────────────────┐        ┌──────────────────────────┐
│  Navegador da equipe     │        │  Extensão (MV3)          │
│  site na Vercel          │        │  popup + badge + notif.  │
└───────────┬──────────────┘        └───────────┬──────────────┘
            │ fetch (JSON)                      │ fetch (JSON, CORS *)
            ▼                                   ▼
        ┌─────────────────────────────────────────────┐
        │  Next.js 16 na Vercel                       │
        │  GET  /api/entries?days=N&cups=1            │
        │  POST /api/entries   { ts?, who? }          │
        │  DELETE /api/entries?id=...                 │
        │  GET/POST/PATCH/DELETE /api/cups            │
        │       { who, brewId?, rating? }             │
        └───────────────┬─────────────────────────────┘
                        │ lib/store.ts escolhe o modo
        ┌───────────────┴───────────────┐
        ▼                               ▼
┌──────────────────┐          ┌────────────────────────┐
│ Upstash Redis    │   ou     │ arquivo local (dev)    │
│ cafe:entries     │          │ data/entries.json      │
│ cafe:cups        │          │ data/cups.json         │
└──────────────────┘          └────────────────────────┘
                                           ou
                                 ┌────────────────────────┐
                                 │ localStorage (fallback │
                                 │ no navegador, sem DB)  │
                                 └────────────────────────┘
```

### Fluxos principais

1. **Registrar café** — botão → `POST /api/entries` com `ts` (agora) e `who` (nome salvo). A API valida (máx. 60 dias no passado), cria `id` (uuid) e grava como item de um **sorted set** no Redis (`score = timestamp`), o que já mantém a ordem e permite consultas por período.
2. **Aviso de "hora do café"** — o front compara `agora - últimoCafé` com o intervalo escolhido (padrão 3h, salvo em `localStorage`). Passou → banner + botão "Registrar agora". A extensão faz a mesma conta e dispara **notificação do sistema** a cada 5 min.
3. **Histórico e gráficos** — um único `GET /api/entries?days=60&cups=1` (feitas **e** xícaras, via pipeline no Redis) alimenta: cartão do último café, lista de hoje, histórico agrupado por dia (com "hoje/ontem/21/10"), gráfico por dia (14 dias), gráfico por hora do dia, pico, média e CSV. Tudo calculado no cliente, sem novas chamadas.
4. **Modo sem banco** — se `UPSTASH_REDIS_REST_*` não existe, a API responde `storage: "none"` e o app passa a usar `localStorage`, mostrando o selo "só neste navegador". É degradação limpa, não erro.
5. **Multiusuário e sincronização** — em modo Redis todo mundo vê o mesmo histórico. Cada escrita sobe a revisão (`cafe:rev`) e dispara um push para as extensões (seção 13). O site confere `GET /api/rev` a cada **10 s com a aba visível** e ao voltar o foco, e só baixa o histórico quando a revisão mudou; abas do mesmo navegador se avisam na hora, e a extensão repassa os pushes para elas. O botão **“atualizado HH:MM”** no cabeçalho força uma busca.

### Onde cada coisa vive

| Camada | Arquivo |
| --- | --- |
| API REST (feitas) | `app/api/entries/route.ts` |
| API REST (xícaras e notas) | `app/api/cups/route.ts` |
| Helpers das rotas (CORS, validação) | `lib/api.ts` |
| Regra de persistência (Redis → arquivo → nenhum), genérica para as duas coleções | `lib/store.ts` |
| Cliente Redis (só `fetch`, com pipeline) | `lib/redis.ts` |
| Agregações: nota por feita, ranking, períodos | `lib/stats.ts` |
| Estado, avisos, gráficos, ações | `components/CoffeeApp.tsx` |
| "Tomei um café", meta, nota e quem tomou | `components/CupsCard.tsx` |
| Ranking (melhor café, mais feitas, por período) | `components/RankingCard.tsx` |
| Fallback de navegador + preferências | `lib/client-store.ts` |
| Formatação de datas/horas ("há 2 h") | `lib/format.ts` |
| Testes (`npm test`) | `tests/*.test.ts` |

---

## 5. "Ele é completo?"

**Para o uso que você descreveu — registrar a feita, avisar e mostrar histórico com gráficos — sim, está completo e funcionando em produção.** Build, lint e testes de fluxo (registrar, desfazer, aviso, fallback offline, popup da extensão) passaram.

O que **já está pronto**:
- registrar em 1 clique + horário manual retroativo
- aviso interno e notificação na extensão
- último café, hoje, histórico de 60 dias, exclusão com desfazer
- 2 gráficos + 4 métricas + exportação CSV
- xícaras por pessoa, nota do café por feita, meta diária e ranking (v1.7)
- histórico compartilhado (Redis) **ou** local, com aviso claro na tela
- API com CORS para a extensão
- extensão Chrome/Edge/Firefox com badge e notificação
- deploy na Vercel e README de instalação

O que **não tem** (e não estava no pedido):
| Lacuna | Impacto | Esforço para adicionar |
| --- | --- | --- |
| Login / controle de acesso | quem tem o link registra e vê tudo | médio (NextAuth, Clerk ou token na URL) |
| Contas por pessoa | "quem" é só um nome digitado, sem validação | médio (junto com o login) |
| Notificação fora do navegador (WhatsApp/Slack/e-mail) | o aviso só aparece com o site/aba aberta | médio (cron da Vercel + webhook) |
| Testes de interface (os testes atuais cobrem a lógica, não o React) | regressão visual só se vê na mão | médio |
| PWA instalável / offline de verdade | hoje funciona offline só em modo localStorage | baixo/médio |
| Edição de registros (hoje só criar/excluir) | pequeno incômodo | baixo |
| Tipos de café, rodízio de "quem faz o próximo" | “nice to have” | baixo |

Ou seja: **MVP de produção completo para uma equipe pequena**. As três lacunas que valem investir, se o uso crescer, são **login**, **aviso por WhatsApp/Slack** e **testes**.

---

## 6. Checklist pós-deploy

- [ ] Variáveis `UPSTASH_REDIS_REST_URL` e `UPSTASH_REDIS_REST_TOKEN` criadas e **Redeploy** feito
- [ ] Selo no topo do site mostrando **"compartilhado"** (e não "só neste navegador")
- [ ] Registrar 1 café de teste e conferir que aparece em outro navegador/celular
- [ ] Instalar a extensão, colar a URL em ⚙ e clicar em **Testar conexão**
- [ ] Testar o aviso: nas opções, coloque 1h e veja a notificação (ou registre um café com horário de 2h atrás)

---

## 7. Diagnóstico: "registrei o café e não aparece"

Abra no navegador:

```
https://SEU-SITE.vercel.app/api/health
```

O retorno mostra (sem expor token):

| Campo | O que significa |
| --- | --- |
| `storage` | `redis` (compartilhado), `file` (dev) ou `none` (modo local no navegador) |
| `detectedUrlVar` | qual variável de ambiente o app encontrou (ex.: `KV_REST_API_URL`, `STORAGE_URL`) |
| `host` | host do banco (ex.: `xxx.upstash.io`) |
| `roundTrip` | `true` = o banco aceitou **escrita e leitura** |
| `total` | quantos registros existem na chave `cafe:entries` |
| `recent` | os 3 últimos registros gravados |
| `visibleToApp` | quantos o app consegue ler pelo caminho normal |
| `error` | mensagem de erro do Redis, se houver |

Leitura do resultado:

- `storage: "none"` → as variáveis não existem no deploy atual. Faça **Redeploy**.
- `roundTrip: false` ou `error` com 401/403 → token errado (ou é o `..._READ_ONLY_TOKEN`).
- `total > 0` mas `visibleToApp: 0` → dados gravados com chave/filtro diferentes.
- `total: 0` → o POST não está chegando ao banco; teste manualmente:

```bash
curl -X POST https://SEU-SITE.vercel.app/api/entries \
  -H 'Content-Type: application/json' -d '{"who":"teste"}'

curl -s "https://SEU-SITE.vercel.app/api/entries?days=1"
```

### Por que a extensão não notifica

A notificação só dispara quando **existe um café de hoje** e o intervalo configurado passou. Sem dados (`total: 0`), não há o que avisar. Para testar o aviso em si: abra as opções da extensão → **Testar notificação**.

### Quando a notificação aparece (e quando não)

A notificação **não** é um alarme de relógio: ela depende de três condições ao mesmo tempo.

1. existe **um café registrado hoje** (`total > 0` e o último é de hoje);
2. já passou o **intervalo** configurado nas opções (padrão 3h) desde esse café;
3. a extensão está instalada e o navegador permite notificações.

Ou seja: logo depois de registrar um café, **não há nada para avisar** — é o comportamento correto. A conferência roda a cada 5 minutos (alarm) e também quando você abre o popup (o badge do ícone atualiza na hora).

Para validar rapidamente:

- **Testar o canal**: opções da extensão → **Testar notificação**.
- **Testar a regra**: opções → “Avisar depois de” → **1 hora**; registre um café com “Outro horário” 2 horas atrás e não registre mais nada. Em até 5 minutos a notificação chega.
- Se nada aparecer: verifique permissão de notificação do navegador e o **“Não perturbe”** do sistema operacional.

---

## 8. Avisos da extensão (v1.2)

| Aviso | Quando dispara | Padrão |
| --- | --- | --- |
| **Primeiro café do dia** | ninguém registrou café hoje e já passou do horário configurado | a partir das 8h |
| **Intervalo (manhã)** | último café de hoje passou do intervalo | 3 h (antes das 13h) |
| **Intervalo (tarde)** | idem, com intervalo maior | 4 h (a partir das 13h) |
| **Colega fez café** | alguém com nome diferente do seu registrou um café novo | ligado |
| **Confirmação** | você registrou pelo botão da notificação | — |

- O ícone/badge é atualizado a cada **2 minutos** (configurável: 1 / 2 / 5).
- Notificações de lembrete e de primeiro café têm o botão **"☕ Registrar café agora"**, que registra sem abrir o site.
- O popup ganhou a seção **"Equipe hoje"**: ex. `Amadeu 2 · Lucas 1`.
- O site mostra o mesmo em pílulas **"quem fez"** na aba Hoje.

### Requisitos para o aviso de colega funcionar

1. Quem registra precisa ter o **nome preenchido** (site ou opções da extensão).
2. Cada colega precisa da extensão instalada, com o **mesmo endereço do site** e o **próprio nome** configurado (para não receber aviso do próprio café).
3. "Avisar quando um colega registrar café" ligado.

> Desde a 1.9 o aviso chega na hora no Chrome e no Edge (push, seção 13). No Firefox a verificação é por consulta ao servidor, a cada minuto.

---

## 9. Registrar sem abrir nada (v1.3)

Três formas de gravar um café, além do botão do popup:

| Forma | Como usar |
| --- | --- |
| **Clique no ícone** | Opções → “Clique no ícone da extensão” → **Registrar café na hora**. Um clique grava e mostra a confirmação. |
| **Menu do botão direito** no ícone | ☕ Registrar café agora · Abrir painel · Configurar |
| **Atalho de teclado** | `Alt+Shift+C` registra · `Alt+Shift+P` abre o painel |

- Atalhos podem ser trocados em `chrome://extensions/shortcuts` (Chrome/Edge) ou `about:addons` → engrenagem → **Gerenciar atalhos** (Firefox).
- Com o clique no ícone em modo “registrar”, o painel continua acessível pelo botão direito → **Abrir painel** (ou `Alt+Shift+P`).
- Toda gravação mostra a notificação **“Café registrado ☕ — Feita registrada às HH:MM — Seu Nome”** como confirmação.

---

## 10. Nome do usuário (v1.4)

O nome é o que permite o aviso "**Amadeu fez café**" e a lista "quem fez". Para ninguém esquecer:

- **Extensão:** na primeira abertura aparece o bloco **"Como você quer aparecer?"** com campo e botão *Salvar nome*. Se tentar registrar sem nome, a extensão pede o nome em vez de gravar em branco.
- **Site:** o campo ao lado do selo fica destacado (anel laranja) e aparece o aviso **"Coloque seu nome"**. O registro continua permitido, mas o café não será identificado na atividade da equipe.
- O nome fica salvo por pessoa (storage.local da extensão e localStorage do site).

### Design do popup (v1.9)

Repaginado: menos caixas, uma leitura principal e tudo ao vivo.

- **Anel do café:** enche conforme o café envelhece em relação ao lembrete
  (manhã ou tarde). Verde até a metade, âmbar depois e vermelho quando é hora
  de passar outro; no centro, há quanto tempo. Ao lado, a hora da feita, quem
  fez, a nota e a sugestão de rodízio ("Próximo a passar: Caio").
- **Dois botões lado a lado:** "Fiz café" (cheio) e "Tomei um café". A
  pergunta "como estava o café?" aparece como folha presa ao rodapé, sem
  empurrar o resto.
- **Números do dia:** feitas, xícaras, suas (com medidor da meta) e nota.
- **Abas:** "Cafés de hoje" em linha do tempo (4 itens e "ver todos") e
  "Equipe" com avatar, quem fez e quem tomou (4 pessoas e "+ N").
- **Selo no topo:** "ao vivo" (push), "a cada 1 min" (sem push) ou "sem
  conexão". Quando chega um café de outra pessoa com o painel aberto, aparece
  "Ana acabou de passar café ☕".
- **Primeiro uso:** se o endereço não veio no pacote, o painel pede e oferece o
  site aberto em alguma aba. Depois pede o nome, com os nomes do histórico
  como sugestão (a lista some enquanto isso, para caber).

| Estado | Altura |
| --- | --- |
| normal | ≈ 590 px |
| aba Equipe | ≈ 593 px |
| com "como estava o café?" | ≈ 590 px (folha sobreposta) |
| pedindo o nome | ≈ 541 px |

### Design do popup (v1.8.1)

O Chrome limita o popup a **600 px de altura**; acima disso aparece uma rolagem
interna. A 1.8.1 reorganizou o popup para o estado comum caber nesse limite:

- **Bloco escuro:** hora, "há quanto tempo · quem · ★ nota" numa linha só e a
  sugestão de rodízio como pílula ("Próximo café: Caio").
- **Dois botões, uma hierarquia:** "Registrar café agora" (cheio) e "Tomei um
  café" (contorno azul), mesma largura e raio.
- **Equipe hoje:** uma linha por pessoa com `fez · tomou` (ícones de xícara e
  caneca), 4 linhas e "+ N pessoas".
- **Cafés de hoje:** 3 itens com xícaras e nota por feita; "ver todos (N)".
- **Modo escuro** automático (`prefers-color-scheme`); todas as cores são
  variáveis em `popup.css`, e o texto sobre o topo e o bloco escuro usa
  `--on-dark`, que não muda de tema.
- **Esqueleto** nas listas enquanto os dados não chegam.

| Estado | Altura |
| --- | --- |
| normal, sem lembrete | ≈ 600 px |
| normal, com lembrete ativo | ≈ 655 px |
| com "como estava o café?" | ≈ 740 px |

### Design do popup (v1.6)

Sistema de espaçamento em múltiplos de 4 px (`4 / 8 / 12 / 16 / 20 / 24`), raios padronizados
(10 para controles, 14 para cartões, 18 para o bloco do último café) e largura de 372 px.

- **Hierarquia:** último café (bloco escuro) → lembrete → botão principal → métricas → equipe → lista.
- **Métricas** viraram um único cartão dividido por linhas (menos caixas competindo).
- **Equipe hoje** em *chips* (`Ana 2`, `Rafa 1`) em vez de texto corrido.
- **Lista** sem bordas por item: apenas separadores finos.
- O cartão **"Cafés de hoje" desaparece** quando não há registros.
- O erro só aparece após uma tentativa e é limpo ao reabrir o popup.

---

## 11. Xícaras e notas: "como estava o café?" (v1.7)

Até a 1.6 o app só sabia **quando** o café foi feito. Agora ele também sabe
**quanto cada pessoa tomou** e **se o café estava bom** naquele período.

### Modelo

| Coisa | Tipo | Onde | O que guarda |
| --- | --- | --- | --- |
| Feita | `CoffeeEntry` | `cafe:entries` / `data/entries.json` | `id`, `ts`, `who` (quem fez) |
| Xícara | `CupEntry` | `cafe:cups` / `data/cups.json` | `id`, `ts`, `who` (quem tomou), `brewId`, `rating` 1–5 |

A ligação xícara → feita é feita **na hora do registro**: a feita ativa é a
última registrada até aquele instante, desde que tenha no máximo 12 h
(`activeBrewAt` em `lib/stats.ts`). O site manda o `brewId` que calculou; a
extensão deixa o servidor resolver (`POST /api/cups` sem `brewId`).

### Fluxo

1. **Tomei um café** (site, popup, `Alt+Shift+T` ou botão direito) → `POST /api/cups { who }`.
2. O app pergunta **"Como estava o café?"** com 5 estrelas (no popup/site) ou
   com os botões 👍 (nota 4) / 👎 (nota 2) na notificação. A pergunta fica
   disponível por 30 min; dá para mudar a nota depois clicando na xícara no site.
3. `PATCH /api/cups?id=... { rating }` grava a nota (ou `null` para remover).
4. A nota aparece na feita correspondente (lista de hoje, último café do popup),
   na média do dia, no ranking de baristas e na tabela por período.

### Leitura dos números

- **Nota do café (hoje)**: média das xícaras avaliadas do dia.
- **Quem faz o melhor café**: média das notas das xícaras que saíram das feitas
  de cada pessoa, últimos 30 dias, mínimo de 3 avaliações (`MIN_RATINGS_FOR_RANKING`).
- **Por período do dia**: classifica pela hora da **feita** (manhã < 12h,
  almoço 12–14h, tarde 14–18h, noite), não pela hora da xícara — a pergunta é
  "o café passado de tarde é pior?".
- **Meta diária**: preferência local (site: `localStorage`; extensão:
  `storage.local`), não vai para o servidor.

### Compatibilidade

- Extensão 1.7 com site antigo: o `GET` não traz `cups`, então o botão
  "Tomei um café" e as métricas de xícaras somem sozinhos.
- Site 1.7 com extensão antiga: continua funcionando; a extensão só não vê as xícaras.
- Modo local (sem Redis): xícaras ficam no navegador e são importadas junto com
  as feitas quando o banco é conectado (mantendo o vínculo).

---

## 12. Rodízio e frescor (v1.8)

Duas leituras novas, calculadas em `lib/stats.ts` a partir das mesmas feitas e
xícaras dos últimos 30 dias:

| Cartão | Conta | Onde aparece |
| --- | --- | --- |
| **Quem faz o próximo?** | `dívida = xícaras tomadas − feitas × (xícaras por feita no período)`. Maior dívida primeiro; empate para quem fez café há mais tempo (nunca ter feito conta como "há mais tempo"). | cartão no site, linha abaixo de "Registrar café agora" e `Próximo café: …` no popup |
| **Café fresco vale mais?** | nota média das xícaras por idade do café (`xícara.ts − feita.ts`) em 4 faixas; a conclusão aponta a primeira faixa com ≥ 3 notas cuja média cai ≥ 0,5 em relação à faixa fresca | cartão no site e "Café atual tem 1h40 · nessa idade a nota costuma ser 2,9" em "Tomei um café" |

Nomes são comparados sem caixa e sem espaços nas pontas ("Ana" e "ana " são a
mesma pessoa). Quem nunca registrou xícara nem feita com nome não entra.

## 13. Ao vivo e conexão automática (v1.9)

### Ao vivo: do clique ao ícone dos colegas

```
alguém registra (site, extensão ou curl)
   │
   ▼
POST /api/entries ──► Redis: ZADD + INCR cafe:rev   (uma ida, pipeline)
   │
   └─ after(): push vazio, assinado com VAPID, para cada inscrição em cafe:push
                 │
                 ▼  (FCM no Chrome, WNS no Edge)
        service worker da extensão acorda
                 │
                 ├─ GET /api/entries?days=30&cups=1  → snapshot em storage.local
                 ├─ ícone, título e "Ana passou café ☕"
                 ├─ popup aberto se redesenha (storage.onChanged)
                 └─ abas do site recebem "changed" pela ponte e recarregam
```

- **Push vazio:** o servidor não manda dados no push, só "mudou algo". Assim
  não precisa da criptografia de conteúdo (RFC 8291) e a inscrição guardada é
  só o endpoint. Implementação sem dependências em `lib/webpush.ts`.
- **Chaves VAPID:** `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` se existirem; senão,
  geradas uma vez e guardadas em `cafe:vapid` (`SET NX`, a primeira instância
  vence).
- **Inscrições:** hash `cafe:push` (endpoint → `{ who, browser, at }`), até 200.
  Só endpoints dos serviços conhecidos (Google, Microsoft, Mozilla, Apple) são
  aceitos, para o site não virar disparador de requisições. Respostas 404/410
  apagam a inscrição. A extensão renova a inscrição a cada 12 h ou quando
  muda de site ou de nome.
- **Primeira vez no Chrome:** o registro no serviço de push leva ~30 s num
  perfil novo. Enquanto isso o selo mostra "a cada 1 min"; a extensão tenta
  de novo a cada despertar do worker.
- **Sem push** (Firefox, Chromium sem os serviços do Google, Brave com push
  desligado): o alarme de 1 min lê `GET /api/rev` (um `GET` no Redis) e só baixa
  o histórico quando a revisão muda. Com o painel aberto, a conferência é a
  cada 10 s.
- **Custo no Redis:** cada escrita custa um `HGETALL` a mais (lista de
  inscrições); cada push custa uma leitura por navegador. O site, que antes
  baixava tudo a cada 20 s, agora lê um número a cada 10 s.

### Ponte site ↔ extensão (mesmo navegador)

`bridge.js` é registrado com `scripting.registerContentScripts` só para o
endereço configurado (e injetado nas abas que já estavam abertas). Fala com a
página por `window.postMessage` (mesma origem) e com a extensão por mensagens:

| De → para | Mensagem | Efeito |
| --- | --- | --- |
| site → extensão | `hello { name }` | a extensão sem nome adota o do site; responde nome, versão e se está ao vivo |
| site → extensão | `changed` | a extensão busca na hora (ícone em ~0,2 s) e avisa as outras abas |
| site → extensão | `name { name }` | nome trocado no site vale na extensão |
| extensão → site | `hello`, `changed { rev }`, `name` | o site mostra "ao vivo"/"conectada", recarrega se a revisão mudou e adota o nome |

Entre abas do próprio site, `BroadcastChannel("cafe-da-firma")`.

### Conexão automática

1. **Zip já conectado:** `GET /api/extension?browser=chrome|firefox` pega o zip
   de `public/` e acrescenta `config.json` com `{ "baseUrl": "<este site>" }`
   (`lib/zip.ts`, sem recompactar). Na instalação, o background lê esse
   arquivo e grava o endereço.
2. **Site aberto numa aba:** sem endereço, o painel procura uma aba com o
   título "Café da Firma" e oferece "Conectar a este site".
3. **Nome:** vem do site pela ponte ou dos chips com os nomes do histórico.
4. **Configurações** salvam sozinhas e mostram "conectado", o resumo dos dados
   e o estado do modo ao vivo (com "Tentar de novo" se o push falhou).

### Testado

- Unitários: assinatura VAPID (verificada com a chave pública), lista de
  serviços aceitos, zip (inclusive com `unzip -t`), revisão e disparo com
  inscrição vencida (`tests/webpush`, `tests/zip`, `tests/realtime`).
- Navegador real (Google Chrome 157, perfil novo): extensão instalada a partir
  do zip baixado do site entrou conectada; push ativo com endpoint
  `fcm.googleapis.com`; café registrado por fora apareceu no ícone em 1,5 s e
  no painel aberto em 1 a 3 s; clique no site atualizou o ícone em 0,2 s; o
  site adotou o nome da extensão e mostrou "ao vivo".

### Repositório

Código, issues e changelog: <https://github.com/Amad3eu/cafedafirma>.
