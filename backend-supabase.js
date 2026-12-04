/* =========================================================
   Escala de Recessos — conexão com o Supabase (GitHub Pages)
   ---------------------------------------------------------
   Fora do Claude, a página usa um projeto gratuito do Supabase
   para guardar a escala e para o login por e-mail @digi.ag.
   Este arquivo imita a mesma interface do banco do Claude
   (doc/collection/get/set/update/delete/onSnapshot), então o
   resto da página funciona igual nos dois lugares.

   Tudo fica numa tabela só: docs(path, data). Exemplos de path:
   people/vini · settings/range · recessos/<id do login> · bordo/<id>
   Quem pode gravar o quê é decidido no próprio Supabase
   (políticas em supabase.sql): todos leem; cada pessoa só grava
   recessos/<o próprio id>; diário só com o próprio login.
   ========================================================= */
(function () {
  "use strict";

  window.DIGI_SUPABASE = async function (cfg) {
    const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
      auth: { flowType: "pkce", detectSessionInUrl: true, persistSession: true },
    });

    /* ---------- sessão ---------- */
    let session = null;
    try { const r = await sb.auth.getSession(); session = r.data.session; } catch (e) {}
    // limpa ?code=… da barra depois do login
    if (/[?&]code=/.test(location.search)) { try { history.replaceState(null, "", location.pathname + location.hash); } catch (e) {} }
    sb.auth.onAuthStateChange((ev, s) => {
      const before = session && session.user && session.user.id, after = s && s.user && s.user.id;
      session = s;
      if (before !== after) location.reload();   // entrou ou saiu: recarrega com a nova identidade
    });

    /* ---------- cache + tempo real ---------- */
    const cache = new Map();          // path -> data
    const colSubs = new Map();        // coleção -> [callbacks]
    const docSubs = new Map();        // path -> [callbacks]
    const clone = (x) => JSON.parse(JSON.stringify(x));
    const colOf = (p) => p.split("/")[0];
    const idOf = (p) => p.split("/").slice(1).join("/");
    const docSnap = (p) => ({ id: idOf(p), exists: cache.has(p), data: () => (cache.has(p) ? clone(cache.get(p)) : undefined) });
    const colSnap = (c) => ({ metadata: { fromCache: false }, docs: [...cache.keys()].filter((p) => colOf(p) === c).map(docSnap) });
    function emit(p) {
      (colSubs.get(colOf(p)) || []).forEach((cb) => { try { cb(colSnap(colOf(p))); } catch (e) {} });
      (docSubs.get(p) || []).forEach((cb) => { try { cb(docSnap(p)); } catch (e) {} });
    }
    async function loadAll() {
      const { data, error } = await sb.from("docs").select("path,data");
      if (error) throw error;
      cache.clear(); (data || []).forEach((r) => cache.set(r.path, r.data));
    }
    const ready = loadAll();
    sb.channel("docs-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "docs" }, (msg) => {
        if (msg.eventType === "DELETE") { const p = msg.old && msg.old.path; if (p) { cache.delete(p); emit(p); } return; }
        const r = msg.new; if (!r || !r.path) return;
        cache.set(r.path, r.data); emit(r.path);
      })
      .subscribe();
    // se a aba ficou dormindo, relê tudo ao voltar
    document.addEventListener("visibilitychange", async () => {
      if (document.visibilityState !== "visible") return;
      try { const keys = new Set(cache.keys()); await loadAll(); new Set([...keys, ...cache.keys()]).forEach(emit); } catch (e) {}
    });

    const fail = (error) => { const e = new Error(error.message || "erro"); e.code = /row-level security|permission|42501/i.test((error.message || "") + error.code) ? "permission_denied" : error.code; throw e; };
    async function write(p, data) {
      // diário: sempre registro novo (insert); o resto: cria ou atualiza (upsert)
      const q = p.startsWith("bordo/") ? sb.from("docs").insert({ path: p, data }) : sb.from("docs").upsert({ path: p, data }, { onConflict: "path" });
      const { error } = await q;
      if (error) fail(error);
      cache.set(p, clone(data)); emit(p);
    }
    const db = {
      doc(p) {
        return {
          async get() { await ready; return docSnap(p); },
          set(data) { return write(p, data); },
          async update(fields) { await ready; if (!cache.has(p)) { const e = new Error("not found"); e.code = "not_found"; throw e; } return write(p, Object.assign(clone(cache.get(p)), fields)); },
          async delete() { const { error } = await sb.from("docs").delete().eq("path", p); if (error) fail(error); cache.delete(p); emit(p); },
          onSnapshot(cb, onErr) { const l = docSubs.get(p) || []; l.push(cb); docSubs.set(p, l); ready.then(() => cb(docSnap(p)), onErr || (() => {})); },
        };
      },
      collection(c) {
        return {
          async get() { await ready; return colSnap(c); },
          onSnapshot(cb, onErr) { const l = colSubs.get(c) || []; l.push(cb); colSubs.set(c, l); ready.then(() => cb(colSnap(c)), onErr || (() => {})); },
        };
      },
    };

    /* ---------- "user" no mesmo formato do Claude ---------- */
    const me = () => ({ id: session ? session.user.id : null, email: session ? session.user.email : null, name: "" });
    const user = {
      async me() { return me(); },
      async canEdit() { return false; },
      async can() { return null; },
      // nome de quem escreveu no diário = nome da linha dessa pessoa na escala
      async profiles(ids) {
        const out = {};
        [].concat(ids).forEach((i) => { const r = cache.get("recessos/" + i); out[i] = { id: i, name: (r && r.nome) || "" }; });
        return out;
      },
    };

    /* ---------- entrar / sair ---------- */
    const back = () => location.origin + location.pathname;
    const auth = {
      loggedIn: () => !!session,
      email: () => (session ? session.user.email : null),
      google: !!cfg.LOGIN_GOOGLE,
      /* login com e-mail + senha (sem e-mail do Supabase).
         1º acesso: a função garantir_conta (no banco) cria a conta @digi.ag com a
         senha padrão da equipe. A senha padrão NÃO está neste código. */
      mustChangePassword: () => !!(session && session.user && session.user.user_metadata && session.user.user_metadata.trocar_senha === true),
      async loginWithPassword(email, password) {
        const r = await sb.rpc("garantir_conta", { p_email: email });
        if (r.error) { const e = new Error(r.error.message || "erro"); e.code = "conta"; throw e; }
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) { const e = new Error(error.message || "erro"); e.code = /invalid/i.test(error.message || "") ? "senha" : "erro"; throw e; }
      },
      async changePassword(password) {
        const { data, error } = await sb.auth.updateUser({ password, data: { trocar_senha: false } });
        if (error) { const e = new Error(error.message || "erro"); e.code = /same|different/i.test(error.message || "") ? "igual" : /weak|short|length/i.test(error.message || "") ? "fraca" : "erro"; throw e; }
        if (data && data.user && session) session.user = data.user;
      },
      async withGoogle() {
        const { error } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: back(), queryParams: { hd: cfg.DOMINIO || "digi.ag", prompt: "select_account" } } });
        if (error) throw error;
      },
      async logout() { await sb.auth.signOut(); },
      /* admin: a lista de admins fica na tabela "admins" do banco (supabase.sql) */
      async isAdmin() {
        if (!session) return false;
        const { data, error } = await sb.rpc("eh_admin");
        return !error && data === true;
      },
      async resetPassword(email) {
        const { data, error } = await sb.rpc("admin_resetar_senha", { p_email: email });
        if (error) throw new Error(error.message || "erro");
        return data;
      },
    };

    await ready;
    return { db, user, auth };
  };
})();
