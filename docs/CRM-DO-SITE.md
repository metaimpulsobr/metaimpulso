# CRM do site (área /crm)

Todo lead do diagnóstico (e o Raio-X que ele fez) fica guardado no próprio site e aparece em **https://www.metaimpulso.com.br/crm**, uma área fechada com **login pelo Google**. Só entra quem estiver na lista de e-mails autorizados.

O CRM tem cinco telas (menu à esquerda no computador, barra embaixo no celular):

- **Painel:** leads dos últimos 30 dias, negócios em andamento (com valor estimado somado), reuniões agendadas, ganhos e taxa de conversão, ações atrasadas, "Precisa de atenção" (atrasadas, de hoje e leads de prioridade alta sem contato), funil por etapa e origem dos leads.
- **Leads:** tabela com busca, filtros (situação, etapa, prioridade) e ordenação por qualquer coluna.
- **Funil:** quadro com uma coluna por etapa; arraste o cartão para mudar a etapa.
- **Agenda:** próximas ações agrupadas em Atrasadas, Hoje, Próximos 7 dias, Mais adiante e Sem próxima ação.
- **Desempenho do site:** visitantes, páginas vistas, páginas mais vistas, de onde vêm as visitas, aparelho e país (Vercel Web Analytics); leads do site no período e % de visitantes que viraram lead; cliques, aparições, CTR e posição média no Google, buscas e páginas (Search Console). Períodos de 7, 28 e 90 dias, com comparação com o período anterior. Precisa da configuração da seção "Desempenho do site" abaixo.

Além dos leads do site, o CRM guarda as empresas da **prospecção ativa** (botão **Importar lista**, ver abaixo). Elas aparecem com a marca "Prospecção ativa", ficam fora dos números de "leads do site" no Painel e podem ser filtradas na tabela (Site e prospecção / Só leads do site / Só prospecção ativa).

Ao clicar num lead abre a ficha: WhatsApp, ligar, e-mail e copiar telefone; etapa do funil com um clique (Ganho, Perdido com motivo, Opt-out); próximo passo com data (atalhos Hoje, Amanhã, Em 3 dias, Em 1 semana) e **valor estimado (R$/mês)**; aba **Atividade** com anotações e histórico de mudanças de etapa; aba **Detalhes** com Raio-X do site, qualificação e origem; exclusão a pedido do titular (LGPD). **Exportar planilha** baixa todos os leads com anotações. `Esc` fecha a ficha.

Onde os dados ficam: no **Upstash Redis**, o armazenamento que a Vercel oferece em **Storage**. Não usa Supabase. O plano gratuito atende com folga o volume de leads de um site.

---

## Configurar (uma vez só, cerca de 20 min)

### 1. Ligar o armazenamento na Vercel (3 min)

1. https://vercel.com → projeto **metaimpulso** → menu **Storage**.
2. **Create Database** → escolha **Upstash** (Redis) → **Continue**.
3. **Região:** **São Paulo (sa-east-1)**, se aparecer. Senão, a mais próxima. **Plano:** Free.
4. Dê o nome **leads-meta-impulso** → **Create**.
5. Na tela seguinte, **conecte ao projeto metaimpulso** (ambientes **Production** e **Preview**). Deixe o "prefixo" das variáveis **em branco**.
6. Confira em **Settings → Environment Variables**: devem ter aparecido `KV_REST_API_URL` e `KV_REST_API_TOKEN`.

Se a loja criada for a **"Redis"** (Redis Cloud) em vez do Upstash, também funciona: ela cria só `REDIS_URL`, e o código aceita. É o que está em uso desde 05/12/2026 (loja conectada ao projeto, Production e Preview).

### 2. Criar o login com Google (10 min)

1. https://console.cloud.google.com, no mesmo projeto da chave do PageSpeed (ou crie um, ex.: "Meta Impulso Site").
2. Menu **APIs e serviços → Tela de consentimento OAuth** (ou **Google Auth Platform**):
   - Tipo de usuário: **Externo** → Criar.
   - Nome do app: **Meta Impulso CRM** · e-mail de suporte: o seu · e-mail do desenvolvedor: o seu → Salvar.
   - Em **Público / Usuários de teste**, adicione os e-mails que vão usar o CRM (ex.: metaimpulsobr@gmail.com). Com o app "Em teste", só esses e-mails conseguem entrar. É o que queremos.
3. **APIs e serviços → Credenciais → Criar credenciais → ID do cliente OAuth**:
   - Tipo de aplicativo: **Aplicativo da Web** · nome: **CRM do site**.
   - **Origens JavaScript autorizadas** → adicione `https://www.metaimpulso.com.br` e `https://metaimpulso.com.br`.
   - Deixe "URIs de redirecionamento" vazio → **Criar**.
4. Copie o **ID do cliente**. Ele termina com `.apps.googleusercontent.com`. Não precisa da "chave secreta".

### 3. Variáveis na Vercel (3 min)

Em **Settings → Environment Variables → Add**, marque **Production**:

| Key | Value |
|---|---|
| `VITE_GOOGLE_CLIENT_ID` | o ID do cliente copiado no passo 2 |
| `CRM_ALLOWED_EMAILS` | os e-mails autorizados, separados por vírgula (ex.: `metaimpulsobr@gmail.com`) |

### 4. Publicar

**Deployments** → três pontinhos no primeiro da lista → **Redeploy**. Espere aparecer **Ready**.

### 5. Testar

1. Abra https://www.metaimpulso.com.br/#contato e faça o diagnóstico com dados de teste.
2. Abra https://www.metaimpulso.com.br/crm → **Fazer login com o Google** → o lead de teste aparece na lista.
3. Exclua o lead de teste (botão no fim da ficha).

Se a tela do /crm mostrar **"Falta configurar na Vercel"**, ela lista exatamente qual item ficou faltando.

---

## Dia a dia

- **Responder primeiro os leads "Alta"** (meta: em até 5 min no horário comercial), depois "Média" (mesmo dia) e "Baixa" (até 24 h).
- Ao falar com o lead, mude a etapa e escreva a próxima ação com data.
- Toda segunda-feira, olhe as próximas ações em vermelho (atrasadas).
- Para relatório ou backup: **Exportar planilha** e importe no Google Planilhas (**Arquivo → Importar → Upload**; separador: ponto e vírgula).

## Importar lista de prospecção

1. No `/crm`, clique em **Importar lista** (no topo).
2. Dê um nome à lista (ex.: "Sem site (Brasil) · dez/2026") e escolha o arquivo:
   - **JSON** gerado na prospecção (ex.: `D:\META IMPULSO\Prospeccao\prospeccao-sem-site-crm-2026-12-05.json`, 164 empresas), ou
   - **CSV** salvo do Excel/Google Planilhas, com a 1ª linha de títulos: Empresa, Telefone, Segmento, Região, UF, Prioridade, Próximo toque, Achados, Mensagem 1, Fonte, Observações. A planilha de prospecção já tem essas colunas: **Arquivo → Salvar como → CSV**.
3. Confira a contagem e clique em **Importar**. Máximo de 500 por vez.

Cada empresa entra na etapa **Novo**, com a próxima ação "Enviar a Mensagem 1 pelo WhatsApp" na data do toque. Telefone que já está no CRM é ignorado, então dá para importar de novo sem duplicar. Na ficha aparecem os achados, a Mensagem 1 (botão copiar) e a fonte do contato. O botão **WhatsApp** abre a conversa com a mensagem pronta: revise e envie **uma por vez** (sem disparo em massa). Pedido para não receber mais → **Opt-out** na hora. Pedido de exclusão → botão de excluir no fim da ficha.

## Conferir as empresas no Google

Os dados da prospecção vêm de um guia e envelhecem: nota, número de avaliações e, principalmente, se a empresa já ganhou um site ou cardápio online. Antes da 1ª mensagem, confira:

- **Abrir no Google** (na ficha, seção "Conferência no Google", e na Agenda, ícone de mapa): abre a empresa no Google Maps. A planilha exportada também traz esse link (coluna "Google (perfil da empresa)").
- **Resultado da conferência:** marque **Confere**, **Já tem site**, **Dados diferentes** ou **Fechou / não existe**. Fica registrado no histórico, e a tabela tem o filtro **Conferência** (ex.: "Ainda não conferidas").
- Se a empresa **já tem site**, não ofereça "site novo": ajuste a mensagem para melhorias (velocidade, WhatsApp, Google) ou mova para Perdido.
- **Conferir automaticamente** (opcional): o CRM busca a empresa no Google e mostra lado a lado o que está no CRM e o que o Google mostra hoje (telefone, site, nota, avaliações, endereço, se fechou), em vermelho o que mudou. Depois da 1ª conferência, o link passa a apontar para o perfil exato.

Para ligar a conferência automática (10 min):

1. https://console.cloud.google.com, no mesmo projeto do login do CRM → **APIs e serviços → Biblioteca** → ative **Places API (New)**. Exige conta de faturamento no projeto.
2. **APIs e serviços → Credenciais → Criar credenciais → Chave de API**. Em **Restrições da API**, deixe só **Places API (New)**.
3. Em **Faturamento → Orçamentos e alertas**, crie um alerta baixo (ex.: R$ 20). Cada conferência é uma busca paga; a cota gratuita mensal do Google costuma cobrir algumas centenas de conferências [H, confira a tabela de preços atual].
4. Na Vercel: `GOOGLE_PLACES_API_KEY` = a chave (Production) → **Redeploy**.

Sem a chave, o botão automático não aparece. O link e a marcação manual funcionam normalmente.

## Desempenho do site (configurar uma vez, cerca de 15 min)

A aba funciona com as duas fontes ou só com uma. Enquanto faltar alguma, a própria tela mostra os passos. Os números ficam guardados por 1 hora; **Atualizar agora** busca de novo.

### Visitas (Vercel Web Analytics)

1. https://vercel.com → foto no canto → **Account Settings → Tokens → Create Token**. Nome: "CRM metricas"; escopo: o time da Meta Impulso; validade: 1 ano (anote a data para renovar).
2. Projeto **metaimpulso → Settings → Environment Variables → Add**: `VERCEL_ANALYTICS_TOKEN` = o token (marque **Production**).
3. **Deployments → Redeploy**.

No plano gratuito (Hobby), a Vercel libera visitas e páginas, mas **não** os eventos personalizados (clique no WhatsApp, início do quiz). Por isso, a conversão é calculada pelos leads que chegaram ao CRM. Se o plano mudar para Pro, dá para incluir os eventos.

### Posição no Google (Search Console)

1. https://console.cloud.google.com, no mesmo projeto do login do CRM → **APIs e serviços → Biblioteca** → ative **Google Search Console API**.
2. **IAM e administrador → Contas de serviço → Criar conta de serviço** (nome: `crm-search-console`, sem papéis) → abra a conta → **Chaves → Adicionar chave → JSON**. Um arquivo é baixado. Guarde-o fora do repositório e **não** suba esse arquivo no Notion nem no Git.
3. https://search.google.com/search-console → propriedade **metaimpulso.com.br** → **Configurações → Usuários e permissões → Adicionar usuário** → e-mail da conta de serviço (termina em `.iam.gserviceaccount.com`), permissão **Restrita**.
4. Na Vercel: `GSC_SERVICE_ACCOUNT_JSON` = o conteúdo inteiro do arquivo JSON (Production) → **Redeploy**.

Opcional: `GSC_SITE` (padrão `sc-domain:metaimpulso.com.br`), `VERCEL_ANALYTICS_PROJECT` e `VERCEL_ANALYTICS_TEAM` (padrão: projeto metaimpulso do time da Meta Impulso).

O Google mostra os números com 2 a 3 dias de atraso. Posição média: quanto menor, melhor (1 = primeiro resultado). As buscas aparecem conforme o Google exibe o site. Com pouco tráfego, a lista fica curta (o Google omite buscas raras por privacidade).

## Para adicionar ou remover alguém

Edite `CRM_ALLOWED_EMAILS` na Vercel e faça **Redeploy**. Quem sai da lista perde o acesso na hora, mesmo com a sessão aberta. Se o app do Google estiver "Em teste", adicione a pessoa também como usuário de teste.

## Opcional: também mandar para uma planilha Google

O CRM não precisa disso. Se quiser uma cópia automática numa planilha (com e-mail de aviso a cada lead), siga [RECEBER-LEADS-GOOGLE-SHEETS.md](RECEBER-LEADS-GOOGLE-SHEETS.md). Os dois funcionam juntos.

## Segurança e LGPD (para quem for mexer no código)

- Login: o token do Google é conferido pelo próprio Google (`tokeninfo`), com checagem do app (`aud`), validade, e-mail verificado e lista de autorizados.
- Sessão: cookie assinado, `HttpOnly`, `Secure`, `SameSite=Strict`, válido só em `/api/crm`, por 12 h.
- Toda alteração só é aceita vinda do próprio site.
- A planilha exportada neutraliza fórmulas maliciosas escondidas em campos.
- `/crm` e `/api/` ficam fora do Google (`noindex` e `robots.txt`).
- As chaves da Vercel e do Google ficam só no servidor (variáveis sem `VITE_`); a tela recebe apenas os números.
- Código: `api/lead.ts` (grava), `api/crm.ts` (login, lista, edição, importação, métricas, exportação), `src/pages/CrmPage.tsx` (tela).
