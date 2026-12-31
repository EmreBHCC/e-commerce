/* Davranış izi: dokunma, tıklama, kaydırma, fare, bekleme ve ürüne bakma süresi.
   Hepsi sunucuya gider (data/davranis/*.csv ve LSL "ShopX_Davranis"); dokunma, kaydırma, bekleme
   ve ürün detayında kalma ayrıca oturum günlüğüne yazılır.
   Yazılan metin hiçbir zaman kaydedilmez, yalnızca hangi alana yazıldığı. */
const Iz = {
  BEKLEME_MS: 3000,
  _kuyruk: [],
  _basili: null,
  _kaydirma: new Map(),
  _bakilan: new Map(),
  _detay: null,
  _sonHareket: 0,
  _sonFare: 0,
  _sonYazma: 0,

  acik() { return Deney.oturumVar; },

  /* t: Date.now() cinsinden, sunucu saatine çevrilir */
  yaz(tur, veri = {}, t = Date.now()) {
    if (!this.acik()) return;
    this._kuyruk.push({ t: t + Deney._fark, tur, ekran: this.ekran(), ...veri });
  },

  bosalt() {
    if (this._kuyruk.length) socket.emit('davranis', this._kuyruk.splice(0));
  },

  basla() {
    Object.assign(this, { _kuyruk: [], _basili: null, _detay: null, _sonHareket: Date.now() });
    this._kaydirma.clear();
    this._bakilan.clear();
    this.cihaz();
  },

  cihaz() {
    this.yaz('cihaz', { hedef: Deney.dokunmatik ? 'dokunmatik' : 'fare', x: innerWidth, y: innerHeight, ek: `piksel oranı ${devicePixelRatio}; ${navigator.userAgent}` });
  },

  _acikMi(id) {
    const e = document.getElementById(id);
    return !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  },

  ekran() {
    if (document.getElementById('deney-ekran')) return Deney.asama || 'Bilgi ekranı';
    if (this._acikMi('gender-screen')) return this._acikMi('gender-step-1') ? 'Cinsiyet' : 'Finansal profil';
    for (const [id, ad] of [['admin-offline-overlay', 'Bağlantı kesintisi'], ['admin-custom-popup', 'Duyuru'], ['purpose-modal', 'Satın alma nedeni'], ['checkout-modal', 'Ödeme'], ['product-modal', 'Ürün detayı'], ['cart-drawer', 'Sepet'], ['fav-drawer', 'Favoriler']]) {
      const e = document.getElementById(id);
      if (e && (['product-modal', 'cart-drawer', 'fav-drawer'].includes(id) ? e.classList.contains('open') : this._acikMi(id))) return ad;
    }
    return this._acikMi('category-view') ? document.getElementById('category-view-title').textContent : 'Ana sayfa';
  },

  hedef(el) {
    if (!(el instanceof Element)) return '';
    const alan = el.closest('input, textarea, select');
    if (alan) return `Alan: ${alan.id || alan.name || alan.type}`;
    const dugme = el.closest('button, a, label, [role="button"]');
    const kart = el.closest('.product-card');
    const urun = kart ? kart.querySelector('.product-name')?.textContent.trim() || kart.id : '';
    if (dugme) {
      const ad = (dugme.getAttribute('aria-label') || dugme.title || dugme.innerText || dugme.id || 'düğme').trim().replace(/\s+/g, ' ').slice(0, 60);
      return urun ? `${ad} – ${urun}` : ad;
    }
    if (urun) return `Ürün kartı: ${urun}`;
    const kutu = el.closest('[id]');
    return `Boş alan: ${kutu ? kutu.id : el.tagName.toLowerCase()}`;
  },

  hareket() {
    const simdi = Date.now(), ara = simdi - this._sonHareket;
    if (this._sonHareket && ara >= this.BEKLEME_MS && this.acik()) {
      this.yaz('bekleme', { sure_ms: ara }, this._sonHareket);
      if (State.gender) logAction(`Bekleme: ${(ara / 1000).toFixed(1).replace('.', ',')} sn hareketsiz – ${this.ekran()}`, 'ui');
    }
    this._sonHareket = simdi;
  },

  _yuzde(el) {
    const kok = el === document ? document.scrollingElement : el;
    return Math.round(kok.scrollTop / Math.max(1, kok.scrollHeight - kok.clientHeight) * 100);
  },

  kaydir(e) {
    const el = e.target;
    if (!this.acik() || (el !== document && el.scrollHeight <= el.clientHeight + 1)) return;
    this.hareket();
    const simdi = Date.now(), y = this._yuzde(el);
    let k = this._kaydirma.get(el);
    if (!k) this._kaydirma.set(el, k = { t: simdi, bas: k?.son ?? y, ekran: this.ekran(), ornek: 0 });
    k.son = y; k.sonT = simdi;
    if (simdi - k.ornek >= 100) {
      k.ornek = simdi;
      this.yaz('kaydirma_konum', { konum_yuzde: y, y: Math.round((el === document ? document.scrollingElement : el).scrollTop) });
    }
    clearTimeout(k.bitis);
    k.bitis = setTimeout(() => {
      this._kaydirma.delete(el);
      const sure = k.sonT - k.t;
      this.yaz('kaydirma', { konum_yuzde: k.son, sure_ms: sure, ek: `%${k.bas} → %${k.son}` }, k.t);
      if (State.gender) logAction(`Kaydırma: %${k.bas} → %${k.son} (${(sure / 1000).toFixed(1).replace('.', ',')} sn) – ${k.ekran}`, 'ui');
    }, 250);
  },

  bas(e) {
    if (!this.acik()) return;
    this.hareket();
    this._basili = { t: Date.now(), x: e.clientX, y: e.clientY, tur: e.pointerType, hedef: this.hedef(e.target), ekran: this.ekran() };
  },

  birak(e, iptal) {
    const b = this._basili;
    this._basili = null;
    if (!b || !this.acik()) return;
    this.hareket();
    const yol = Math.hypot(e.clientX - b.x, e.clientY - b.y), sure = Date.now() - b.t;
    const tur = iptal || yol > 12 ? 'surukleme' : b.tur === 'mouse' ? 'tiklama' : 'dokunma';
    this.yaz(tur, { ekran: b.ekran, hedef: b.hedef, x: Math.round(b.x), y: Math.round(b.y), sure_ms: sure }, b.t);
    if (tur !== 'surukleme' && State.gender) logAction(`${tur === 'dokunma' ? 'Dokunma' : 'Tıklama'}: ${b.hedef} (${Math.round(b.x)}, ${Math.round(b.y)}) – ${b.ekran}`, 'ui');
  },

  /* Yarım saniyede bir: ekranda duran ürün kartları ve açık ürün detayı */
  bak() {
    if (!this.acik()) return;
    const simdi = Date.now(), gorunen = new Set();
    if (!document.hidden && !document.getElementById('deney-ekran')) {
      document.querySelectorAll('.product-card').forEach(k => {
        const r = k.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        if (r.width && x > 0 && y > 0 && x < innerWidth && y < innerHeight && k.contains(document.elementFromPoint(x, y))) {
          gorunen.add(k.querySelector('.product-name')?.textContent.trim() || k.id);
        }
      });
    }
    gorunen.forEach(ad => { if (!this._bakilan.has(ad)) this._bakilan.set(ad, { t: simdi, ekran: this.ekran() }); });
    this._bakilan.forEach(({ t, ekran }, ad) => {
      if (gorunen.has(ad)) return;
      this._bakilan.delete(ad);
      if (simdi - t >= 1000) this.yaz('urun_ekranda', { ekran, hedef: ad, sure_ms: simdi - t }, t);
    });
    const acik = document.getElementById('product-modal')?.classList.contains('open') ? State.modalProduct : null;
    if (this._detay && this._detay.p !== acik) {
      const { p, t } = this._detay, sure = simdi - t;
      this.yaz('urun_detayda', { ekran: 'Ürün detayı', hedef: p.name, sure_ms: sure }, t);
      if (State.gender) logAction(`Ürün detayında kalma: ${(sure / 1000).toFixed(1).replace('.', ',')} sn – ${p.name} [Koşul: ${getProductCondition(p.id)}]`, 'product');
      this._detay = null;
    }
    if (acik && !this._detay) this._detay = { p: acik, t: simdi };
  },
};

addEventListener('pointerdown', e => Iz.bas(e), { capture: true, passive: true });
addEventListener('pointerup', e => Iz.birak(e, false), { capture: true, passive: true });
addEventListener('pointercancel', e => Iz.birak(e, true), { capture: true, passive: true });
addEventListener('scroll', e => Iz.kaydir(e), { capture: true, passive: true });
addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse' || !Iz.acik()) return;
  Iz.hareket();
  if (Date.now() - Iz._sonFare < 100) return;
  Iz._sonFare = Date.now();
  Iz.yaz('fare', { x: Math.round(e.clientX), y: Math.round(e.clientY) });
}, { capture: true, passive: true });
addEventListener('input', e => {
  Iz.hareket();
  if (Date.now() - Iz._sonYazma < 1000) return;
  Iz._sonYazma = Date.now();
  Iz.yaz('alan_degisti', { hedef: Iz.hedef(e.target) });
}, { capture: true, passive: true });
addEventListener('resize', () => Iz.cihaz());
document.addEventListener('visibilitychange', () => Iz.yaz(document.hidden ? 'sayfa_gizlendi' : 'sayfa_gorundu'));
setInterval(() => Iz.bak(), 500);
setInterval(() => Iz.bosalt(), 1000);
