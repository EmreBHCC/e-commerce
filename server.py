"""ShopX Backend – Flask + Socket.IO"""

import base64
import json
import os
import re
import shutil
import time
import webbrowser
from datetime import datetime
from threading import RLock, Timer

from flask import Flask, jsonify, request, send_from_directory
from flask_socketio import SocketIO, emit, join_room

import deney

BASE_DIR        = os.path.dirname(os.path.abspath(__file__))
DATA_DIR        = os.path.join(BASE_DIR, 'data')
REVIEWS_DIR     = os.path.join(BASE_DIR, 'reviews')
DENEK_DIR       = os.path.join(DATA_DIR, 'denekler')
LOGS_FILE       = os.path.join(DATA_DIR, 'logs.json')
SESS_FILE       = os.path.join(DATA_DIR, 'sessions.json')
MAX_LOGS        = 1000

os.makedirs(DATA_DIR, exist_ok=True)

app       = Flask(__name__, static_folder=BASE_DIR, static_url_path='')
app.config['SECRET_KEY'] = 'shopx-secret-2026'
socketio  = SocketIO(app, cors_allowed_origins='*', async_mode='threading')
_lock     = RLock()

def read_json(path, default=None):
    if default is None:
        default = []
    try:
        with _lock, open(path, 'r', encoding='utf-8') as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return default

def write_json(path, data):
    with _lock:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False, indent=2)

@app.route('/')
def serve_index():
    return send_from_directory(BASE_DIR, 'index.html')

@app.route('/admin')
@app.route('/admin.html')
def serve_admin():
    return send_from_directory(BASE_DIR, 'admin.html')

@app.route('/api/logs', methods=['GET'])
def api_get_logs():
    limit = int(request.args.get('limit', 500))
    return jsonify(read_json(LOGS_FILE)[:limit])

@app.route('/api/logs/clear', methods=['POST'])
def api_clear_logs():
    write_json(LOGS_FILE, [])
    socketio.emit('logs_cleared', to='admin')
    return jsonify({'ok': True})

@app.route('/api/sessions', methods=['GET'])
def api_get_sessions():
    return jsonify(read_json(SESS_FILE))

@app.route('/api/sessions', methods=['POST'])
def api_create_session():
    sess = request.json
    if not sess or 'id' not in sess:
        return jsonify({'error': 'Geçersiz oturum'}), 400
    with _lock:
        sessions = read_json(SESS_FILE)
        sessions.insert(0, sess)
        write_json(SESS_FILE, sessions)
    socketio.emit('sessions_updated', to='admin')
    return jsonify({'ok': True}), 201

@app.route('/api/sessions/<session_id>', methods=['PUT'])
def api_update_session(session_id):
    sess = request.json
    if not sess:
        return jsonify({'error': 'Boş gövde'}), 400
    with _lock:
        sessions = read_json(SESS_FILE)
        idx = next((i for i, s in enumerate(sessions) if s.get('id') == session_id), -1)
        if idx >= 0:
            sessions[idx] = sess
        else:
            sessions.insert(0, sess)
        write_json(SESS_FILE, sessions)
    return jsonify({'ok': True})

@app.route('/api/sessions/<session_id>', methods=['DELETE'])
def api_delete_session(session_id):
    with _lock:
        sessions = read_json(SESS_FILE)
        sessions = [s for s in sessions if s.get('id') != session_id]
        write_json(SESS_FILE, sessions)
    socketio.emit('sessions_updated', to='admin')
    return jsonify({'ok': True})

@app.route('/api/sessions/all', methods=['DELETE'])
def api_clear_sessions():
    write_json(SESS_FILE, [])
    socketio.emit('sessions_updated', to='admin')
    return jsonify({'ok': True})

@app.route('/api/denekler/<session_id>', methods=['PUT'])
def api_denek_klasoru(session_id):
    """Oturum bitince paneldeki tüm dışa aktarmaları deneğin kendi klasörüne yazar. Var olan klasöre dokunmaz."""
    d = request.get_json(force=True)
    ad = d['name']
    baslangic = datetime.fromisoformat(d['startTime'].replace('Z', '+00:00')).astimezone()
    temel = f"{re.sub(r'[^\w-]+', '_', ad) or 'adsiz'}_{baslangic:%Y%m%d_%H%M%S}"
    klasor, n = os.path.join(DENEK_DIR, temel), 1
    while os.path.exists(klasor):
        n += 1
        klasor = os.path.join(DENEK_DIR, f'{temel}_{n}')
    os.makedirs(klasor)
    yol = lambda dosya: os.path.join(klasor, dosya)
    write_json(yol('oturum.json'), d['oturum'])
    write_json(yol('kategoriler.json'), d['kategori'])
    with open(yol('oturum.csv'), 'w', encoding='utf-8-sig', newline='') as f:
        f.write(d['csv'])
    if d.get('excel'):
        with open(yol('kategoriler.xlsx'), 'wb') as f:
            f.write(base64.b64decode(d['excel']))
    iz = _davranis.bul(ad, baslangic)
    if iz:
        shutil.copyfile(iz, yol('davranis.csv'))
    return jsonify({'klasor': os.path.relpath(klasor, BASE_DIR).replace(os.sep, '/'), 'dosyalar': sorted(os.listdir(klasor))})

@app.route('/api/export', methods=['GET'])
def api_export_all():
    return jsonify({
        'exportedAt': datetime.now().isoformat(),
        'sessions':   read_json(SESS_FILE),
        'logs':       read_json(LOGS_FILE),
    })

_active_session = {'active': False, 'name': None}

@socketio.on('connect')
def on_connect():
    print(f'[WS] bağlandı: {request.sid}')

@socketio.on('disconnect')
def on_disconnect():
    print(f'[WS] ayrıldı: {request.sid}')
    _magazalar.pop(request.sid, None)
    emit('shop_disconnected', to='admin')

@socketio.on('identify')
def on_identify(data):
    """Bağlanan istemci rolünü bildirir: 'shop' veya 'admin'"""
    role = data.get('role', 'unknown')
    join_room(role)
    if role == 'shop':
        _magazalar[request.sid] = {'adres': request.remote_addr, 'gidis_donus_ms': None}
        emit('shop_connected', {'sid': request.sid}, to='admin')
        emit('session_status', _active_session)
        print(f'[WS] shop kimliği doğrulandı: {request.sid}')
    elif role == 'admin':
        logs = read_json(LOGS_FILE)[:300]
        emit('logs_history', logs)
        print(f'[WS] admin kimliği doğrulandı: {request.sid}')

@socketio.on('session_started')
def on_session_started(data):
    """Admin → Sunucu: Oturum başlatıldı"""
    global _active_session
    if _program:
        _program.bitir('Yeni oturum başlatıldı')
        _program.sifirla()
    _hazirlik.update(tur=None, bitis=0, yapilan=[], asama=None)
    _active_session = {'active': True, 'name': data.get('name', '')}
    _davranis.ac(_active_session['name'])
    if _labrecorder:
        _labrecorder.baslat(_active_session['name'])
    emit('command', {'cmd': 'SESSION_STARTED', 'name': _active_session['name']}, to='shop')
    print(f'[WS] Oturum başlatıldı: {_active_session["name"]}')

@socketio.on('session_stopped')
def on_session_stopped(data):
    """Admin → Sunucu: Oturum durduruldu — siteyi sıfırla"""
    global _active_session
    name = _active_session.get('name', 'denek')
    if _program:
        _program.bitir('Oturum durduruldu')
        _program.sifirla()
    if _labrecorder:
        _labrecorder.durdur()
    _hazirlik.update(tur=None, bitis=0, yapilan=[], asama=None)
    _active_session = {'active': False, 'name': None}
    emit('command', {'cmd': 'SESSION_STOPPED'}, to='shop')
    print(f'[WS] Oturum durduruldu: {name}')

@socketio.on('log')
def on_log(entry):
    """Shop → Sunucu: yeni log girdisi"""
    with _lock:
        logs = read_json(LOGS_FILE)
        logs.insert(0, entry)
        if len(logs) > MAX_LOGS:
            logs = logs[:MAX_LOGS]
        write_json(LOGS_FILE, logs)
    emit('log', entry, to='admin')

@socketio.on('heartbeat')
def on_heartbeat():
    """Shop → Sunucu → Admin: canlılık sinyali"""
    emit('heartbeat', to='admin')

@socketio.on('command')
def on_command(data):
    """Admin → Sunucu → Shop: uzak komut"""
    emit('command', data, to='shop')

@socketio.on('ack')
def on_ack(data):
    """Shop → Sunucu → Admin: komut onayı"""
    emit('ack', data, to='admin')

# ── EEG deney programı (bkz. deney.py, deney_programi.json) ──────────────────
_deney_ayar = deney.ayar_oku(os.path.join(BASE_DIR, 'deney_programi.json'))
_isaret     = None
_program    = None
_hazirlik   = {'tur': None, 'bitis': 0, 'yapilan': [], 'asama': None}   # katılımcının hazırlıktaki yeri
_labrecorder = None
_davranis   = deney.DavranisDosyasi(os.path.join(DATA_DIR, 'davranis'))
_magazalar  = {}   # sid → adres ve saat eşitleme durumu (bkz. deney.js, saatEsitle)

def deney_baslat():
    """LSL akışını açar. Akış LabRecorder'da görünsün diye sunucu açılışında bir kez çağrılır."""
    global _isaret, _program, _labrecorder
    if not _deney_ayar['eeg_modu'] or _program:
        return
    _isaret = deney.IsaretGonderici(_deney_ayar)
    _program = deney.Program(
        _deney_ayar, _isaret,
        komut=lambda ad, veri: socketio.emit('command', {'cmd': ad, **veri}, to='shop'),
        uyar=lambda metin: socketio.emit('deney_uyari', {'metin': metin}, to='admin'),
        hiz=float(os.environ.get('SHOPX_PROGRAM_HIZI', '1')))
    _labrecorder = deney.LabRecorder(
        _deney_ayar['labrecorder'], uyar=lambda metin: socketio.emit('deney_uyari', {'metin': metin}, to='admin'))
    d = _isaret.durum()
    print(f"  EEG modu: LSL {'açık' if d['lsl'] else 'KAPALI — ' + str(d['lsl_hata'])} | UDP {d['udp'] or 'kapalı'}")

@app.route('/api/deney')
def api_deney():
    if not _program:
        return jsonify({'acik': False})
    return jsonify({'acik': True, 'ayar': _deney_ayar, 'oturum': _active_session['active'],
                    'hazirlik': {**_hazirlik, 'kalan_sn': max(0, _hazirlik['bitis'] - time.time())},
                    'labrecorder': {'durum': _labrecorder.durum, 'metin': _labrecorder.metin},
                    'davranis': {'dosya': os.path.basename(_davranis.yol or ''), 'satir': _davranis.satir},
                    'magazalar': list(_magazalar.values()), 'isaretler': _isaret.son, **_isaret.durum(), **_program.ozet()})

@socketio.on('deney_saat')
def on_deney_saat():
    """Mağaza başka bilgisayarda olabilir: sayfa, saat farkını bu yanıttan hesaplar"""
    return time.time() * 1000

@socketio.on('deney_saat_durum')
def on_deney_saat_durum(data):
    if request.sid in _magazalar:
        _magazalar[request.sid].update(gidis_donus_ms=data.get('gidisDonus'), fark_ms=data.get('fark'))

@socketio.on('davranis')
def on_davranis(olaylar):
    """Shop → Sunucu: dokunma, kaydırma, bekleme (bkz. iz.js)"""
    _davranis.yaz(olaylar)
    if _isaret:
        for o in olaylar:
            _isaret.davranis(o['t'], o)

@socketio.on('deney_asama')
def on_deney_asama(data):
    """Shop → Sunucu: katılımcı hazırlıkta hangi ekranda; `sn` varsa süreli adım başladı"""
    if not _active_session['active']:
        return
    _hazirlik['asama'] = data.get('ad')
    if data.get('tur'):
        _hazirlik.update(tur=data['tur'], bitis=time.time() + data['sn'], yapilan=_hazirlik['yapilan'] + [data['tur']])

@socketio.on('deney_basla')
def on_deney_basla(data):
    """Shop → Sunucu: katılımcı Space'e bastı, çizelge başlıyor (T = 0)"""
    if not _program:
        return {'ok': False, 'neden': 'EEG modu kapalı'}
    if not _active_session['active']:
        return {'ok': False, 'neden': 'Oturum başlatılmamış'}
    if not _program.baslat(data.get('sayfa'), data.get('t')):
        return {'ok': False, 'neden': 'Program zaten çalışıyor'}
    return {'ok': True}

@socketio.on('deney_bitir')
def on_deney_bitir(data):
    if _program:
        _program.bitir(data.get('neden', 'ESC'), data.get('t'))

@socketio.on('isaret')
def on_isaret(data):
    """Shop → Sunucu: olay ekranda, işaretini yaz"""
    if not _program:
        return
    olay_id = data.get('olayId')
    if olay_id is not None and not (_program.suruyor and _program.onayla(olay_id)):
        return
    if not data.get('cizildi', True):
        emit('deney_uyari', {'metin': f"{data['kod']}: mağaza sekmesi arka planda, uyaran geç görünmüş olabilir. Mağazayı ayrı pencerede açık tutun."}, to='admin')
    kayit = _isaret.gonder(data['kod'], data.get('ad', ''), data.get('t'))
    if kayit['hata'] or not kayit['saat_guvenilir']:
        emit('deney_uyari', {'metin': f"İşaret {kayit['kod']}: " + (kayit['hata'] or 'sayfa saati tutmuyor, varış zamanı yazıldı')}, to='admin')

@socketio.on('deney_komut')
def on_deney_komut(data):
    """Admin → Sunucu: hazırlık ekranı, başlatma, bitirme, test işareti"""
    if not _program:
        return {'ok': False, 'neden': 'EEG modu kapalı'}
    islem = data.get('islem')
    if islem == 'test':
        kayit = _isaret.gonder(90, 'Test işareti')
        return {'ok': not kayit['hata'], 'neden': kayit['hata']}
    if islem == 'bitir':
        return {'ok': _program.bitir('Araştırmacı bitirdi'), 'neden': 'Çalışan program yok'}
    if not _active_session['active']:
        return {'ok': False, 'neden': 'Önce Denekler sekmesinden oturumu başlatın'}
    if _program.suruyor:
        return {'ok': False, 'neden': 'Program zaten çalışıyor'}
    if time.time() < _hazirlik['bitis']:
        return {'ok': False, 'neden': 'Önce süren hazırlık adımı bitsin'}
    if islem == 'baslat':
        emit('command', {'cmd': 'DENEY_BASLAT'}, to='shop')
    elif f'{islem}_sn' in _deney_ayar['hazirlik']:
        if not _magazalar:
            return {'ok': False, 'neden': 'Açık mağaza ekranı yok'}
        sn = _deney_ayar['hazirlik'][islem + '_sn'] / _program.hiz
        emit('command', {'cmd': 'DENEY_HAZIRLIK', 'tur': islem, 'sn': sn}, to='shop')
    elif islem == 'atla':
        emit('command', {'cmd': 'DENEY_ATLA'}, to='shop')
    else:
        return {'ok': False, 'neden': 'Bilinmeyen işlem'}
    return {'ok': True}

@app.route('/api/reviews')
def api_get_reviews():
    by_product = {}
    if not os.path.isdir(REVIEWS_DIR):
        return jsonify({})
    for fname in sorted(os.listdir(REVIEWS_DIR)):
        if not fname.endswith('.json'):
            continue
        try:
            with open(os.path.join(REVIEWS_DIR, fname), 'r', encoding='utf-8') as f:
                data = json.load(f)
            for review in data.get('reviews', []):
                pid = review.get('productId')
                if not pid:
                    continue
                if pid not in by_product:
                    by_product[pid] = []
                by_product[pid].append(review)
        except Exception:
            pass
    return jsonify(by_product)

def _open_browser():
    webbrowser.open('http://localhost:5000')
    webbrowser.open_new_tab('http://localhost:5000/admin')

def _should_open_browser():
    """Reloader her kod değişikliğinde alt süreci yeniden başlatır — bu, ana (watcher)
    sürecin PID'sini bir işaretçi dosyaya yazarak sekmelerin sadece gerçek ilk açılışta
    açılmasını, kod düzenlemesi kaynaklı yeniden başlatmalarda tekrar açılmamasını sağlar."""
    marker = os.path.join(DATA_DIR, '.browser_opened_ppid')
    ppid = str(os.getppid())
    try:
        with open(marker, 'r') as f:
            if f.read().strip() == ppid:
                return False
    except Exception:
        pass
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
        with open(marker, 'w') as f:
            f.write(ppid)
    except Exception:
        pass
    return True

if __name__ == '__main__':
    print('=' * 50)
    print('  ShopX Backend')
    print('  Shop  →  http://localhost:5000')
    print('  Admin →  http://localhost:5000/admin')
    print('=' * 50)
    # EEG modunda reloader kapalı: iki süreç iki ayrı LSL akışı açar, kayıt sırasında
    # kaydedilen bir .py dosyası da akışı koparırdı.
    eeg = _deney_ayar['eeg_modu']
    deney_baslat()
    if eeg or (os.environ.get('WERKZEUG_RUN_MAIN') == 'true' and _should_open_browser()):
        Timer(1.5, _open_browser).start()
    socketio.run(app, host='0.0.0.0', port=5000, debug=True, use_reloader=not eeg,
                 allow_unsafe_werkzeug=True)
