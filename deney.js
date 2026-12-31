/* EEG deney modu (mağaza tarafı). app.js'ten önce yüklenir; State, socket, logAction ve
   gösterim fonksiyonlarını app.js'ten çalışma anında kullanır.
   Zamanlama sunucuda (deney.py), gösterim ve "ekrana geldi" saati burada. */
const Deney = {
  acik: false,
  ayar: null,
  durum: 'bekliyor',        // bekliyor | hazir | calisiyor | sure_doldu | bitti
  oturumVar: false,
  hiz: 1,
  sayfa: Math.random().toString(36).slice(2),
  _butce: 'normal',
  _hazirlik: null,
  dokunmatik: matchMedia('(hover: none) and (pointer: coarse)').matches,

  yukle: null,              // Promise: ayarlar geldi

  init() {
    const saat = this.saatEsitle();
    setInterval(() => this.saatEsitle(), 20000);
    this.yukle = saat.then(() => fetch('/api/deney')).then(r => r.json()).then(d => {
      if (!d.acik) return;
      this.acik = true;
      this.ayar = d.ayar;
      this.hiz = d.hiz;
      document.documentElement.classList.add('eeg-modu');
      /* Belgelerdeki çizelge: Slayt 2 = Flaş İndirim, Slayt 3 = Çok Satanlar */
      DATA.banners[1] = { bg: '#c62828', label: 'FLAŞ İNDİRİM', title: 'Flaş İndirim<br>Başladı', sub: 'Seçili ürünlerde süreli indirim', cta: 'Fırsatları Gör', cat: 'flash', gorselCat: 'elektronik' };
      DATA.banners[2] = { bg: '#2e7d32', label: 'ÇOK SATANLAR', title: 'En Çok<br>Satan Ürünler', sub: 'Herkesin tercih ettiği ürünler', cta: 'İncele', cat: 'bestseller', gorselCat: 'spor' };
      this.durumEkrani();
    }).catch(err => console.error('[Deney] ayar alınamadı', err));
  },

  /* ── Saat ───────────────────────────────────────────── */

  /* Mağaza, sunucudan başka bir bilgisayarda açılabilir ve saatleri tutmaz. Sayfa sunucuya
     saati sorar; en hızlı gidiş dönüşteki fark alınır (hata en çok gidiş dönüşün yarısı). */
  _fark: 0,

  simdi() { return Date.now() + this._fark; },

  async saatEsitle() {
    let enIyi = null;
    for (let i = 0; i < 10; i++) {
      const once = Date.now(), p0 = performance.now();
      const sunucu = await new Promise(r => socket.timeout(1000).emit('deney_saat', (err, t) => r(err ? null : t)));
      const gidisDonus = performance.now() - p0;
      if (sunucu !== null && (!enIyi || gidisDonus < enIyi.gidisDonus)) enIyi = { gidisDonus, fark: sunucu - (once + gidisDonus / 2) };
      await new Promise(r => setTimeout(r, 50));
    }
    if (!enIyi) return;   // bağlantı yok: son bilinen fark kalır
    this._fark = enIyi.fark;
    socket.emit('deney_saat_durum', enIyi);
  },

  /* ── İşaret ─────────────────────────────────────────── */

  /* Değişiklik ekrana çizilince cb(true). Sekme gizliyse çizim olmaz: cb(false). */
  _cizilince(cb) {
    let bitti = false;
    const son = cizildi => { if (!bitti) { bitti = true; cb(cizildi); } };
    if (!document.hidden) requestAnimationFrame(() => requestAnimationFrame(() => son(true)));
    setTimeout(() => son(false), 250);
  },

  _yolla(kod, ad, t, ek, olayId, cizildi = true) {
    socket.emit('isaret', { kod, ad, t, olayId, cizildi });
    logAction(`LSL işareti ${kod}: ${ad}${ek || ''}`, 'system', { t, lsl: kod });
  },

  /* Katılımcının eylemi: tıklama anı yazılır */
  eylem(kod, ad) {
    if (this.acik && this.suruyor()) this._yolla(kod, ad, this.simdi());
  },

  suruyor() { return this.durum === 'calisiyor' || this.durum === 'sure_doldu'; },

  _gorunur(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (!r.width || x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false;
    const ust = document.elementFromPoint(x, y);
    return !!ust && el.contains(ust);
  },

  /* ── Çizelge olayları ───────────────────────────────── */

  olay({ olay, olayId, sayfa }) {
    if (sayfa !== this.sayfa || !this.suruyor()) return;
    const el = id => document.getElementById(id);
    let hedef = null, ek = '';
    switch (olay.tur) {
      case 'toast':
        showToast(olay.metin, olay.bicim, programUrunu(olay.urun));
        hedef = () => el('toast-container').lastElementChild;
        break;
      case 'flas_ac':
        showFlashPopup(olay.sure_sn);
        hedef = () => el('flash-popup');
        break;
      case 'flas_kapat':
        if (el('flash-popup').classList.contains('visible')) closeFlashPopup();
        else ek = ' [Katılımcı önceden kapatmış]';
        break;
      case 'banner':
        if (State.currentBannerSlide === olay.slayt - 1) ek = ' [Zaten bu slayttaydı]';
        goToSlide(olay.slayt - 1);
        hedef = () => el('banner-slider');
        break;
      case 'duyuru':
        _showCustomAdminPopup(olay.baslik, olay.metin, programUrunu(olay.urun));
        hedef = () => el('admin-custom-popup');
        break;
      case 'kesinti':
        _showOfflineOverlay(true);
        setTimeout(() => _showOfflineOverlay(false), olay.sure_sn * 1000);
        hedef = () => el('admin-offline-overlay');
        break;
      case 'sepet_ac':
        openCart();
        hedef = () => el('cart-drawer');
        break;
      default:
        console.error('[Deney] bilinmeyen olay türü', olay.tur);
        return;
    }
    this._cizilince(cizildi => {
      if (!this.suruyor()) return;   // bu arada oturum durdurulmuş
      const t = this.simdi();
      if (hedef) ek += ` [Görünür: ${cizildi && this._gorunur(hedef()) ? 'evet' : 'hayır'}]`;
      this._yolla(olay.kod, olay.ad, t, ek, olayId, cizildi);
    });
  },

  /* Bütçe uyarısı: yalnızca durum kötüleşince bir işaret */
  butce(durum, yuzde) {
    const sira = { normal: 0, yaklasti: 1, asildi: 2 };
    const onceki = this._butce;
    this._butce = durum;
    if (!this.acik || !this.suruyor() || sira[durum] <= sira[onceki]) return;
    this._cizilince(() => this._yolla(70, `Bütçe uyarısı: ${durum === 'asildi' ? 'limit aşıldı' : 'limite yaklaşıldı'} (%${yuzde})`, this.simdi()));
  },

  /* ── Tam ekranlar ───────────────────────────────────── */

  _ekran(html, sinif = '') {
    let e = document.getElementById('deney-ekran');
    if (!e) { e = document.createElement('div'); e.id = 'deney-ekran'; document.body.appendChild(e); }
    e.className = sinif;
    e.innerHTML = html;
  },
  _ekranKapat() { document.getElementById('deney-ekran')?.remove(); },

  /* ── Hazırlık: katılımcı odada yalnızdır, her adımı ekran anlatır ── */

  asama: null,
  _rehber: null,            // rehberdeki adımın sırası; null: rehber kapalı
  REHBER: [
    { ad: 'Karşılama', dugme: 'Devam', html: `<h2>Hoş geldiniz</h2>
      <p>Bu bölümde size bu ekran yol gösterecek. Sıra şöyle:</p>
      <ol><li>Kısa hazırlık</li><li>Birkaç bilgi sorusu</li><li>Yaklaşık 15 dakika alışveriş</li></ol>
      <p>Rahat oturun. Başınızı olabildiğince az oynatın, konuşmayın, sakız çiğnemeyin.</p>` },
    { tur: 'goz_kirpma', dugme: 'Başla', html: `<h2>Hazırlık 1 / 5</h2>
      <p>Başla düğmesine bastıktan sonra <strong>üç kez göz kırpın</strong>.</p><p>Süre: {sn} saniye</p>` },
    { tur: 'dis_sikma', dugme: 'Başla', html: `<h2>Hazırlık 2 / 5</h2>
      <p>Başla düğmesine bastıktan sonra <strong>dişlerinizi sıkın</strong>, süre bitince bırakın.</p><p>Süre: {sn} saniye</p>` },
    { tur: 'bekleme', dugme: 'Başla', html: `<h2>Hazırlık 3 / 5</h2>
      <p>Başla düğmesine bastıktan sonra <strong>hareketsiz ve rahat bekleyin</strong>.</p><p>Süre: {sn} saniye</p>` },
    { tur: 'goz_kapali', dugme: 'Başla', html: `<h2>Hazırlık 4 / 5</h2>
      <p>Başla düğmesine bastıktan sonra <strong>gözlerinizi kapatın</strong> ve hareketsiz bekleyin.</p>
      <p><strong>{sn} saniye bitince bir ses çalacak.</strong> Sesi duyunca gözlerinizi açın.</p>` },
    { tur: 'goz_acik', dugme: 'Başla', html: `<h2>Hazırlık 5 / 5</h2>
      <p>Ekranın ortasında bir <strong>+</strong> işareti çıkacak. {sn} saniye boyunca <strong>ona bakın</strong> ve hareketsiz bekleyin.</p>
      <p>Bitince ekran kendiliğinden değişecek.</p>` },
    { ad: 'Hazırlık bitti', dugme: 'Devam', html: `<h2>Hazırlık tamamlandı</h2>
      <p>Şimdi birkaç kısa soru gelecek. Ardından alışveriş başlayacak.</p>` },
  ],

  _asama(ad, ek = {}) {
    this.asama = ad;
    socket.emit('deney_asama', { ad, ...ek });
  },

  _sn(tur) { return this.ayar.hazirlik[`${tur}_sn`] / this.hiz; },

  /* Oturum yoksa bekleme ekranı, oturum açılınca rehber. Sayfa yenilenirse yapılan adımlar atlanır. */
  async durumEkrani() {
    if (!this.acik || this.suruyor() || State.gender) return;
    if (!this.oturumVar) {
      this._rehber = null;
      this._ekran('<h2>Lütfen bekleyin</h2><p>Deney birazdan başlayacak.</p>');
      return;
    }
    if (this._rehber !== null || this._hazirlik) return;
    this._rehber = 0;
    const d = await fetch('/api/deney').then(r => r.json()).catch(() => null);
    const son = Math.max(-1, ...(d?.hazirlik.yapilan || []).map(t => this.REHBER.findIndex(a => a.tur === t)));
    this._rehber = son + 1;
    this.rehberCiz();
  },

  rehberCiz(baslik = '') {
    const a = this.REHBER[this._rehber];
    if (!a) { this._rehber = null; this._ekranKapat(); this._asama('Bilgi soruları'); return; }
    this._ekran(`<div class="deney-rehber">${baslik ? `<p class="deney-tamam">${baslik}</p>` : ''}
      ${a.html.replace('{sn}', Math.round(this._sn(a.tur)))}
      <button id="deney-ileri" onclick="Deney.rehberIleri()">${a.dugme}</button></div>`);
    this._asama(a.ad || `${this.ADIMLAR[a.tur].ad} anlatılıyor`);
  },

  rehberIleri() {
    this._sesSus();
    const a = this.REHBER[this._rehber];
    if (a.tur) return this.hazirlik({ tur: a.tur, sn: this._sn(a.tur) });
    this._rehber++;
    this.rehberCiz();
  },

  /* Yalnızca gözler kapalıyken kullanılır: üç kısa ton. Telefonlar sesi ancak bir dokunuştan
     sonra açar, bu yüzden "Başla"ya basılınca hazırlanır. */
  _sesHazirla() {
    try {
      this._sesCtx ??= new (window.AudioContext || window.webkitAudioContext)();
      this._sesCtx.resume();
    } catch (e) { console.error('[Deney] ses açılamadı', e); }
  },

  _sesCal() {
    if (!this._sesCtx) return;
    const t = this._sesCtx.currentTime + 0.05;
    [0, 0.3, 0.6].forEach(g => {
      const o = this._sesCtx.createOscillator(), k = this._sesCtx.createGain();
      o.frequency.value = 880;
      k.gain.setValueAtTime(0, t + g);
      k.gain.linearRampToValueAtTime(0.5, t + g + 0.02);
      k.gain.linearRampToValueAtTime(0, t + g + 0.2);
      o.connect(k).connect(this._sesCtx.destination);
      o.start(t + g); o.stop(t + g + 0.22);
    });
  },

  _sesSus() { clearInterval(this._sesTekrar); },

  /* 98 kalibrasyonun başıdır; 97 ve 96 aynı kalibrasyonun sonraki bölümleri */
  ADIMLAR: {
    goz_kirpma: { ad: 'Kalibrasyon: göz kırpma', bas: 98, yonerge: 'Üç kez göz kırpın' },
    dis_sikma:  { ad: 'Kalibrasyon: diş sıkma', bas: 97, yonerge: 'Dişlerinizi sıkın' },
    bekleme:    { ad: 'Kalibrasyon: hareketsiz bekleme', bas: 96, yonerge: 'Hareketsiz bekleyin' },
    goz_kapali: { ad: 'Gözler kapalı', bas: 103, son: 104, yonerge: 'Gözlerinizi kapatın' },
    goz_acik:   { ad: 'Artıya bakış', bas: 101, son: 102, yonerge: 'Artı işaretine bakın' },
  },

  /* Düğmeye basmanın izi ölçüme girmesin diye önce 3 saniye geri sayılır */
  hazirlik({ tur, sn }) {
    if (this._hazirlik || this.suruyor()) return;
    this._sesSus();
    if (tur === 'goz_kapali') this._sesHazirla();
    const a = this.ADIMLAR[tur];
    let kalan = 3;
    const say = () => {
      this._ekran(`<p>${tur === 'goz_kapali' ? a.yonerge : `Birazdan: ${a.yonerge.toLocaleLowerCase('tr-TR')}`}</p><div class="deney-arti">${kalan}</div>`, 'imlecsiz');
      this._hazirlik = kalan-- > 1 ? setTimeout(say, 1000 / this.hiz) : setTimeout(() => this._hazirlikBasla(tur, a, sn), 1000 / this.hiz);
    };
    say();
  },

  _hazirlikBasla(tur, a, sn) {
    /* Artı ve gözler kapalı ekranında sayaç yok: bakışı çeker, ölçümü bozar. Kalan süre panelde. */
    if (tur === 'goz_acik') this._ekran('<div class="deney-arti">+</div>', 'imlecsiz');
    else if (tur === 'goz_kapali') this._ekran('<p>Gözleriniz kapalı kalsın.<br>Ses çalınca açın.</p>', 'imlecsiz');
    else {
      const bitis = Date.now() + sn * 1000;
      this._ekran(`<p><strong>${a.yonerge}</strong></p><div id="deney-sayac"></div>`, 'imlecsiz');
      const yaz = () => {
        const e = document.getElementById('deney-sayac');
        if (e) e.textContent = `Kalan süre: ${Math.max(0, Math.ceil((bitis - Date.now()) / 1000))} sn`;
      };
      yaz();
      this._sayac = setInterval(yaz, 100);
    }
    this._asama(a.ad, { tur, sn });
    this._cizilince(() => this._yolla(a.bas, `${a.ad} başladı`, this.simdi()));
    this._hazirlik = setTimeout(() => {
      this._hazirlik = null;
      clearInterval(this._sayac);
      /* Bitiş işareti sesten önce: sesin beyin yanıtı ölçüme girmesin */
      if (a.son) this._yolla(a.son, `${a.ad} bitti`, this.simdi());
      if (tur === 'goz_kapali') {
        this._sesCal();
        let kez = 0;   // gözünü açıp düğmeye basana kadar ses yinelenir
        this._sesTekrar = setInterval(() => ++kez > 10 ? this._sesSus() : this._sesCal(), 4000);
      }
      if (this._rehber !== null) {
        this._rehber = this.REHBER.findIndex(r => r.tur === tur) + 1;
        this.rehberCiz(tur === 'goz_kapali' ? 'Gözlerinizi açabilirsiniz.' : 'Bu adım tamamlandı.');
        return;
      }
      this._ekranKapat();
      if (this.durum === 'hazir') this.baslangicEkrani(true);
      else if (tur === 'goz_kapali') this._ekran(`<p>Gözlerinizi açabilirsiniz.</p><button onclick="Deney._sesSus(); Deney._ekranKapat()">Devam</button>`);
    }, sn * 1000);
  },

  atla() {
    if (this._hazirlik || this._rehber === null) return;
    this._sesSus();
    this._rehber = this.REHBER.length;
    logAction('Hazırlık atlandı (araştırmacı)', 'system');
    this.rehberCiz();
  },

  /* ── Araştırmacının panelden elle gönderdikleri: 100 + programdaki karşılığı ── */

  ELLE: {
    SHOW_FLASH_POPUP: [130, 'Flaş popup açıldı', 'flash-popup'], CLOSE_FLASH_POPUP: [139, 'Flaş popup kapatıldı'],
    SIMULATE_OFFLINE: [180, 'Bağlantı kesildi', 'admin-offline-overlay'], SIMULATE_ONLINE: [181, 'Bağlantı geri geldi'],
    BANNER_SLIDE_0: [134, 'Banner slayt 1', 'banner-slider'], BANNER_SLIDE_1: [135, 'Banner slayt 2', 'banner-slider'],
    BANNER_SLIDE_2: [140, 'Banner slayt 3', 'banner-slider'], BANNER_PREV: [136, 'Banner önceki', 'banner-slider'],
    BANNER_NEXT: [137, 'Banner sonraki', 'banner-slider'], SHOW_TOAST: [115, 'Bildirim', 'toast-container'],
    SHOW_CUSTOM_POPUP: [138, 'Duyuru', 'admin-custom-popup'], OPEN_CART: [171, 'Sepet açıldı', 'cart-drawer'],
    OPEN_CHECKOUT: [172, 'Ödeme açıldı', 'checkout-modal'], OPEN_HELP: [173, 'Yardım açıldı', 'help-modal'],
    GO_HOME: [174, 'Ana sayfaya yönlendirildi'], SCROLL_TO_TOP: [175, 'Yukarı kaydırıldı'],
  },

  elle(data) {
    const [kod, ad, hedefId] = this.ELLE[data.cmd] || [];
    if (!kod || !this.acik || !this.oturumVar) return;
    const metin = data.msg || data.title;
    this._cizilince(cizildi => {
      const t = this.simdi();
      let el = hedefId && document.getElementById(hedefId);
      if (el && hedefId === 'toast-container') el = el.lastElementChild;
      const ek = hedefId ? ` [Görünür: ${cizildi && this._gorunur(el) ? 'evet' : 'hayır'}]` : '';
      this._yolla(kod, `Elle: ${ad}${metin ? ` – ${metin}` : ''}`, t, ek, undefined, cizildi);
    });
  },

  /* Mağaza yüklenince açılır; düğme ya da Space T = 0'dır */
  baslangicEkrani(yuklendi) {
    if (!this.acik || !this.oturumVar || this.suruyor() || this.durum === 'bitti') return;
    if (yuklendi) this.durum = 'hazir';
    if (this._hazirlik) return;
    if (!yuklendi) { this._ekran('<p>Mağaza hazırlanıyor…</p>'); return; }
    this._asama('Alışverişe hazır');
    this._ekran(`<div class="deney-rehber"><h2>Alışveriş başlıyor</h2>
      <p>Yaklaşık ${Math.round(this.ayar.gorev_sn / 60)} dakika, gerçek bir alışverişteymiş gibi gezin. İstediğiniz ürünü inceleyin, sepete ekleyin, satın alın.</p>
      <ul><li>Ekranda ne görürseniz görün sayfayı kapatmayın ve yenilemeyin.</li>
      <li>Ödemede kendi kartınızı değil, ekranda verilen deney kartını yazın.</li>
      <li>Süre dolunca ekranda yazacak.</li></ul>
      <button onclick="Deney.baslat()">Alışverişe başla</button></div>`);
  },

  baslat() {
    if (this.durum !== 'hazir' || this._hazirlik) return;
    document.activeElement?.blur();
    this.durum = 'calisiyor';
    this._butce = 'normal';
    State.sessionStart = Date.now();
    this._ekranKapat();
    this._cizilince(() => {
      const t = this.simdi();
      socket.emit('deney_basla', { t, sayfa: this.sayfa }, cevap => {
        if (cevap?.ok) { logAction('LSL işareti 1: Görev başladı', 'system', { t, lsl: 1 }); return; }
        this.durum = 'hazir';
        this._ekran(`<p>Program başlatılamadı: ${cevap?.neden || 'sunucu yanıt vermedi'}</p>`);
      });
    });
  },

  sureDoldu() {
    if (this.durum !== 'calisiyor') return;
    this.durum = 'sure_doldu';
    const b = document.createElement('div');
    b.id = 'deney-sure';
    if (this.dokunmatik) {
      b.textContent = 'Süre doldu.';
      const d = document.createElement('button');
      d.textContent = 'Bitir';
      d.onclick = () => socket.emit('deney_bitir', { neden: 'Bitir düğmesi', t: this.simdi() });
      b.appendChild(d);
    } else {
      b.innerHTML = 'Süre doldu. Alışverişi bitirmek için <strong>ESC</strong> tuşuna basın.';
    }
    document.body.appendChild(b);
    logAction('Görev süresi doldu', 'system');
  },

  bitti({ neden, t }) {
    if (!this.suruyor()) return;
    this.durum = 'bitti';
    document.getElementById('deney-sure')?.remove();
    logAction(`LSL işareti 99: Görev bitti (${neden})`, 'system', { t, lsl: 99 });
    this._asama('Alışveriş bitti');
    this._ekran('<h2>Alışveriş bölümü tamamlandı</h2><p>Teşekkür ederiz. Lütfen yerinizde kalın,<br>araştırmacı yanınıza gelecek.</p>');
  },

  sifirla() {
    clearTimeout(this._hazirlik);
    clearInterval(this._sayac);
    this._sesSus();
    this._hazirlik = this._rehber = this.asama = null;
    this.durum = 'bekliyor';
    this._butce = 'normal';
    document.getElementById('deney-sure')?.remove();
    this._ekranKapat();
  },

  /* ── Sunucu komutları ───────────────────────────────── */

  komut(data) {
    switch (data.cmd) {
      case 'DENEY_OLAY':       this.olay(data); return true;
      case 'DENEY_HAZIRLIK':   this.hazirlik(data); return true;
      case 'DENEY_ATLA':       this.atla(); return true;
      case 'DENEY_BASLAT':     this.baslat(); return true;
      case 'DENEY_SURE_DOLDU': this.sureDoldu(); return true;
      case 'DENEY_BITTI':      this.bitti(data); return true;
    }
    return false;
  },
};

/* Yakalama aşaması: Space sayfadaki bir düğmeye, ESC açık pencereye gitmeden önce */
window.addEventListener('keydown', e => {
  if (!Deney.acik || e.repeat) return;
  if (e.code === 'Space' && Deney.durum === 'hazir' && !Deney._hazirlik) {
    e.preventDefault(); e.stopPropagation(); Deney.baslat();
  } else if (e.key === 'Escape' && Deney.durum === 'sure_doldu') {
    e.preventDefault(); e.stopPropagation();
    socket.emit('deney_bitir', { neden: 'ESC', t: Deney.simdi() });
  }
}, true);
/* Yenilenen sayfa programa dönemez: tarayıcı önce sorsun */
window.addEventListener('beforeunload', e => {
  if (Deney.acik && Deney.suruyor()) { e.preventDefault(); e.returnValue = ''; }
});
window.addEventListener('DOMContentLoaded', () => Deney.init());
