/* =========================================================
   Recesso Digi — Handoff
   Vem da plataforma "Recesso Digi" (plano de recesso: cobertura,
   demandas, rotinas, contatos, acessos, emergência, mensagem de
   ausência, checklist e diário de bordo), agora ligada à Escala:
   - o plano fica DENTRO do documento da própria pessoa
     (recessos/{idDaPessoa}.plano): todos leem, só ela escreve;
   - nome, área e dias off vêm da escala (fonte única);
   - "Assumir" e diário de bordo ficam em bordo/{id}, que qualquer
     pessoa @digi.ag da equipe pode registrar (guarda só o id de quem escreveu).
   Rotas (hash simples): #escala · #passagem · #plano-<id> ·
   #editar-<id>-<etapa> · #ajuda
   ========================================================= */
(function () {
  "use strict";
  const D = window.DIGI;
  const view = document.getElementById("vPassagem");
  const vEscala = document.getElementById("vEscala");

  /* ---------------- utilidades ---------------- */
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
  const safeUrl = (u) => (/^https:\/\//i.test(String(u || "").trim()) ? String(u).trim() : "");
  const nl2br = (s) => esc(s).replace(/\n/g, "<br>");
  const linkify = (s) => esc(s).replace(/(https:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>').replace(/\n/g, "<br>");
  /* texto rico (negrito, itálico, sublinhado, listas, links): só essas tags passam */
  const RICH_OK = { B: 1, STRONG: 1, I: 1, EM: 1, U: 1, A: 1, UL: 1, OL: 1, LI: 1, BR: 1, P: 1, DIV: 1 };
  const DROP = { SCRIPT: 1, STYLE: 1, IFRAME: 1, OBJECT: 1, EMBED: 1, SVG: 1, MATH: 1, TEMPLATE: 1, NOSCRIPT: 1 };
  function sanitizeRich(html) {
    const doc = new DOMParser().parseFromString("<div>" + String(html || "") + "</div>", "text/html");
    const root = doc.body.firstChild;
    (function walk(n) {
      [...n.childNodes].forEach((c) => {
        if (c.nodeType === 3) return;
        if (c.nodeType !== 1 || DROP[c.tagName]) { c.remove(); return; }
        walk(c);
        let keep = !!RICH_OK[c.tagName];
        [...c.attributes].forEach((a) => { if (!(c.tagName === "A" && a.name === "href")) c.removeAttribute(a.name); });
        if (keep && c.tagName === "A") {
          const h = safeUrl(c.getAttribute("href"));
          if (h) { c.setAttribute("href", h); c.setAttribute("target", "_blank"); c.setAttribute("rel", "noopener noreferrer"); } else keep = false;
        }
        if (!keep) { while (c.firstChild) n.insertBefore(c.firstChild, c); c.remove(); }
      });
    })(root);
    return root.innerHTML;
  }
  const isHtml = (s) => /<\/?(b|strong|i|em|u|a|ul|ol|li|br|p|div)\b/i.test(String(s || ""));
  const toRich = (s) => (isHtml(s) ? sanitizeRich(s) : linkify(s));          // texto antigo (sem formatação) continua funcionando
  const richText = (s) => { const d = document.createElement("div"); d.innerHTML = toRich(s); return (d.textContent || "").replace(/\u00a0/g, " ").trim(); };
  const hasText = (s) => !!richText(s);
  const firstName = (n) => (String(n || "").trim().split(/\s+/)[0] || "Alguém");
  const initials = (n) => { const w = String(n || "").trim().split(/\s+/).filter(Boolean); if (!w.length) return "?"; return (w.length === 1 ? w[0].slice(0, 2) : w[0][0] + w[w.length - 1][0]).toUpperCase(); };
  const toast = (m) => D.toast(m);
  /* links com o nome da pessoa: #tiago-perrart (repetidos ganham -2, -3…) */
  const RESERVED = { escala: 1, handoff: 1, passagem: 1, ajuda: 1, admin: 1, meu: 1 };
  const slugName = (n) => String(n || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "pessoa";
  function slugMap() {
    const byId = {}, used = {};
    D.people().slice().sort((a, b) => (a.order - b.order) || String(a.id).localeCompare(String(b.id))).forEach((p) => {
      let base = slugName(p.name); if (RESERVED[base] || /^(editar|plano)-/.test(base) || /^(editar|plano)$/.test(base)) base = "pessoa-" + base;
      let s = base, n = 2; while (used[s]) s = base + "-" + n++;
      used[s] = p.id; byId[p.id] = s;
    });
    return { byId, bySlug: used };
  }
  const legacyId = (id) => String(id).replace(/[^A-Za-z0-9]/g, (c) => "-" + c.charCodeAt(0).toString(16) + "-");
  const hid = (id) => slugMap().byId[id] || legacyId(id);
  function unhid(h) {
    const m = slugMap(); if (m.bySlug[h]) return m.bySlug[h];
    return String(h).replace(/-([0-9a-f]{1,4})-/g, (_, x) => String.fromCharCode(parseInt(x, 16)));   // links antigos
  }
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  function parseDate(s) { if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null; const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }
  function toISO(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function today() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  function fmt(s) { const d = parseDate(s); return d ? String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + "/" + d.getFullYear() : "—"; }
  function fmtShort(s) { const d = parseDate(s); return d ? d.getDate() + " " + MESES[d.getMonth()] : "—"; }
  function daysBetween(a, b) { return Math.round((b - a) / 86400000); }
  const FERIADOS = ["12-25", "01-01"];
  function nextBusinessDay(s) { const d = parseDate(s); if (!d) return ""; do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0 || d.getDay() === 6 || FERIADOS.includes(toISO(d).slice(5))); return toISO(d); }
  function fmtDateTime(iso) { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleDateString("pt-BR") + " às " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); }
  function getPath(o, p) { return p.split(".").reduce((a, k) => (a == null ? a : a[k]), o); }
  function setPath(o, p, v) { const ks = p.split("."); let a = o; for (let i = 0; i < ks.length - 1; i++) { if (a[ks[i]] == null) a[ks[i]] = {}; a = a[ks[i]]; } a[ks[ks.length - 1]] = v; }
  async function copy(text, okMsg) {
    try { await navigator.clipboard.writeText(text); toast(okMsg || "Copiado!"); }
    catch (e) {
      D.showModal(`<h3>Copiar texto</h3><p class="s">Selecione e use Ctrl+C.</p><textarea id="pv-cp" readonly></textarea><div class="acts"><button class="mb pk" id="f-cancel">Fechar</button></div>`);
      const ta = document.getElementById("pv-cp"); ta.value = text; ta.select();
      document.getElementById("f-cancel").onclick = D.closeModal;
    }
  }
  function ask(title, msg, okLabel) {
    return new Promise((res) => {
      D.showModal(`<h3>${esc(title)}</h3><p class="s">${esc(msg)}</p><div class="acts"><button class="mb gh" id="f-cancel">Cancelar</button><button class="mb pk" id="f-ok">${esc(okLabel || "Confirmar")}</button></div>`);
      document.getElementById("f-cancel").onclick = () => { D.closeModal(); res(false); };
      document.getElementById("f-ok").onclick = () => { D.closeModal(); res(true); };
    });
  }

  /* ---------------- modelo ---------------- */
  const CHECKLIST = [
    ["calendario", "Calendário marcado como ausente", "Bloqueie o período inteiro como “fora do escritório” para recusar convites automaticamente."],
    ["autoresposta", "Resposta automática de e-mail ativada", "Use a mensagem de ausência gerada na etapa 7."],
    ["status", "Status no chat atualizado", "Slack/Teams com o período e quem procurar."],
    ["reunioes", "Reuniões recorrentes recusadas ou delegadas", "Quem conduz cada ritual enquanto você estiver fora."],
    ["substitutos", "Substitutos avisados e de acordo", "Ninguém deveria descobrir que está cobrindo você por este plano."],
    ["gestor", "Gestor(a) ciente do plano", ""],
    ["clientes", "Clientes e parceiros avisados", "Com data de retorno e contato de quem atende."],
    ["arquivos", "Arquivos no drive compartilhado", "Nada importante salvo só no seu computador."],
    ["passagem", "Handoff feito ao vivo", "Uma call de 30 min com quem cobre vale mais que mil documentos."],
    ["aprovacoes", "Aprovações e pagamentos pendentes resolvidos", ""],
    ["acessos", "Acessos delegados pelo canal oficial", "Nunca compartilhe senhas — peça acesso/delegação ao TI."],
  ];
  function newPlan(id) {
    return {
      id, publicado: false, cargo: "", contato: "", retorno: "", recado: "",
      gestor: "", substitutos: [], demandas: [], rotinas: [], contatos: [], acessos: [],
      emergencia: { regra: "emergencia", canal: "", oQueE: "" },
      mensagemAusencia: "", checklist: {}, diario: [],
      criadoEm: new Date().toISOString(), atualizadoEm: new Date().toISOString(),
    };
  }
  const blank = {
    substitutos: () => ({ id: uid(), nome: "", contato: "", cobre: "" }),
    demandas: () => ({ id: uid(), titulo: "", cliente: "", status: "em andamento", prioridade: "media", prazo: "", responsavel: "", contexto: "", proximosPassos: "", links: "", assumidoPor: "", assumidoEm: "" }),
    rotinas: () => ({ id: uid(), titulo: "", frequencia: "semanal", responsavel: "", comoFazer: "" }),
    contatos: () => ({ id: uid(), nome: "", papel: "", empresa: "", contato: "", obs: "" }),
    acessos: () => ({ id: uid(), titulo: "", onde: "", link: "", obs: "" }),
  };

  /* pessoa da escala + plano = "ficha" usada nas telas */
  const person = (id) => D.people().find((p) => p.id === id) || null;
  const local = () => D.mode() === "local";
  function planOf(id) {
    if (local()) return planos[id] || null;
    const r = D.recs()[id]; return r && r.plano ? Object.assign(newPlan(id), r.plano, { id }) : null;
  }
  const canEditPlan = (id) => local() || (D.canSelf() && D.me().id === id && D.joined());
  const canBordo = () => local() || D.canSelf();
  function ficha(id) {
    const pe = person(id), pl = planOf(id);
    const per = pe ? pe.periods.slice().sort((a, b) => a.s.localeCompare(b.s)) : [];
    return {
      id, pessoa: pe, plano: pl, periods: per,
      nome: pe ? pe.name : (pl && pl.nome) || "Sem nome",
      area: pe ? pe.area : (pl && pl.area) || "",
      cor: pe ? pe.color : "#8A8F9C",
      inicio: per.length ? per[0].s : "", fim: per.length ? per[per.length - 1].e : "",
    };
  }
  /* bordo: diário e "assumir" de todos os planos */
  let bordo = [];
  const names = {};
  function entriesOf(id) {
    const list = local() ? ((planos[id] && planos[id].diario) || []) : bordo.filter((b) => b.dono === id);
    return list.slice().sort((a, b) => String(a.data).localeCompare(String(b.data)));
  }
  const authorName = (b) => b.autorNome || names[b.autor] || "Alguém da equipe";
  function assumidoOf(id, d) {
    if (local()) return d.assumidoPor ? { nome: d.assumidoPor, em: d.assumidoEm } : null;
    const a = entriesOf(id).filter((b) => b.tipo === "assumir" && b.demanda === d.id).pop();
    return a ? { nome: authorName(a), em: a.data } : null;
  }
  let resolving = false;
  async function resolveNames() {
    const u = D.user && D.user(); if (!u || resolving) return;
    const ids = [...new Set(bordo.map((b) => b.autor).filter((x) => x && !(x in names)))];
    if (!ids.length) return;
    resolving = true;
    try { const ps = await u.profiles(ids); ids.forEach((i) => { names[i] = (ps[i] && ps[i].name) || ""; }); } catch (e) {}
    resolving = false;
    if (refreshable()) route(true);
  }
  function statusOf(f) {
    if (!f.plano) return { id: "semplano", label: "Sem plano" };
    const t = today(), i = parseDate(f.inicio), e = parseDate(f.fim);
    if (i && e && t >= i && t <= e) return { id: "agora", label: "Em recesso" };
    if (!f.plano.publicado) return { id: "rascunho", label: "Rascunho" };
    if (e && t > e) return { id: "encerrado", label: "De volta" };
    if (i) return { id: "embreve", label: "Em breve" };
    return { id: "rascunho", label: "Sem dias na escala" };
  }
  function readiness(f) {
    const p = f.plano || newPlan(f.id);
    const ck = CHECKLIST.filter(([k]) => p.checklist && p.checklist[k]).length;
    const ds = (p.demandas || []).filter((d) => d.titulo);
    const items = [
      ["Dias off marcados na escala", !!(f.inicio && f.fim)],
      ["Pelo menos um substituto", (p.substitutos || []).some((s) => s.nome)],
      ["Demandas em andamento listadas", ds.length > 0],
      ["Toda demanda tem responsável", ds.length > 0 && ds.every((d) => d.responsavel || assumidoOf(f.id, d))],
      ["Toda demanda tem próximo passo", ds.length > 0 && ds.every((d) => hasText(d.proximosPassos) || d.status === "pausada")],
      ["Contatos-chave listados", (p.contatos || []).some((c) => c.nome)],
      ["Onde estão os arquivos", (p.acessos || []).some((a) => a.titulo)],
      ["Regra de contato em emergência", !!(p.emergencia && p.emergencia.regra && (p.emergencia.regra === "nunca" || p.emergencia.canal))],
      ["Mensagem de ausência pronta", !!p.mensagemAusencia],
      ["Checklist pré-recesso (80%+)", ck / CHECKLIST.length >= 0.8],
    ];
    const done = items.filter((i) => i[1]).length;
    return { pct: Math.round((done / items.length) * 100), items };
  }
  function hasPassword(p) {
    const re = /(senha|password|passwd|pwd|pin|token)\s*[:=]\s*\S+/i;
    return (p.acessos || []).some((a) => re.test([a.titulo, a.onde, a.link, a.obs].join(" "))) || (p.demandas || []).some((d) => re.test([richText(d.contexto), richText(d.proximosPassos), d.links].join(" ")));
  }
  function periodText(f) { return f.periods.map((x) => x.s === x.e ? fmt(x.s) : `${fmt(x.s)} a ${fmt(x.e)}`).join(" e "); }
  function autoMessage(f) {
    const p = f.plano || {};
    const subs = (p.substitutos || []).filter((s) => s.nome);
    const volta = p.retorno || nextBusinessDay(f.fim);
    let txt = `Olá! Estou de recesso ${f.periods.length ? "de " + periodText(f) : "[marque seus dias na escala]"}, com retorno em ${fmt(volta)}.\n\n`;
    if (subs.length) { txt += "Enquanto isso, quem pode ajudar:\n"; subs.forEach((s) => { txt += `• ${s.nome}${s.cobre ? " — " + s.cobre : ""}${s.contato ? " (" + s.contato + ")" : ""}\n`; }); txt += "\n"; }
    if (p.emergencia && p.emergencia.regra === "nunca") txt += "Não vou acompanhar mensagens neste período.\n\n";
    txt += `Respondo sua mensagem assim que voltar.\nObrigado!\n${f.nome}${p.cargo ? "\n" + p.cargo : ""} · Digi`;
    return txt;
  }

  /* ---------------- armazenamento ---------------- */
  const LS = "digi-recesso-planos";
  let planos = {};          // só no arquivo local: id -> plano
  let loaded = false;
  function readLocal() { try { return JSON.parse(localStorage.getItem(LS) || "{}") || {}; } catch (e) { return {}; } }
  function writeLocal() { try { localStorage.setItem(LS, JSON.stringify(planos)); } catch (e) {} }
  function clean(p) { const c = JSON.parse(JSON.stringify(p)); delete c.diario; delete c.pinHash; (c.demandas || []).forEach((d) => { delete d.assumidoPor; delete d.assumidoEm; }); return c; }
  async function savePlan(p) {
    p.atualizadoEm = new Date().toISOString();
    if (local()) { planos[p.id] = JSON.parse(JSON.stringify(p)); writeLocal(); D.rerender(); return; }
    if (!canEditPlan(p.id)) throw new Error("not allowed");
    return D.saveMine({ plano: clean(p) });
  }
  async function removePlan(id) {
    if (local()) { delete planos[id]; writeLocal(); D.rerender(); return; }
    return D.saveMine({ plano: null }).then(() => D.rerender()).catch(() => {});
  }
  async function addBordo(entry) {
    entry.data = new Date().toISOString();
    if (local()) { const p = planos[entry.dono]; if (!p) return; p.diario = p.diario || []; p.diario.push(entry); if (entry.tipo === "assumir") { const d = (p.demandas || []).find((x) => x.id === entry.demanda); if (d) { d.assumidoPor = entry.autorNome; d.assumidoEm = entry.data; } } writeLocal(); return; }
    entry.autor = D.me().id;
    // fora do Claude não há diretório de nomes: guarda o nome da sua linha (ou o início do e-mail)
    if (!window.claude && !entry.autorNome) entry.autorNome = ((D.recs()[D.me().id] || {}).nome) || String(D.me().email || "").split("@")[0];
    const id = Date.now().toString(36) + uid();
    bordo = bordo.concat([Object.assign({ id }, entry)]);
    return D.writeDoc("bordo/" + id, entry).catch((e) => { bordo = bordo.filter((b) => b.id !== id); throw e; });
  }

  function start() {
    D.hasPlan = (id) => !!planOf(id);
    if (local()) { planos = readLocal(); loaded = true; D.rerender(); route(); return; }
    loaded = true; D.rerender(); route(true);
    if (D.mode() !== "db" || !D.db()) return;
    D.db().collection("bordo").onSnapshot((snap) => {
      bordo = snap.docs.filter((d) => d.exists).map((d) => Object.assign({ id: d.id }, d.data()));
      resolveNames();
      if (refreshable()) route(true);
    }, () => {});
  }
  // não redesenhar enquanto alguém digita no editor
  function refreshable() { const h = hash(); return h.name === "passagem" || h.name === "plano" || ((h.name === "admin" || h.name === "meu") && !view.contains(document.activeElement)); }

  /* ---------------- rotas ---------------- */
  let current = null, saveTimer = null, pending = false;
  let homeFilter = "todos", homeQuery = "";

  function hash() {
    const h = location.hash.replace(/^#/, "");
    let m;
    if ((m = h.match(/^editar-(.+)-(\d+)$/))) return { name: "editar", id: unhid(m[1]), step: Number(m[2]) };
    if ((m = h.match(/^plano-(.+)$/))) return { name: "plano", id: unhid(m[1]) };
    if (h === "handoff" || h === "passagem") return { name: "passagem" };
    if (h === "ajuda" || h === "admin" || h === "meu") return { name: h };
    if (!h || h === "escala") return { name: "escala" };
    return { name: "plano", id: unhid(decodeURIComponent(h)) };          // #nome-sobrenome = perfil
  }
  async function flushSave() {
    if (!pending || !current) return;
    clearTimeout(saveTimer); pending = false;
    try { await savePlan(current); } catch (e) {}
  }
  function scheduleSave() {
    clearTimeout(saveTimer); pending = true;
    const ind = document.getElementById("pvSave"); if (ind) ind.textContent = "salvando…";
    saveTimer = setTimeout(async () => {
      pending = false;
      try { await savePlan(current); const i = document.getElementById("pvSave"); if (i) i.textContent = "salvo ✓ " + new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); }
      catch (e) { const i = document.getElementById("pvSave"); if (i) i.textContent = "erro ao salvar"; }
    }, 600);
  }

  async function route(soft) {
    if (!soft) await flushSave();
    const h = hash();
    const tab = h.name === "escala" ? "escala" : h.name === "ajuda" ? "ajuda" : h.name === "admin" ? "admin" : h.name === "meu" ? "meu" : "handoff";
    document.querySelectorAll("[data-tab]").forEach((a) => a.toggleAttribute("aria-current", false));
    const t = document.querySelector(`[data-tab="${tab}"]`); if (t) t.setAttribute("aria-current", "page");
    const isEscala = h.name === "escala";
    vEscala.hidden = !isEscala; view.hidden = isEscala;
    document.body.classList.toggle("pv-mode", !isEscala);
    if (isEscala) { current = null; return; }
    if (!loaded) { view.innerHTML = `<div class="pv-empty">Carregando os planos…</div>`; return; }
    const y = soft ? window.scrollY : 0;
    if (h.name !== "plano") document.title = "Escala de Recessos · Digi";
    if (h.name === "passagem") renderHome();
    else if (h.name === "ajuda") renderHelp();
    else if (h.name === "admin") renderAdmin();
    else if (h.name === "meu") renderMine();
    else if (h.name === "plano") renderView(h.id);
    else if (h.name === "editar") { if (soft && current && current.id === h.id) return; renderEditor(h.id, h.step); }
    window.scrollTo(0, y);
  }
  window.addEventListener("hashchange", () => route());
  document.addEventListener("digi:people", () => { if (loaded && refreshable() && !view.hidden && !document.querySelector(".ov.on")) { const a = document.activeElement; if (!(a && a.matches && a.matches(".pv-search"))) route(true); } });

  /* ---------------- KPIs no mesmo formato da escala ---------------- */
  const ICON = {
    doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
    out: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17v.5"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.5 2.5L16 9.5"/></svg>',
    cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>',
  };
  const kpi = (ic, dark, l, v, s) => `<div class="kpi"><div class="ic ${dark ? "dk" : "lt"}">${ICON[ic]}</div><div><div class="l">${l}</div><div class="v">${v}</div><div class="s">${s || "&nbsp;"}</div></div></div>`;

  /* ---------------- PASSAGEM: quadro do time ---------------- */
  function renderHome() {
    current = null;
    const all = D.people().map((p) => ficha(p.id));
    const pub = all.filter((f) => f.plano && f.plano.publicado);
    const agora = all.filter((f) => statusOf(f).id === "agora");
    const semResp = all.filter((f) => f.plano && statusOf(f).id !== "encerrado").reduce((n, f) => n + (f.plano.demandas || []).filter((d) => d.titulo && !d.responsavel && !assumidoOf(f.id, d)).length, 0);
    const comDias = all.filter((f) => f.periods.length);
    const media = comDias.length ? Math.round(comDias.reduce((n, f) => n + readiness(f).pct, 0) / comDias.length) : 0;
    const order = { agora: 0, embreve: 1, rascunho: 2, semplano: 3, encerrado: 4 };
    let lista = all.slice().sort((a, b) => (order[statusOf(a).id] - order[statusOf(b).id]) || String(a.inicio || "9").localeCompare(String(b.inicio || "9")) || a.nome.localeCompare(b.nome));
    if (homeFilter !== "todos") lista = lista.filter((f) => statusOf(f).id === homeFilter);
    if (homeQuery) { const q = homeQuery.toLowerCase(); lista = lista.filter((f) => [f.nome, f.area, f.plano && f.plano.cargo, ...((f.plano && f.plano.substitutos) || []).map((s) => s.nome), ...((f.plano && f.plano.demandas) || []).map((d) => d.titulo + " " + d.cliente)].join(" ").toLowerCase().includes(q)); }
    const mineJoined = !local() && D.joined();
    const who = D.whoText ? D.whoText() : "";
    view.innerHTML = `
      <div class="pv-hero">
        <div><h1>Handoff</h1><p>Quem planeja descansa. Quem fica, segue. Demandas, rotinas, contatos e acessos de cada pessoa da escala, num lugar só.</p></div>
        <div class="pv-row">${D.canSelf() ? `<button class="pv-btn pk" data-act="pick">${mineJoined ? "Meu plano de recesso" : "+ Planejar meu recesso"}</button>` : ""}<a class="pv-btn gh" href="#ajuda">Como funciona</a></div>
      </div>
      ${who && !local() ? `<div class="pv-alert pv-row" style="margin-top:12px"><span>${esc(who)} Todo mundo vê tudo; cada pessoa edita só o próprio recesso.</span>${!D.me().id && D.login ? `<button class="pv-btn pk sm" data-act="login" style="margin-left:auto">Entrar</button>` : ""}</div>` : ""}
      <section class="kpis">
        ${kpi("doc", false, "Planos publicados", `${pub.length} <span style="font-size:13px;color:var(--muted);font-weight:600">de ${D.people().length}</span>`, `${all.filter((f) => f.plano && !f.plano.publicado).length} em rascunho`)}
        ${kpi("out", true, "Em recesso agora", agora.length, agora.length ? esc(agora.map((f) => firstName(f.nome)).join(", ")) : "ninguém fora hoje")}
        ${kpi("alert", false, "Demandas sem responsável", semResp, semResp ? "precisam de alguém" : "tudo coberto")}
        ${kpi("check", true, "Prontidão média", media + "%", `de quem tem dias na escala`)}
      </section>
      <div class="pv-tools">
        <input class="pv-search" type="search" placeholder="Buscar pessoa, área, cliente…" value="${esc(homeQuery)}" aria-label="Buscar">
        ${[["todos", "Todos"], ["agora", "Em recesso"], ["embreve", "Em breve"], ["rascunho", "Rascunhos"], ["semplano", "Sem plano"], ["encerrado", "De volta"]].map(([k, l]) => `<button class="pv-chip" data-filter="${k}" aria-pressed="${homeFilter === k}">${l}</button>`).join("")}
      </div>
      <div class="pv-grid">${lista.length ? lista.map(card).join("") : `<div class="pv-empty" style="grid-column:1/-1">${all.length ? "Ninguém encontrado com esse filtro." : "Ninguém na escala ainda. Adicione as pessoas na aba Escala de dias off."}</div>`}</div>
      ${local() ? `<p class="pv-muted" style="font-size:12px;margin-top:14px"><b>Modo local:</b> os planos ficam salvos só neste navegador.</p>` : `<p class="pv-muted" style="font-size:12px;margin-top:14px">Todos veem todos os planos. Cada plano só pode ser editado pela própria pessoa, entrando com o e-mail @digi.ag.</p>`}`;
  }
  function card(f) {
    const st = statusOf(f), r = readiness(f), p = f.plano;
    const subs = p ? (p.substitutos || []).filter((s) => s.nome).map((s) => s.nome) : [];
    const volta = (p && p.retorno) || nextBusinessDay(f.fim);
    const sem = p ? (p.demandas || []).filter((d) => d.titulo && !d.responsavel && !assumidoOf(f.id, d)).length : 0;
    const href = !p && canEditPlan(f.id) ? "#editar-" + hid(f.id) + "-1" : "#" + hid(f.id);
    const mine = !local() && f.id === D.me().id;
    return `<a class="pv-card" href="${esc(href)}">
      <div class="pv-row pv-spread"><span class="pv-row" style="gap:10px;flex-wrap:nowrap;min-width:0"><span class="pv-av" style="background:${esc(f.cor)}">${esc(initials(f.nome))}</span><span style="min-width:0"><h3>${esc(f.nome)}${mine ? ' <span class="pv-tag agora" style="vertical-align:2px">você</span>' : ""}</h3><span class="pv-sub">${esc([f.area, p && p.cargo].filter(Boolean).join(" · ") || "—")}</span></span></span><span class="pv-tag ${st.id}">${st.label}</span></div>
      <div>${f.inicio ? `<b>${fmtShort(f.inicio)} → ${fmtShort(f.fim)}</b> · volta ${fmtShort(volta)}` : `<span class="pv-muted">Sem dias marcados na escala</span>`}<br>
      ${p ? (subs.length ? "Cobertura: " + esc(subs.join(", ")) : `<span class="pv-accent">Sem substituto definido</span>`) : `<span class="pv-muted">${!local() && f.pessoa && !f.pessoa.own ? "Ainda não entrou com o e-mail @digi.ag" : "Ainda não fez o plano de handoff"}</span>`}
      ${sem ? `<br><span class="pv-accent"><b>${sem} demanda${sem > 1 ? "s" : ""} sem responsável</b></span>` : ""}</div>
      <div style="margin-top:auto"><div class="pv-row pv-spread" style="font-size:11.5px"><span class="pv-muted">Prontidão</span><b>${r.pct}%</b></div><div class="pv-meter" style="margin-top:5px"><i style="width:${r.pct}%"></i></div></div>
    </a>`;
  }
  function pickPerson() {
    if (!local()) {
      if (!D.canSelf()) { if (!D.me().id && D.login) D.login(); else toast(D.whoText()); return; }
      const go = () => { location.hash = "editar-" + hid(D.me().id) + "-1"; };
      if (D.joined()) go(); else D.openJoin(go);
      return;
    }
    const ps = D.people();
    D.showModal(`<h3>Planejar meu recesso</h3><p class="s">Escolha seu nome na escala. Seus dias off vêm de lá.</p>
      <input type="text" id="pv-pq" placeholder="Buscar nome…">
      <div class="pv-pick" id="pv-pl"></div>
      <div class="acts"><button class="mb gh" id="f-cancel">Cancelar</button></div>`);
    const draw = (q) => { document.getElementById("pv-pl").innerHTML = ps.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase())).map((p) => `<button data-pick="${esc(p.id)}"><span class="pv-av" style="background:${esc(p.color)}">${esc(initials(p.name))}</span><span><b>${esc(p.name)}</b><br><small style="color:var(--muted)">${esc(p.area || "—")}${planos[p.id] ? " · já tem plano" : ""}</small></span></button>`).join("") || `<p class="s">Ninguém com esse nome.</p>`; };
    draw("");
    document.getElementById("pv-pq").addEventListener("input", (e) => draw(e.target.value));
    document.getElementById("pv-pl").addEventListener("click", (e) => { const b = e.target.closest("[data-pick]"); if (!b) return; D.closeModal(); location.hash = "editar-" + hid(b.dataset.pick) + "-1"; });
    document.getElementById("f-cancel").onclick = D.closeModal;
    setTimeout(() => document.getElementById("pv-pq").focus(), 30);
  }

  /* ---------------- EDITOR ---------------- */
  const STEPS = [
    { n: 1, t: "Você e o período", d: "Marque o período do seu recesso e conte para o time seu cargo, contato, retorno e um recado." },
    { n: 2, t: "Cobertura", d: "Quem responde por você — e por quais assuntos. Combine antes com cada pessoa." },
    { n: 3, t: "Demandas em andamento", d: "Tudo o que não pode parar. Para cada item: contexto, próximo passo e quem assume." },
    { n: 4, t: "Rotinas", d: "Tarefas recorrentes que alguém precisa fazer enquanto você está fora." },
    { n: 5, t: "Contatos-chave", d: "Clientes, parceiros e colegas que podem aparecer — e o que saber sobre cada um." },
    { n: 6, t: "Arquivos e acessos", d: "Onde estão as coisas. Links para pastas, quadros e documentos." },
    { n: 7, t: "Emergência e ausência", d: "Quando (e se) podem te chamar, e a mensagem de ausência pronta para copiar." },
    { n: 8, t: "Checklist e publicar", d: "Últimos cuidados antes de sair. Publique para o time ver." },
  ];
  function renderEditor(id, step) {
    if (!canEditPlan(id)) { toast(local() || D.canSelf() ? "Só a própria pessoa edita este plano." : D.whoText()); location.replace("#" + hid(id)); return; }
    const f0 = ficha(id);
    if (!f0.pessoa && !f0.plano) { view.innerHTML = `<div class="pv-empty">Pessoa não encontrada na escala. <a href="#handoff">Voltar</a></div>`; return; }
    const p = current && current.id === id ? current : (planOf(id) ? JSON.parse(JSON.stringify(planOf(id))) : newPlan(id));
    current = p;
    const f = Object.assign(f0, { plano: p }), r = readiness(f);
    const S = STEPS.find((s) => s.n === step) || STEPS[0];
    view.innerHTML = `
      <div class="pv-hero">
        <span class="pv-av lg" style="background:${esc(f.cor)}">${esc(initials(f.nome))}</span>
        <div><h1>${esc(firstName(f.nome))}, vamos deixar tudo <span class="pv-accent">pronto</span></h1><p>${esc(f.area || "")}${f.inicio ? (f.area ? " · " : "") + "off " + esc(periodText(f)) : ""}</p></div>
        <div class="pv-row"><span class="pv-muted" style="font-size:11.5px" id="pvSave" aria-live="polite">${planOf(id) ? "salvo ✓" : "o plano é salvo assim que você preencher algo"}</span>${planOf(id) ? `<a class="pv-btn gh" href="#${hid(id)}">Ver plano</a>` : ""}</div>
      </div>
      <div class="pv-editor">
        <nav class="pv-steps" aria-label="Etapas">
          ${STEPS.map((s) => `<button data-step="${s.n}" class="${stepDone(f, s.n) ? "ok" : ""}" ${s.n === S.n ? 'aria-current="step"' : ""}><span class="n"><span>${s.n}</span></span>${s.t}</button>`).join("")}
          <div class="pv-score"><div class="pv-row pv-spread"><span class="pv-lbl">Prontidão</span><b id="pvScore">${r.pct}%</b></div><div class="pv-meter" style="margin-top:8px"><i id="pvBar" style="width:${r.pct}%"></i></div></div>
        </nav>
        <section class="pv-panel">
          <div class="pv-panel-h"><span class="pv-tag">Etapa ${S.n} de ${STEPS.length}</span><h2>${S.t}</h2><p>${S.d}</p></div>
          <div id="pvBody">${stepBody(f, S.n)}</div>
          <div class="pv-foot-nav">
            ${S.n > 1 ? `<button class="pv-btn gh" data-step="${S.n - 1}">← Anterior</button>` : "<span></span>"}
            ${S.n < STEPS.length ? `<button class="pv-btn pk" data-step="${S.n + 1}">Próxima etapa →</button>` : ""}
          </div>
        </section>
      </div>`;
  }
  function stepDone(f, n) {
    const p = f.plano || {};
    switch (n) {
      case 1: return !!(f.inicio && (p.cargo || p.recado || p.contato));
      case 2: return (p.substitutos || []).some((s) => s.nome);
      case 3: return (p.demandas || []).length > 0 && p.demandas.every((d) => d.titulo && (d.responsavel || assumidoOf(f.id, d)) && (hasText(d.proximosPassos) || d.status === "pausada"));
      case 4: return (p.rotinas || []).some((r) => r.titulo);
      case 5: return (p.contatos || []).some((c) => c.nome);
      case 6: return (p.acessos || []).some((a) => a.titulo);
      case 7: return !!p.mensagemAusencia;
      case 8: return !!p.publicado;
    }
  }
  const F = {
    text: (path, label, val, o = {}) => `<label class="pv-field ${o.full ? "full" : ""}"><span>${label}</span><input class="pv-in" type="${o.type || "text"}" data-bind="${path}" value="${esc(val)}" placeholder="${esc(o.ph || "")}" ${o.list ? `list="${o.list}"` : ""}>${o.help ? `<small>${o.help}</small>` : ""}</label>`,
    area: (path, label, val, o = {}) => `<label class="pv-field ${o.full === false ? "" : "full"}"><span>${label}</span><textarea class="pv-in" data-bind="${path}" placeholder="${esc(o.ph || "")}" rows="${o.rows || 3}">${esc(val)}</textarea>${o.help ? `<small>${o.help}</small>` : ""}</label>`,
    select: (path, label, val, opts) => `<label class="pv-field"><span>${label}</span><select class="pv-in" data-bind="${path}">${opts.map(([v, l]) => `<option value="${v}" ${v === val ? "selected" : ""}>${l}</option>`).join("")}</select></label>`,
    rich: (path, label, val, o = {}) => `<div class="pv-field full"><span>${label}</span>
      <div class="pv-rte">
        <div class="pv-rte-bar" role="toolbar" aria-label="Formatação de ${esc(label)}">
          <button type="button" data-cmd="bold" title="Negrito (Ctrl+B)"><b>B</b></button>
          <button type="button" data-cmd="italic" title="Itálico (Ctrl+I)"><i>I</i></button>
          <button type="button" data-cmd="underline" title="Sublinhado (Ctrl+U)"><u>U</u></button>
          <span class="sep"></span>
          <button type="button" data-cmd="insertUnorderedList" title="Lista com marcadores">•&nbsp;Lista</button>
          <button type="button" data-cmd="insertOrderedList" title="Lista numerada">1.&nbsp;Lista</button>
          <span class="sep"></span>
          <button type="button" data-cmd="link" title="Inserir link">🔗&nbsp;Link</button>
          <button type="button" data-cmd="unlink" title="Tirar link">Tirar link</button>
          <button type="button" data-cmd="removeFormat" title="Limpar formatação">Limpar</button>
        </div>
        <div class="pv-rte-ed" contenteditable="true" role="textbox" aria-multiline="true" aria-label="${esc(label)}" data-rich="${path}" data-ph="${esc(o.ph || "")}">${toRich(val)}</div>
      </div>${o.help ? `<small>${o.help}</small>` : ""}</div>`,
    ro: (label, val, o = {}) => `<label class="pv-field ${o.full ? "full" : ""}"><span>${label}</span><input class="pv-in" readonly value="${esc(val)}">${o.help ? `<small>${o.help}</small>` : ""}</label>`,
  };
  /* nomes da escala + substitutos para autocompletar "quem assume" */
  function peopleList(p) {
    const names = new Set(D.people().map((x) => x.name));
    (p.substitutos || []).forEach((s) => s.nome && names.add(s.nome));
    if (p.gestor) names.add(p.gestor);
    return `<datalist id="pv-pessoas">${[...names].map((n) => `<option value="${esc(n)}">`).join("")}</datalist>`;
  }
  function listSection(p, key, singular, renderItem, emptyMsg) {
    const arr = p[key] || [];
    return `${arr.length ? arr.map((it, i) => `<div class="pv-item">
        <div class="pv-item-h"><span class="pv-lbl">${singular} ${i + 1}</span>
          <div class="pv-row">${i > 0 ? `<button class="pv-btn tx sm" data-move="${key}" data-i="${i}" aria-label="Mover para cima">↑</button>` : ""}<button class="pv-btn tx sm" data-remove="${key}" data-i="${i}">Remover</button></div></div>
        <div class="pv-fields">${renderItem(it, `${key}.${i}`)}</div></div>`).join("") : `<div class="pv-empty" style="margin-bottom:12px">${emptyMsg}</div>`}
      <button class="pv-btn dk" data-add="${key}">+ Adicionar ${singular.toLowerCase()}</button>`;
  }
  function stepBody(f, n) {
    const p = f.plano;
    switch (n) {
      case 1: return `<div class="pv-fields">
          ${F.ro("Nome (da escala)", f.nome)}
          ${F.ro("Área (da escala)", f.area || "—")}
          <div class="pv-field full"><span>Período do recesso</span>${f.pessoa ? periodsEditor(f.pessoa) : ""}<small>Também dá para ajustar arrastando as barras na sua linha da <a href="#escala" style="color:var(--pink)">Escala</a> (nome, área e cor ficam no ⋮).</small></div>
          ${F.text("cargo", "Cargo", p.cargo, { ph: "Designer sênior" })}
          ${F.text("contato", "Seu e-mail ou chat", p.contato, { ph: "nome@digi.com.br" })}
          ${F.text("retorno", "Volta em", p.retorno, { type: "date", help: f.fim ? `Se deixar vazio, consideramos ${fmt(nextBusinessDay(f.fim))} (próximo dia útil).` : "Se deixar vazio, calculamos o próximo dia útil." })}
          ${F.text("gestor", "Gestor(a)", p.gestor, { ph: "Quem aprova o recesso", list: "pv-pessoas" })}
          ${F.area("recado", "Recado para o time", p.recado, { ph: "O que é mais importante saber enquanto eu estiver fora? Ex.: “O lançamento do cliente X é a prioridade. Se tiver dúvida, fale com a Bia.”", rows: 4 })}
        </div>${peopleList(p)}
        <p class="pv-note" style="margin-top:16px">Todo o time vê o que você escreve aqui. Só você, com seu e-mail @digi.ag, consegue editar.</p>`;
      case 2: return peopleList(p) + listSection(p, "substitutos", "Substituto", (s, b) => `
          ${F.text(b + ".nome", "Nome", s.nome, { ph: "Nome da pessoa", list: "pv-pessoas" })}
          ${F.text(b + ".contato", "Contato", s.contato, { ph: "nome@digi.com.br" })}
          ${F.text(b + ".cobre", "Responde por", s.cobre, { ph: "Clientes da conta X, aprovações de arte…", full: true })}`, "Ninguém ainda. Adicione quem vai cobrir você — pode ser mais de uma pessoa, cada uma com um assunto.") + coverageHint(f);
      case 3: return peopleList(p) + listSection(p, "demandas", "Demanda", (d, b) => `
          ${F.text(b + ".titulo", "Demanda", d.titulo, { ph: "Key visual campanha de verão", full: true })}
          ${F.text(b + ".cliente", "Cliente / projeto", d.cliente, { ph: "Cliente X" })}
          ${F.select(b + ".status", "Status", d.status, [["não iniciada", "Não iniciada"], ["em andamento", "Em andamento"], ["aguardando retorno", "Aguardando retorno"], ["em aprovação", "Em aprovação"], ["pausada", "Pausada até eu voltar"]])}
          ${F.select(b + ".prioridade", "Prioridade", d.prioridade, [["alta", "Alta"], ["media", "Média"], ["baixa", "Baixa"]])}
          ${F.text(b + ".prazo", "Prazo", d.prazo, { type: "date" })}
          ${F.text(b + ".responsavel", "Quem assume", d.responsavel, { list: "pv-pessoas", ph: "Nome" })}
          ${F.rich(b + ".contexto", "Contexto", d.contexto, { ph: "Em que pé está, decisões já tomadas, o que o cliente já aprovou…" })}
          ${F.rich(b + ".proximosPassos", "Próximos passos", d.proximosPassos, { ph: "O que precisa ser feito, e até quando. Ex.: enviar a versão 2 até dia 10; ajustar conforme o feedback." })}
          ${F.area(b + ".links", "Links e arquivos", d.links, { ph: "Cole links da demanda no Azure e Sharepoint", rows: 2, help: "Um link por linha." })}`, "Liste o que está em andamento. Demandas que podem esperar também valem: marque “Pausada até eu voltar”.") + coverageHint(f);
      case 4: return peopleList(p) + listSection(p, "rotinas", "Rotina", (r, b) => `
          ${F.text(b + ".titulo", "Rotina", r.titulo, { ph: "Enviar relatório de entregas" })}
          ${F.select(b + ".frequencia", "Frequência", r.frequencia, [["diária", "Diária"], ["semanal", "Semanal"], ["quinzenal", "Quinzenal"], ["mensal", "Mensal"], ["pontual", "Pontual (data específica)"]])}
          ${F.text(b + ".responsavel", "Quem faz", r.responsavel, { list: "pv-pessoas" })}
          ${F.area(b + ".comoFazer", "Como fazer", r.comoFazer, { ph: "Passo a passo curto. Se tiver um tutorial, cole o link." })}`, "Nenhuma rotina. Pense no que você faz toda semana sem nem perceber.");
      case 5: return listSection(p, "contatos", "Contato", (c, b) => `
          ${F.text(b + ".nome", "Nome", c.nome)}
          ${F.text(b + ".papel", "Papel", c.papel, { ph: "Gerente de marketing" })}
          ${F.text(b + ".empresa", "Empresa", c.empresa, { ph: "Cliente X" })}
          ${F.text(b + ".contato", "E-mail / telefone", c.contato)}
          ${F.area(b + ".obs", "Bom saber", c.obs, { ph: "Prefere WhatsApp, aprova sempre na sexta…", rows: 2 })}`, "Quem pode aparecer procurando você?");
      case 6: return `<div id="pvPw" class="pv-alert" style="margin-bottom:14px" ${hasPassword(p) ? "" : "hidden"}><b>Atenção:</b> parece que há uma senha em algum campo. Não deixe senhas aqui — peça ao TI para delegar o acesso.</div>
        ${listSection(p, "acessos", "Item", (a, b) => `
          ${F.text(b + ".titulo", "O quê", a.titulo, { ph: "Pasta do cliente X" })}
          ${F.text(b + ".onde", "Onde fica", a.onde, { ph: "Google Drive > Clientes > X" })}
          ${F.text(b + ".link", "Link", a.link, { ph: "https://…", full: true })}
          ${F.area(b + ".obs", "Como pedir acesso / observações", a.obs, { ph: "Acesso pelo grupo criacao@ — pedir ao TI.", rows: 2 })}`, "Adicione pastas, quadros, ferramentas e documentos importantes.")}
        <p class="pv-note" style="margin-top:14px"><b>Nunca coloque senhas.</b> Informe onde está e como pedir acesso. O plano fica visível para todo mundo que abre esta página.</p>`;
      case 7: {
        const e = p.emergencia || {};
        return `<div class="pv-fields">
          ${F.select("emergencia.regra", "Podem me contatar?", e.regra, [["nunca", "Não — estarei desconectado(a)"], ["emergencia", "Só em emergência"], ["sim", "Sim, se necessário"]])}
          ${F.text("emergencia.canal", "Por qual canal", e.canal, { ph: "WhatsApp (11) 9…" })}
          ${F.area("emergencia.oQueE", "O que é emergência", e.oQueE, { ph: "Ex.: site do cliente fora do ar. Não é emergência: dúvida de layout — fale com a Bia." })}
        </div>
        <div style="margin-top:20px">
          <div class="pv-row pv-spread"><b style="font-size:15px">Mensagem de ausência</b>
            <div class="pv-row"><button class="pv-btn gh sm" data-act="gerarMsg">${p.mensagemAusencia ? "Gerar de novo" : "Gerar automaticamente"}</button><button class="pv-btn dk sm" data-act="copiarMsg">Copiar</button></div></div>
          <div class="pv-fields" style="margin-top:12px">${F.area("mensagemAusencia", "Texto (e-mail e chat)", p.mensagemAusencia, { rows: 10, ph: "Clique em “Gerar automaticamente” — usamos seus dias da escala e seus substitutos." })}</div>
        </div>`;
      }
      case 8: {
        const r = readiness(f);
        return `<div class="pv-grid two">
          <div><p class="pv-lbl" style="margin:0 0 4px">Checklist pré-recesso</p>
            ${CHECKLIST.map(([k, t, d]) => `<label class="pv-check"><input type="checkbox" data-check="${k}" ${p.checklist && p.checklist[k] ? "checked" : ""}><span><b>${t}</b>${d ? `<small>${d}</small>` : ""}</span></label>`).join("")}
          </div>
          <div class="pv-stack">
            <div class="pv-item"><div class="pv-row pv-spread"><span class="pv-lbl">Prontidão do plano</span><b>${r.pct}%</b></div>
              <div class="pv-meter" style="margin:10px 0 12px"><i style="width:${r.pct}%"></i></div>
              <ul class="pv-todo">${r.items.map(([t, ok]) => `<li class="${ok ? "done" : ""}">${t}</li>`).join("")}</ul></div>
            <div class="pv-card ${p.publicado ? "dk" : ""}" style="border:1px solid ${p.publicado ? "transparent" : "#FBC9DC"}">
              <h3>${p.publicado ? "Plano publicado ✓" : "Pronto para publicar?"}</h3>
              <p class="pv-sub">${p.publicado ? "Seu plano aparece no quadro de Handoff e na sua linha da escala." : "Enquanto for rascunho, o time vê o plano marcado como rascunho."}</p>
              <div class="pv-row">${p.publicado
                ? `<a class="pv-btn pk" href="#${hid(f.id)}">Ver como o time vê</a><button class="pv-btn gh" data-act="unpublish">Voltar a rascunho</button>`
                : `<button class="pv-btn pk" data-act="publish">Publicar plano</button>`}</div>
            </div>
            <div class="pv-row"><button class="pv-btn tx sm" data-act="export">Copiar JSON do plano</button><button class="pv-btn tx sm" data-act="delete">Excluir plano</button></div>
          </div>
        </div>`;
      }
    }
  }
  /* aviso: substituto que também estará off nos mesmos dias (cruza com a escala) */
  function coverageHint(f) {
    const p = f.plano; if (!f.periods.length) return "";
    const nomes = new Set([...(p.substitutos || []).map((s) => s.nome), ...(p.demandas || []).map((d) => d.responsavel)].filter(Boolean).map((n) => n.trim().toLowerCase()));
    const conflitos = D.people().filter((x) => x.id !== f.id && nomes.has(x.name.trim().toLowerCase()) && x.periods.some((a) => f.periods.some((b) => a.s <= b.e && a.e >= b.s)));
    if (!conflitos.length) return "";
    return `<div class="pv-alert" style="margin-top:14px"><b>Atenção à escala:</b> ${conflitos.map((x) => esc(x.name)).join(", ")} também ${conflitos.length > 1 ? "estarão" : "estará"} off em parte do seu período. Confira quem cobre esses dias.</div>`;
  }
  function refreshScore() {
    if (!current) return;
    const f = Object.assign(ficha(current.id), { plano: current }), r = readiness(f);
    const t = document.getElementById("pvScore"), b = document.getElementById("pvBar");
    if (t) t.textContent = r.pct + "%"; if (b) b.style.width = r.pct + "%";
    document.querySelectorAll(".pv-steps button[data-step]").forEach((btn) => btn.classList.toggle("ok", !!stepDone(f, Number(btn.dataset.step))));
  }
  const curStep = () => { const h = hash(); return h.name === "editar" ? h.step : 1; };
  function rerenderStep() { const body = document.getElementById("pvBody"); if (body && current) body.innerHTML = stepBody(Object.assign(ficha(current.id), { plano: current }), curStep()); refreshScore(); }

  /* ---------------- VISUALIZAÇÃO ---------------- */
  /* perfil compartilhável: link direto para a página da pessoa */
  const profileUrl = (id) => location.origin + location.pathname + "#" + hid(id);
  D.profileHash = (id) => hid(id);
  async function shareProfile(id) {
    const f = ficha(id), url = profileUrl(id);
    const text = `${f.nome} · recesso ${f.periods.length ? periodText(f) : "(sem dias marcados)"} · handoff na Escala de Recessos da Digi`;
    if (navigator.share && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)) { try { await navigator.share({ title: `${f.nome} · Escala de Recessos`, text, url }); return; } catch (e) { if (e && e.name === "AbortError") return; } }
    copy(url, "Link do perfil copiado! É só colar no chat.");
  }
  function countdown(f) {
    if (!f.periods.length) return "";
    const t = today(), dd = (n) => (n === 1 ? "1 dia" : n + " dias");
    const now = f.periods.find((x) => parseDate(x.s) <= t && t <= parseDate(x.e));
    if (now) { const n = daysBetween(t, parseDate(now.e)); return n === 0 ? "Em recesso · hoje é o último dia" : `Em recesso · acaba em ${dd(n)}`; }
    const next = f.periods.find((x) => parseDate(x.s) > t);
    if (next) { const n = daysBetween(t, parseDate(next.s)); return n === 1 ? "Recesso começa amanhã" : `Recesso começa em ${dd(n)}`; }
    return `Recesso encerrado há ${dd(daysBetween(parseDate(f.periods[f.periods.length - 1].e), t))}`;
  }
  function renderView(id) {
    const f = ficha(id);
    if (!f.pessoa && !f.plano) { view.innerHTML = `<div class="pv-empty">Pessoa não encontrada. <a href="#handoff" style="color:var(--pink)">Voltar ao Handoff</a></div>`; return; }
    current = f.plano ? JSON.parse(JSON.stringify(f.plano)) : null;
    view.innerHTML = viewHTML(f, true);
    document.title = `${f.nome} · Escala de Recessos · Digi`;
    resolveNames();
  }
  function viewHTML(f, interactive) {
    const p = f.plano, st = statusOf(f), t = today(), canEd = canEditPlan(f.id), canB = canBordo();
    const nome = firstName(f.nome);
    if (!p) return `<div class="pv-hero"><span class="pv-av lg" style="background:${esc(f.cor)}">${esc(initials(f.nome))}</span>
      <div><h1>${esc(f.nome)}</h1><p>${esc(f.area || "")}${f.inicio ? (f.area ? " · " : "") + "off " + esc(periodText(f)) : ""}</p></div>
      <div class="pv-row pv-noprint">${canEd ? `<a class="pv-btn pk" href="#editar-${hid(f.id)}-1">Criar meu plano de handoff</a>` : ""}<button class="pv-btn gh" data-act="share">Compartilhar perfil</button><a class="pv-btn tx" href="#handoff">← Handoff</a></div></div>
      ${f.periods.length ? `<section class="kpis">
        ${kpi("cal", false, "Período do recesso", `${fmtShort(f.inicio)} → ${fmtShort(f.fim)}`, f.periods.length > 1 ? esc(periodText(f)) : "")}
        ${kpi("out", true, "Volta em", fmtShort(nextBusinessDay(f.fim)), "próximo dia útil")}
        ${kpi("check", false, "Contagem", esc(countdown(f).replace(/^Recesso /, "").replace(/^Em recesso · /, "")), esc(countdown(f).startsWith("Em recesso") ? "em recesso agora" : ""))}
      </section>` : ""}
      <div class="pv-empty" style="margin-top:14px">${!local() && f.pessoa && !f.pessoa.own ? `${esc(nome)} ainda não entrou na escala com o e-mail @digi.ag. Só a própria pessoa pode criar o plano.` : `${esc(nome)} ainda não fez o plano de handoff.`}</div>`;
    const i = parseDate(f.inicio);
    const volta = p.retorno || nextBusinessDay(f.fim);
    let head;
    if (st.id === "agora") head = `${esc(nome)} está de recesso`;
    else if (st.id === "embreve" && i) { const d = daysBetween(t, i); head = `${esc(nome)} sai em ${d} dia${d === 1 ? "" : "s"}`; }
    else if (st.id === "encerrado") head = `${esc(nome)} voltou!`;
    else head = `Recesso de ${esc(nome)}`;
    const voltaEm = parseDate(volta) ? daysBetween(t, parseDate(volta)) : null;
    const ds = (p.demandas || []).filter((d) => d.titulo);
    const semResp = ds.filter((d) => !d.responsavel && !assumidoOf(f.id, d)).length;
    const diario = entriesOf(f.id);
    const subs = (p.substitutos || []).filter((s) => s.nome);
    const e = p.emergencia || {};
    const regra = { nunca: "Não — estará desconectado(a).", emergencia: "Somente em emergência.", sim: "Sim, se necessário." }[e.regra] || "—";
    const prio = { alta: 0, media: 1, baixa: 2 };
    const demandasOrd = ds.slice().sort((a, b) => (prio[a.prioridade] - prio[b.prioridade]) || String(a.prazo || "9").localeCompare(String(b.prazo || "9")));
    return `
    <div class="pv-hero ${st.id === "agora" ? "agora" : ""}">
      <span class="pv-av lg" style="background:${esc(f.cor)}">${esc(initials(f.nome))}</span>
      <div><span class="pv-tag ${st.id}">${st.label}</span><h1 style="margin-top:6px">${head}</h1><p>${esc([f.nome, p.cargo, f.area].filter(Boolean).join(" · "))}${countdown(f) ? " · " + esc(countdown(f)) : ""}</p></div>
      <div class="pv-row pv-noprint">
        ${interactive && canEd ? `<a class="pv-btn pk" href="#editar-${hid(f.id)}-1">Editar meu plano</a>` : ""}
        <button class="pv-btn gh" data-act="share">Compartilhar perfil</button>
        <button class="pv-btn gh" data-act="resumo">Copiar resumo</button>
        <button class="pv-btn gh" data-act="print">PDF / Imprimir</button>
        <a class="pv-btn tx" href="#handoff">← Handoff</a>
      </div>
    </div>
    <section class="kpis">
      ${kpi("cal", false, "Dias off (escala)", f.inicio ? `${fmtShort(f.inicio)} → ${fmtShort(f.fim)}` : "—", f.periods.length > 1 ? esc(periodText(f)) : f.inicio ? "" : "sem dias marcados")}
      ${kpi("out", true, "Volta em", fmtShort(volta), voltaEm != null && voltaEm > 0 ? `daqui a ${voltaEm} dia${voltaEm === 1 ? "" : "s"}` : "data de retorno")}
      ${kpi("doc", false, "Demandas passadas", ds.length, (() => { const n = ds.filter((d) => assumidoOf(f.id, d)).length; return n === 1 ? "1 já assumida" : n + " já assumidas"; })())}
      ${kpi("alert", true, "Sem responsável", semResp ? `<span style="color:var(--pink)">${semResp}</span>` : 0, semResp ? "alguém pode assumir?" : "tudo coberto")}
    </section>
    ${!p.publicado ? `<div class="pv-alert">Este plano ainda é um <b>rascunho</b>: ${esc(nome)} pode estar terminando de preencher.</div>` : ""}
    ${p.recado ? `<div class="pv-sec"><div class="pv-quote"><small>Recado de ${esc(nome)}</small>${linkify(p.recado)}</div></div>` : ""}
    <div class="pv-sec"><div class="pv-sec-h"><h2>Quem cobre</h2>${p.gestor ? `<small>Gestor(a): <b>${esc(p.gestor)}</b></small>` : ""}</div>
      ${subs.length ? `<div class="pv-grid">${subs.map((s) => { const pe = D.people().find((x) => x.name.trim().toLowerCase() === s.nome.trim().toLowerCase()); return `<div class="pv-card"><div class="pv-row" style="gap:10px">${pe ? `<span class="pv-av" style="background:${esc(pe.color)}">${esc(initials(pe.name))}</span>` : ""}<h3>${esc(s.nome)}</h3></div>${s.cobre ? `<p>${nl2br(s.cobre)}</p>` : ""}${s.contato ? `<b>${linkify(s.contato)}</b>` : ""}</div>`; }).join("")}</div>` : `<div class="pv-empty">Nenhum substituto definido.</div>`}
      ${coverageHint(f)}
    </div>
    <div class="pv-sec"><div class="pv-sec-h"><h2>Demandas em andamento</h2><small>Por prioridade e prazo</small></div>
      ${demandasOrd.length ? `<div class="pv-grid two">${demandasOrd.map((d) => demandaCard(d, interactive && canB, f.id)).join("")}</div>` : `<div class="pv-empty">Nenhuma demanda listada.</div>`}</div>
    ${(p.rotinas || []).some((r) => r.titulo) ? `<div class="pv-sec"><div class="pv-sec-h"><h2>Rotinas</h2></div><div class="pv-grid two">${p.rotinas.filter((r) => r.titulo).map((r) => `<div class="pv-card"><div class="pv-row pv-spread"><span class="pv-tag">${esc(r.frequencia)}</span>${r.responsavel ? `<b style="font-size:12px">${esc(r.responsavel)}</b>` : ""}</div><h3>${esc(r.titulo)}</h3>${r.comoFazer ? `<p>${linkify(r.comoFazer)}</p>` : ""}</div>`).join("")}</div></div>` : ""}
    ${(p.contatos || []).some((c) => c.nome) ? `<div class="pv-sec"><div class="pv-sec-h"><h2>Contatos-chave</h2></div><div class="pv-grid">${p.contatos.filter((c) => c.nome).map((c) => `<div class="pv-card"><div><h3>${esc(c.nome)}</h3><span class="pv-sub">${esc([c.papel, c.empresa].filter(Boolean).join(" · "))}</span></div>${c.contato ? `<b>${linkify(c.contato)}</b>` : ""}${c.obs ? `<p>${nl2br(c.obs)}</p>` : ""}</div>`).join("")}</div></div>` : ""}
    ${(p.acessos || []).some((a) => a.titulo) ? `<div class="pv-sec"><div class="pv-sec-h"><h2>Arquivos e acessos</h2></div><div class="pv-card"><dl class="pv-dl">${p.acessos.filter((a) => a.titulo).map((a) => `<dt>${esc(a.titulo)}</dt><dd>${safeUrl(a.link) ? `<a href="${esc(safeUrl(a.link))}" target="_blank" rel="noopener noreferrer"><b>${esc(a.onde || "Abrir")}</b> ↗</a>` : esc(a.onde)}${a.obs ? "\n" + esc(a.obs) : ""}</dd>`).join("")}</dl></div></div>` : ""}
    <div class="pv-sec"><div class="pv-sec-h"><h2>Em caso de emergência</h2></div>
      <div class="pv-card dk"><dl class="pv-dl"><dt>Pode ser contatado(a)?</dt><dd>${regra}</dd>${e.canal && e.regra !== "nunca" ? `<dt>Canal</dt><dd>${linkify(e.canal)}</dd>` : ""}${e.oQueE ? `<dt>O que é emergência</dt><dd>${esc(e.oQueE)}</dd>` : ""}</dl></div></div>
    <div class="pv-sec"><div class="pv-sec-h"><h2>Diário de bordo</h2><small>O que aconteceu enquanto ${esc(nome)} esteve fora</small></div>
      ${interactive && canB ? `<div class="pv-noprint" style="margin-bottom:10px"><button class="pv-btn dk" data-act="addLog">+ Registrar atualização</button></div>` : ""}
      ${diario.length ? `<ul class="pv-log">${diario.slice().reverse().map((l) => `<li><div class="m">${esc(authorName(l))} · <span class="pv-muted" style="font-weight:400">${fmtDateTime(l.data)}</span>${l.demandaTitulo ? ` · <span class="pv-tag">${esc(l.demandaTitulo)}</span>` : ""}</div><p>${linkify(l.texto)}</p></li>`).join("")}</ul>` : `<div class="pv-empty">Nada registrado ainda. Quem cobre pode anotar decisões, entregas e novidades aqui — é o resumo que ${esc(nome)} vai ler na volta.</div>`}</div>
    ${p.mensagemAusencia ? `<div class="pv-sec pv-noprint"><div class="pv-sec-h"><h2>Mensagem de ausência</h2><button class="pv-btn gh sm" data-act="copiarMsg">Copiar</button></div><pre class="pv-msg">${esc(p.mensagemAusencia)}</pre></div>` : ""}
    <p class="pv-muted" style="font-size:11.5px;margin-top:18px">Atualizado em ${fmtDateTime(p.atualizadoEm)}</p>`;
  }
  function demandaCard(d, interactive, dono) {
    const as = assumidoOf(dono, d);
    const pr = { alta: "Alta", media: "Média", baixa: "Baixa" }[d.prioridade] || "Média";
    const urls = String(d.links || "").split(/\s+/).map(safeUrl).filter(Boolean);
    const prazo = parseDate(d.prazo), atrasada = prazo && prazo < today();
    return `<article class="pv-card">
      <div class="pv-row pv-spread"><div class="pv-row"><span class="pv-tag ${esc(d.prioridade || "media")}">${pr}</span><span class="pv-tag">${esc(d.status)}</span></div>
        ${d.prazo ? `<b style="font-size:12px" class="${atrasada ? "pv-accent" : ""}">${atrasada ? "Venceu " : "Prazo "}${fmtShort(d.prazo)}</b>` : ""}</div>
      <div><h3>${esc(d.titulo)}</h3>${d.cliente ? `<span class="pv-sub">${esc(d.cliente)}</span>` : ""}</div>
      ${hasText(d.contexto) ? `<div class="pv-rich"><b>Contexto</b>${toRich(d.contexto)}</div>` : ""}
      ${hasText(d.proximosPassos) ? `<div class="pv-rich"><b>Próximos passos</b>${toRich(d.proximosPassos)}</div>` : ""}
      ${urls.length ? `<div class="pv-row">${urls.map((u, i) => `<a class="pv-btn gh sm" href="${esc(u)}" target="_blank" rel="noopener noreferrer">Link ${i + 1} ↗</a>`).join("")}</div>` : ""}
      <div class="pv-dem-f">
        ${as ? `<span class="pv-assumido">Assumida por ${esc(as.nome)}</span>` : d.responsavel ? `<span style="font-size:12px">Responsável: <b>${esc(d.responsavel)}</b></span>` : `<span class="pv-accent" style="font-size:12px"><b>Sem responsável</b></span>`}
        ${interactive && !as ? `<button class="pv-btn pk sm pv-noprint" data-act="assumir" data-id="${esc(d.id)}">Assumir</button>` : ""}
      </div>
    </article>`;
  }
  function resumo(f) {
    const p = f.plano; const L = [];
    L.push(`Recesso de ${f.nome}${f.area ? " (" + f.area + ")" : ""}`);
    L.push(`Off: ${f.periods.length ? periodText(f) : "sem dias na escala"} · volta ${fmt(p.retorno || nextBusinessDay(f.fim))}`);
    const subs = (p.substitutos || []).filter((s) => s.nome); if (subs.length) L.push("Quem cobre: " + subs.map((s) => s.nome + (s.cobre ? " (" + s.cobre + ")" : "")).join("; "));
    const ds = (p.demandas || []).filter((d) => d.titulo);
    if (ds.length) { L.push("", "Demandas:"); ds.forEach((d) => { const a = assumidoOf(f.id, d); L.push(`• ${d.titulo}${d.cliente ? " — " + d.cliente : ""} · ${d.status} · ${(a && a.nome) || d.responsavel || "SEM RESPONSÁVEL"}${d.prazo ? " · prazo " + fmt(d.prazo) : ""}`); }); }
    const e = p.emergencia || {}; L.push("", "Emergência: " + ({ nunca: "não contatar", emergencia: "só em emergência", sim: "pode contatar" }[e.regra] || "—") + (e.canal && e.regra !== "nunca" ? " · " + e.canal : ""));
    return L.join("\n");
  }

  /* ---------------- AJUDA ---------------- */
  function renderHelp() {
    current = null;
    const feats = [
      ["Escala de dias off", "O calendário do time: arraste para marcar, veja quem está off em cada dia e os picos de ausência."],
      ["Cada um edita o seu", "Entrando com o e-mail @digi.ag, você assume a sua linha. Daí em diante, só você muda seus dias e seu plano; o banco recusa a escrita de qualquer outra pessoa."],
      ["Plano por pessoa", "O ícone de documento na linha da escala abre o plano (rosa = já tem plano). Todos veem as instruções; só a dona ou o dono edita."],
      ["Salvo na hora, para todos", "Cada mudança é gravada assim que você solta a barra ou digita. O selo “Salvo para todos às hh:mm” confirma. Se algo falhar, a página avisa e desfaz."],
      ["Datas sempre iguais", "O plano usa os dias marcados na escala. Mudou a barra, o plano e a mensagem de ausência acompanham."],
      ["Cobertura com alerta", "Se quem vai cobrir você também estiver off nos mesmos dias, o plano avisa."],
      ["Demandas com próximo passo", "Contexto, status, prioridade, prazo, links e responsável. O time pode clicar em “Assumir”."],
      ["Rotinas, contatos e acessos", "O que acontece toda semana, quem pode aparecer e onde estão os arquivos — com alerta se alguém colar uma senha."],
      ["Emergência e ausência", "Regra clara de contato e a mensagem de ausência gerada a partir dos seus dias e substitutos."],
      ["Checklist e prontidão", "Uma nota de 0 a 100% mostra o que falta antes de sair."],
      ["Diário de bordo", "Quem cobre registra o que aconteceu, com o próprio login. Quem volta lê um resumo, sem caçar mensagens."],
    ];
    view.innerHTML = `
      <div class="pv-hero"><div><h1>Como funciona a <span class="pv-accent">Escala de Recessos</span></h1><p>Todo o time vê a escala e os planos. Cada pessoa entra com o e-mail @digi.ag e edita só o próprio recesso.</p></div></div>
      <section class="kpis">
        ${kpi("cal", false, "1 · Entre", "e marque", "escolha seu nome e arraste na sua linha")}
        ${kpi("doc", true, "2 · Planeje", "8 etapas", "cobertura, demandas, rotinas, acessos…")}
        ${kpi("check", false, "3 · Publique", "para o time", "o plano aparece no quadro de Handoff")}
        ${kpi("out", true, "4 · Descanse", "diário", "o time assume e registra o que aconteceu")}
      </section>
      <div class="pv-sec"><div class="pv-sec-h"><h2>O que tem aqui</h2></div>
        <div class="pv-grid">${feats.map(([t, d]) => `<div class="pv-card"><h3>${t}</h3><p class="pv-sub" style="font-size:12.5px">${d}</p></div>`).join("")}</div></div>
      <div class="pv-sec"><div class="pv-sec-h"><h2>Boas práticas</h2></div>
        <div class="pv-grid two">
          <div class="pv-quote"><small>Comece duas semanas antes</small>Dá tempo de combinar com quem cobre e de fechar pendências.</div>
          <div class="pv-quote"><small>Faça o handoff ao vivo</small>Use o plano como roteiro de uma call de 30 minutos com quem vai cobrir.</div>
          <div class="pv-quote"><small>Escreva o próximo passo, não o histórico</small>Quem assume precisa saber o que fazer amanhã.</div>
        </div></div>`;
  }

  /* ---------------- MINHA ÁREA ---------------- */
  function renderMine() {
    current = null;
    const me = D.me();
    const box = (t, d, btn) => `<div class="pv-hero"><div><h1>${t}</h1><p>${d}</p></div><div class="pv-row">${btn || ""}</div></div>`;
    if (!me.id) { view.innerHTML = box("Minha área", "Entre com seu e-mail @digi.ag para marcar seus dias off e preencher seu handoff.", D.login ? `<button class="pv-btn pk" data-act="login">Entrar</button>` : ""); return; }
    if (!D.canSelf()) { view.innerHTML = box("Minha área", esc(D.whoText())); return; }
    if (!D.joined()) { view.innerHTML = box("Minha área", "Você ainda não está na escala. Escolha seu nome para começar.", `<button class="pv-btn pk" data-act="meJoin">Sou eu na escala</button>`); return; }
    const p = D.people().find((x) => x.id === me.id); if (!p) { view.innerHTML = box("Minha área", "Carregando…"); return; }
    const f = ficha(me.id), st = statusOf(f), r = readiness(f);
    const volta = (f.plano && f.plano.retorno) || nextBusinessDay(f.fim);
    const days = p.periods.reduce((n, x) => n + Math.round((parseDate(x.e) - parseDate(x.s)) / 864e5) + 1, 0);
    view.innerHTML = `
      <div class="pv-hero">
        <span class="pv-av lg" style="background:${esc(p.color)}">${esc(initials(p.name))}</span>
        <div><h1>Olá, ${esc(firstName(p.name))}</h1><p>${esc([p.area, me.email].filter(Boolean).join(" · "))}</p></div>
        <div class="pv-row"><button class="pv-btn pk" data-act="share">Compartilhar meu perfil</button><button class="pv-btn gh" data-act="meEdit">Nome, área e cor</button>${D.hasAuth() ? `<button class="pv-btn gh" data-act="mePw">Trocar senha</button>` : ""}</div>
      </div>
      <section class="kpis">
        ${kpi("cal", false, "Meus dias off", days, p.periods.length ? esc(periodText(f)) : "nenhum dia marcado")}
        ${kpi("out", true, "Volta em", f.fim ? fmtShort(volta) : "—", f.fim ? "data de retorno" : "marque seus dias")}
        ${kpi("doc", false, "Meu handoff", st.id === "semplano" ? "—" : (f.plano.publicado ? "Publicado" : "Rascunho"), st.id === "semplano" ? "ainda não começou" : "")}
        ${kpi("check", true, "Prontidão", r.pct + "%", "do handoff")}
      </section>
      <div class="pv-sec"><div class="pv-sec-h"><h2>Meus dias off</h2><a class="pv-btn tx sm" href="#escala">Ver na escala →</a></div>
        <div class="pv-card">
          ${periodsEditor(p)}
        </div></div>
      <div class="pv-sec"><div class="pv-sec-h"><h2>Meu handoff</h2><small>O que fica com quem enquanto você estiver fora</small></div>
        <div class="pv-card">
          <div class="pv-row pv-spread"><span class="pv-tag ${st.id}">${st.id === "semplano" ? "Ainda não começou" : st.label}</span><b>${r.pct}%</b></div>
          <div class="pv-meter"><i style="width:${r.pct}%"></i></div>
          <ul class="pv-todo" style="columns:2;column-gap:24px">${r.items.map(([t, ok]) => `<li class="${ok ? "done" : ""}">${t}</li>`).join("")}</ul>
          <div class="pv-row"><a class="pv-btn pk" href="#editar-${hid(me.id)}-1">${f.plano ? "Editar meu handoff" : "Criar meu handoff"}</a>${f.plano ? `<a class="pv-btn gh" href="#${hid(me.id)}">Ver como o time vê</a>` : ""}</div>
        </div></div>`;
  }
  /* editor de período de recesso (Minha área e etapa 1 do handoff) */
  function periodsEditor(p) {
    return `<p class="pv-note" style="margin:0 0 10px"><b>Marque o período em que você estará de recesso:</b> o primeiro e o último dia em que estará fora. Não é o seu último dia de trabalho, nem o dia em que você volta.<br>Ex.: trabalha até 26/12 e volta em 02/01 → começo <b>27/12</b>, fim <b>01/01</b>.</p>
      ${p.periods.length ? p.periods.map((x, i) => `<div class="pv-row" style="align-items:flex-end;gap:12px;flex-wrap:wrap;margin-bottom:6px">
        <label class="pv-field" style="width:190px"><span>Começo do recesso</span><input class="pv-in" type="date" data-per="${i}" data-k="s" value="${esc(x.s)}"><small>1º dia fora</small></label>
        <label class="pv-field" style="width:190px"><span>Fim do recesso</span><input class="pv-in" type="date" data-per="${i}" data-k="e" value="${esc(x.e)}"><small>último dia fora</small></label>
        <button class="pv-btn tx sm" data-act="meDelPer" data-i="${i}">Remover</button></div>`).join("") : `<div class="pv-row" style="align-items:flex-end;gap:12px;flex-wrap:wrap;margin-bottom:6px">
        <label class="pv-field" style="width:190px"><span>Começo do recesso</span><input class="pv-in" type="date" data-newper="s"><small>1º dia fora</small></label>
        <label class="pv-field" style="width:190px"><span>Fim do recesso</span><input class="pv-in" type="date" data-newper="e"><small>último dia fora</small></label></div>`}
      <div class="pv-row" style="margin-top:6px">${p.periods.length ? `<button class="pv-btn dk sm" data-act="meAddPer">+ Adicionar outro período</button>` : ""}<span class="pv-muted" style="font-size:11.5px">Salva na hora, para todos, e aparece na escala.</span></div>`;
  }
  const afterPeriods = () => setTimeout(() => { if (hash().name === "meu") renderMine(); else rerenderStep(); }, 60);
  function savePeriods(list) {
    const p = D.people().find((x) => x.id === D.me().id); if (!p) return;
    if (list.some((x) => x.s && x.e && x.e < x.s)) toast("O fim estava antes do começo: invertemos as datas.");
    const clean = list.filter((x) => x.s && x.e).map((x) => (x.e < x.s ? { s: x.e, e: x.s } : x));
    D.savePerson(Object.assign({}, p, { periods: D.mergePeriods(clean) }));
  }

  /* ---------------- ADMIN ---------------- */
  function renderAdmin() {
    current = null;
    if (!D.isAdmin()) {
      view.innerHTML = `<div class="pv-empty">Área só para administradores. ${!D.me().id && D.login ? `<button class="pv-btn pk sm" data-act="login">Entrar</button>` : ""}</div>`;
      return;
    }
    const rg = D.range(), recs = D.recs();
    const ps = D.people();
    const fmtP = (p) => p.periods.length ? p.periods.map((x) => x.s === x.e ? fmtShort(x.s) : fmtShort(x.s) + " → " + fmtShort(x.e)).join(", ") : "—";
    view.innerHTML = `
      <div class="pv-hero"><div><h1>Admin</h1><p>Você pode arrumar a escala de qualquer pessoa. Na aba <a href="#escala" style="color:var(--pink)">Escala</a>, arraste as barras de quem precisar; aqui ficam os demais ajustes.</p></div></div>
      <div class="pv-sec"><div class="pv-sec-h"><h2>Período padrão da escala</h2><small>O que todo mundo vê ao abrir a página</small></div>
        <div class="pv-card"><div class="pv-row" style="align-items:flex-end;gap:12px">
          <label class="pv-field" style="width:180px"><span>De</span><input class="pv-in" type="date" id="adS" value="${esc(rg.start)}"></label>
          <label class="pv-field" style="width:180px"><span>Até</span><input class="pv-in" type="date" id="adE" value="${esc(rg.end)}"></label>
          <button class="pv-btn pk" data-act="adRange">Salvar período</button></div></div></div>
      <div class="pv-sec"><div class="pv-sec-h"><h2>Pessoas na escala (${ps.length})</h2><button class="pv-btn dk sm" data-act="adAdd">+ Adicionar pessoa sem login</button></div>
        <div class="pv-card" style="padding:0;overflow-x:auto"><table class="pv-tbl">
          <thead><tr><th>Pessoa</th><th>Área</th><th>Dias off</th><th>Login</th><th>Handoff</th><th></th></tr></thead>
          <tbody>${ps.map((p) => { const r = p.own ? recs[p.id] || {} : null; return `<tr>
            <td><span class="pv-row" style="flex-wrap:nowrap"><span class="pv-av" style="background:${esc(p.color)};width:28px;height:28px;font-size:10px">${esc(initials(p.name))}</span><b>${esc(p.name)}</b></span></td>
            <td>${esc(p.area || "—")}</td>
            <td style="white-space:nowrap">${esc(fmtP(p))}</td>
            <td>${p.own ? esc((r && r.email) || "com login") : `<span class="pv-muted">sem login</span>`}</td>
            <td>${p.own && r && r.plano ? (r.plano.publicado ? "publicado" : "rascunho") : `<span class="pv-muted">—</span>`}</td>
            <td style="white-space:nowrap;text-align:right"><button class="pv-btn gh sm" data-act="adEdit" data-id="${esc(p.id)}">Editar</button> <button class="pv-btn tx sm" data-act="adDel" data-id="${esc(p.id)}">Remover</button></td>
          </tr>`; }).join("")}</tbody></table></div>
        <p class="pv-muted" style="font-size:12px;margin-top:8px">“Remover” de quem tem login apaga também o handoff da pessoa; a linha original dela (se houver) volta para a lista como “sem login”.</p></div>
      ${D.resetPassword ? `<div class="pv-sec"><div class="pv-sec-h"><h2>Senha</h2><small>Para quem esqueceu a senha</small></div>
        <div class="pv-card"><div class="pv-row" style="align-items:flex-end;gap:12px">
          <label class="pv-field" style="flex:1;min-width:220px"><span>E-mail @digi.ag</span><input class="pv-in" type="text" id="adMail" placeholder="nome@digi.ag"></label>
          <button class="pv-btn dk" data-act="adReset">Voltar para a senha padrão</button></div></div></div>` : ""}`;
  }

  /* ---------------- modais ---------------- */
  const lastAuthor = () => { try { return localStorage.getItem("digi-recesso-autor") || ""; } catch (e) { return ""; } };
  const setAuthor = (n) => { try { localStorage.setItem("digi-recesso-autor", n); } catch (e) {} };
  async function printPlan(f) {
    const css = [...document.querySelectorAll("style")].map((s) => s.textContent).join("\n");
    let pcss = ""; try { pcss = await (await fetch("planos.css")).text(); } catch (e) {}
    const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Plano de recesso · ${esc(f.nome)}</title><style>${css}\n${pcss}\n.pv-noprint{display:none!important}</style></head><body class="pv-mode">${document.querySelector("header").outerHTML}<main class="container" style="padding-top:18px">${viewHTML(f, false)}<div class="foot">Gerado em ${esc(new Date().toLocaleString("pt-BR"))} · Abra no navegador e use Imprimir → Salvar como PDF</div></main><script>window.addEventListener("load",function(){setTimeout(function(){window.print()},400)})<\/script></body></html>`;
    const dl = D.downloads();
    if (dl) { try { await dl.save({ filename: "plano-recesso-" + f.id + ".html", data: html }); toast("Abra o arquivo baixado para imprimir ou salvar em PDF"); return; } catch (e) {} }
    try { window.print(); } catch (e) { toast("Use Ctrl+P para imprimir."); }
  }

  /* ---------------- eventos ---------------- */
  view.addEventListener("input", (ev) => {
    const el = ev.target;
    if (el.matches(".pv-search")) { homeQuery = el.value; clearTimeout(el._t); el._t = setTimeout(() => { renderHome(); const s = view.querySelector(".pv-search"); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }, 250); return; }
    if (el.dataset && el.dataset.rich != null) { if (!current) return; setPath(current, el.dataset.rich, sanitizeRich(el.innerHTML)); scheduleSave(); refreshScore(); return; }
    if (!current || !el.dataset.bind) return;
    setPath(current, el.dataset.bind, el.value);
    scheduleSave(); refreshScore();
    const pw = document.getElementById("pvPw"); if (pw) pw.hidden = !hasPassword(current);
  });
  view.addEventListener("change", async (ev) => {
    const el = ev.target;
    if (el.dataset.per != null) {
      const p = D.people().find((x) => x.id === D.me().id); if (!p) return;
      const list = p.periods.map((x) => ({ ...x }));
      const i = Number(el.dataset.per); if (!list[i] || !el.value) return;
      list[i][el.dataset.k] = el.value;
      savePeriods(list); el.blur(); afterPeriods(); return;
    }
    if (el.dataset.newper) {
      const box = el.closest(".pv-field").parentElement;
      const s = box.querySelector('[data-newper="s"]').value, e = box.querySelector('[data-newper="e"]').value;
      if (s && !e) { box.querySelector('[data-newper="e"]').value = s; box.querySelector('[data-newper="e"]').focus(); return; }
      if (!s || !e) return;
      savePeriods([{ s, e }]); el.blur(); afterPeriods(); return;
    }
    if (el.dataset.check && current) { current.checklist = current.checklist || {}; current.checklist[el.dataset.check] = el.checked; scheduleSave(); rerenderStep(); return; }
    if (el.dataset.bind && current && (/\.(nome|responsavel)$/.test(el.dataset.bind) || el.dataset.bind === "emergencia.regra")) rerenderStep();
  });
  /* barra do editor: não tira o cursor do texto ao clicar */
  let savedRange = null;
  view.addEventListener("mousedown", (ev) => {
    const cb = ev.target.closest("[data-cmd]"); if (!cb) return;
    ev.preventDefault();
    const sel = window.getSelection(); savedRange = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
  });
  view.addEventListener("focusout", (ev) => {
    const ed = ev.target.closest && ev.target.closest("[data-rich]");
    if (ed && !richText(ed.innerHTML) && !/<(ul|ol)/i.test(ed.innerHTML)) { ed.innerHTML = ""; if (current) { setPath(current, ed.dataset.rich, ""); scheduleSave(); } }
  });
  function richCommand(btn) {
    const ed = btn.closest(".pv-rte").querySelector("[data-rich]");
    const cmd = btn.dataset.cmd;
    const restore = () => { ed.focus(); if (savedRange) { const s = window.getSelection(); s.removeAllRanges(); s.addRange(savedRange); } };
    const done = () => ed.dispatchEvent(new Event("input", { bubbles: true }));
    if (cmd !== "link") { restore(); document.execCommand(cmd, false, null); done(); return; }
    const selText = savedRange ? savedRange.toString() : "";
    D.showModal(`<h3>Inserir link</h3><p class="s">Cole o endereço (Azure, Sharepoint, Figma…).</p>
      <label for="pv-lu">Endereço</label><input type="text" id="pv-lu" placeholder="https://…">
      ${selText ? "" : `<label for="pv-lt">Texto do link</label><input type="text" id="pv-lt" placeholder="Ex.: tarefa no Azure">`}
      <div class="err" id="f-err"></div>
      <div class="acts"><button class="mb gh" id="f-cancel">Cancelar</button><button class="mb pk" id="f-ok">Inserir</button></div>`);
    const go = () => {
      let u = document.getElementById("pv-lu").value.trim();
      if (u && !/^[a-z]+:\/\//i.test(u)) u = "https://" + u;
      if (!safeUrl(u)) { document.getElementById("f-err").textContent = "Use um endereço que comece com https://"; return; }
      const tEl = document.getElementById("pv-lt"), t = tEl ? (tEl.value.trim() || u) : "";
      D.closeModal(); restore();
      if (selText) document.execCommand("createLink", false, u);
      else document.execCommand("insertHTML", false, `<a href="${esc(u)}">${esc(t)}</a>&nbsp;`);
      done();
    };
    document.getElementById("f-ok").onclick = go;
    document.getElementById("f-cancel").onclick = () => { D.closeModal(); restore(); };
    document.getElementById("pv-lu").addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    setTimeout(() => document.getElementById("pv-lu").focus(), 30);
  }
  view.addEventListener("click", async (ev) => {
    const b = ev.target.closest("button");
    if (!b) return;
    if (b.dataset.cmd) { richCommand(b); return; }
    if (b.dataset.filter) { homeFilter = b.dataset.filter; renderHome(); return; }
    if (b.dataset.step) { await flushSave(); location.hash = "editar-" + hid(current.id) + "-" + b.dataset.step; return; }
    if (b.dataset.add) { const k = b.dataset.add; current[k] = current[k] || []; current[k].push(blank[k]()); scheduleSave(); rerenderStep(); const items = view.querySelectorAll("#pvBody .pv-item"); const last = items[items.length - 1]; if (last) { last.scrollIntoView({ behavior: "smooth", block: "center" }); const i = last.querySelector("input,textarea"); if (i) i.focus({ preventScroll: true }); } return; }
    if (b.dataset.remove) { const arr = current[b.dataset.remove]; const it = arr[Number(b.dataset.i)]; const has = Object.entries(it).some(([k, v]) => k !== "id" && v && !["em andamento", "media", "semanal"].includes(v)); if (has && !(await ask("Remover este item?", "Não dá para desfazer.", "Remover"))) return; arr.splice(Number(b.dataset.i), 1); scheduleSave(); rerenderStep(); return; }
    if (b.dataset.move) { const arr = current[b.dataset.move]; const i = Number(b.dataset.i), j = i - 1; [arr[i], arr[j]] = [arr[j], arr[i]]; scheduleSave(); rerenderStep(); return; }
    const id = current ? current.id : (hash().id || "");
    const f = () => Object.assign(ficha(id), current ? { plano: current } : {});
    switch (b.dataset.act) {
      case "pick": pickPerson(); break;
      case "login": D.login(); break;
      case "share": { const h = hash(); shareProfile(h.name === "plano" || h.name === "editar" ? h.id : D.me().id); break; }
      case "adRange": {
        const a = document.getElementById("adS").value, z = document.getElementById("adE").value;
        if (!a || !z || z < a) { toast("Confira as datas: o fim precisa ser depois do início."); return; }
        try { await D.saveDefaultRange(a, z); toast("Período padrão salvo para todos."); } catch (e) {}
        break;
      }
      case "adAdd": D.openPerson(null); break;
      case "meJoin": D.openJoin(() => renderMine()); break;
      case "meEdit": D.openPerson(D.me().id); break;
      case "mePw": D.changePassword(); break;
      case "meAddPer": {
        const p = D.people().find((x) => x.id === D.me().id); if (!p) return;
        const base = p.periods.length ? parseDate(p.periods[p.periods.length - 1].e) : parseDate(D.range().start);
        const s0 = new Date(base); if (p.periods.length) s0.setDate(s0.getDate() + 2);
        savePeriods(p.periods.concat([{ s: toISO(s0), e: toISO(s0) }])); afterPeriods(); break;
      }
      case "meDelPer": {
        const p = D.people().find((x) => x.id === D.me().id); if (!p) return;
        savePeriods(p.periods.filter((_, i) => i !== Number(b.dataset.i))); afterPeriods(); break;
      }
      case "adEdit": D.openPerson(b.dataset.id); break;
      case "adDel": {
        const p = D.people().find((x) => x.id === b.dataset.id); if (!p) return;
        if (!(await ask(`Remover ${p.name}?`, p.own ? "A linha e o handoff dessa pessoa serão apagados. Não dá para desfazer." : "A linha será apagada. Não dá para desfazer.", "Remover"))) return;
        D.deletePerson(p.id); toast(`${p.name} removido(a).`); break;
      }
      case "adReset": {
        const em = document.getElementById("adMail").value.trim().toLowerCase();
        if (!/@digi\.ag$/.test(em)) { toast("Digite um e-mail @digi.ag."); return; }
        if (!(await ask("Voltar para a senha padrão?", `A senha de ${em} volta a ser a senha padrão da equipe.`, "Confirmar"))) return;
        try { const r = await D.resetPassword(em); toast(r || "Pronto."); } catch (e) { toast("Não foi possível: " + (e.message || "erro")); }
        break;
      }
      case "gerarMsg": current.mensagemAusencia = autoMessage(f()); scheduleSave(); rerenderStep(); toast("Mensagem gerada — ajuste como quiser."); break;
      case "copiarMsg": copy(current.mensagemAusencia || autoMessage(f()), "Mensagem copiada!"); break;
      case "resumo": copy(resumo(f()), "Resumo copiado — cole no chat do time."); break;
      case "print": printPlan(f()); break;
      case "publish": {
        const ff = f();
        if (!ff.periods.length) { toast("Marque seus dias off na escala antes de publicar."); return; }
        current.publicado = true; if (!current.mensagemAusencia) current.mensagemAusencia = autoMessage(ff);
        pending = true; await flushSave(); toast("Plano publicado!"); rerenderStep(); break;
      }
      case "unpublish": current.publicado = false; scheduleSave(); rerenderStep(); break;
      case "export": copy(JSON.stringify(current, null, 2), "JSON do plano copiado."); break;
      case "delete": if (await ask("Excluir seu plano?", "Seus dias na escala continuam. Só o plano de handoff é apagado.", "Excluir")) { clearTimeout(saveTimer); pending = false; const pid = current.id; current = null; await removePlan(pid); toast("Plano excluído."); location.hash = "handoff"; } break;
      case "assumir": {
        if (!canBordo()) { toast(D.whoText()); return; }
        const d = (current.demandas || []).find((x) => x.id === b.dataset.id); if (!d) return;
        if (!local()) {
          if (!(await ask("Assumir esta demanda?", `“${d.titulo}”. Seu nome aparece como responsável e fica registrado no diário de bordo.`, "Assumir"))) return;
          try { await addBordo({ dono: id, tipo: "assumir", demanda: d.id, demandaTitulo: d.titulo, texto: "Assumiu esta demanda." }); toast("Demanda assumida."); } catch (e) {}
          renderView(id); break;
        }
        D.showModal(`<h3>Assumir demanda</h3><p class="s"><b>${esc(d.titulo)}</b></p><label for="pv-n">Seu nome</label><input type="text" id="pv-n" value="${esc(lastAuthor())}"><div class="err" id="f-err"></div><div class="acts"><button class="mb gh" id="f-cancel">Cancelar</button><button class="mb pk" id="f-ok">Assumir</button></div>`);
        document.getElementById("f-cancel").onclick = D.closeModal;
        document.getElementById("f-ok").onclick = async () => {
          const n = document.getElementById("pv-n").value.trim(); if (!n) { document.getElementById("f-err").textContent = "Coloque seu nome."; return; }
          setAuthor(n); D.closeModal();
          await addBordo({ dono: id, tipo: "assumir", demanda: d.id, demandaTitulo: d.titulo, texto: "Assumiu esta demanda.", autorNome: n });
          toast("Demanda assumida."); renderView(id);
        };
        break;
      }
      case "addLog": {
        if (!canBordo()) { toast(D.whoText()); return; }
        const ds = (current.demandas || []).filter((d) => d.titulo);
        D.showModal(`<h3>Registrar atualização</h3>
          ${local() ? `<label for="pv-a">Seu nome</label><input type="text" id="pv-a" value="${esc(lastAuthor())}">` : `<p class="s">Registrado como <b>${esc(D.me().email || "você")}</b>. Todo o time vê.</p>`}
          <label for="pv-d">Sobre</label><select id="pv-d"><option value="">Geral</option>${ds.map((d) => `<option value="${esc(d.id)}">${esc(d.titulo)}</option>`).join("")}</select>
          <label for="pv-t">O que aconteceu</label><textarea id="pv-t" style="font-family:inherit;font-size:13.5px" placeholder="Ex.: cliente aprovou a V2; ficou pendente o ajuste no rodapé."></textarea>
          <div class="err" id="f-err"></div><div class="acts"><button class="mb gh" id="f-cancel">Cancelar</button><button class="mb pk" id="f-ok">Registrar</button></div>`);
        document.getElementById("f-cancel").onclick = D.closeModal;
        document.getElementById("f-ok").onclick = async () => {
          const aEl = document.getElementById("pv-a"), a = aEl ? aEl.value.trim() : "", t = document.getElementById("pv-t").value.trim(), dm = document.getElementById("pv-d").value;
          if ((aEl && !a) || !t) { document.getElementById("f-err").textContent = aEl ? "Preencha seu nome e o que aconteceu." : "Escreva o que aconteceu."; return; }
          if (aEl) setAuthor(a);
          D.closeModal();
          const dd = ds.find((x) => x.id === dm);
          const entry = { dono: id, tipo: "nota", demanda: dm, demandaTitulo: dd ? dd.titulo : "", texto: t };
          if (aEl) entry.autorNome = a;
          try { await addBordo(entry); toast("Atualização registrada."); } catch (e) {}
          renderView(id);
        };
        break;
      }
    }
  });
  window.addEventListener("beforeunload", () => { if (pending && current && local()) { planos[current.id] = current; writeLocal(); } });

  /* ---------------- início ---------------- */
  route(true);
  if (D.ready) start(); else document.addEventListener("digi:ready", start, { once: true });
})();
