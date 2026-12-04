# Escala de Recessos · digi

Página da equipe para marcar os dias off do recesso de fim de ano e deixar o handoff (as instruções para quem cobre).

No ar: https://digicriacao.github.io/recessos/

- **Todo mundo vê** a escala e os planos, sem login.
- **Para alterar, a pessoa entra com o e-mail @digi.ag e uma senha.** No primeiro acesso usa a **senha padrão da equipe**. Enquanto usar a padrão, aparece um aviso sugerindo trocar (é opcional). Não sai nenhum e-mail do Supabase.
- Cada pessoa **só altera o próprio recesso**: os dias off dela e o handoff dela.
- **Salva na hora, para todos.** Não existe botão de salvar: mexeu, gravou. Aparece "Salvo para todos às hh:mm".

A página é estática (GitHub Pages). O banco e o login ficam num projeto gratuito do **Supabase**.

---

## Arquivos

| Arquivo | Para quê |
|---|---|
| `index.html` | A página (aba Escala) |
| `planos.js`, `planos.css` | Abas Handoff e Como funciona |
| `assets/` | Logo, ícones (favicon) e imagem de compartilhamento (`og-image.png`) |
| `backend-supabase.js` | Liga a página ao Supabase (banco + login) |
| `config.js` | **Você preenche:** endereço e chave do Supabase |
| `vendor/supabase.js` | Biblioteca do Supabase (versão 2.119.2), já incluída |
| `fonts/` | Fonte Lufga |
| `../NAO-SUBIR-NO-GITHUB/supabase.sql` | Cria a tabela, as regras, o login com senha padrão e a escala inicial. **Fica fora da pasta do site: tem a senha padrão, não suba para o GitHub** |

---

## Passo a passo (uns 15 minutos)

### 1. Criar o projeto no Supabase
1. Entre em https://supabase.com e crie uma conta (pode ser com o GitHub).
2. **New project** → dê um nome (ex.: `escala-recessos`), crie uma senha qualquer para o banco e escolha a região **South America (São Paulo)**.
3. Espere o projeto ficar pronto (1–2 min).

### 2. Criar o banco
1. No menu da esquerda: **SQL Editor** → **New query**.
2. Abra o arquivo `NAO-SUBIR-NO-GITHUB/supabase.sql`, copie tudo, cole e clique **Run**.
3. Deve aparecer "Success". Isso cria a tabela, as regras, o login com senha padrão e as 15 pessoas iniciais.
4. **Authentication → Sign In / Providers → Email**: deixe **Email** ligado, **desligue "Confirm email"** e **desligue "Allow new users to sign up"**. As contas são criadas só pela função do banco, e só para @digi.ag.

### 3. Preencher o `config.js`
1. No Supabase: **Project Settings** (engrenagem) → **API**.
2. Copie **Project URL** e a chave **anon public**.
3. Cole no `config.js`:
   ```js
   SUPABASE_URL: "https://xxxxxxxx.supabase.co",
   SUPABASE_ANON_KEY: "eyJhbGciOi...",
   ```
   A chave "anon" pode ficar pública no GitHub: quem decide o que cada pessoa grava são as regras do passo 2.

### 4. Publicar no GitHub Pages
1. Crie um repositório (ex.: `escala-recessos`) e suba **todos** os arquivos desta pasta (mantendo `fonts/` e `vendor/`).
2. No repositório: **Settings** → **Pages** → *Source*: **Deploy from a branch** → branch `main`, pasta `/ (root)` → **Save**.
3. Em 1–2 minutos a página fica em `https://SEU-USUARIO.github.io/escala-recessos/`.

### 5. (Opcional) Login com Google
Se a digi usa Google Workspace, dá para ter também o botão "Entrar com Google": ative **Authentication → Providers → Google** (exige criar um "OAuth client" no Google Cloud), coloque o endereço do GitHub Pages em **Authentication → URL Configuration** (Site URL e Redirect URLs) e mude `LOGIN_GOOGLE: true` no `config.js`.

### Senha padrão
- A senha padrão está **só** dentro do banco (no `supabase.sql`), nunca no código do site. Passe para a equipe por um canal interno.
- No primeiro acesso de cada e-mail @digi.ag, a conta é criada com a senha padrão e a pessoa já pode usar a escala. Um aviso ("Você está usando a senha padrão") sugere trocar; trocar é opcional, pelo botão do aviso ou pelo link "trocar senha" ao lado do e-mail.
- **Esqueceu a senha?** No SQL Editor: `select public.resetar_senha('nome@digi.ag');` — volta para a senha padrão.
- **Cuidado:** quem continuar com a senha padrão pode ter o recesso alterado por qualquer pessoa que saiba essa senha. Quem quiser garantir que só ela mexe, troca a senha.

---

## Como a equipe usa

1. Abre o link. Vê a escala de todo mundo.
2. Clica **Entrar** e digita o e-mail @digi.ag e a senha (na primeira vez, a senha padrão; trocar é opcional).
3. Na primeira vez: **Sou eu na escala** → escolhe o próprio nome (ou "Não estou na lista").
4. Arrasta na própria linha para marcar os dias. Salva na hora.
5. Na aba **Handoff**: **Planejar meu recesso** → preenche as 8 etapas → **Publicar plano**.
6. Quem cobre pode **Assumir** demandas e **Registrar atualização** no diário de bordo (com o próprio login).

## Regras (garantidas pelo banco, não só pela tela)

- Qualquer pessoa, mesmo sem login, **lê** tudo.
- Só login com e-mail **@digi.ag** grava.
- Cada pessoa só cria, altera ou apaga **o próprio** recesso (`recessos/<id do login>`).
- No diário, cada registro fica com o login de quem escreveu.
- Contas só para e-mails @digi.ag, criadas pela função `garantir_conta` do banco.
- As 15 linhas iniciais (`people/…`) e o período padrão (`settings/range`) não são alterados pela página: só pelo SQL Editor. Quando alguém escolhe "Sou eu na escala", a linha passa a ser dela.

## Correções manuais (pelo Supabase)

**Table Editor → docs**:
- Alguém escolheu o nome errado: apague a linha `recessos/<id>` dessa pessoa. Ela entra de novo e escolhe certo.
- Mudar o período padrão: edite `settings/range`.
- Adicionar alguém sem login: crie `people/<apelido>` copiando o formato de uma linha existente.

## Testar no computador sem Supabase

Abra `index.html` direto no navegador (duplo clique): a página mostra a escala como prévia, sem gravar nada. Publicada no GitHub com o `config.js` vazio, ela avisa "Escala ainda não conectada ao banco — nada é salvo".
