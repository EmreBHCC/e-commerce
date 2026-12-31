# ShopX: CLAUDE.md

Alışveriş bağımlılığı araştırması için **sahte bir e-ticaret sitesi**. Denek gerçek bir mağazada
geziyormuş gibi davranır. Her tıklama, ürün bakışı ve sepet hareketi
araştırmacının admin panelinde canlı olarak kaydedilir. Ürün değil, **deney düzeneği**: amaç
satış değil, ölçüm.

- **Ekip:** Emre (EmreBHCC, repo sahibi) + Levent Aslan (lvntaslann, collaborator). Kodun
  büyük kısmını 2026-06/07'de Levent yazdı.
- **Dallar:** `main` kararlı hal. `experiment-conditions` en son iş (deneysel pazarlama
  koşulları), Levent 2026-10-14'te PR #1 ile `main`'e birleştirdi
  (d0f3ea4). `v2-profesyonel` bunun üstünde, `main`'in içerdiği her şeyi zaten taşıyor.
- **Açık işler:** `YAPILACAKLAR.md`.
- **README.md:** mimari ve API için iyi bir harita, ama kısmen eskimiş (bkz. "README'de eskimiş
  olanlar"). Kod ile çelişirse kod doğrudur.

## Çalıştırma

```bash
python server.py        # ya da app.bat — Flask + Socket.IO, 0.0.0.0:5000, debug=True
```

- Mağaza `http://localhost:5000`, admin `http://localhost:5000/admin`. Sunucu açılınca ikisini
  varsayılan tarayıcıda kendisi açar (`_open_browser`, reloader'da bir kez).
- Bağımlılıklar `requirements.txt` içinde. Site için `flask` + `flask-socketio` yeter.
- Ürünler çalışma anında **dummyjson.com**'dan çekilir (internet gerekir). Erişilemezse
  `FALLBACK_PRODUCTS` (8 emoji'li ürün) devreye girer.
- Test, lint veya derleme adımı yok. Düz HTML/CSS/vanilla JS, paketleyici yok.

## Dosya haritası

| Dosya | Ne |
| --- | --- |
| `server.py` | Flask REST + Socket.IO merkezi. JSON dosya veritabanı, oturum durumu |
| `index.html` / `app.js` / `style.css` | Mağaza (SPA). `app.js` ~3200 satır, tek dosya, global `State` nesnesi |
| `admin.html` / `admin.js` / `admin.css` | Araştırmacı paneli: canlı loglar, kontrol merkezi (uzak komutlar), denekler, istatistik, dışa aktarma |
| `reviews/*.json` | Gerçek denek yorumları (`{exportedAt, participant, reviews:[{productId, rating, comment, ...}]}`), `/api/reviews` ürün başına birleştirir |
| `data/` | **git dışı** çalışma verisi: `logs.json`, `sessions.json` |

### `app.js` içinde nereye bakılır

`app.js`'de modül yok, her şey global ve `Object.assign(window, {...})` ile HTML'deki
`onclick`'lere açılır. Yeni bir fonksiyon HTML'den çağrılacaksa o listeye eklenmeli.

- **Ürün verisi:** `DJ_CATEGORY_MAP` (8 kategori → DummyJSON kategorisi, her birinden 5 = 40 ürün),
  `transformDJProduct` (USD×38 → TL, `id = dj_<n>`), `fetchAllProducts`, `getProducts()`.
- **Deneysel koşullar:** `CONDITIONS`, `assignConditions`, `getProductCondition`,
  `getConditionRibbon`, `getConditionSlotHtml` (`app.js` ~202-268).
- **Socket ve uzak komutlar:** `socket.on('command')` switch'i (~276). Admin'in mağazaya
  gönderebildiği her komut burada.
- **Akış:** `selectGender` → `goToShopFromBudget` / `selectBudget` → `initShop` → kart
  (`buildProductCard`), modal (`openProduct`), sepet, checkout, asistan (`VA_*`), AI analizi
  (`_generateAIReview`).
- **Loglama:** `logAction(msg, type)`. Her şey buradan geçer, socket ile sunucuya gider.

## EEG modu

`deney_programi.json` içinde `eeg_modu: true` iken 15 dakikalık uyaran çizelgesi çalışır. `false`
yapılırsa mağaza eski davranışına döner (kendiliğinden flaş popup, dönen banner).

- **Zamanlama** `deney.py` (sunucu), **gösterim ve "ekrana geldi" saati** `deney.js` (mağaza),
  **panel kartı** `admin-deney.js`. Olay kodları, metinler ve süreler `deney_programi.json` içinde.
- İşaret, uyaran ekrana çizildikten sonra damgalanır ve LSL (`ShopX_Markers`) ile UDP'ye
  (`127.0.0.1:1000`, Unicorn Recorder) yazılır.
- **Mağaza başka bilgisayarda açılabilir** (`http://<sunucu IP>:5000`). Sayfa 20 saniyede bir sunucu
  saatini sorar (`saatEsitle`), işaretler ve günlük zamanları sunucu saatiyle yazılır. Sunucu, panel,
  Unicorn Recorder ve LabRecorder aynı bilgisayarda kalmalı.
- Aynı anda **tek** mağaza ekranı açık olmalı: ikinci ekran hazırlık işaretlerini çift yazar. Sunucu
  açılışta bu bilgisayarda da bir mağaza sekmesi açar, onu kapat. Panel ekran sayısını gösterir.
- UDP'de damga yoktur, varış anı geçerlidir. Analizde LSL kaydını esas al.
- Akış: panelde kodu yaz, "Deneyi başlat" → katılımcı rehberi (`REHBER`, `deney.js`) tek başına izler:
  göz kırpma → diş sıkma → bekleme → gözler kapalı → artı → profil → "Alışverişe başla" (T = 0)
  → 15:00'te ESC ya da "Bitir" (basılmazsa 2 dakika sonra kendiliğinden biter) → "Deneyi bitir".
- **Katılımcı odada yalnızdır:** yönergeler ekranda yazar. Tek ses, gözler kapalı adımı bitince
  çalar ve 104 işaretinden sonradır.
- **LabRecorder oturumla birlikte başlar ve durur** (`deney.LabRecorder`, port 22345, "Enable RCS" açık
  olmalı). Dosya adı katılımcı kodundan gelir. LabRecorder kapalıysa panel uyarır, oturum yine sürer.
- **Elle gönderilenler** de işaretlenir (`ELLE`, `deney.js`): 100 + programdaki kod.
- Elle duyuru ve bildirim, işaretliyse indirim koşulundan bir ürünle çıkar (`_firsatUrunu`). Başka
  koşulun ürünü kullanılmaz. Çizelgede ürünü `urun` alanı belirler: 15 kontrol, 20 kıtlık,
  38 indirim koşulundan; 25 sepete son eklenen (sepet boşsa ürünsüz). Levent'in kararı, 2026-12-31.
- **Oturum bitince** panel tüm dışa aktarmaları `data/denekler/<denek>_<başlangıç>/` içine yazdırır
  (`saveSessionFolder`): oturum.json, oturum.csv, kategoriler.json, kategoriler.xlsx, davranis.csv.
  EEG (`.xdf`) LabRecorder'ın klasöründe kalır.
- **Davranış izi** (`iz.js`): dokunma, tıklama, kaydırma, fare, bekleme, ürünün ekranda kalması.
  `data/davranis/<kod>_<zaman>.csv` ve LSL `ShopX_Davranis`. Yazılan metin kaydedilmez, yalnızca alan adı.
- Mağazayı panelden **ayrı pencerede** aç. Arka plandaki sekmede uyaran çizilmez, panel uyarır.
- Mağaza çalışırken yenilenirse program o sayfada sürmez, kalan uyaranlar gösterilmez.
- Hızlı deneme: `SHOPX_PROGRAM_HIZI=30` ortam değişkeni. Panel kırmızı uyarı gösterir.
- Hazırlık adımlarının kalan süresi panelde görünür. Katılımcı sayacı yalnızca ilk üç adımda görür:
  artı ekranındaki sayaç bakışı kaydırırdı.
- EEG modunda reloader kapalıdır: `.py` değişikliği için sunucuyu yeniden başlat.

| Kod | Olay | Kod | Olay |
| --- | --- | --- | --- |
| 1 / 99 | Görev başladı / bitti | 50 | Sepete ekle tıklandı |
| 15, 20, 25 | Nötr, kıtlık, son aciliyet bildirimi | 55 | Satın alma nedeni onaylandı |
| 30 / 39 | Flaş indirim açıldı / kapandı | 70 | Bütçe uyarısı |
| 35, 40 | Banner: flaş indirim, çok satanlar | 71 | Sepet açıldı (çizelge) |
| 38 | Süreli duyuru | 80 | Bağlantı kesintisi |
| 98, 97, 96 | Kalibrasyon: göz kırpma, diş sıkma, bekleme | 101–102, 103–104 | Artıya bakış, gözler kapalı |
| 90 | Test işareti (yalnızca panelden) | 115 / 138 | Elle: bildirim / duyuru |
| 130 / 139 | Elle: flaş popup aç / kapat | 180 / 181 | Elle: bağlantı kes / geri al |
| 134, 135, 140 | Elle: banner slayt 1, 2, 3 | 136 / 137 | Elle: banner önceki / sonraki |
| 171, 172, 173 | Elle: sepet, ödeme, yardım aç | 174 / 175 | Elle: ana sayfa / yukarı kaydır |

## Deney düzeni (değiştirmeden önce anla)

**Oturum yaşam döngüsü:**
1. Admin → Kontrol Merkezi'nde denek adı girip oturum başlatır (`session_started`).
2. Sunucu mağazaya `SESSION_STARTED` gönderir.
3. Denek gezer. Her `logAction` → `log` olayı → sunucu `data/logs.json`'a yazar + admin'e iletir.
4. Admin oturumu durdurur → mağaza `resetToInitial()` ile sıfırlanır.

Oturum yokken mağazanın üstünde "Bu oturum kayıt altına alınmıyor" şeridi görünür. Bu normal.

**Deneysel koşullar:** 40 ürün 4 koşula 10'ar dağıtılır: `control`, `discount` (çapa fiyat
×2, %50 rozeti), `scarcity` ("Son N ürün!"), `social` ("N kişi satın aldı"). Dağıtım kategori
dengeli ve **deterministik**: aynı denek adı her zaman aynı ürün→koşul eşleşmesini alır. Ad
değişince rotasyon değişir (`_hashString(participantName) % 4`). Oturum başlatılmadan
gezilirse ad `'default'` olur. Kıtlık ve sosyal sayılar da ürün id'sinden hash ile üretilir
(rastgele değil, tekrar üretilebilir). Her ürün logu `[Koşul: ...]` etiketini taşır. Analiz
buna dayanır.

**Cinsiyet:** Seçim ekranı bilerek duruyor. Cinsiyet her log girdisine (`gender` alanı) demografik
değişken olarak yazılır. Ürünleri veya temayı **değiştirmez**: 71f7331 commit'i cinsiyete göre
temayı kaldırdı, seçimi değil. `toggleGenderTheme` adı yanıltıcı, sadece giriş ekranının
açık/koyu modu.

## Değişmezler: araştırma verisini bozma

- **Koşul atamasını ve log metinlerini sessizce değiştirme.** `assignConditions`, hash
  fonksiyonları, `[Koşul: ...]` etiketi ve log mesaj kalıpları önceki deneklerin verisiyle
  karşılaştırılabilirliği belirler. Değişecekse bilerek, Emre/Levent'e söyleyerek.
- **Koşullar arasında sızıntı yaratma.** Bir koşulun sinyali (indirim rozeti, kıtlık mesajı,
  sosyal kanıt sayısı) başka koşuldaki ürünlerde görünmemeli. Kontrol ürünü "nötr" kalmalı.
- **Puanın tek kaynağı `reviews/`** (`yorumlar.js`, Levent'in kararı, 2026-12-31). Kart, modal,
  karşılaştırma ve asistan aynı puanı gösterir. Bu tarihten önceki deneklerin kartlarında DummyJSON
  puanı vardı, iki dönemin verisini doğrudan karşılaştırma.
- **Kart formu yalnızca ekranda verilen deney kartını kabul eder** (`DENEY_KARTI`). Yazılan rakam ve
  ad günlüğe ya da sunucuya gönderilmez. Bu kuralı gevşetme.
- **`data/` ve `reviews/` gerçek denek verisi.** Silme, üzerine yazma, test verisiyle kirletme.
  Admin'deki "Logları Temizle" `logs.json`'ı boşaltır. Oturum silme `sessions.json`'dan
  kalıcı olarak kaldırır.
- **Admin sekmesi oturum boyunca açık kalmalı.** Oturumun kendi log listesi (`sess.logs`)
  admin tarayıcısında birikir ve saniyede bir `PUT /api/sessions/<id>` ile kaydedilir. Admin
  kapalıyken gelen loglar sadece global `logs.json`'a düşer. O dosya da **son 1000 kayıtla
  sınırlı** (`MAX_LOGS`), eskiler atılır.

## Doğrulama nasıl yapılır

Test takımı yok, doğrulama tarayıcıda yapılır:

1. `python server.py` arka planda çalıştır, `curl` ile `/`, `/admin`, `/api/sessions`,
   `/api/reviews` 200 dönüyor mu bak.
2. Tarayıcıda (Chrome eklentisi, yoksa headless Chrome + CDP) mağazayı sür:
   `document.getElementById('btn-female').click()` → `goToShopFromBudget()` → kartların
   (`.product-card[data-condition]`) oluşmasını bekle → `openProduct(id)`.
3. Koşul dağılımı: `Object.values(State.conditionMap)` 4×10 olmalı.
4. Admin'e geç, adımların `[Koşul: ...]` ile loglandığını gör.
5. Konsolda `[EXCEPTION]` olmamalı. `favicon.ico` 404'ü bilinen ve önemsiz.

Test gezintisi `data/logs.json`'a gerçek log yazar. Bitince Emre'ye söyle (admin'den
temizlenebilir ama gerçek denek logları da gider, kendin temizleme).

## README'de eskimiş olanlar (2026-10-13)

- "Cinsiyete göre kategoriler" tablosu: artık kategoriler tek set (`DJ_CATEGORY_MAP`), cinsiyet
  ürünü değiştirmiyor.
- "Cinsiyet bazlı ürün keşfi" araştırma boyutu: yerini deneysel koşullar (kontrol/indirim/kıtlık/
  sosyal) aldı. README bu sistemi hiç anlatmıyor.
- Kullanıcı yorumları (`reviews/`, `/api/reviews`) README'de yok.
- Satır sayıları (CSS 4771, JS 3263) güncel değil.

## Çalışma kuralları

- Commit'ler Emre'nin kimliğiyle (`Emre BAHÇECİ`). `Co-Authored-By` satırı ekleme.
- Repo ortak. **Push etmeden önce sor.** Levent'in dalına (`experiment-conditions`) yazılan
  her şey onun da çalıştığı yer.
- Deney tasarımını etkileyen kararlar (koşul mantığı, hangi sinyalin nerede görüneceği) kod
  kararı değil, araştırma kararıdır. Seçenekleri çıkar, kararı Emre'ye bırak, gerekirse
  `YAPILACAKLAR.md`'ye yaz.
- Arayüz metinleri Türkçe. Ürün adları ve açıklamaları DummyJSON'dan İngilizce gelir, bu bilinen durum.
