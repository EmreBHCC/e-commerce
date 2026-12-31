# Yapılacaklar

## Kart puanı ile modal puanı tutarsız

**ÇÖZÜLDÜ (2026-12-31, `eeg-experiment-mode`):** Levent (a) seçeneğine karar verdi. Her yerde katılımcı
yorumlarının ortalaması görünüyor, yorumu olmayan üründe puan yok. Aşağısı eski durumun kaydı.

**Durum (2026-10-13, `experiment-conditions` dalı):** Aynı ürün, ürün kartında ve ürün
modalında farklı puan gösteriyor.

| Ürün | Kartta | Modalda |
| --- | --- | --- |
| Girl Summer Dress (`dj_163`) | ★★★★☆ (614) | ★★☆☆☆ 2.8 (5 değerlendirme) |
| Blue Frock (`dj_162`) | ★★★★★ (713) | 0.0 (değerlendirme yok) |

**Neden:** İki ayrı kaynak kullanılıyor.

- **Kart:** `p.rating` DummyJSON'un puanı, `p.reviews` ise uydurma bir sayı
  (`transformDJProduct`, `app.js:103`: `reviews.length * 47 + stock * 11`, yorum yoksa
  `stock * 23 + 80`).
- **Modal:** sadece `reviews/` klasöründeki gerçek denek yorumları (`/api/reviews`, `app.js:1109`).

**Deney açısından neden önemli:** Kontrol koşulundaki bir denek bile dışarıda yüksek puan +
yüzlerce yorum, içeride düşük puan ya da hiç yorum görüyor. Sosyal kanıt koşulu ölçülürken
puan sinyali tüm koşullarda zaten açık ve tutarsız. Bu, koşullar arası farkı bulandırabilir.

**Önce karar verilecek (Levent'le):**

- [ ] Kart puanı bilinçli mi (vitrin gerçekçiliği), yoksa yorum özelliği eklenirken kartlar mı
      unutuldu?
- [ ] Puan tek kaynaktan mı gelsin? Seçenekler:
  - (a) Her yerde gerçek denek yorumları; yorumu olmayan üründe puan gizlenir ya da "yeni ürün"
    yazar.
  - (b) Her yerde DummyJSON puanı; modaldaki yorum listesi kalır ama başlıktaki ortalama kart
    ile aynı olur.
  - (c) Kontrol koşulunda puan hiç gösterilmez, puan/yorum sadece `social` koşulunun sinyali olur.

**Karar sonrası dokunulacak yerler** (`p.rating` / `p.reviews` kullananlar):

- [ ] Ürün kartı: `app.js:1072-1073`
- [ ] Sosyal kanıt şeridi `getConditionSlotHtml`: `app.js:265` (`p.rating` + `_socialBuyers` sahte sayısı)
- [ ] Karşılaştırma tablosu: `app.js:1478-1479`
- [ ] AI ürün analizi `_generateAIReview`: `app.js:2411-2439` (puan ve yorum sayısına göre skor/artı/eksi)
- [ ] Asistan "en yüksek puanlı / en çok satan" önerileri: `app.js:2631-2633`
- [ ] Modal başlığı: `app.js:1109-1121`

**Bitti sayılması için:** Yorumu olan bir ürün (örn. `dj_163`) ile olmayan bir ürün
(örn. `dj_162`) için kart, modal, karşılaştırma ve asistan aynı puanı/yorum sayısını gösteriyor.
Tarayıcıda dört koşulun her birinden bir üründe kontrol edildi.

## EEG programında karar bekleyenler

Kod, belgelerdeki çizelgeyi uygular. Aşağıdakiler araştırma kararı, `deney_programi.json` ya da
kod buna göre değişir.

- [ ] **Hazırlık süresi:** TİK sunumunda 30 sn, tez bölümünde 2 dk. Şu an 30 sn.
- [ ] **Koşul tanımı:** ShopX'te koşul ürüne bağlı (aynı anda dördü ekranda), çizelgede ise zamana
      bağlı. Analizde hangisi "koşul" sayılacak?
- [ ] **Banner görünürlüğü:** Denek başka sayfadaysa ya da aşağı kaydırdıysa banner'ı görmez. İşaret
      yine yazılır, günlükte `[Görünür: hayır]` olur. Bu denemeler dışlanacak mı?
- [ ] **Süreli duyuru:** Denek "Tamam"a basana kadar ekranı kaplar. Kendiliğinden kapansın mı?
- [ ] **Son aciliyet (25):** Sepet boşsa da "Sepetindeki ürünler tükenebilir" gösterilir.
- [ ] **Flaş indirim fiyatı:** Popup'taki fiyat sepete yansımıyor, ürün normal fiyatla ekleniyor.
- [ ] **Bildirim süresi:** Bildirimler 3,2 sn sonra kayboluyor. EEG penceresi için yeterli mi?
- [ ] **Gecikme ölçümü:** Ekran ile EEG arasındaki gerçek gecikme cihazla ölçülmedi.

## Dinlenim süresi belgelerde farklı

Tez yöntem bölümü göz açık ve göz kapalı dinlenim için 2'şer dakika, TİK 3 sunumu (slayt 26) 30'ar
saniye diyor. Program 30 saniye kullanıyor (`deney_programi.json`, `hazirlik`). Karar Emre'nin.
