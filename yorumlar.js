/* Ürün puanları ve yorum bölümü. Tek kaynak reviews/ klasöründeki katılımcı yorumlarıdır:
   kart, detay, karşılaştırma ve asistan aynı puanı gösterir. */
const Yorumlar = {
  yukle: Promise.resolve(),   // app.js açılışta /api/reviews isteğini buraya koyar
  SAYFA: 5,
  urun: null,
  secim: null,

  hepsi(p) { return (State.productReviews || {})[p.id] || []; },

  puanlariYaz(urunler) {
    urunler.forEach(p => {
      const y = this.hepsi(p);
      p.reviews = y.length;
      p.rating = y.length ? Math.round(y.reduce((t, r) => t + r.rating, 0) / y.length * 10) / 10 : 0;
    });
  },

  ac(p) {
    this.urun = p;
    this.secim = { yildiz: null, etiket: null, sira: 'onerilen', adet: this.SAYFA };
    this.ciz();
  },

  git() {
    logAction(`Yorumlara gidildi: ${this.urun.name}`, 'product');
    document.getElementById('yorumlar').scrollIntoView({ behavior: 'smooth' });
  },

  sec(alan, deger) {
    const s = this.secim;
    s[alan] = alan !== 'sira' && s[alan] === deger ? null : deger;
    s.adet = this.SAYFA;
    const ad = { yildiz: 'Yorum yıldız filtresi', etiket: 'Yorum etiket filtresi', sira: 'Yorum sıralaması' }[alan];
    logAction(`${ad}: ${s[alan] ?? 'kaldırıldı'} – ${this.urun.name}`, 'product');
    this.ciz();
  },

  dahaFazla() {
    this.secim.adet = Infinity;
    logAction(`Tüm yorumlar açıldı: ${this.urun.name}`, 'product');
    this.ciz();
  },

  _kacis(m) { const d = document.createElement('div'); d.textContent = m ?? ''; return d.innerHTML; },

  /* "Celal Soylu" → "C** S**": yorum sahipleri gerçek kişiler */
  _gizle(ad) { return String(ad || '').trim().split(/\s+/).filter(Boolean).map(k => `${k[0].toLocaleUpperCase('tr-TR')}**`).join(' ') || 'Kullanıcı'; },

  ciz() {
    const kutu = document.getElementById('yorumlar');
    const hepsi = this.hepsi(this.urun), s = this.secim, k = this._kacis;
    if (!hepsi.length) {
      kutu.innerHTML = '<h3>Ürün Değerlendirmeleri</h3><div class="yr-bos">Bu ürün için henüz değerlendirme yok.</div>';
      return;
    }
    const etiketler = {};
    hepsi.forEach(r => (r.tags || []).forEach(t => { etiketler[t] = (etiketler[t] || 0) + 1; }));
    const etiketListesi = Object.entries(etiketler).sort((a, b) => b[1] - a[1]);

    const liste = hepsi.filter(r => (!s.yildiz || r.rating === s.yildiz) && (!s.etiket || (r.tags || []).includes(s.etiket)));
    if (s.sira === 'yeni') liste.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    if (s.sira === 'yuksek') liste.sort((a, b) => b.rating - a.rating);
    if (s.sira === 'dusuk') liste.sort((a, b) => a.rating - b.rating);

    kutu.innerHTML = `
      <h3>Ürün Değerlendirmeleri (${hepsi.length})</h3>
      <div class="yr-ozet">
        <div class="yr-puan"><strong>${this.urun.rating.toFixed(1)}</strong>${_starsHtml(this.urun.rating)}<small>${hepsi.length} değerlendirme</small></div>
        <div class="yr-dagilim">${[5, 4, 3, 2, 1].map(y => {
          const n = hepsi.filter(r => r.rating === y).length;
          return `<button class="yr-satir ${s.yildiz === y ? 'secili' : ''}" ${n ? '' : 'disabled'} onclick="Yorumlar.sec('yildiz', ${y})" aria-label="${y} yıldızlı ${n} yorum">
            <span>${y} yıldız</span><span class="yr-cubuk"><i style="width:${n / hepsi.length * 100}%"></i></span><span>${n}</span></button>`;
        }).join('')}</div>
      </div>
      <div class="yr-araclar">
        ${etiketListesi.map(([t, n], i) => `<button class="yr-etiket ${s.etiket === t ? 'secili' : ''}" data-etiket="${i}">${k(t)} (${n})</button>`).join('')}
        <select class="yr-sirala" aria-label="Yorumları sırala" onchange="Yorumlar.sec('sira', this.value)">
          ${[['onerilen', 'Önerilen sıralama'], ['yeni', 'En yeni'], ['yuksek', 'En yüksek puan'], ['dusuk', 'En düşük puan']]
            .map(([d, ad]) => `<option value="${d}" ${s.sira === d ? 'selected' : ''}>${ad}</option>`).join('')}
        </select>
      </div>
      ${liste.slice(0, s.adet).map(r => `
        <article class="yr-kart">
          <div class="yr-ust">${_starsHtml(r.rating)}<span>${k(this._gizle(r.reviewer))}</span><time>${new Date(r.timestamp).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })}</time></div>
          <p>${k(r.comment)}</p>
          ${r.tags?.length ? `<ul>${r.tags.map(t => `<li>${k(t)}</li>`).join('')}</ul>` : ''}
        </article>`).join('') || '<div class="yr-bos">Bu seçime uyan yorum yok.</div>'}
      ${liste.length > s.adet ? `<button class="yr-daha" onclick="Yorumlar.dahaFazla()">Tüm yorumları göster (${liste.length})</button>` : ''}`;
    kutu.querySelectorAll('[data-etiket]').forEach(b => { b.onclick = () => this.sec('etiket', etiketListesi[b.dataset.etiket][0]); });
  },
};
window.Yorumlar = Yorumlar;
