# Publicação nas lojas — textos e checklist

Arquivos prontos:

| Arquivo | Uso |
| --- | --- |
| `screenshot-1-1280x800.png` | 1ª captura (registro em 1 clique) |
| `screenshot-2-1280x800.png` | 2ª captura (avisos inteligentes) |
| `screenshot-3-1280x800.png` | 3ª captura (site + histórico da equipe) |
| `../public/extensao-cafe-chrome.zip` | envio para Chrome Web Store e Edge Add-ons |
| `../public/extensao-cafe-firefox.zip` | envio para Firefox AMO |

---

## Nome, descrição e categoria

**Nome (45 caracteres máx.):**
```
Café da Firma — registro de café
```

**Descrição curta (132 caracteres máx. no Chrome):**
```
Registre a feita do café em 1 clique, conte suas xícaras e avalie o café. Avisa quando passar do intervalo e mostra quem fez café hoje.
```

**Descrição longa:**
```
Café da Firma é o jeito mais rápido de registrar as feitas de café da equipe.

Um clique no ícone do navegador grava o horário — sem abrir aba, sem planilha e sem esquecer de anotar.

O QUE ELE FAZ
• Registro em 1 clique (clique no ícone, botão do popup, menu do botão direito ou Alt+Shift+C)
• "Tomei um café": conte suas xícaras do dia (Alt+Shift+T) e dê a nota do café — 1 a 5 estrelas, ou 👍/👎 direto na notificação
• Contador do dia, há quanto tempo foi o último café, nota do café e quem já fez (e tomou) hoje
• Meta diária de xícaras, com aviso discreto ao passar
• Aviso quando o intervalo passa, com botão “Registrar café agora” na própria notificação
• Lembrete do primeiro café do dia
• Aviso quando um colega registra café (ex.: “Amadeu fez café”)
• Intervalos separados para manhã e tarde
• Tudo sincronizado com o site Café da Firma, com histórico, gráficos e ranking de quem faz o melhor café

PRIVACIDADE
Não coleta dados pessoais, não usa rastreamento, anúncios ou analytics de terceiros. As preferências ficam no seu navegador e apenas os registros de café que você cria são enviados ao endereço do site que você configurar.
Política completa: https://cafedafirma.vercel.app/privacidade
Código aberto: https://github.com/Amad3eu/cafedafirma

CONFIGURAÇÃO
Na primeira vez, abra as opções da extensão e informe o endereço do seu Café da Firma (ex.: https://cafedafirma.vercel.app) e o seu nome.
```

**Categoria:** Productivity (Chrome/Edge) · Alarme e produtividade (Firefox)

**Idioma principal:** Português (Brasil)

**Site / suporte:** https://cafedafirma.vercel.app — https://cafedafirma.vercel.app/privacidade

---

## Justificativa das permissões (o formulário pede)

| Permissão | Justificativa para colar |
| --- | --- |
| `storage` | Guarda as preferências do usuário (endereço do site, nome, intervalos) e o controle dos avisos já enviados. |
| `notifications` | Envia avisos locais de intervalo, primeiro café do dia, atividade da equipe e a pergunta "como estava o café?" (com botões de nota) depois de registrar uma xícara. |
| `alarms` | Agenda a verificação periódica (a cada 1–5 minutos) usada pelos avisos; o navegador não permite timers longos em segundo plano sem esse alarme. |
| `contextMenus` | Oferece “Fiz café agora / Tomei um café / Abrir painel / Configurações” no botão direito do ícone. |
| `scripting` | Registra um content script apenas nas páginas do endereço do Café da Firma configurado pelo usuário, para o site e a extensão do mesmo navegador se avisarem quando um café é registrado e usarem o mesmo nome. Nenhuma outra página recebe script. |
| `host_permissions` (http/https) | O endereço do servidor do Café da Firma é definido pelo próprio usuário (ou vem no pacote baixado do site), por isso o escopo é amplo. A extensão só faz requisições HTTP para esse endereço (`/api/entries`, `/api/cups`, `/api/rev` e `/api/push`); só injeta script nas páginas dele. Na primeira configuração, lê os títulos das abas abertas para sugerir o endereço, sem enviar nada. |
| Push (`notifications` + service worker) | Modo ao vivo: o servidor da equipe manda um push vazio quando alguém registra um café, e a extensão busca os dados. A inscrição enviada ao servidor contém só o endpoint do serviço de push, o nome configurado e o tipo de navegador. |

**Single purpose (Chrome):**
```
Registrar e acompanhar as feitas, as xícaras e a nota do café da equipe em um clique.
```

**Remote code:** nenhum código remoto é baixado ou executado (Use of remote code = No).

---

## Checklist de envio

### Chrome Web Store
- [ ] Conta de desenvolvedor (taxa única de US$ 5)
- [ ] `extensao-cafe-chrome.zip` (manifest na raiz)
- [ ] 3 screenshots 1280×800
- [ ] Ícone 128×128 (já está no zip)
- [ ] Descrições curta e longa + justificativa de permissões
- [ ] Privacy policy URL: `https://cafedafirma.vercel.app/privacidade`
- [ ] Visibilidade: **Unlisted** (só por link) ou **Private** (e-mails/domínio da empresa)

### Microsoft Edge Add-ons
- [ ] Mesmo zip do Chrome · gratuito · mesmos textos e screenshots

### Firefox (AMO)
- [ ] `extensao-cafe-firefox.zip`
- [ ] Trocar `browser_specific_settings.gecko.id` (`cafe-da-firma@extensao.local`) por um id próprio, ex.: `cafe-da-firma@seudominio.com`
- [ ] Screenshots 1280×800 e descrições
- [ ] Data collection: “none” (já declarado no manifest)
- [ ] Versão listada ou “On your own” (não listado)

---

## Depois de publicar

1. Divulgue o link da loja para a equipe e peça para preencherem **o próprio nome** nas opções.
2. Sempre que atualizar a extensão, suba a `version` no `manifest.json` e rode `npm run build:ext`.
