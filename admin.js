
const socket = io();
const API = '';   

async function apiGet(path) {
  const res = await fetch(API + path);
  if (!res.ok) throw new Error(`GET ${path} → ${res.status}`);
  return res.json();
}
async function apiPost(path, body) {
  const res = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`POST ${path} → ${res.status}`);
  return res.json();
}
async function apiPut(path, body) {
  const res = await fetch(API + path, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`PUT ${path} → ${res.status}`);
  return res.json();
}
async function apiDelete(path) {
  const res = await fetch(API + path, { method: 'DELETE' });
  if (!res.ok) throw new Error(`DELETE ${path} → ${res.status}`);
  return res.json();
}

const Admin = {
  logs: [],
  logFilter: 'all',
  connected: false,
  sessionStart: Date.now(),
  notifCount: 0,
  stats: { system: 0, navigation: 0, product: 0, cart: 0, search: 0, ui: 0 },
  
  activeSessionId: null,   
  activeSessionTimer: null,
};

let _sessionsCache = [];

function loadSessions() {
  return _sessionsCache;
}

function getSession(id) {
  return _sessionsCache.find(s => s.id === id) || null;
}

function upsertSession(session) {
  const idx = _sessionsCache.findIndex(s => s.id === session.id);
  if (idx >= 0) _sessionsCache[idx] = session;
  else _sessionsCache.unshift(session);
  
  apiPut(`/api/sessions/${session.id}`, session).catch(e => console.warn('upsertSession error:', e));
}

async function _loadSessionsFromServer() {
  try {
    _sessionsCache = await apiGet('/api/sessions');
  } catch (e) {
    console.warn('Session yükleme hatası:', e);
    _sessionsCache = [];
  }
}

function startSubjectSession() {
  const nameInput = document.getElementById('subj-name');
  const notesInput = document.getElementById('subj-notes');
  const name = nameInput?.value.trim();
  const notes = notesInput?.value.trim();

  if (!name) {
    showAdminToast('⚠️ Denek adı / kodu girin', 'warning');
    nameInput?.focus();
    return;
  }

  if (Admin.activeSessionId) {
    stopSubjectSession(true); 
  }

  const now = new Date();
  const session = {
    id: `sess_${Date.now()}`,
    name,
    notes: notes || '',
    status: 'running',
    startTime: now.toISOString(),
    startTimeDisplay: now.toLocaleString('tr-TR'),
    endTime: null,
    endTimeDisplay: null,
    durationSecs: 0,
    logs: [],
    stats: { system: 0, navigation: 0, product: 0, cart: 0, search: 0, ui: 0 },
  };

  upsertSession(session);
  Admin.activeSessionId = session.id;

  if (nameInput) nameInput.value = '';
  if (notesInput) notesInput.value = '';

  updateActiveSessionUI(session);
  refreshSubjectList();
  updateActiveBadge(name);

  clearInterval(Admin.activeSessionTimer);
  Admin.activeSessionTimer = setInterval(() => {
    if (!Admin.activeSessionId) return;
    const sess = getSession(Admin.activeSessionId);
    if (!sess) return;
    const elapsed = Math.floor((Date.now() - new Date(sess.startTime).getTime()) / 1000);
    sess.durationSecs = elapsed;
    const el = document.getElementById('active-sess-elapsed');
    if (el) {
      const m = Math.floor(elapsed / 60), s = elapsed % 60;
      el.textContent = `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
    }
    const lc = document.getElementById('active-sess-logcount');
    if (lc) lc.textContent = sess.logs.length;
    
    upsertSession(sess);
    refreshSubjectListSilent(); 
  }, 1000);

  socket.emit('session_started', { name });

  showAdminToast(`▶ "${name}" oturumu başlatıldı`, 'success');
  switchTab('subjects');
}

function stopSubjectSession(silent = false) {
  if (!Admin.activeSessionId) {
    if (!silent) showAdminToast('⚠️ Aktif oturum yok', 'warning');
    return;
  }

  if (!silent && window.deneySuruyor?.() &&
      !confirm('EEG programı hâlâ çalışıyor. Oturum yine de durdurulsun mu?')) return;

  const sess = getSession(Admin.activeSessionId);
  if (sess) {
    const now = new Date();
    sess.status = 'stopped';
    sess.endTime = now.toISOString();
    sess.endTimeDisplay = now.toLocaleString('tr-TR');
    sess.durationSecs = Math.floor((Date.now() - new Date(sess.startTime).getTime()) / 1000);
    upsertSession(sess);
  }

  clearInterval(Admin.activeSessionTimer);
  Admin.activeSessionTimer = null;
  const stoppedName = sess?.name || Admin.activeSessionId;
  /* Bitiş kaydı (99) mağazadan birazdan gelir; yeni oturum hemen açılıyorsa beklenmez */
  Admin.closingSessionId = Admin.activeSessionId;
  const closingId = Admin.activeSessionId;
  if (silent) saveSessionFolder(closingId);
  else setTimeout(() => { Admin.closingSessionId = null; saveSessionFolder(closingId); }, 2500);
  Admin.activeSessionId = null;

  const card = document.getElementById('active-session-card');
  if (card) card.style.display = 'none';
  const bar = document.getElementById('active-subject-bar');
  if (bar) bar.style.display = 'none';
  refreshSubjectList();
  if (!silent) {
    
    socket.emit('session_stopped', {});
    showAdminToast(`⏹ "${stoppedName}" oturumu durduruldu — site sıfırlanıyor`, 'info');
  }
}

function updateActiveSessionUI(session) {
  const card = document.getElementById('active-session-card');
  if (card) card.style.display = 'block';
  const nameEl = document.getElementById('active-sess-name');
  if (nameEl) nameEl.textContent = session.name;
  const startEl = document.getElementById('active-sess-start');
  if (startEl) startEl.textContent = session.startTimeDisplay;
  const elapsed = document.getElementById('active-sess-elapsed');
  if (elapsed) elapsed.textContent = '00:00';
  const lc = document.getElementById('active-sess-logcount');
  if (lc) lc.textContent = '0';
}

function updateActiveBadge(name) {
  const bar = document.getElementById('active-subject-bar');
  const nameEl = document.getElementById('asb-name');
  if (bar) bar.style.display = 'flex';
  if (nameEl) nameEl.textContent = name;
}

function appendLogToActiveSession(entry) {
  const sessId = Admin.activeSessionId || (entry.lsl === 99 ? Admin.closingSessionId : null);
  if (!sessId) return;
  const sess = getSession(sessId);
  if (!sess || (sess.status !== 'running' && sessId !== Admin.closingSessionId)) return;
  sess.logs.push(entry);
  if (sess.stats[entry.type] !== undefined) sess.stats[entry.type]++;
  upsertSession(sess);
}

function refreshSubjectList() {
  const sessions = loadSessions();
  const list = document.getElementById('subj-list');
  const empty = document.getElementById('subj-empty');
  const countEl = document.getElementById('subj-count');
  const badge = document.getElementById('nav-badge-subjects');

  if (countEl) countEl.textContent = `${sessions.length} oturum`;
  if (badge) {
    badge.textContent = sessions.length;
    badge.classList.toggle('visible', sessions.length > 0);
  }

  if (!list) return;

  if (sessions.length === 0) {
    list.innerHTML = `
      <div class="subj-empty" id="subj-empty">
        <div style="font-size:2.5rem;opacity:.3">🧪</div>
        <div style="color:var(--text3);font-size:.82rem;margin-top:8px">Henüz oturum yok</div>
      </div>`;
    return;
  }

  list.innerHTML = sessions.map(sess => {
    const isActive = sess.id === Admin.activeSessionId;
    const durationStr = formatDuration(sess.durationSecs || 0);
    const statusBadge = isActive
      ? `<span class="sess-status running">▶ Aktif</span>`
      : `<span class="sess-status stopped">⏹ Tamamlandı</span>`;
    const statsSummary = `
      <div class="sess-mini-stats">
        <span title="Sepet">🛒${sess.stats.cart}</span>
        <span title="Ürün">📦${sess.stats.product}</span>
        <span title="Arama">🔍${sess.stats.search}</span>
        <span title="Navigasyon">🧭${sess.stats.navigation}</span>
      </div>`;
    return `
      <div class="sess-item ${isActive ? 'active' : ''}" id="sessitem-${sess.id}">
        <div class="sess-item-header">
          <div class="sess-item-name">${escHtml(sess.name)}</div>
          ${statusBadge}
        </div>
        <div class="sess-item-meta">
          <span>🕐 ${sess.startTimeDisplay}</span>
          ${sess.endTimeDisplay ? `<span>→ ${sess.endTimeDisplay}</span>` : ''}
          <span>⏱ ${durationStr}</span>
          <span>📋 ${sess.logs.length} log</span>
        </div>
        ${sess.notes ? `<div class="sess-item-notes">${escHtml(sess.notes)}</div>` : ''}
        ${statsSummary}
        <div class="sess-item-actions">
          <button class="action-btn secondary" onclick="viewSessionDetail('${sess.id}')">🔍 Detay</button>
          <button class="action-btn secondary" onclick="exportSession('${sess.id}')">⬇ JSON</button>
          <button class="action-btn secondary" onclick="exportSessionCSV('${sess.id}')">📊 CSV</button>
          <button class="action-btn secondary" onclick="exportSessionByCategory('${sess.id}','json')">🗂 Kategori JSON</button>
          <button class="action-btn secondary" onclick="exportSessionByCategory('${sess.id}','xlsx')">📗 Kategori Excel</button>
          <button class="action-btn secondary" onclick="saveSessionFolder('${sess.id}')">📁 Klasöre kaydet</button>
          ${!isActive ? `<button class="action-btn danger" onclick="deleteSession('${sess.id}')">🗑</button>` : ''}
        </div>
      </div>`;
  }).join('');
}

function refreshSubjectListSilent() {
  
  if (!Admin.activeSessionId) return;
  const sess = getSession(Admin.activeSessionId);
  if (!sess) return;
  const item = document.getElementById(`sessitem-${sess.id}`);
  if (!item) return;
  
  const metaSpans = item.querySelectorAll('.sess-item-meta span');
  if (metaSpans.length >= 4) {
    metaSpans[2].textContent = `⏱ ${formatDuration(sess.durationSecs || 0)}`;
    metaSpans[3].textContent = `📋 ${sess.logs.length} log`;
  }
}

function deleteSession(id) {
  if (!confirm('Bu oturumu silmek istiyor musunuz? Bu işlem geri alınamaz.')) return;
  _sessionsCache = _sessionsCache.filter(s => s.id !== id);
  apiDelete(`/api/sessions/${id}`)
    .catch(e => console.warn('deleteSession error:', e));
  refreshSubjectList();
  showAdminToast('🗑 Oturum silindi', 'info');
}

function clearAllSessions() {
  if (!confirm('TÜM oturumları ve loglarını silmek istiyor musunuz? Bu işlem GERİ ALINAMAZ!')) return;
  if (Admin.activeSessionId) stopSubjectSession(true);
  _sessionsCache = [];
  apiDelete('/api/sessions/all')
    .catch(e => console.warn('clearAllSessions error:', e));
  refreshSubjectList();
  showAdminToast('🗑 Tüm oturumlar silindi', 'info');
}

function viewSessionDetail(id) {
  const sess = getSession(id);
  if (!sess) return;

  let modal = document.getElementById('sess-detail-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'sess-detail-modal';
    modal.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.8);display:flex;align-items:center;justify-content:center;padding:20px;font-family:Inter,sans-serif';
    modal.onclick = (e) => { if (e.target === modal) modal.style.display = 'none'; };
    document.body.appendChild(modal);
  }

  const logRows = sess.logs.map(l => `
    <div class="sdl-row">
      <span class="sdl-ts">${l.time}</span>
      <span class="log-badge badge-${l.type}">${l.type}</span>
      <span class="sdl-msg">${escHtml(l.msg)}</span>
    </div>`).join('') || '<div style="color:var(--text3);padding:16px;text-align:center">Log kaydı yok</div>';

  modal.innerHTML = `
    <div style="background:#151c30;border:1px solid rgba(99,102,241,.3);border-radius:16px;width:100%;max-width:700px;max-height:85vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 0 40px rgba(99,102,241,.2)">
      <div style="padding:18px 20px;border-bottom:1px solid rgba(99,120,200,.15);display:flex;justify-content:space-between;align-items:center;flex-shrink:0">
        <div>
          <div style="font-size:1rem;font-weight:800;color:#e2e8f0">🧪 ${escHtml(sess.name)}</div>
          <div style="font-size:.73rem;color:#64748b;margin-top:3px">${sess.startTimeDisplay} ${sess.endTimeDisplay ? '→ '+sess.endTimeDisplay : '(devam ediyor)'} · ${sess.logs.length} log · ${formatDuration(sess.durationSecs||0)}</div>
        </div>
        <div style="display:flex;gap:8px">
          <button style="padding:7px 12px;background:rgba(34,197,94,.15);color:#22c55e;border:1px solid rgba(34,197,94,.3);border-radius:8px;font-size:.75rem;font-weight:700;cursor:pointer;font-family:inherit" onclick="exportSession('${sess.id}')">⬇ JSON</button>
          <button style="padding:7px 12px;background:rgba(99,102,241,.15);color:#a5b4fc;border:1px solid rgba(99,102,241,.3);border-radius:8px;font-size:.75rem;font-weight:700;cursor:pointer;font-family:inherit" onclick="exportSessionCSV('${sess.id}')">📊 CSV</button>
          <button style="padding:7px 12px;background:rgba(99,102,241,.15);color:#a5b4fc;border:1px solid rgba(99,102,241,.3);border-radius:8px;font-size:.75rem;font-weight:700;cursor:pointer;font-family:inherit" onclick="exportSessionByCategory('${sess.id}','json')">🗂 Kategori JSON</button>
          <button style="padding:7px 12px;background:rgba(99,102,241,.15);color:#a5b4fc;border:1px solid rgba(99,102,241,.3);border-radius:8px;font-size:.75rem;font-weight:700;cursor:pointer;font-family:inherit" onclick="exportSessionByCategory('${sess.id}','xlsx')">📗 Kategori Excel</button>
          <button onclick="document.getElementById('sess-detail-modal').style.display='none'" style="padding:7px 12px;background:rgba(239,68,68,.15);color:#ef4444;border:1px solid rgba(239,68,68,.3);border-radius:8px;font-size:.75rem;font-weight:700;cursor:pointer;font-family:inherit">✕ Kapat</button>
        </div>
      </div>
      ${sess.notes ? `<div style="padding:10px 20px;background:rgba(99,102,241,.08);border-bottom:1px solid rgba(99,120,200,.1);font-size:.78rem;color:#94a3b8">📝 ${escHtml(sess.notes)}</div>` : ''}
      <div style="padding:10px 20px;display:flex;gap:10px;flex-wrap:wrap;border-bottom:1px solid rgba(99,120,200,.1);flex-shrink:0">
        ${Object.entries(sess.stats).map(([k,v]) => `<span style="font-size:.72rem;background:var(--surface2);padding:3px 8px;border-radius:99px;color:#94a3b8"><strong style="color:#a5b4fc">${v}</strong> ${k}</span>`).join('')}
      </div>
      <div style="overflow-y:auto;flex:1;font-family:'JetBrains Mono',monospace;font-size:.76rem">${logRows}</div>
    </div>`;
  modal.style.display = 'flex';
}

function exportSession(id) {
  const sess = getSession(id);
  if (!sess) return;
  downloadJSON(sess, `shopx-${slugify(sess.name)}-${id.slice(-8)}.json`);
  showAdminToast('⬇ JSON indirildi', 'success');
}

function _sessionCSV(sess) {
  const header = 'Zaman,Tip,Mesaj,Cinsiyet,Sepet,ZamanDamgasi,LSLKodu';
  const rows = sess.logs.map(l =>
    `"${l.time}","${l.type}","${(l.msg||'').replace(/"/g,'""')}","${l.gender||''}","${l.cartSize||0}","${l.timestamp||''}","${l.lsl||''}"`
  );
  return [header, ...rows].join('\n');
}

function exportSessionCSV(id) {
  const sess = getSession(id);
  if (!sess) return;
  downloadText(_sessionCSV(sess), `shopx-${slugify(sess.name)}-${id.slice(-8)}.csv`, 'text/csv');
  showAdminToast('📊 CSV indirildi', 'success');
}

function exportAllSessions() {
  const sessions = loadSessions();
  if (!sessions.length) { showAdminToast('⚠️ Kayıtlı oturum yok', 'warning'); return; }
  const out = {
    exportedAt: new Date().toISOString(),
    totalSessions: sessions.length,
    totalLogs: sessions.reduce((s,x) => s + x.logs.length, 0),
    sessions,
  };
  downloadJSON(out, `shopx-all-sessions-${Date.now()}.json`);
  showAdminToast(`⬇ ${sessions.length} oturum indirildi`, 'success');
}

function exportAllSessionsCSV() {
  const sessions = loadSessions();
  if (!sessions.length) { showAdminToast('⚠️ Kayıtlı oturum yok', 'warning'); return; }
  const header = 'OturumID,Denek,OturumBaşlangıç,OturumBitiş,Süre(sn),Zaman,Tip,Mesaj,Cinsiyet,Sepet,ZamanDamgasi,LSLKodu';
  const rows = [];
  sessions.forEach(sess => {
    if (!sess.logs.length) {
      rows.push(`"${sess.id}","${sess.name}","${sess.startTimeDisplay}","${sess.endTimeDisplay||''}","${sess.durationSecs||0}","","","","","","",""`);
    } else {
      sess.logs.forEach(l => {
        rows.push(`"${sess.id}","${sess.name}","${sess.startTimeDisplay}","${sess.endTimeDisplay||''}","${sess.durationSecs||0}","${l.time}","${l.type}","${(l.msg||'').replace(/"/g,'""')}","${l.gender||''}","${l.cartSize||0}","${l.timestamp||''}","${l.lsl||''}"`);
      });
    }
  });
  downloadText([header, ...rows].join('\n'), `shopx-all-sessions-${Date.now()}.csv`, 'text/csv');
  showAdminToast(`📊 CSV indirildi`, 'success');
}

/* ── Kategoriye göre dışa aktarma ─────────────────────────────
   Log metinleri/tipleri değiştirilmez; kategori, alt kategori ve ek sütunlar
   mesaj kalıbından dışa aktarma sırasında çıkarılır (eski oturumlar için de çalışır). */
const _condOf = m => ((m || '').match(/\[Koşul: ([^\]]+)\]/) || [])[1] || '';
const _normName = s => (s || '').replace(/\s*\[Koşul:[^\]]*\]/, '').replace(/\s*–\s*[\d.,]+\s*TL.*$/, '')
  .replace(/\s*\([^()]*\)\s*$/, '').trim();
const _restOf = m => (m || '').replace(/^[^:]+:\s*/, '');
const _generic = m => (m || '').split(/[:–(]/)[0].trim();
// Sıra: OturumID, Denek, Zaman, Tip, Kategori, Alt Kategori, Mesaj, Cinsiyet, Sepet
const _EXPORT_BASE = ['OturumID', 'Denek', 'Zaman', 'Tip', 'Kategori', 'Alt Kategori', 'Mesaj', 'Cinsiyet', 'Sepet'];
const _baseVals = (sess, l, cat) =>
  [sess.id, sess.name, l.time, l.type, cat.label, (cat.sub || _generic)(l.msg || ''), l.msg || '', l.gender || '', l.cartSize || 0];

// Ürün adı → koşul (oturumdaki [Koşul: ...] etiketli loglardan)
function _buildCondMap(sess) {
  const map = {};
  (sess.logs || []).forEach(l => {
    const c = _condOf(l.msg);
    const n = c && _normName(_restOf(l.msg));
    if (n) map[n.toLowerCase()] = c;
  });
  return map;
}

// Flaş indirim özeti: pop-up başına tek satır (gösterildi → kapandı → tıklandı mı)
function _deriveFlashSummary(items) {
  const bySess = new Map();
  items.forEach(it => { if (!bySess.has(it.sess)) bySess.set(it.sess, []); bySess.get(it.sess).push(it.log); });
  const rows = [];
  bySess.forEach((logs, sess) => {
    const pops = []; let open = null;
    logs.forEach(l => {
      const m = l.msg || ''; let r;
      if ((r = m.match(/^Flaş indirim pop-up gösterildi:\s*(.*)$/))) {
        open = { name: r[1], shown: l, closed: null, clicked: false }; pops.push(open);
      } else if (/^Flaş indirim pop-up kapatıldı/.test(m)) {
        if (open && !open.closed) open.closed = l;
      } else if ((r = m.match(/^Flaş indirimden satın alındı:\s*(.*)$/))) {
        for (let i = pops.length - 1; i >= 0; i--) if (pops[i].name === r[1]) { pops[i].clicked = true; break; }
      }
    });
    pops.forEach(p => {
      const secs = p.closed ? Math.round((Date.parse(p.closed.timestamp) - Date.parse(p.shown.timestamp)) / 1000) : NaN;
      const result = p.clicked ? 'Tıklandı – sepete eklendi'
        : !p.closed ? 'Tıklanmadı – kapanış kaydı yok'
        : secs >= 119 ? 'Tıklanmadı – süre doldu' : 'Tıklanmadı – kapatıldı';
      rows.push([sess.id, sess.name, p.shown.time, p.name, 'discount', p.closed ? p.closed.time : '',
        isNaN(secs) ? '' : secs, p.clicked ? 'Evet' : 'Hayır', result, p.shown.gender || '']);
    });
  });
  return { cols: ['OturumID', 'Denek', 'Gösterilme', 'Ürün', 'Koşul', 'Kapanma', 'Ekranda Kalma(sn)', 'Tıklandı mı', 'Sonuç', 'Cinsiyet'], rows };
}

// İlk eşleşen kategori kazanır; sıra önemlidir. `sub` = Alt Kategori, `cols/fn` = ek sütunlar.
const _num = s => Number(s.replace(',', '.'));
const EXPORT_CATEGORIES = [
  { key: 'eeg_isaretleri', label: 'EEG İşaretleri', test: l => !!l.lsl,
    sub: m => _restOf(m).replace(/\s*\[Görünür:.*$/, ''),
    cols: ['Kod', 'ZamanDamgasi', 'Görünür mü'], fn: l => [l.lsl, l.timestamp || '', ((l.msg || '').match(/\[Görünür: ([^\]]+)\]/) || [])[1] || ''] },
  { key: 'dokunma', label: 'Dokunma ve Tıklama', test: l => /^(Dokunma|Tıklama): /.test(l.msg || ''),
    cols: ['Hedef', 'X', 'Y', 'Ekran'], fn: l => {
      const m = (l.msg || '').match(/^[^:]+: (.*) \((-?\d+), (-?\d+)\) – (.*)$/);
      return m ? [m[1], Number(m[2]), Number(m[3]), m[4]] : ['', '', '', ''];
    } },
  { key: 'kaydirma', label: 'Kaydırma', test: l => /^Kaydırma: /.test(l.msg || ''),
    cols: ['Başlangıç(%)', 'Bitiş(%)', 'Süre(sn)', 'Ekran'], fn: l => {
      const m = (l.msg || '').match(/%(-?\d+) → %(-?\d+) \(([\d,]+) sn\) – (.*)$/);
      return m ? [Number(m[1]), Number(m[2]), _num(m[3]), m[4]] : ['', '', '', ''];
    } },
  { key: 'hareketsiz_bekleme', label: 'Hareketsiz Bekleme', test: l => /^Bekleme: /.test(l.msg || ''),
    cols: ['Süre(sn)', 'Ekran'], fn: l => {
      const m = (l.msg || '').match(/^Bekleme: ([\d,]+) sn hareketsiz – (.*)$/);
      return m ? [_num(m[1]), m[2]] : ['', ''];
    } },
  { key: 'urun_detayinda_kalma', label: 'Ürün Detayında Kalma', test: l => /^Ürün detayında kalma: /.test(l.msg || ''),
    cols: ['Ürün', 'Süre(sn)', 'Koşul'], fn: l => {
      const m = (l.msg || '').match(/^Ürün detayında kalma: ([\d,]+) sn – (.*?)(?: \[Koşul:.*)?$/);
      return m ? [m[2], _num(m[1]), _condOf(l.msg)] : ['', '', ''];
    } },
  { key: 'firsat_urunleri', label: 'Mesajdaki Ürünler', test: l => /^(Bildirim|Duyuru) ürünü/.test(l.msg || ''),
    cols: ['Ürün', 'Koşul'], fn: l => [_normName(_restOf(l.msg)), _condOf(l.msg)] },
  { key: 'flas_indirim', label: 'Flaş İndirim', test: l => /^Flaş indirim/.test(l.msg || ''),
    sub: m => /gösterildi/.test(m) ? 'Gösterildi' : /kapatıldı/.test(m) ? 'Kapatıldı' : 'Tıklandı (sepete eklendi)',
    cols: ['Ürün'], fn: l => [/^Flaş indirim pop-up kapatıldı/.test(l.msg || '') ? '' : _restOf(l.msg)] },
  { key: 'sayfa_kaydirma', label: 'Sayfa Kaydırma', test: l => /^Sayfa kaydırıldı/.test(l.msg || ''),
    sub: () => 'Sayfa kaydırıldı',
    cols: ['Kaydırma(%)'], fn: l => { const m = (l.msg || '').match(/%(\d+)/); return [m ? Number(m[1]) : '']; } },
  { key: 'hesap', label: 'Hesap', test: l => /^(Giriş yapıldı|Kayıt olundu|Hesabım açıldı)/.test(l.msg || ''),
    sub: m => /^Giriş/.test(m) ? 'Giriş yapıldı' : /^Kayıt/.test(m) ? 'Hesap açıldı (kayıt)' : 'Hesabım sayfası açıldı' },
  { key: 'bekleme_suresi', label: 'Bekleme Süresi', test: l => /^Ürün üzerinde [\d.]+s beklendi/.test(l.msg || ''),
    sub: () => 'Ürün üzerinde bekleme',
    cols: ['Ürün', 'Süre(sn)', 'Koşul'], fn: l => {
      const m = (l.msg || '').match(/^Ürün üzerinde ([\d.]+)s beklendi: (.*)$/);
      return [m ? _normName(m[2]) : '', m ? Number(m[1]) : '', _condOf(l.msg)];
    } },
  { key: 'urun_goruntuleme', label: 'Ürün Görüntüleme', test: l => /^Ürün görüntülendi/.test(l.msg || ''),
    sub: () => 'Ürün görüntülendi',
    cols: ['Ürün', 'Fiyat(TL)', 'Koşul'], fn: l => {
      const rest = _restOf(l.msg), p = rest.match(/–\s*([\d.,]+)\s*TL/);
      return [_normName(rest), p ? Number(p[1].replace(',', '.')) : '', _condOf(l.msg)];
    } },
  { key: 'sepete_ekleme', label: 'Sepete Ekleme', test: l => /^(Sepete eklendi|Sepette adet artırıldı)/.test(l.msg || ''),
    sub: m => /^Sepete eklendi/.test(m) ? 'Yeni ürün eklendi' : 'Adet artırıldı',
    cols: ['Ürün', 'Fiyat(TL)', 'Koşul'], fn: (l, ctx) => {
      const rest = _restOf(l.msg), p = rest.match(/–\s*([\d.,]+)\s*TL/), name = _normName(rest.replace(/\s*→.*$/, ''));
      return [name, p ? Number(p[1].replace(',', '.')) : '', _condOf(l.msg) || ctx.cond(name)];
    } },
  { key: 'satin_alma_amaci', label: 'Satın Alma Amacı', test: l => /^Satın alma amacı/.test(l.msg || ''),
    sub: m => ((m.match(/^Satın alma amacı: "(.*)" –/) || [])[1]) || 'Satın alma amacı',
    cols: ['Amaç', 'Ürün', 'Koşul'], fn: (l, ctx) => {
      const m = (l.msg || '').match(/^Satın alma amacı: "(.*)" – (.*)$/);
      return [m ? m[1] : '', m ? m[2] : '', m ? ctx.cond(m[2]) : ''];
    } },
  { key: 'sepet_hareketleri', label: 'Sepet Hareketleri',
    test: l => /^(Sepetten çıkarıldı|Sepet adedi|Sepet açıldı|Sepet kapatıldı|Kupon|Hediye)/.test(l.msg || ''),
    sub: m => /^Sepet adedi/.test(m) ? 'Adet değiştirildi' : _generic(m) },
  { key: 'odeme', label: 'Ödeme', test: l => /^(Ödeme|Adres girildi|Simülasyon tamamlandı)/.test(l.msg || ''),
    sub: m => (m.match(/^Ödeme Adım \d/) || [])[0] || _generic(m) },
  { key: 'favoriler', label: 'Favoriler', test: l => /Favori/.test(l.msg || ''),
    sub: m => /eklendi/.test(m) ? 'Favorilere eklendi' : /çıkarıldı/.test(m) ? 'Favorilerden çıkarıldı' : /açıldı/.test(m) ? 'Favoriler açıldı' : 'Favoriler kapatıldı',
    cols: ['Ürün'], fn: l => [/eklendi|çıkarıldı/.test(l.msg || '') ? _normName(_restOf(l.msg)) : ''] },
  { key: 'arama', label: 'Arama', test: l => l.type === 'search',
    cols: ['Sorgu'], fn: l => [((l.msg || '').match(/"([^"]*)"/) || [])[1] || ''] },
  { key: 'gezinme', label: 'Gezinme', test: l => l.type === 'navigation' },
  { key: 'sistem', label: 'Sistem', test: l => l.type === 'system' },
  { key: 'diger', label: 'Diğer', test: () => true },
];

// → [{key, label, cols, rows}]  ("Tüm Loglar" + dolu kategoriler + "Flaş İndirim Özeti")
function buildExportSheets(sessions) {
  const buckets = {}; EXPORT_CATEGORIES.forEach(c => { buckets[c.key] = []; });
  const all = [];
  sessions.forEach(sess => {
    const map = _buildCondMap(sess);
    const ctx = { cond: n => map[_normName(n).toLowerCase()] || '' };
    (sess.logs || []).forEach(l => {
      const cat = EXPORT_CATEGORIES.find(c => c.test(l));
      buckets[cat.key].push({ sess, log: l, ctx });
      all.push(_baseVals(sess, l, cat));
    });
  });
  const sheets = [];
  if (all.length) sheets.push({ key: 'tum_loglar', label: 'Tüm Loglar', cols: _EXPORT_BASE, rows: all });
  EXPORT_CATEGORIES.forEach(c => {
    const items = buckets[c.key];
    if (!items.length) return;
    sheets.push({ key: c.key, label: c.label, cols: [..._EXPORT_BASE, ...(c.cols || [])],
      rows: items.map(it => [..._baseVals(it.sess, it.log, c), ...(c.fn ? c.fn(it.log, it.ctx) : [])]) });
    if (c.key === 'flas_indirim') sheets.push({ key: 'flas_indirim_ozet', label: 'Flaş İndirim Özeti', ..._deriveFlashSummary(items) });
  });
  return sheets;
}

function _sessionsForExport(ids) {
  const all = loadSessions();
  const list = ids ? all.filter(s => ids.includes(s.id)) : all;
  if (!list.length) { showAdminToast('⚠️ Kayıtlı oturum yok', 'warning'); return null; }
  return list;
}

function _categoryJSON(sessions) {
  const out = { exportedAt: new Date().toISOString(), sessions: sessions.map(s => ({ id: s.id, name: s.name })), categories: {} };
  buildExportSheets(sessions).forEach(sh => {
    out.categories[sh.key] = { label: sh.label, count: sh.rows.length,
      logs: sh.rows.map(r => Object.fromEntries(sh.cols.map((c, i) => [c, r[i]]))) };
  });
  return out;
}

function exportByCategoryJSON(ids, filename) {
  const sessions = _sessionsForExport(ids);
  if (!sessions) return;
  downloadJSON(_categoryJSON(sessions), filename);
  showAdminToast('⬇ Kategorili JSON indirildi', 'success');
}

function _categoryExcel(sessions) {
  const wb = XLSX.utils.book_new();
  buildExportSheets(sessions).forEach(sh => {
    const ws = XLSX.utils.aoa_to_sheet([sh.cols, ...sh.rows]);
    ws['!cols'] = sh.cols.map((h, i) => ({ wch: h === 'Mesaj' ? 60 : /^(Ürün|Sonuç|Amaç|Alt Kategori)$/.test(h) ? 28 : i < 2 ? 18 : 14 }));
    XLSX.utils.book_append_sheet(wb, ws, sh.label);
  });
  return wb;
}

function exportByCategoryExcel(ids, filename) {
  if (typeof XLSX === 'undefined') { showAdminToast('⚠️ Excel kütüphanesi yüklenemedi (internet gerekli)', 'warning'); return; }
  const sessions = _sessionsForExport(ids);
  if (!sessions) return;
  XLSX.writeFile(_categoryExcel(sessions), filename);
  showAdminToast('📗 Kategorili Excel indirildi', 'success');
}

/* Oturum dosyalarını data/denekler/<denek>_<başlangıç>/ içine yazar (sunucu davranış izini de ekler) */
async function saveSessionFolder(id) {
  const sess = getSession(id);
  if (!sess) return;
  const excel = typeof XLSX !== 'undefined' && sess.logs.length
    ? XLSX.write(_categoryExcel([sess]), { type: 'base64', bookType: 'xlsx' }) : null;
  try {
    const r = await fetch(`/api/denekler/${id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: sess.name, startTime: sess.startTime, oturum: sess, csv: _sessionCSV(sess), kategori: _categoryJSON([sess]), excel }),
    });
    if (!r.ok) throw new Error(`sunucu ${r.status} yanıtı verdi`);
    const { klasor, dosyalar } = await r.json();
    showAdminToast(`📁 ${klasor} klasörüne ${dosyalar.length} dosya kaydedildi${excel ? '' : ' (Excel oluşturulamadı)'}`, excel ? 'success' : 'warning');
  } catch (e) {
    showAdminToast(`⚠️ "${sess.name}" klasöre kaydedilemedi: ${e.message}. Denekler sekmesinden yeniden deneyin.`, 'error');
  }
}

function exportSessionByCategory(id, fmt) {
  const sess = getSession(id);
  if (!sess) return;
  const base = `shopx-kategori-${slugify(sess.name)}-${id.slice(-8)}`;
  if (fmt === 'xlsx') exportByCategoryExcel([id], base + '.xlsx');
  else exportByCategoryJSON([id], base + '.json');
}
function exportAllByCategory(fmt) {
  const base = `shopx-kategori-tum-oturumlar-${Date.now()}`;
  if (fmt === 'xlsx') exportByCategoryExcel(null, base + '.xlsx');
  else exportByCategoryJSON(null, base + '.json');
}

function downloadJSON(obj, filename) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

function downloadText(text, filename, mime = 'text/plain') {
  
  const bom = mime.includes('csv') ? '\uFEFF' : '';
  const blob = new Blob([bom + text], { type: mime + ';charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

function slugify(str) {
  return str.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-').slice(0, 20);
}

function formatDuration(secs) {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) return `${h}s ${String(m).padStart(2,'0')}dk ${String(s).padStart(2,'0')}sn`;
  return `${String(m).padStart(2,'0')}dk ${String(s).padStart(2,'0')}sn`;
}

socket.on('connect', () => {
  socket.emit('identify', { role: 'admin' });
  showAdminToast('🟢 Sunucuya bağlandı', 'success');
  resetHeartbeatTimer();
});

socket.on('disconnect', () => {
  setConnected(false);
  showAdminToast('🔴 Sunucu bağlantısı kesildi', 'error');
});

socket.on('log', (entry) => {
  handleIncomingLog(entry);
  resetHeartbeatTimer();
});

socket.on('heartbeat', () => {
  resetHeartbeatTimer();
});

socket.on('shop_connected', () => {
  setConnected(true);
  showAdminToast('🟢 Shop bağlandı', 'success');
});

socket.on('shop_disconnected', () => {
  setConnected(false);
});

socket.on('logs_history', (logs) => {
  if (!logs || !logs.length) return;
  const emptyEl = document.getElementById('log-empty');
  if (emptyEl) emptyEl.style.display = 'none';
  for (let i = logs.length - 1; i >= 0; i--) {
    const entry = logs[i];
    Admin.logs.unshift(entry);
    if (Admin.stats[entry.type] !== undefined) Admin.stats[entry.type]++;
    renderLogRow(entry);
    updateTimeline(entry);
  }
  updateCounters();
  showAdminToast(`📂 ${logs.length} log sunucudan yüklendi`, 'info');
});

socket.on('logs_cleared', () => {
  Admin.logs = [];
  Admin.stats = { system: 0, navigation: 0, product: 0, cart: 0, search: 0, ui: 0 };
  const stream = document.getElementById('log-stream');
  if (stream) stream.innerHTML = `<div class="log-empty" id="log-empty"><div class="log-empty-icon">📡</div><div class="log-empty-title">Log akışı temizlendi</div></div>`;
  updateCounters();
});

socket.on('ack', (data) => {
  showAdminToast(`✅ Komut işlendi: ${data?.cmd || ''}`, 'success');
});

socket.on('sessions_updated', async () => {
  await _loadSessionsFromServer();
  refreshSubjectList();
});

function handleIncomingLog(entry) {
  if (!entry) return;

  const emptyEl = document.getElementById('log-empty');
  if (emptyEl) emptyEl.style.display = 'none';

  Admin.logs.unshift(entry);
  if (Admin.stats[entry.type] !== undefined) Admin.stats[entry.type]++;

  appendLogToActiveSession(entry);

  renderLogRow(entry);
  updateCounters();

  Admin.notifCount++;
  const nc = document.getElementById('notif-count');
  if (nc) {
    nc.textContent = Admin.notifCount > 99 ? '99+' : Admin.notifCount;
    nc.style.display = 'block';
  }
}

function renderLogRow(entry) {
  const stream = document.getElementById('log-stream');
  if (!stream) return;

  const shouldHide = Admin.logFilter !== 'all' && entry.type !== Admin.logFilter;
  const div = document.createElement('div');
  div.className = `log-row${shouldHide ? ' hidden' : ''}`;
  div.dataset.type = entry.type;

  const genderClass = entry.gender === 'female' ? 'female' : entry.gender === 'male' ? 'male' : 'none';
  const genderLabel = entry.gender === 'female' ? '👩' : entry.gender === 'male' ? '👨' : '–';

  const sessTag = Admin.activeSessionId
    ? `<span class="sess-tag">🧪</span>`
    : '';

  div.innerHTML = `
    <span class="log-ts">${entry.time}</span>
    <span class="log-badge badge-${entry.type}">${entry.type}</span>
    <span class="log-msg">${escHtml(entry.msg)}${entry.cartSize > 0 ? `<span class="log-extra"> · 🛒 ${entry.cartSize}</span>` : ''}</span>
    ${sessTag}
    <span class="gender-pill ${genderClass}">${genderLabel}</span>
  `;

  stream.insertBefore(div, stream.firstChild);

  const autoScroll = document.getElementById('auto-scroll-check');
  if (autoScroll?.checked) stream.scrollTop = 0;
}

function sendCommand(cmd, data = {}) {
  socket.emit('command', { cmd, ...data });
  showAdminToast(`📡 Komut gönderildi: ${cmd}`, 'info');
}

function sendToast() {
  const msg = document.getElementById('toast-message').value.trim();
  const toastType = document.getElementById('toast-type').value;
  if (!msg) { showAdminToast('⚠️ Mesaj girin', 'warning'); return; }
  socket.emit('command', { cmd: 'SHOW_TOAST', msg, toastType, urunlu: document.getElementById('toast-urunlu').checked });
  showAdminToast('💬 Toast gönderildi', 'success');
}

function sendCustomPopup() {
  const title = document.getElementById('popup-title').value.trim();
  const body  = document.getElementById('popup-body').value.trim();
  if (!title) { showAdminToast('⚠️ Başlık girin', 'warning'); return; }
  socket.emit('command', { cmd: 'SHOW_CUSTOM_POPUP', title, body, urunlu: document.getElementById('popup-urunlu').checked });
  showAdminToast('📢 Popup gönderildi', 'success');
}

function applyFilter(type, btn) {
  Admin.logFilter = type;
  document.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('active'));
  btn.classList.add('active');
  document.querySelectorAll('.log-row').forEach(row => {
    row.classList.toggle('hidden', type !== 'all' && row.dataset.type !== type);
  });
}

function switchTab(tab) {
  document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  document.getElementById(`tab-${tab}`)?.classList.add('active');
  document.getElementById(`nav-${tab}`)?.classList.add('active');

  const titles = {
    logs:     ['📊 Canlı Loglar',       'Kullanıcı hareketleri gerçek zamanlı'],
    control:  ['🎮 Kontrol Merkezi',    'Ana siteyi uzaktan yönet'],
    subjects: ['🧪 Denekler',           'Test oturumlarını yönet ve kaydet'],
    stats:    ['📈 İstatistikler',      'Log analizi ve dağılım'],
  };
  const [title, sub] = titles[tab] || ['', ''];
  document.getElementById('topbar-title').textContent = title;
  document.getElementById('topbar-sub').textContent = sub;

  if (tab === 'stats') updateStats();
  if (tab === 'subjects') refreshSubjectList();
}

function updateStats() {
  const s = Admin.stats;
  const total = Admin.logs.length;
  document.getElementById('stat-total').textContent = total;
  document.getElementById('stat-cart').textContent = s.cart;
  document.getElementById('stat-search').textContent = s.search;
  document.getElementById('stat-product').textContent = s.product;
  document.getElementById('stat-nav').textContent = s.navigation;
  document.getElementById('stat-ui').textContent = s.ui;

  const barDefs = [
    { key: 'navigation', label: 'Navigasyon', color: '#3b82f6' },
    { key: 'cart',       label: 'Sepet',       color: '#22c55e' },
    { key: 'product',    label: 'Ürün',         color: '#a855f7' },
    { key: 'search',     label: 'Arama',        color: '#f59e0b' },
    { key: 'ui',         label: 'UI',           color: '#ec4899' },
    { key: 'system',     label: 'Sistem',       color: '#6366f1' },
  ];
  const max = Math.max(1, ...barDefs.map(b => s[b.key]));
  const barContainer = document.getElementById('chart-bars');
  if (barContainer) {
    barContainer.innerHTML = barDefs.map(b => `
      <div class="chart-bar-row">
        <span class="chart-bar-label">${b.label}</span>
        <div class="chart-bar-track">
          <div class="chart-bar-fill" style="width:${Math.round(s[b.key]/max*100)}%; background:${b.color}"></div>
        </div>
        <span class="chart-bar-count">${s[b.key]}</span>
      </div>
    `).join('');
  }
}

function updateTimeline(entry) {
  const tl = document.getElementById('timeline');
  if (!tl) return;
  const div = document.createElement('div');
  div.className = 'tl-item';
  div.innerHTML = `<span class="tl-time">${entry.time}</span><span class="tl-msg">${escHtml(entry.msg)}</span>`;
  tl.insertBefore(div, tl.firstChild);
  while (tl.children.length > 20) tl.removeChild(tl.lastChild);
}

function updateCounters() {
  const total = Admin.logs.length;
  document.getElementById('admin-log-count').textContent = total;
  const badge = document.getElementById('nav-badge-logs');
  if (badge) {
    badge.textContent = total > 99 ? '99+' : total;
    badge.classList.toggle('visible', total > 0);
  }
}

function clearAllLogs() {
  Admin.logs = [];
  Admin.stats = { system: 0, navigation: 0, product: 0, cart: 0, search: 0, ui: 0 };
  
  apiPost('/api/logs/clear', {}).catch(e => console.warn('clearAllLogs error:', e));
  const stream = document.getElementById('log-stream');
  if (stream) {
    stream.innerHTML = `
      <div class="log-empty" id="log-empty">
        <div class="log-empty-icon">📡</div>
        <div class="log-empty-title">Log akışı temizlendi</div>
        <div class="log-empty-sub">Yeni loglar gelince burada görünecek</div>
      </div>`;
  }
  updateCounters();
  const tl = document.getElementById('timeline');
  if (tl) tl.innerHTML = '';
  showAdminToast('🗑 Canlı log akışı temizlendi', 'info');
}

function setConnected(val) {
  Admin.connected = val;
  const dot = document.getElementById('status-dot');
  const txt = document.getElementById('status-text');
  const pulse = document.getElementById('sync-pulse');
  const lbl = document.getElementById('sync-label');
  if (val) {
    dot?.classList.replace('disconnected', 'connected');
    if (txt) txt.textContent = 'Ana site bağlı';
    if (pulse) pulse.style.background = '#22c55e';
    if (lbl) { lbl.textContent = 'Senkronize'; lbl.style.color = '#22c55e'; }
  } else {
    dot?.classList.replace('connected', 'disconnected');
    if (txt) txt.textContent = 'Bağlantı kesildi';
    if (pulse) pulse.style.background = '#ef4444';
    if (lbl) { lbl.textContent = 'Bağlantı Yok'; lbl.style.color = '#ef4444'; }
  }
}

let heartbeatTimeout = null;
function resetHeartbeatTimer() {
  clearTimeout(heartbeatTimeout);
  setConnected(true);
  heartbeatTimeout = setTimeout(() => setConnected(false), 8000);
}

setInterval(() => {
  const elapsed = Math.floor((Date.now() - Admin.sessionStart) / 1000);
  const m = Math.floor(elapsed / 60), s = elapsed % 60;
  const el = document.getElementById('admin-session-time');
  if (el) el.textContent = `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
}, 1000);

function clearNotifBadge() {
  Admin.notifCount = 0;
  const nc = document.getElementById('notif-count');
  if (nc) nc.style.display = 'none';
}

function showAdminToast(msg, type = 'info') {
  let container = document.getElementById('admin-toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'admin-toast-container';
    container.className = 'admin-toast-container';
    document.body.appendChild(container);
  }
  const toast = document.createElement('div');
  toast.className = `admin-toast ${type}`;
  toast.textContent = msg;
  container.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('admin-toast-out');
    toast.addEventListener('animationend', () => toast.remove());
  }, 3000);
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ── INIT ──────────────────────────────────────────────
window.addEventListener('DOMContentLoaded', async () => {
  showAdminToast('🚀 Admin paneli hazır', 'success');

  // Oturumları sunucudan yükle
  await _loadSessionsFromServer();
  refreshSubjectList();

  // Sayfa yenilenmişse devam eden oturumu kurtar
  const running = _sessionsCache.find(s => s.status === 'running');
  if (running) {
    Admin.activeSessionId = running.id;
    updateActiveSessionUI(running);
    updateActiveBadge(running.name);
    showAdminToast(`⏱ "${running.name}" oturumu devam ediyor`, 'info');
    clearInterval(Admin.activeSessionTimer);
    Admin.activeSessionTimer = setInterval(() => {
      if (!Admin.activeSessionId) return;
      const sess = getSession(Admin.activeSessionId);
      if (!sess) return;
      const elapsed = Math.floor((Date.now() - new Date(sess.startTime).getTime()) / 1000);
      sess.durationSecs = elapsed;
      const el = document.getElementById('active-sess-elapsed');
      if (el) {
        const m = Math.floor(elapsed / 60), s = elapsed % 60;
        el.textContent = `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
      }
      const lc = document.getElementById('active-sess-logcount');
      if (lc) lc.textContent = sess.logs.length;
      upsertSession(sess);
      refreshSubjectListSilent();
    }, 1000);
  }
  // Socket.IO bağlantısı kurulunca logs_history olayı logs'u yükler

});

// ── EXPOSE GLOBALS ────────────────────────────────────
Object.assign(window, {
  switchTab, applyFilter, clearAllLogs,
  sendCommand, sendToast, sendCustomPopup,
  clearNotifBadge,
  startSubjectSession, stopSubjectSession,
  deleteSession, clearAllSessions,
  viewSessionDetail,
  exportSession, exportSessionCSV, saveSessionFolder,
  exportAllSessions, exportAllSessionsCSV,
  exportSessionByCategory, exportAllByCategory,
});
