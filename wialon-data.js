// Data layer of the Wialon App: runs in the browser inside Wialon, no server of its own.
// Wialon opens the app with ?baseUrl=…&sid=…&user=… (or &authHash=…); the SDK is loaded from that Wialon server.
// Reads: units, groups, last messages, sensors, reports, messages. Writes only the monthly mileage custom field
// of the client's resource (yollar_km_YYYY-MM) and removes such fields older than the account's message storage period.
'use strict';
(function () {
  const BAKU = [40.4093, 49.8671];   // Baku centre (lat, lon)
  const MOVE_KMH = 3;                 // speed above this = moving
  const OFFLINE_MIN = 30;             // no message longer than this = Offline
  const DIR_WINDOW_MIN = 15;          // direction window
  const STOP_SHIFT_KM = 0.3;          // a parked unit seen further than this from its last place has driven
  const POLL_MS = 30e3;
  const KM_REFRESH_MS = 5 * 60e3;
  const FIELD = 'yollar_km_';         // + YYYY-MM; value {unitId: [km to the end of day N, N]}
  const CHUNK = 2000;                 // max characters per custom field value; longer values go to .1, .2, …

  const TOWNS = [
    ['Bakı',40.4093,49.8671],['Sumqayıt',40.5897,49.6686],['Xırdalan',40.4481,49.7553],['Gəncə',40.6828,46.3606],['Mingəçevir',40.77,47.0489],
    ['Şirvan',39.9317,48.9203],['Lənkəran',38.7543,48.8506],['Şəki',41.1919,47.1706],['Yevlax',40.6172,47.15],['Quba',41.3611,48.5133],
    ['Qusar',41.4275,48.4303],['Xaçmaz',41.4635,48.806],['Siyəzən',41.0784,49.1118],['Şabran',41.2156,48.9928],['Xızı',40.9109,49.07],
    ['Şamaxı',40.6314,48.6364],['İsmayıllı',40.785,48.1517],['Qəbələ',40.9811,47.8458],['Oğuz',41.0708,47.4653],['Qax',41.4225,46.9244],
    ['Zaqatala',41.6336,46.6433],['Balakən',41.7262,46.4085],['Ağdaş',40.6469,47.4738],['Göyçay',40.6531,47.7406],['Ucar',40.5186,47.6542],
    ['Kürdəmir',40.3383,48.1608],['Ağsu',40.5708,48.4008],['Hacıqabul',40.0386,48.9417],['Salyan',39.5961,48.9847],['Neftçala',39.3586,49.2469],
    ['Biləsuvar',39.4583,48.545],['Cəlilabad',39.2092,48.4919],['Masallı',39.0342,48.665],['Yardımlı',38.9064,48.2403],['Lerik',38.7739,48.415],
    ['Astara',38.456,48.875],['Sabirabad',40.0128,48.4789],['Saatlı',39.9322,48.3689],['İmişli',39.8697,48.06],['Beyləqan',39.7756,47.6186],
    ['Ağcabədi',40.05,47.4594],['Bərdə',40.3744,47.1261],['Tərtər',40.345,46.93],['Ağdam',39.9911,46.9297],['Füzuli',39.6006,47.1453],
    ['Zərdab',40.2181,47.7083],['Goranboy',40.6103,46.7897],['Samux',40.765,46.4078],['Şəmkir',40.8297,46.0167],['Tovuz',40.9922,45.6283],
    ['Ağstafa',41.1189,45.4539],['Qazax',41.0933,45.3661],['Gədəbəy',40.57,45.81],['Daşkəsən',40.5203,46.0778],['Göygöl',40.5853,46.3189],
    ['Xankəndi',39.8153,46.7519],['Şuşa',39.76,46.75],['Laçın',39.6403,46.5469],['Kəlbəcər',40.105,46.0389],['Qubadlı',39.3444,46.5794],
    ['Zəngilan',39.0858,46.6553],['Cəbrayıl',39.3994,47.0261],['Xocavənd',39.7917,47.1103],['Ələt',39.95,49.4],['Qobustan',40.5328,48.9283],
    ['Naxçıvan',39.2089,45.4122],
  ];
  const rad = d => d * Math.PI / 180;
  function hav(a, b) {
    const dLat = rad(b[0] - a[0]), dLon = rad(b[1] - a[1]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(h));
  }
  function bearing(a, b) {
    const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0]));
    const x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1]));
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }
  function areaOf(p) { let best = null, bd = 1e9; for (const [n, la, lo] of TOWNS) { const d = hav(p, [la, lo]); if (d < bd) { bd = d; best = n; } } return best; }

  // ---------- dates (local time of the dispatcher's computer) ----------
  const pad = n => String(n).padStart(2, '0');
  const nowS = () => Math.floor(Date.now() / 1000);
  const dayStart = (t = nowS()) => { const d = new Date(t * 1000); return Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()) / 1000); };
  const monthStart = () => { const d = new Date(); return Math.floor(new Date(d.getFullYear(), d.getMonth(), 1) / 1000); };
  const dayOfMonthStart = n => { const d = new Date(); return Math.floor(new Date(d.getFullYear(), d.getMonth(), n + 1) / 1000); }; // start of day n+1 = end of day n
  const monthKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const yesterdayNum = () => new Date().getDate() - 1;   // last closed day of this month (0 = none yet)

  // ---------- session and API ----------
  const Q = new URLSearchParams(location.search);
  const BASE = String(Q.get('baseUrl') || Q.get('hostUrl') || '').replace(/\/+$/, '');
  let chain = Promise.resolve(), userName = '';
  function loadSdk() {
    return new Promise((ok, bad) => {
      const s = document.createElement('script');
      s.src = BASE + '/wsdk/script/wialon.js';
      s.onload = ok; s.onerror = () => bad(new Error('Wialon SDK yüklənmədi: ' + BASE));
      document.head.appendChild(s);
    });
  }
  const errText = code => { try { return wialon.core.Errors.getErrorText(code); } catch { return ''; } };
  async function connect() {
    if (!BASE || !/^https?:\/\//i.test(BASE)) throw new Error('Tətbiqi Wialon-un «Tətbiqlər» menyusundan açın (baseUrl yoxdur)');
    if (!Q.get('sid') && !Q.get('authHash')) throw new Error('Tətbiqi Wialon-un «Tətbiqlər» menyusundan açın (sid yoxdur)');
    await loadSdk();
    const sess = wialon.core.Session.getInstance();
    sess.initSession(BASE);
    await new Promise((ok, bad) => {
      const cb = code => code ? bad(new Error(`Wialon-a giriş alınmadı (xəta ${code}${errText(code) ? ': ' + errText(code) : ''})`)) : ok();
      if (Q.get('authHash')) sess.loginAuthHash(Q.get('authHash'), cb);
      else sess.duplicate(Q.get('sid'), Q.get('user') || '', true, cb);
    });
    const u = sess.getCurrUser(); userName = u ? u.getName() : '';
  }
  // one request at a time: the message loader is one per session
  function call(svc, params) {
    const run = () => new Promise((ok, bad) => {
      wialon.core.Remote.getInstance().remoteCall(svc, params || {}, (code, data) => {
        if (code) { const e = new Error(code === 1 ? 'Sessiya bitib: tətbiqi Wialon-dan yenidən açın' : `Wialon xətası ${code} (${svc})`); e.code = code; bad(e); }
        else ok(data);
      });
    });
    const p = chain.then(run, run); chain = p.catch(() => {}); return p;
  }
  const search = (type, flags) => call('core/search_items', { spec: { itemsType: type, propName: 'sys_name', propValueMask: '*', sortType: 'sys_name' }, force: 1, flags, from: 0, to: 0 });

  // ---------- state ----------
  const S = { units: new Map(), groups: [], groupIds: [], members: new Map(), error: '', kmDone: 0, kmTotal: 0, kmMethod: '', store: '', running: false, ready: false };

  async function poll() {
    const res = await search('avl_unit', 0x1 | 0x400 | 0x1000); // base + last message/position + sensors
    const grp = await search('avl_unit_group', 0x1);
    const groupOf = new Map();
    S.groups = (grp.items || []).map(g => g.nm); S.groupIds = (grp.items || []).map(g => g.id);
    for (const g of grp.items || []) for (const uid of g.u || []) if (!groupOf.has(uid)) groupOf.set(uid, g.nm);
    S.members = new Map(); // group name → unit ids; a unit can be in several groups
    for (const g of grp.items || []) S.members.set(g.nm, new Set([...(S.members.get(g.nm) || []), ...(g.u || [])]));
    const seen = new Set();
    for (const it of res.items || []) {
      seen.add(it.id);
      let u = S.units.get(it.id);
      if (!u) { u = { id: it.id, samples: [], monthKm: null, dayKm: null, kmUpTo: 0 }; S.units.set(it.id, u); }
      u.name = it.nm; u.group = groupOf.get(it.id) || '—';
      const ign = Object.values(it.sens || {}).find(s => s.t === 'engine operation');
      u.ignSensor = ign ? ign.id : null;
      const pos = it.pos || (it.lmsg && it.lmsg.pos);
      const prevT = u.t;
      u.t = (it.lmsg && it.lmsg.t) || (pos && pos.t) || 0;
      if (pos) {
        const wasMoving = u.speed > MOVE_KMH, prevPos = u.pos;
        u.pos = [pos.y, pos.x]; u.speed = pos.s || 0; u.course = pos.c || 0;
        if (!u.samples.length || u.samples[u.samples.length - 1][0] < u.t) u.samples.push([u.t, hav(u.pos, BAKU)]);
        if (u.speed > MOVE_KMH) { if (u.stopSince) Stops.set(u.id, null); u.stopSince = null; u.stopAtLeast = false; }
        else if (wasMoving && !u.stopSince) u.stopSince = u.t;
        // only the last message is seen here: after a silence or a change of place the unit may have driven in between
        if (u.stopSince && prevT && (u.t - prevT > OFFLINE_MIN * 60 || hav(prevPos || u.pos, u.pos) > STOP_SHIFT_KM)) u.recheckFrom = Math.min(u.recheckFrom || prevT, prevT);
      }
      const cut = nowS() - DIR_WINDOW_MIN * 60;
      while (u.samples.length > 1 && u.samples[0][0] < cut) u.samples.shift();
    }
    for (const id of [...S.units.keys()]) if (!seen.has(id)) S.units.delete(id);
    // ignition for non-moving units with an engine sensor ("Boşda işləyir" vs "Dayanıb")
    const need = [...S.units.values()].filter(u => u.ignSensor && u.speed <= MOVE_KMH && !isOffline(u));
    for (let i = 0; i < need.length; i += 50) {
      const part = need.slice(i, i + 50);
      const out = await call('core/batch', { params: part.map(u => ({ svc: 'unit/calc_last_message', params: { unitId: u.id, sensors: [u.ignSensor], flags: 0 } })), flags: 0 });
      (out || []).forEach((r, k) => { const v = r && !r.error ? r[part[k].ignSensor] : null; part[k].ign = typeof v === 'number' && v > -348201 ? v > 0 : null; });
    }
    S.error = '';
  }

  // ---------- known stop starts (browser cache, so a parked unit is not searched back every time) ----------
  // {unitId: [stop start, at least?, seen]}; seen = time of the last message up to which the stop is confirmed.
  // Messages after "seen" must be checked before the value is used; entries without it (old format) are ignored.
  const Stops = {
    key: () => 'yollar_stops:' + BASE + ':' + userName,
    data: null,
    load() { try { this.data = JSON.parse(localStorage.getItem(this.key()) || '{}'); } catch { this.data = {}; } },
    get(id) { this.data || this.load(); const v = this.data[id]; return v && v[2] ? { t: v[0], atLeast: !!v[1], seen: v[2] } : null; },
    set(id, t, atLeast, seen) { this.data || this.load(); if (t) this.data[id] = [t, atLeast ? 1 : 0, seen]; else delete this.data[id]; },
    save() { try { localStorage.setItem(this.key(), JSON.stringify(this.data || {})); } catch {} },
  };

  // ---------- monthly mileage store ----------
  // One value per month: {unitId: [km from the 1st to the end of day N, N]}; today is never stored.
  // Preferred: custom field of the client's resource (shared by every dispatcher). Fallback: this browser.
  const Store = {
    mode: '', resId: null, fields: [],
    async init() {
      const res = await search('avl_resource', 0x1 | 0x8);
      const items = res.items || [];
      const hasOurs = r => Object.values(r.flds || {}).some(f => String(f.n).startsWith(FIELD));
      // the client's resource = the account that owns most of the shown units (also right when an admin opens the app)
      let owner = null;
      try {
        const bill = await search('avl_unit', 0x4), cnt = new Map();
        for (const u of bill.items || []) if (u.bact) cnt.set(u.bact, (cnt.get(u.bact) || 0) + 1);
        owner = [...cnt.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]).find(id => items.some(x => x.id === id)) || null;
      } catch {}
      if (!owner) try { const me = await call('core/search_item', { id: wialon.core.Session.getInstance().getCurrUser().getId(), flags: 0x1 }); owner = me.item && me.item.bact; } catch {}
      const r = (owner && items.find(x => x.id === owner)) || items.find(hasOurs) || items.find(x => (x.uacl & 0x40) && (x.uacl & 0x200)) || items.find(x => x.uacl & 0x40) || items[0];
      this.resId = r ? r.id : null; this.resName = r ? r.nm : '';
      this.fields = r ? Object.values(r.flds || {}) : [];
      this.mode = r && (r.uacl === undefined || (r.uacl & 0x40)) ? 'resource' : 'browser';
      return this.resId;
    },
    lsKey: m => 'yollar_km:' + BASE + ':' + userName + ':' + m,
    // Two apps may create the same field at the same moment. All of them agree on the oldest one (lowest id) of each name.
    split(key) {
      const keep = new Map(), extra = [];
      for (const f of [...this.fields].sort((a, b) => a.id - b.id)) if (f.n === key || String(f.n).startsWith(key + '.')) keep.has(f.n) ? extra.push(f) : keep.set(f.n, f);
      return { keep: [...keep.values()], extra };
    },
    async dropExtra(key) {
      const { extra } = this.split(key); if (!extra.length) return;
      for (const f of extra) try { await call('item/update_custom_field', { itemId: this.resId, id: f.id, callMode: 'delete' }); } catch (e) { if (e.code === 1 || e.code === 7) throw e; } // else: already deleted by the other app
      await this.refresh();
    },
    read(month) {
      if (this.mode === 'browser') { try { return JSON.parse(localStorage.getItem(this.lsKey(month)) || 'null'); } catch { return null; } }
      const key = FIELD + month;
      const parts = this.split(key).keep
        .sort((a, b) => (Number(String(a.n).split('.')[1]) || 0) - (Number(String(b.n).split('.')[1]) || 0));
      if (!parts.length) return null;
      try { return JSON.parse(parts.map(f => f.v).join('')); } catch { return null; }
    },
    async write(month, value, retry = true) {
      const text = JSON.stringify(value);
      if (this.mode === 'browser') { try { localStorage.setItem(this.lsKey(month), text); } catch {} return; }
      const key = FIELD + month, chunks = [];
      for (let i = 0; i < text.length; i += CHUNK) chunks.push(text.slice(i, i + CHUNK));
      const names = chunks.map((_, i) => i ? key + '.' + i : key);
      try {
        await this.refresh(); // another dispatcher may have created or changed the field since it was read
        await this.dropExtra(key);
        for (let i = 0; i < chunks.length; i++) {
          const f = this.fields.find(x => x.n === names[i]);
          if (f && f.v === chunks[i]) continue;
          await call('item/update_custom_field', f ? { itemId: this.resId, id: f.id, callMode: 'update', n: names[i], v: chunks[i] }
                                                   : { itemId: this.resId, id: 0, callMode: 'create', n: names[i], v: chunks[i] });
        }
        for (const f of this.fields) if (String(f.n).startsWith(key + '.') && !names.includes(f.n))
          await call('item/update_custom_field', { itemId: this.resId, id: f.id, callMode: 'delete' });
        await this.refresh();
        await this.dropExtra(key);
        if (retry && this.read(month) === null) return this.write(month, value, false); // parts of two writers got mixed
      } catch (e) {
        if (e.code === 7) { this.mode = 'browser'; S.store = 'browser'; return this.write(month, value); } // no right to edit the resource → this browser
        throw e;
      }
    },
    async refresh() {
      const r = await call('core/search_item', { id: this.resId, flags: 0x1 | 0x8 });
      this.fields = Object.values((r.item && r.item.flds) || {});
    },
    // months whose last day is older than the account's message storage period are removed (0 = unlimited → nothing removed)
    async cleanup() {
      let days = 0;
      try {
        const a = await call('account/get_account_data', { itemId: this.resId, type: 2 });
        const st = (a && a.settings) || {};
        days = Number((st.combined && st.combined.historyPeriod) ?? (st.personal && st.personal.historyPeriod) ?? (st.plan && st.plan.historyPeriod)) || 0;
      } catch { return; }
      if (!days) return;
      const limit = nowS() - days * 86400;
      const old = m => { const [y, mo] = m.split('-').map(Number); return Math.floor(new Date(y, mo, 1) / 1000) <= limit; }; // start of next month = end of month m
      if (this.mode === 'browser') {
        const pre = this.lsKey('');
        for (const k of Object.keys(localStorage)) if (k.startsWith(pre) && old(k.slice(pre.length))) localStorage.removeItem(k);
        return;
      }
      for (const f of this.fields) {
        const m = String(f.n).startsWith(FIELD) ? String(f.n).slice(FIELD.length, FIELD.length + 7) : '';
        if (/^\d{4}-\d{2}$/.test(m) && old(m)) await call('item/update_custom_field', { itemId: this.resId, id: f.id, callMode: 'delete' });
      }
      await this.refresh();
    },
  };

  // ---------- reports (unsaved template, nothing saved in Wialon) ----------
  function cellText(c) { return c && typeof c === 'object' ? (c.t ?? '') : (c ?? ''); }
  const num = t => parseFloat(String(t).replace(',', '.').replace(/[^\d.]/g, '')) || 0;
  function hours(t) { // "5:12:03", "1 days 05:12:03", "2 gün 3:04:05", "15 min" → hours
    const s = String(t || '').trim(); if (!s || s === '-') return 0;
    const hms = s.match(/(\d+):(\d{1,2})(?::(\d{1,2}))?\s*$/);
    const d = s.match(/^(\d+)\s*[^\d:\s]/) || s.match(/^(\d+)\s+\D/);
    if (!hms) { const m = s.match(/(\d+)\s*(?:min|мин|dəq)/i); return m ? Number(m[1]) / 60 : 0; }
    let h = Number(hms[1]) + Number(hms[2]) / 60 + Number(hms[3] || 0) / 3600;
    if (d && d.index !== hms.index) h += Number(d[1]) * 24;
    return h;
  }
  // The session holds one report result: a report must be run and read to the end before the next one starts.
  let reportChain = Promise.resolve();
  function withReport(fn) { const p = reportChain.then(fn, fn); reportChain = p.catch(() => {}); return p; }
  const F_TOTAL = 0x10, F_DETAIL = 0x100; // report table flags; without F_DETAIL a group table has no sub-rows
  // unitId: report on this one unit (its own tables) instead of a group table over ids
  async function runReport(tables, ids, from, to, unitId = 0) {
    if (!ids.length || !Store.resId) return null;
    const tpl = { id: 0, n: 'yollar_tmp', ct: unitId ? 'avl_unit' : 'avl_unit_group', p: '', tbl: tables.map(t => ({ n: t.n, l: t.n, c: t.c, cl: t.c, s: '', sl: '', p: '', sch: { f1: 0, f2: 0, t1: 0, t2: 0, m: 0, y: 0, w: 0 }, f: t.f || F_TOTAL })) };
    await call('report/cleanup_result', {});
    const ex = await call('report/exec_report', { reportResourceId: Store.resId, reportTemplateId: 0, reportTemplate: tpl, reportObjectId: unitId || S.groupIds[0] || ids[0], reportObjectSecId: 0, reportObjectIdList: unitId ? [] : ids, interval: { from, to, flags: 0 } });
    if (!ex || !ex.reportResult) throw new Error('report: no result');
    const byName = new Map([...S.units.values()].map(u => [u.name, u.id]));
    const out = [];
    const tbs = ex.reportResult.tables || [];
    for (let ti = 0; ti < tbs.length; ti++) {
      const tb = tbs[ti], rows = tb.rows ? await call('report/select_result_rows', { tableIndex: ti, config: { type: 'range', data: { from: 0, to: tb.rows - 1, level: 0, unitInfo: 1 } } }) : [];
      out.push({ name: tb.name, types: tb.header_type || [], header: tb.header || [], rows: (rows || []).map((r, ri) => ({ ri, uid: r.uid || byName.get(String(cellText((r.c || [])[0]))), c: r.c || [] })) });
    }
    return out; // caller cleans up after reading sub-rows if needed
  }
  const colOf = (t, name, re) => { const i = t.types.indexOf(name); return i >= 0 ? i : Math.max(1, t.header.findIndex(h => re.test(h))); };
  const reportKm = (ids, from, to) => withReport(() => reportKmRun(ids, from, to));
  async function reportKmRun(ids, from, to) { // Map(unitId → km)
    const t = await runReport([{ n: 'unit_group_trips', c: 'mileage' }], ids, from, to);
    await call('report/cleanup_result', {});
    const out = new Map(ids.map(id => [id, 0]));
    const tb = t && t[0]; if (!tb) return out;
    const col = colOf(tb, 'mileage', /mileage|пробег|yürüş|km/i);
    for (const r of tb.rows) if (r.uid && out.has(r.uid)) out.set(r.uid, num(cellText(r.c[col])));
    return out;
  }

  // ---------- messages (fallback without a usable resource, and for stop start times) ----------
  async function loadMsgs(id, from, to) {
    const r = await call('messages/load_interval', { itemId: id, timeFrom: from, timeTo: to, flags: 0x1, flagsMask: 0xFF01, loadCount: 0xFFFFFFFF });
    await call('messages/unload', {});
    return (Array.isArray(r) ? r : (r && r.messages) || []).filter(m => m.pos);
  }
  // km between from and now, split into "before today" and "today"; also stop start and direction samples
  async function messagesPass(u, closedFrom) {
    const now = nowS(), ds = dayStart();
    const cont = closedFrom === null && u.kmUpTo >= ds;
    const from = closedFrom !== null ? closedFrom : cont ? u.kmUpTo : ds;
    const msgs = await loadMsgs(u.id, from, now);
    let prev = cont ? u.lastPt : null, lastMove = null, closed = 0, today = 0;
    const cut = now - DIR_WINDOW_MIN * 60, recent = [];
    for (const m of msgs) {
      const p = m.pos, pt = [p.y, p.x, m.t, p.s || 0];
      if (prev) {
        const d = hav(prev, pt), dtH = Math.max(1, pt[2] - prev[2]) / 3600;
        if ((pt[3] > MOVE_KMH || prev[3] > MOVE_KMH) && d < dtH * 200 + 0.5) { if (pt[2] < ds) closed += d; else today += d; }
      }
      if (pt[3] > MOVE_KMH) lastMove = pt[2];
      if (m.t >= cut) recent.push([m.t, hav(pt, BAKU)]);
      prev = pt;
    }
    if (S.kmMethod === 'messages') u.dayKm = (cont ? (u.dayKm || 0) : 0) + today;
    u.lastPt = prev; u.kmUpTo = now;
    if (recent.length) { const merged = new Map([...u.samples, ...recent].map(s => [s[0], s])); u.samples = [...merged.values()].sort((a, b) => a[0] - b[0]).filter(s => s[0] >= cut); }
    if (!u.stopSince && u.speed <= MOVE_KMH && lastMove) { const after = msgs.find(m => m.t > lastMove); u.stopSince = after ? after.t : lastMove; }
    return { from, lastMove, closed };
  }
  const stopAfter = (msgs, lastMove) => { const after = msgs.find(m => m.t > lastMove); return after ? after.t : lastMove; };
  // stop start of a unit parked since before the loaded range: step back day by day (max 31 days) to the last movement,
  // or to the moment up to which the cached stop is confirmed
  async function findStopStart(u, loadedFrom) {
    let kept = Stops.get(u.id);
    if (kept && kept.t > loadedFrom) kept = null;
    let to = loadedFrom;
    for (let i = 0; i < 31 && S.running; i++) {
      if (kept && kept.seen >= to) { u.stopSince = kept.t; u.stopAtLeast = kept.atLeast; return; }
      const from = Math.max(to - 86400, kept ? kept.seen : 0), msgs = await loadMsgs(u.id, from, to);
      const moves = msgs.filter(m => (m.pos.s || 0) > MOVE_KMH);
      if (moves.length) { u.stopSince = stopAfter(msgs, moves[moves.length - 1].t); u.stopAtLeast = false; return; }
      to = from;
    }
    u.stopSince = to; u.stopAtLeast = true;
  }
  // a stop kept in memory, but the unit was silent or changed place: look for movement in the messages of that gap
  async function recheckStop(u) {
    const from = u.recheckFrom, msgs = await loadMsgs(u.id, from, nowS());
    const moves = msgs.filter(m => m.t > from && (m.pos.s || 0) > MOVE_KMH);
    if (moves.length && u.speed <= MOVE_KMH) { u.stopSince = stopAfter(msgs, moves[moves.length - 1].t); u.stopAtLeast = false; }
    if (u.recheckFrom === from) u.recheckFrom = 0;
  }

  // ---------- mileage pass ----------
  // Closed days: taken from the store; only days after the stored day N are counted (one report per distinct N), then stored.
  // Today: counted again every pass (report for today, or messages since the last pass).
  async function historyPass() {
    const t0 = Date.now(), list = [...S.units.values()], month = monthKey(), yd = yesterdayNum(), ds = dayStart(), now = nowS();
    S.kmTotal = list.length; S.kmDone = 0;
    const stored = Store.read(month) || {};
    const val = {}; for (const u of list) if (stored[u.id]) val[u.id] = stored[u.id];
    let changed = false;
    if (S.kmMethod === 'report') {
      try {
        const byN = new Map(); // N → unit ids that have days N+1..yd to add
        for (const u of list) { const n = val[u.id] ? val[u.id][1] : 0; if (n < yd) (byN.get(n) || byN.set(n, []).get(n)).push(u.id); }
        for (const [n, ids] of byN) {
          if (!S.running) return;
          const m = await reportKm(ids, dayOfMonthStart(n), ds - 1);
          for (const id of ids) val[id] = [Math.round(((val[id] ? val[id][0] : 0) + (m.get(id) || 0)) * 10) / 10, yd];
          changed = true;
        }
        const m = await reportKm(list.map(u => u.id), ds, now);
        for (const u of list) u.dayKm = m.get(u.id) || 0;
      } catch (e) { if (e.code === 1) throw e; S.kmMethod = 'messages'; S.reportError = e.message; }
    }
    if (changed) { await Store.write(month, val); changed = false; }
    for (const u of list) {
      if (!S.running) return;
      try {
        const n = val[u.id] ? val[u.id][1] : 0, needClosed = S.kmMethod === 'messages' && n < yd;
        const parked = !u.stopSince && u.speed <= MOVE_KMH && !isOffline(u);
        if (S.kmMethod === 'messages' || parked) {
          const r = await messagesPass(u, needClosed ? dayOfMonthStart(n) : null);
          if (needClosed) { val[u.id] = [Math.round(((val[u.id] ? val[u.id][0] : 0) + r.closed) * 10) / 10, yd]; changed = true; }
          if (!u.stopSince && u.speed <= MOVE_KMH && !r.lastMove) await findStopStart(u, r.from);
        }
        if (u.recheckFrom && u.speed > MOVE_KMH) u.recheckFrom = 0;
        if (u.recheckFrom && u.stopSince && !isOffline(u)) await recheckStop(u);
        if (u.stopSince) Stops.set(u.id, u.stopSince, u.stopAtLeast, u.recheckFrom || u.t);
        u.monthKm = (val[u.id] && val[u.id][1] === yd ? val[u.id][0] : 0) + (u.dayKm || 0);
        u.loaded = yd === 0 || (val[u.id] && val[u.id][1] === yd);
      } catch (e) { if (e.code === 1) throw e; S.error = e.message; }
      S.kmDone++;
      if (changed && S.kmDone % 20 === 0) { await Store.write(month, val); changed = false; Stops.save(); }
    }
    if (changed) await Store.write(month, val);
    Stops.save();
    if (!S.cleaned) { S.cleaned = true; try { await Store.cleanup(); } catch {} }
    S.lastPassMs = Date.now() - t0;
  }

  // ---------- period summary (reports over small parts of the units) ----------
  // One report for the whole park and a month can exceed the server's time limit for a report (error 5), so units go in parts.
  // A part that still fails is halved; a single unit that fails is left out and named in the result.
  const PART = 10, QUICK_FAIL_MS = 20e3, MAX_FAILED = 3;
  let connTable, staysTable = true;     // staysTable: does this Wialon have the group table of parkings
  async function connectionTable() { // "connection problems" group table, if this Wialon has one
    if (connTable !== undefined) return connTable;
    connTable = null;
    try {
      const list = await call('report/get_report_tables', {});
      if (list && list.length) staysTable = list.some(x => x.n === 'unit_group_stays');
      const t = (list || []).find(x => /^unit_group_/.test(x.n) && /connect/i.test(x.n));
      const col = t && (t.col || []).find(c => /duration/i.test(c.n));
      if (t && col) connTable = { n: t.n, c: col.n };
    } catch {}
    return connTable;
  }
  // onProgress(done, total) → { rows, failed: [plates left out] }
  // group: name of the group to count, '' = all units
  const inGroup = (id, group) => !group || !!(S.members.get(group) && S.members.get(group).has(id));
  async function period(fromDay, toDay, thresholdH, group = '', onProgress = () => {}) {
    if (!Store.resId) throw new Error('«Dövr yekunu» üçün hesabat resursu lazımdır: istifadəçinin resursa hesabat hüququ yoxdur');
    const [y1, m1, d1] = fromDay.split('-').map(Number), [y2, m2, d2] = toDay.split('-').map(Number);
    const from = Math.floor(new Date(y1, m1 - 1, d1) / 1000), to = Math.min(nowS(), Math.floor(new Date(y2, m2 - 1, d2 + 1) / 1000) - 1);
    const units = [...S.units.values()].filter(u => inGroup(u.id, group)), rows = [], failed = [];
    let conn = await connectionTable(), size = PART, i = 0;
    onProgress(0, units.length);
    while (i < units.length) {
      const part = units.slice(i, i + size); let t0 = Date.now();
      try {
        rows.push(...await withReport(() => { t0 = Date.now(); return periodPart(part, from, to, thresholdH, conn); }));
        i += part.length;
      } catch (e) {
        if (e.code !== 5 && e.code !== 6) throw e;
        const quick = Date.now() - t0 < QUICK_FAIL_MS;
        if (conn && !rows.length && (quick || part.length === 1)) { conn = null; continue; } // maybe the server cannot build the optional offline table
        if (part.length > 1) { size = Math.max(1, Math.floor(part.length / 2)); continue; }
        failed.push(part[0].name); i++; size = PART;
        if (failed.length > MAX_FAILED || (!rows.length && (!quick || i >= units.length))) throw new Error(`${e.message} · ${part[0].name} · ${Math.round((Date.now() - t0) / 1000)} san`);
      }
      onProgress(i, units.length);
    }
    if (!conn) for (const r of rows) r.offlineH = null;
    return { rows, failed };
  }
  // Stops are Wialon "parkings" (stays). The "stops" tables hold only halts shorter than the minimum parking time.
  async function periodPart(units, from, to, thresholdH, conn) {
    const ids = units.map(u => u.id);
    const tables = [{ n: 'unit_group_trips', c: 'mileage,duration' }, ...(staysTable ? [{ n: 'unit_group_stays', c: 'duration', f: F_TOTAL | F_DETAIL }] : [])];
    if (conn) tables.push(conn);
    const t = await runReport(tables, ids, from, to);
    const by = name => t.find(x => x.name === name);
    const out = new Map(units.map(u => [u.id, { id: u.id, plate: u.name, group: u.group, km: 0, moveH: 0, stopH: 0, longStops: 0, offlineH: conn ? 0 : null }]));
    const trips = by('unit_group_trips'), stays = by('unit_group_stays'), cn = conn && by(conn.n), counted = new Set();
    if (trips) { const km = colOf(trips, 'mileage', /mileage|пробег|yürüş|km/i), du = colOf(trips, 'duration', /duration|длит|müddət/i);
      for (const r of trips.rows) { const o = out.get(r.uid); if (o) { o.km = Math.round(num(cellText(r.c[km]))); o.moveH = Math.round(hours(cellText(r.c[du])) * 10) / 10; } } }
    if (stays) {
      const du = colOf(stays, 'duration', /duration|длит|müddət/i), ti = t.indexOf(stays), rows = stays.rows.filter(r => out.has(r.uid));
      for (const r of rows) out.get(r.uid).stopH = hours(cellText(r.c[du]));
      // long stops: count the parkings of each unit (sub-rows) longer than the threshold
      for (let i = 0; i < rows.length; i += 50) {
        const part = rows.slice(i, i + 50);
        const res = await call('core/batch', { params: part.map(r => ({ svc: 'report/get_result_subrows', params: { tableIndex: ti, rowIndex: r.ri } })), flags: 0 });
        part.forEach((r, k) => { const sub = (res || [])[k], o = out.get(r.uid);
          if (Array.isArray(sub) && sub.length) { o.longStops = sub.filter(s => hours(cellText((s.c || [])[du])) > thresholdH).length; counted.add(r.uid); }
          else if (o.stopH <= thresholdH) counted.add(r.uid); });
      }
      for (const id of ids) if (!rows.some(r => r.uid === id)) counted.add(id); // no row = no parkings
    }
    if (cn) { const du = colOf(cn, conn.c, /duration|длит|müddət/i);
      for (const r of cn.rows) { const o = out.get(r.uid); if (o) o.offlineH = Math.round(hours(cellText(r.c[du])) * 10) / 10; } }
    // no group table or no sub-rows: the unit's own table of parkings, one row per parking
    for (const id of ids) if (!counted.has(id)) {
      const own = await runReport([{ n: 'unit_stays', c: 'time_begin,duration', f: F_TOTAL | F_DETAIL }], [id], from, to, id), tb = own && own[0], o = out.get(id);
      const list = tb ? tb.rows.map(r => hours(cellText(r.c[colOf(tb, 'duration', /duration|длит|müddət/i)]))) : [];
      o.stopH = list.reduce((a, h) => a + h, 0); o.longStops = list.filter(h => h > thresholdH).length;
    }
    for (const o of out.values()) o.stopH = Math.round(o.stopH * 10) / 10;
    await call('report/cleanup_result', {});
    return [...out.values()];
  }

  // ---------- lifecycle ----------
  let kmTimer = null, pollTimer = null;
  async function start() {
    try { await connect(); S.running = true; await poll(); }
    catch (e) { S.error = e.message; throw e; }
    S.ready = true;
    try { await Store.init(); } catch (e) { Store.mode = 'browser'; }
    S.store = Store.mode;
    S.kmMethod = Store.resId ? 'report' : 'messages';
    pollTimer = setInterval(() => poll().catch(e => { S.error = e.message; }), POLL_MS);
    (async function loop() {
      try { await historyPass(); } catch (e) { S.error = e.message; if (e.code === 1) { S.running = false; return; } }
      if (S.running) kmTimer = setTimeout(loop, KM_REFRESH_MS);
    })();
  }

  function isOffline(u) { return !u.t || nowS() - u.t > OFFLINE_MIN * 60; }
  function snapshot() {
    const now = nowS();
    return [...S.units.values()].filter(u => u.pos || u.t).map(u => {
      const offline = isOffline(u), moving = !offline && u.speed > MOVE_KMH;
      const status = offline ? 'offline' : moving ? 'move' : (u.ign ? 'idle' : 'stop');
      const dist = u.pos ? hav(u.pos, BAKU) : null;
      const first = u.samples[0], last = u.samples[u.samples.length - 1];
      const delta = first && last && last !== first ? last[1] - first[1] : null;
      const spanMin = first && last ? Math.round((last[0] - first[0]) / 60) : 0;
      let direction = 'P', dirBy = '';
      if (moving) {
        if (delta !== null && Math.abs(delta) > 0.3) { direction = delta > 0 ? '↑' : '↓'; dirBy = 'distance'; }
        else if (u.pos) { const toBaku = bearing(u.pos, BAKU), diff = Math.abs(((u.course - toBaku) + 540) % 360 - 180); direction = diff < 90 ? '↓' : '↑'; dirBy = 'course'; }
      }
      const stopH = !offline && !moving && u.stopSince ? (now - u.stopSince) / 3600 : 0;
      return {
        id: u.id, plate: u.name, group: u.group, area: u.pos ? areaOf(u.pos) : '—',
        direction, dirBy, distKm: dist === null ? null : Math.round(dist * 10) / 10, distDelta: delta === null ? null : Math.round(delta * 10) / 10, distSpanMin: spanMin,
        monthKm: u.loaded ? Math.round(u.monthKm) : null, dayKm: u.loaded ? Math.round(u.dayKm || 0) : null,
        status, stopHours: Math.round(stopH * 10) / 10, stopAtLeast: !!(u.stopAtLeast && stopH), speed: moving ? Math.round(u.speed) : 0, lastSignal: u.t * 1000,
      };
    });
  }
  function info() { return { resName: Store.resName, user: userName, error: S.error, ready: S.ready, units: S.units.size, kmDone: S.kmDone, kmTotal: S.kmTotal, kmMethod: S.kmMethod, store: S.store, groups: S.groups }; }

  window.YollarData = { start, snapshot, info, period, inGroup, _test: { hours, num, Store, S } };
})();
