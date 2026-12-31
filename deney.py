"""EEG deney programı: olay işaretlerini LSL/UDP'ye yollar, uyaran çizelgesini yürütür.

Çizelge ve ayarlar `deney_programi.json` içindedir. Uyaranı mağaza sayfası gösterir ve
ekrana çizildiği anın saatini geri yollar; LSL damgası bu saatle atılır.
"""

import csv
import json
import os
import queue
import re
import socket
import threading
import time
import unicodedata
from datetime import datetime

AZAMI_GECIKME_SN = 10   # Bundan eski ya da gelecekteki sayfa saatine güvenilmez
ONAY_BEKLEME_SN = 3


def ayar_oku(yol):
    with open(yol, 'r', encoding='utf-8') as f:
        ayar = json.load(f)
    zamanlar = [o['sn'] for o in ayar['program']]
    if zamanlar != sorted(zamanlar) or (zamanlar and zamanlar[-1] >= ayar['gorev_sn']):
        raise ValueError('deney_programi.json: olaylar zaman sırasında ve gorev_sn içinde olmalı')
    return ayar


class IsaretGonderici:
    """Kodları LSL akışına (LabRecorder) ve UDP'ye (Unicorn Recorder) yazar."""

    def __init__(self, ayar):
        self._kilit = threading.Lock()
        self._outlet = None
        self._saat = None
        self._davranis = None
        self._akislar = None
        self.lsl_hata = None
        self.son = []
        self._udp = ayar['udp'] if ayar['udp'].get('acik') else None
        self._soket = socket.socket(socket.AF_INET, socket.SOCK_DGRAM) if self._udp else None
        try:
            import pylsl
            bilgi = pylsl.StreamInfo(ayar['lsl']['ad'], ayar['lsl']['tip'], 1, 0, 'int32', 'shopx-markers')
            self._outlet = pylsl.StreamOutlet(bilgi)
            self._davranis = pylsl.StreamOutlet(pylsl.StreamInfo(
                ayar['lsl']['ad'].replace('Markers', 'Davranis'), 'Davranis', 1, 0, 'string', 'shopx-davranis'))
            self._akislar = pylsl.ContinuousResolver()
            self._saat = pylsl.local_clock
        except Exception as e:   # pylsl yok ya da kütüphanesi yüklenemedi
            self.lsl_hata = f'{type(e).__name__}: {e}'

    def gonder(self, kod, ad, t_ms=None):
        """t_ms: olayın saati (ms). deney.js sayfa saatini sunucu saatine çevirip yollar."""
        gecikme = 0.0 if t_ms is None else time.time() - t_ms / 1000
        saat_guvenilir = -0.05 <= gecikme <= AZAMI_GECIKME_SN
        if not saat_guvenilir:
            gecikme = 0.0
        gecikme = max(0.0, gecikme)
        hata = self.lsl_hata
        with self._kilit:
            if self._outlet is not None:
                try:
                    self._outlet.push_sample([int(kod)], self._saat() - gecikme)
                except Exception as e:
                    hata = str(e)
            if self._soket is not None:
                try:
                    self._soket.sendto(str(int(kod)).encode('ascii'), (self._udp['adres'], self._udp['port']))
                except OSError as e:
                    hata = hata or f'UDP: {e}'
            kayit = {'kod': int(kod), 'ad': ad, 't': time.time() * 1000 - gecikme * 1000,
                     'gecikme_ms': round(gecikme * 1000, 1), 'saat_guvenilir': saat_guvenilir, 'hata': hata}
            self.son = [kayit] + self.son[:14]
        return kayit

    def davranis(self, t_ms, veri):
        """Dokunma, kaydırma vb. ayrı bir LSL akışına yazılır; işaret kodlarına karışmaz."""
        if self._davranis is not None:
            self._davranis.push_sample([json.dumps(veri, ensure_ascii=False)], self._saat() - max(0.0, time.time() - t_ms / 1000))

    def cihaz_akislari(self):
        """Ağdaki, ShopX'e ait olmayan LSL akışları: EEG başlığı burada görünmeli."""
        if self._akislar is None:
            return []
        return sorted({a.name() for a in self._akislar.results() if not a.source_id().startswith('shopx-')})

    def durum(self):
        return {
            'cihaz_akislari': self.cihaz_akislari(),
            'lsl': self._outlet is not None,
            'lsl_hata': self.lsl_hata,
            'lsl_alici': bool(self._outlet is not None and self._outlet.have_consumers()),
            'udp': f"{self._udp['adres']}:{self._udp['port']}" if self._udp else None,
        }


class LabRecorder:
    """LabRecorder'ı uzaktan başlatır ve durdurur (RCS, varsayılan port 22345).

    Komutlar sırayla tek iş parçacığında yürür: oturum olayları beklemez, sıra karışmaz."""

    def __init__(self, ayar, uyar):
        self.ayar, self.uyar = ayar, uyar
        self.durum, self.metin = 'kapali', 'LabRecorder kaydı yok'
        self._isler = queue.Queue()
        threading.Thread(target=self._calis, daemon=True).start()

    def baslat(self, ad):
        if self.ayar.get('acik'):
            self.durum, self.metin = 'basliyor', 'LabRecorder kaydı başlatılıyor'
            self._isler.put(lambda: self._baslat(ad))

    def durdur(self):
        if self.ayar.get('acik'):
            self._isler.put(self._durdur)

    def _calis(self):
        while True:
            is_ = self._isler.get()
            try:
                is_()
            except (OSError, RuntimeError) as e:
                self.durum = 'hata'
                self.metin = ('LabRecorder açık değil' if isinstance(e, ConnectionRefusedError) else f'LabRecorder: {e}')
                self.uyar(f'{self.metin}. Kaydı LabRecorder penceresinden elle yönetin.')

    def _komut(self, s, metin):
        s.sendall(metin.encode('utf-8') + b'\n')
        yanit = s.recv(4096).decode('utf-8', 'replace').strip()
        if yanit.startswith('ERROR'):
            raise RuntimeError(yanit)
        return yanit

    def _baglan(self):
        return socket.create_connection((self.ayar['adres'], self.ayar['port']), timeout=15)

    def _baslat(self, ad):
        # BIDS dosya adında yalnızca harf ve rakam olabilir
        ad = unicodedata.normalize('NFKD', ad.replace('ı', 'i').replace('İ', 'I')).encode('ascii', 'ignore').decode()
        ad = re.sub('[^A-Za-z0-9]', '', ad) or 'adsiz'
        with self._baglan() as s:
            if self.durum == 'kayitta':
                self._komut(s, 'stop')
            self._komut(s, 'update')
            time.sleep(1)
            self._komut(s, 'select all')
            self._komut(s, f'filename {{participant:{ad}}}')
            self._komut(s, 'start')
        self.durum, self.metin = 'kayitta', f'LabRecorder kaydediyor: {ad}'

    def _durdur(self):
        time.sleep(1.5)   # 99 kodu ve son davranış satırları dosyaya girsin
        with self._baglan() as s:
            self._komut(s, 'stop')
        self.durum, self.metin = 'kapali', 'LabRecorder kaydı durdu'


class DavranisDosyasi:
    """Her oturumun davranış izi ayrı bir CSV'dir (data/davranis/)."""

    ALANLAR = ['zaman', 't_ms', 'tur', 'ekran', 'hedef', 'x', 'y', 'sure_ms', 'konum_yuzde', 'ek']

    def __init__(self, klasor):
        self.klasor, self.yol, self.satir = klasor, None, 0
        self._kilit = threading.Lock()

    def ac(self, ad):
        os.makedirs(self.klasor, exist_ok=True)
        ad = re.sub(r'[^\w-]+', '_', ad) or 'adsiz'
        with self._kilit:
            self.yol = os.path.join(self.klasor, f'{ad}_{datetime.now():%Y%m%d_%H%M%S}.csv')
            self.satir = 0
            with open(self.yol, 'w', encoding='utf-8-sig', newline='') as f:
                csv.writer(f).writerow(self.ALANLAR)

    def bul(self, ad, baslangic):
        """Bu adla, oturumun başlangıcından en çok 10 saniye uzakta açılmış dosya"""
        ad = re.sub(r'[^\w-]+', '_', ad) or 'adsiz'
        if not os.path.isdir(self.klasor):
            return None
        for dosya in os.listdir(self.klasor):
            m = re.fullmatch(re.escape(ad) + r'_(\d{8}_\d{6})\.csv', dosya)
            if m and abs((datetime.strptime(m[1], '%Y%m%d_%H%M%S') - baslangic.replace(tzinfo=None)).total_seconds()) <= 10:
                return os.path.join(self.klasor, dosya)
        return None

    def yaz(self, olaylar):
        with self._kilit:
            if not self.yol:
                return
            with open(self.yol, 'a', encoding='utf-8', newline='') as f:
                y = csv.DictWriter(f, self.ALANLAR, extrasaction='ignore')
                for o in olaylar:
                    y.writerow({**o, 't_ms': round(o['t'], 1), 'zaman': datetime.fromtimestamp(o['t'] / 1000).isoformat(timespec='milliseconds')})
            self.satir += len(olaylar)


class Program:
    """Uyaran çizelgesi. `komut(ad, veri)` mağazaya, `uyar(metin)` admin paneline gider."""

    def __init__(self, ayar, isaret, komut, uyar, hiz=1.0):
        self.ayar, self.isaret, self.komut, self.uyar, self.hiz = ayar, isaret, komut, uyar, hiz
        self._kilit = threading.RLock()
        self._dur = threading.Event()
        self._onaylanan = set()
        self.durum = 'bekliyor'      # bekliyor | calisiyor | sure_doldu | bitti
        self.t0_ms = None
        self.sayfa = None
        self.siradaki = 0

    @property
    def suruyor(self):
        return self.durum in ('calisiyor', 'sure_doldu')

    def baslat(self, sayfa, t_ms):
        with self._kilit:
            if self.suruyor:
                return False
            kayit = self.isaret.gonder(1, 'Görev başladı', t_ms)
            self._dur = threading.Event()
            self._onaylanan = set()
            self.durum, self.sayfa, self.siradaki, self.t0_ms = 'calisiyor', sayfa, 0, kayit['t']
            t0 = time.monotonic() - kayit['gecikme_ms'] / 1000
            threading.Thread(target=self._yurut, args=(t0, self._dur), daemon=True).start()
            return True

    def _bekle(self, t0, sn, dur):
        return dur.wait(max(0.0, t0 + sn / self.hiz - time.monotonic()))

    def _yurut(self, t0, dur):
        for i, olay in enumerate(self.ayar['program']):
            if self._bekle(t0, olay['sn'], dur):
                return
            self.siradaki = i + 1
            self.komut('DENEY_OLAY', {'olay': olay, 'olayId': i, 'sayfa': self.sayfa})
            z = threading.Timer(ONAY_BEKLEME_SN, self._onay_denetle, args=(i, olay, dur))
            z.daemon = True
            z.start()
        if self._bekle(t0, self.ayar['gorev_sn'], dur):
            return
        with self._kilit:
            if dur.is_set():
                return
            self.durum = 'sure_doldu'
        self.komut('DENEY_SURE_DOLDU', {})
        if not dur.wait(self.ayar['bitis_bekleme_sn'] / self.hiz):
            self.bitir('Bekleme süresi doldu')

    def _onay_denetle(self, i, olay, dur):
        if i not in self._onaylanan and not dur.is_set():
            self.uyar(f"{olay['kod']} ({olay['ad']}) mağazada gösterilemedi, işareti yazılmadı. Mağaza sekmesini denetleyin.")

    def onayla(self, olay_id):
        """Aynı olayı iki sekme gösterirse yalnızca ilki işaretlenir."""
        with self._kilit:
            if olay_id in self._onaylanan:
                return False
            self._onaylanan.add(olay_id)
            return True

    def bitir(self, neden, t_ms=None):
        with self._kilit:
            if not self.suruyor:
                return False
            self._dur.set()
            self.durum = 'bitti'
            kayit = self.isaret.gonder(99, f'Görev bitti: {neden}', t_ms)
        self.komut('DENEY_BITTI', {'neden': neden, 't': kayit['t']})
        return True

    def sifirla(self):
        with self._kilit:
            self._dur.set()
            self.durum, self.t0_ms, self.sayfa, self.siradaki = 'bekliyor', None, None, 0

    def ozet(self):
        return {'durum': self.durum, 't0': self.t0_ms, 'simdi': time.time() * 1000,
                'siradaki': self.siradaki, 'hiz': self.hiz}
