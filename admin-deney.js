/* Admin paneli: EEG deney programı kartı. Durumu /api/deney'den saniyede bir okur. */
(() => {
  const $ = id => document.getElementById(id);
  const DURUM = { bekliyor: 'Bekliyor', calisiyor: 'Çalışıyor', sure_doldu: 'Süre doldu, ESC bekleniyor', bitti: 'Bitti' };
  const saat = sn => `${String(Math.floor(sn / 60)).padStart(2, '0')}:${String(Math.floor(sn % 60)).padStart(2, '0')}`;
  const isaret = (iyi, metin) => `<span class="deney-rozet ${iyi ? 'iyi' : 'kotu'}">${escHtml(metin)}</span>`;
  const HAZIRLIK = { goz_kirpma: 'Göz kırpma', dis_sikma: 'Diş sıkma', bekleme: 'Bekleme', goz_kapali: 'Gözler kapalı', goz_acik: 'Artıya bakış' };
  let suruyor = false, oturum = false;

  function hazirlikYaz(d) {
    const h = d.hazirlik, surer = h.kalan_sn > 0;
    document.querySelectorAll('#deney-kart [data-hazirlik]').forEach(b => {
      const ad = b.dataset.hazirlik;
      b.disabled = suruyor || !d.oturum || surer;
      if (ad) b.textContent = `${h.yapilan.includes(ad) ? '✓ ' : ''}${HAZIRLIK[ad]} (${d.ayar.hazirlik[`${ad}_sn`]} sn)`;
    });
    const kutu = $('deney-hazirlik');
    if (!d.oturum) { kutu.innerHTML = ''; return; }
    if (suruyor) {
      const sonraki = d.ayar.program[d.siradaki], gecen = (d.simdi - d.t0) / 1000 * d.hiz;
      kutu.innerHTML = `<strong>Katılımcı alışveriş yapıyor: ${saat(gecen)} / ${saat(d.ayar.gorev_sn)}</strong>
        <span>${sonraki ? `Sıradaki uyaran: ${escHtml(sonraki.ad)}, ${Math.max(0, Math.ceil(sonraki.sn - gecen))} sn sonra` : 'Tüm uyaranlar gösterildi'}</span>
        <div class="deney-cubuk"><i style="width:${Math.min(100, gecen / d.ayar.gorev_sn * 100)}%"></i></div>`;
      return;
    }
    const yuzde = surer ? 100 - h.kalan_sn / (d.ayar.hazirlik[`${h.tur}_sn`] / d.hiz) * 100 : 0;
    kutu.innerHTML = `<strong>Katılımcı şu an: ${escHtml(h.asama || 'ekranı bekleniyor')}${surer ? `, ${Math.ceil(h.kalan_sn)} saniye kaldı` : ''}</strong>
      <span>Hazırlık: ${Object.entries(HAZIRLIK).map(([k, ad]) => `${h.yapilan.includes(k) && !(surer && h.tur === k) ? '✓' : '○'} ${ad}`).join(' · ')}</span>
      ${surer ? `<div class="deney-cubuk"><i style="width:${yuzde}%"></i></div>` : ''}`;
  }

  async function yenile() {
    let d;
    try { d = await apiGet('/api/deney'); } catch { $('deney-durum').innerHTML = isaret(false, 'Sunucuya ulaşılamıyor'); return; }
    $('deney-kart').style.display = d.acik ? '' : 'none';
    if (!d.acik) return;
    oturum = d.oturum;
    $('deney-oturum').textContent = oturum ? 'Deneyi bitir' : 'Deneyi başlat';
    $('deney-oturum').className = `action-btn ${oturum ? 'danger' : 'primary'}`;
    $('deney-ad').disabled = oturum;
    suruyor = d.durum === 'calisiyor' || d.durum === 'sure_doldu';
    $('deney-durum').innerHTML =
      isaret(d.lsl, d.lsl ? 'LSL açık' : `LSL kapalı: ${d.lsl_hata}`) +
      isaret(d.cihaz_akislari.length > 0, d.cihaz_akislari.length ? `EEG akışı: ${d.cihaz_akislari.join(', ')}` : 'EEG akışı yok') +
      isaret(d.labrecorder.durum === 'kayitta', d.labrecorder.metin) +
      (d.udp ? `<span class="deney-rozet">UDP → ${escHtml(d.udp)}</span>` : '') +
      isaret(d.oturum, d.oturum ? 'Oturum açık' : 'Oturum yok') +
      isaret(d.magazalar.length === 1, d.magazalar.length === 1 ? `Mağaza: ${d.magazalar[0].adres}` : `${d.magazalar.length} mağaza ekranı açık, 1 olmalı`) +
      d.magazalar.filter(m => m.gidis_donus_ms !== null).map(m =>
        isaret(m.gidis_donus_ms < 40, `Saat eşitlendi, hata en çok ±${Math.ceil(m.gidis_donus_ms / 2)} ms`)).join('') +
      (d.oturum ? `<span class="deney-rozet">Davranış: ${d.davranis.satir} satır</span>` : '') +
      (d.hiz !== 1 ? isaret(false, `HIZLI TEST ×${d.hiz}: gerçek kayıtta kullanmayın`) : '');
    const gecen = suruyor ? (d.simdi - d.t0) / 1000 * d.hiz : 0;
    $('deney-saat').textContent = `${DURUM[d.durum]}${suruyor ? ` · ${saat(gecen)} / ${saat(d.ayar.gorev_sn)}` : ''}`;
    $('deney-cizelge').innerHTML = d.ayar.program.map((o, i) => {
      const sinif = i < d.siradaki ? 'gecti' : (suruyor && i === d.siradaki ? 'sirada' : '');
      return `<tr class="${sinif}"><td>${saat(o.sn)}</td><td>${o.kod}</td><td>${escHtml(o.ad)}</td></tr>`;
    }).join('');
    $('deney-son').innerHTML = d.isaretler.slice(0, 6).map(k =>
      `<div>${new Date(k.t).toLocaleTimeString('tr-TR')} · <strong>${k.kod}</strong> ${escHtml(k.ad)}</div>`).join('') || '<div>Henüz işaret yok</div>';
    hazirlikYaz(d);
    $('deney-bitir').disabled = !suruyor;
  }

  window.deneyKomut = islem => {
    if (islem === 'bitir' && !confirm('Program şimdi bitirilsin mi? Kalan uyaranlar gösterilmeyecek.')) return;
    socket.emit('deney_komut', { islem }, c => {
      showAdminToast(c?.ok ? '✅ Gönderildi' : `⚠️ ${c?.neden || 'Olmadı'}`, c?.ok ? 'success' : 'warning');
      yenile();
    });
  };
  /* Tek düğme: oturum, LabRecorder ve katılımcı ekranı birlikte başlar ve biter */
  window.deneyOturum = () => {
    if (oturum) stopSubjectSession();
    else {
      $('subj-name').value = $('deney-ad').value;
      if (!$('deney-ad').value.trim()) $('deney-ad').focus();
      startSubjectSession();
      switchTab('control');
      $('deney-ad').value = '';
    }
    setTimeout(yenile, 300);
  };
  window.deneySuruyor = () => suruyor;

  socket.on('deney_uyari', ({ metin }) => showAdminToast(`⚠️ ${metin}`, 'warning'));
  window.addEventListener('DOMContentLoaded', () => { yenile(); setInterval(yenile, 1000); });
})();
