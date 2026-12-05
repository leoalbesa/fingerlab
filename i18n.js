// FingerLab translation engine: the app is written in English and this layer translates the rendered text on the fly.
// Loaded before the app script; the strings live in translations.js.
const LANGS = { es: 'Español', en: 'English', ca: 'Català', va: 'Valencià', eu: 'Euskara', gl: 'Galego', fr: 'Français', de: 'Deutsch' };
const LOCALES = { es: 'es-ES', en: 'en-US', eu: 'eu-ES', ca: 'ca-ES', va: 'ca-ES-valencia', gl: 'gl-ES', fr: 'fr-FR', de: 'de-DE' };
const LANG = (() => {
  try { const l = localStorage.getItem('progressor-lang'); if (l && LANGS[l]) return l; } catch (e) { }
  const n = (navigator.language || 'en').toLowerCase();
  if (n.includes('valencia')) return 'va'; if (n.startsWith('ca')) return 'ca'; if (n.startsWith('eu')) return 'eu';
  if (n.startsWith('gl')) return 'gl'; if (n.startsWith('fr')) return 'fr'; if (n.startsWith('de')) return 'de'; if (n.startsWith('es')) return 'es'; return 'en';
})();
function setLang(l) { try { localStorage.setItem('progressor-lang', l); } catch (e) { } location.reload(); }
const I18N = (() => {
  const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const TERMS = ['Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Emerald', 'Diamond', 'Master', 'Grandmaster', 'Challenger',
    'Half crimp', 'Open hand', 'Full crimp', 'Three-finger drag', 'Four-finger drag', 'Single finger', 'Two-finger pocket', 'Pinch', 'Sloper', 'Pull-up / other',
    'Warm-up', 'Max pull', 'Repeaters', 'Critical force', 'Endurance hold', 'Rehab program', 'Rehab (manual)',
    'A2 pulley', 'A3 pulley', 'A4 pulley', 'A2 + A3 pulleys', 'Flexor tendon', 'Lumbrical', 'Joint / capsule', 'Not sure yet',
    'Capacity · low load', 'Submax strength', 'Heavy · late stage'];
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const TERM_RE = new RegExp('(?<![\\w-])(' + TERMS.slice().sort((a, b) => b.length - a.length).map(esc).join('|') + ')(?![\\w-])', 'g');
  const M = MO.join('|'), W = WD.join('|');
  const TOK = new RegExp([
    `(?:${W}), (?:${M}) \\d{1,2}(?:, \\d{4})?`, `(?:${M}) \\d{1,2}, \\d{4}`, `(?:${M}) \\d{1,2}(?![\\d:])`,
    '\\d{1,2}/\\d{1,2}/\\d{4}', '\\d{1,2}:\\d{2} [AP]M', `(?<![\\w])(?:${W})(?![\\w])`,
    '(?<![\\w./])(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?(?![\\w])'].join('|'), 'g');
  let D = {}, PATS = [], loc = 'en-US', on = false;
  const fmtCache = {};
  const F = o => fmtCache[JSON.stringify(o)] || (fmtCache[JSON.stringify(o)] = new Intl.DateTimeFormat(loc, o));
  const yr = new Date().getFullYear();
  const EU_MO = ['urt.', 'ots.', 'mar.', 'api.', 'mai.', 'eka.', 'uzt.', 'abu.', 'ira.', 'urr.', 'aza.', 'abe.'], EU_WD = ['ig.', 'al.', 'ar.', 'az.', 'og.', 'or.', 'lr.'];
  const GL_MO = ['xan.', 'feb.', 'mar.', 'abr.', 'maio', 'xuño', 'xul.', 'ago.', 'set.', 'out.', 'nov.', 'dec.'], GL_WD = ['dom.', 'luns', 'mar.', 'mér.', 'xov.', 'ven.', 'sáb.'];
  function localGl(m) { // Galician by hand too, so it looks the same in every browser
    let r;
    if ((r = m.match(/^(\w{3}), (\w{3}) (\d+)(?:, (\d{4}))?$/))) return GL_WD[WD.indexOf(r[1])] + ' ' + r[3] + ' ' + GL_MO[MO.indexOf(r[2])] + (r[4] ? ' ' + r[4] : '');
    if ((r = m.match(/^(\w{3}) (\d+), (\d{4})$/))) return r[2] + ' ' + GL_MO[MO.indexOf(r[1])] + ' ' + r[3];
    if ((r = m.match(/^(\w{3}) (\d+)$/))) return r[2] + ' ' + GL_MO[MO.indexOf(r[1])];
    if ((r = m.match(/^(\d+)\/(\d+)\/(\d{4})$/))) return r[2] + '/' + r[1] + '/' + r[3];
    if ((r = m.match(/^(\d+):(\d+) ([AP])M$/))) return String((+r[1] % 12) + (r[3] === 'P' ? 12 : 0)).padStart(2, '0') + ':' + r[2];
    if (/^[A-Z][a-z]{2}$/.test(m)) return GL_WD[WD.indexOf(m)];
    const frac = (m.split('.')[1] || '').length;
    return new Intl.NumberFormat('es-ES', { minimumFractionDigits: frac, maximumFractionDigits: frac, useGrouping: m.includes(',') }).format(+m.replace(/,/g, ''));
  }
  function localEu(m) { // Chrome builds don't always ship Basque date data, so format it by hand
    let r;
    if ((r = m.match(/^(\w{3}), (\w{3}) (\d+)(?:, (\d{4}))?$/))) return (r[4] ? r[4] + ', ' : '') + EU_MO[MO.indexOf(r[2])] + ' ' + r[3] + ', ' + EU_WD[WD.indexOf(r[1])];
    if ((r = m.match(/^(\w{3}) (\d+), (\d{4})$/))) return r[3] + ', ' + EU_MO[MO.indexOf(r[1])] + ' ' + r[2];
    if ((r = m.match(/^(\w{3}) (\d+)$/))) return EU_MO[MO.indexOf(r[1])] + ' ' + r[2];
    if ((r = m.match(/^(\d+)\/(\d+)\/(\d{4})$/))) return r[3] + '/' + r[1].padStart(2, '0') + '/' + r[2].padStart(2, '0');
    if ((r = m.match(/^(\d+):(\d+) ([AP])M$/))) return String((+r[1] % 12) + (r[3] === 'P' ? 12 : 0)).padStart(2, '0') + ':' + r[2];
    if (/^[A-Z][a-z]{2}$/.test(m)) return EU_WD[WD.indexOf(m)];
    const frac = (m.split('.')[1] || '').length;
    return new Intl.NumberFormat('es-ES', { minimumFractionDigits: frac, maximumFractionDigits: frac, useGrouping: m.includes(',') }).format(+m.replace(/,/g, ''));
  }
  function local(m) { // one date/time/number token from the English UI -> target locale
    if (loc.startsWith('eu')) return localEu(m); if (loc.startsWith('gl')) return localGl(m);
    let r;
    if ((r = m.match(/^(\w{3}), (\w{3}) (\d+)(?:, (\d{4}))?$/))) {
      const wd = WD.indexOf(r[1]), mo = MO.indexOf(r[2]), d = +r[3];
      let y = r[4] ? +r[4] : [yr, yr + 1, yr - 1].find(y => new Date(y, mo, d).getDay() === wd) || yr;
      return F({ weekday: 'short', day: 'numeric', month: 'short', ...(r[4] ? { year: 'numeric' } : {}) }).format(new Date(y, mo, d));
    }
    if ((r = m.match(/^(\w{3}) (\d+), (\d{4})$/))) return F({ day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(+r[3], MO.indexOf(r[1]), +r[2]));
    if ((r = m.match(/^(\w{3}) (\d+)$/))) return F({ day: 'numeric', month: 'short' }).format(new Date(yr, MO.indexOf(r[1]), +r[2]));
    if ((r = m.match(/^(\d+)\/(\d+)\/(\d{4})$/))) return F({ day: 'numeric', month: 'numeric', year: 'numeric' }).format(new Date(+r[3], +r[1] - 1, +r[2]));
    if ((r = m.match(/^(\d+):(\d+) ([AP])M$/))) return F({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(2000, 0, 1, (+r[1] % 12) + (r[3] === 'P' ? 12 : 0), +r[2]));
    if ((r = m.match(/^[A-Z][a-z]{2}$/))) return F({ weekday: 'short' }).format(new Date(2023, 0, 1 + WD.indexOf(m)));
    const frac = (m.split('.')[1] || '').length, v = +m.replace(/,/g, '');
    return new Intl.NumberFormat(loc, { minimumFractionDigits: frac, maximumFractionDigits: frac, useGrouping: m.includes(',') }).format(v);
  }
  const fill = (s, v, t) => s.replace(/\{(t?)(\d+)\}/g, (x, k, i) => (k ? t : v)[+i] ?? x);
  const onlyPh = k => !/[A-Za-z]/.test(k.replace(/\{t?\d+\}/g, ''));
  function norm(s) { const v = []; return { k: s.replace(TOK, m => (v.push(m), '{' + (v.length - 1) + '}')), v }; }
  function normT(k) { const t = []; return { k: k.replace(TERM_RE, m => (t.push(m), '{t' + (t.length - 1) + '}')), t }; }
  function core(s) {
    if (D[s] != null) return D[s];
    const n = norm(s), v = n.v.map(local);
    if (D[n.k] != null) return fill(D[n.k], v, []);
    const nt = normT(n.k), t = nt.t.map(x => D[x] ?? x);
    if (D[nt.k] != null) return fill(D[nt.k], v, t);
    for (const [re, out] of PATS) { const mm = nt.k.match(re); if (mm) { let i = 1; return fill(out.replace(/\{\*\}/g, () => mm[i++]), v, t); } }
    if (onlyPh(nt.k)) return fill(nt.k, v, t);
    return null;
  }
  // leaf: exact key, with/without final period or colon, unbalanced bracket stripped
  function leaf(q) {
    let c = core(q); if (c != null) return c;
    if (!/[.!?:)]$/.test(q) && (c = core(q + '.')) != null) return c.replace(/\.$/, '');
    if (/[^.]\.$/.test(q) && (c = core(q.slice(0, -1))) != null) return c + '.';
    if (/:$/.test(q) && (c = leaf(q.slice(0, -1))) != null) return c + ':';
    if (q[0] === '(' && !q.includes(')') && (c = leaf(q.slice(1))) != null) return '(' + c;
    if (q.endsWith(')') && !q.includes('(') && (c = leaf(q.slice(0, -1))) != null) return c + ')';
    if (q.endsWith('):') && !q.includes('(') && (c = leaf(q.slice(0, -2))) != null) return c + '):';
    return null;
  }
  function parens(q) { // translate (bracketed) parts and the text around them separately
    if (!/\([^()]*\)/.test(q)) return null;
    let hit = false;
    const out = q.split(/(\([^()]*\))/).map(x => {
      if (!x.trim()) return x;
      const pr = x.match(/^\((.*)\)$/), inner = pr ? pr[1] : x, l = inner.match(/^\s*/)[0], t = inner.match(/\s*$/)[0], c2 = leaf(inner.trim());
      if (c2 != null) hit = true; const r = c2 != null ? l + c2 + t : inner; return pr ? '(' + r + ')' : r;
    }).join('');
    return hit ? out : null;
  }
  // try the whole text, then split it ever finer: sentences, then · — → |, then : ;, then commas
  const LEVELS = [/((?<=[.!?…]) (?=[A-Z¡¿("'0-9{]))/, /( · | — | – | → | ← | \| )/, /(: |; )/, /(, )/];
  const missing = new Set();
  function trH(q, lv) {
    const c = leaf(q); if (c != null) return c;
    for (; lv < LEVELS.length; lv++) {
      const parts = q.split(LEVELS[lv]); if (parts.length < 2) continue;
      let hit = false;
      const r = parts.map((p, i) => {
        if (i % 2) return p; const pl = p.match(/^\s*/)[0], pt = p.match(/\s*$/)[0], q2 = p.trim(); if (!q2) return p;
        const t = trH(q2, lv + 1); if (t != null) { hit = true; return pl + t + pt; }
        if (/[A-Za-z]{3}/.test(q2)) missing.add(q2); return p;
      }).join('');
      return hit ? r : null;
    }
    return parens(q);
  }
  function tr(src) {
    if (!on || !src) return src;
    const lead = src.match(/^\s*(?:[—·]\s+)?/)[0], trail = src.match(/\s*$/)[0], s = src.slice(lead.length).trim().replace(/\s+/g, ' ');
    if (!s || !/[A-Za-z0-9]/.test(s)) return src;
    const r = trH(s, 0);
    if (r == null) { missing.add(s); return src; }
    return lead + r + trail;
  }
  const done = new WeakMap(), ATTR = ['placeholder', 'title', 'aria-label'];
  function node(n) {
    if (n.nodeType === 3) {
      const p = n.parentNode; if (!p || /^(SCRIPT|STYLE|TEXTAREA)$/.test(p.nodeName) || (p.closest && p.closest('.notr'))) return;
      const v = n.nodeValue; if (done.get(n) === v) return;
      if (p.nodeName === 'OPTION' && !p.hasAttribute('value')) p.setAttribute('value', p.textContent);
      const o = tr(v); done.set(n, o); if (o !== v) n.nodeValue = o;
    } else if (n.nodeType === 1) {
      if (n.closest && n.closest('.notr')) return;
      for (const a of ATTR) if (n.hasAttribute(a)) { const v = n.getAttribute(a), o = tr(v); if (o !== v) n.setAttribute(a, o); }
      if (n.nodeName === 'INPUT' && /^(button|submit)$/.test(n.type)) { const o = tr(n.value); if (o !== n.value) n.value = o; }
      for (const c of n.childNodes) node(c);
    }
  }
  function start(dict) {
    if (LANG === 'en') return; D = dict; loc = LOCALES[LANG]; on = true;
    PATS = Object.keys(D).filter(k => k.includes('{*}')).map(k => [new RegExp('^' + esc(k).split('\\{\\*\\}').join('(.+?)') + '$'), D[k]]);
    document.documentElement.lang = LANG === 'va' ? 'ca' : LANG;
    node(document.body);
    new MutationObserver(ms => { for (const m of ms) { if (m.type === 'characterData') node(m.target); else if (m.type === 'attributes') { const v = m.target.getAttribute(m.attributeName); if (v) { const o = tr(v); if (o !== v) m.target.setAttribute(m.attributeName, o); } } else m.addedNodes.forEach(node); } })
      .observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTR });
    for (const f of ['alert', 'confirm', 'prompt']) { const o = window[f]; window[f] = function (m, ...r) { return o.call(this, tr(String(m)), ...r); }; }
    const ft = CanvasRenderingContext2D.prototype.fillText, mt = CanvasRenderingContext2D.prototype.measureText;
    CanvasRenderingContext2D.prototype.fillText = function (t, ...r) { return ft.call(this, typeof t === 'string' ? tr(t) : t, ...r); };
    CanvasRenderingContext2D.prototype.measureText = function (t) { return mt.call(this, typeof t === 'string' ? tr(t) : t); };
  }
  return { tr, start, norm, normT, missing, get on() { return on; } };
})();


// Valencian = Catalan with AVL-standard forms swapped in
const VA_SWAP = [[/\baquest(a|s|es)?\b/gi, m => ({ aquest: 'este', aquesta: 'esta', aquests: 'estos', aquestes: 'estes' })[m.toLowerCase()].replace(/^./, c => m[0] === m[0].toUpperCase() ? c.toUpperCase() : c)],
  [/\bmeva\b/g, 'meua'], [/\bteva\b/g, 'teua'], [/\bseva\b/g, 'seua'], [/\bmeves\b/g, 'meues'], [/\bteves\b/g, 'teues'], [/\bseves\b/g, 'seues'],
  [/\bDesa\b/g, 'Guarda'], [/\bdesa\b/g, 'guarda'], [/\bDesat\b/g, 'Guardat'], [/\bdesat\b/g, 'guardat'], [/\bdesada\b/g, 'guardada'], [/\bdesades\b/g, 'guardades'], [/\bdesats\b/g, 'guardats'], [/\bDesant\b/g, 'Guardant'], [/\bdesen\b/g, 'guarden'], [/\bdesaran\b/g, 'guardaran'], [/\bes desa\b/g, 'es guarda'],
  [/\bAvui\b/g, 'Hui'], [/\bavui\b/g, 'hui'], [/\bVeure\b/g, 'Vore'], [/\bveure\b/g, 'vore'], [/\bsortir\b/g, 'eixir'], [/\bpetit\b/g, 'xicotet'], [/\bAfegeix\b/g, 'Afig'], [/\bafegeix\b/g, 'afig'],
  [/\bserveix\b/g, 'servix'], [/\bSegueix\b/g, 'Seguix'], [/\bsegueix\b/g, 'seguix'], [/\bpersisteix\b/g, 'persistix'], [/\bReflecteix\b/g, 'Reflectix'], [/\bexigeix\b/g, 'exigix'], [/\bprotegeix\b/g, 'protegix'], [/\bcedeix\b/g, 'cedix'], [/\bsubstitueixen\b/g, 'substituïxen'], [/\bconstrueix\b/g, 'construïx'],
  [/\bescales\b/g, 'escales'], [/\btornis\b/g, 'tornes'], [/\bperdis\b/g, 'perdes'], [/\bpuguis\b/g, 'pugues'], [/\bestiguis\b/g, 'estigues'], [/\bfalles\b/g, 'falles'], [/\bescalis\b/g, 'escales'], [/\bsigui\b/g, 'siga'], [/\bfaci\b/g, 'faça'], [/\bbaixi\b/g, 'baixe'], [/\bafluixi\b/g, 'afluixe'], [/\btrenqui\b/g, 'trenque'], [/\bpermetin\b/g, 'permeten']];
function i18nDict() {
  const idx = { es: 0, ca: 1, va: 1, eu: 2, gl: 3, de: 4, fr: 5 }[LANG]; if (idx == null) return {};
  const out = {};
  for (const [k, v] of Object.entries(I18N_DICT)) { let t = v[idx]; if (t == null) continue; if (LANG === 'va') for (const [re, r] of VA_SWAP) t = t.replace(re, r); out[k] = t; }
  return out;
}
