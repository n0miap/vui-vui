import os
import sys

try:
    if sys.stdout and hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    if sys.stderr and hasattr(sys.stderr, 'reconfigure'):
        sys.stderr.reconfigure(encoding='utf-8', errors='replace')
except Exception:
    pass

import threading
import subprocess
import webbrowser
import urllib.request
import urllib.parse
import re
import html
import json
import logging
import socket
import atexit
import time
import queue
import glob
import tempfile
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from PIL import Image, ImageDraw
import requests
from requests.adapters import HTTPAdapter

logging.getLogger('werkzeug').setLevel(logging.ERROR)

from flask import Flask, request, jsonify, send_file, send_from_directory, Response, stream_with_context
from flask_cors import CORS
import pystray
from pystray import MenuItem as item, Menu

app = Flask(__name__)
CORS(app)

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
INDEX_HTML = os.path.join(SCRIPT_DIR, 'index.html')
STARTUP_DIR = os.path.join(os.environ.get('APPDATA', ''), r'Microsoft\Windows\Start Menu\Programs\Startup')
VBS_STARTUP_PATH = os.path.join(STARTUP_DIR, 'ee_lab_pinout_server.vbs')
CLOUDFLARED_BIN = os.path.join(SCRIPT_DIR, 'cloudflared.exe')
FIREBASE_URL = "https://nomiap-fe6e5-default-rtdb.asia-southeast1.firebasedatabase.app/ee_lab_v2.json"

CURRENT_TUNNEL_URL = ''
tunnel_process = None
tray_icon_ref = None

DEFAULT_BEDLIGHT_HOST = 'esp32-s3-bedlight.local'
DEFAULT_BEDLIGHT_FALLBACK_IP = '192.168.100.205'
DEFAULT_FFT_IP = '192.168.100.145'
_tunnel_restart_event = threading.Event()

bedlight_session = requests.Session()
_bl_adapter = HTTPAdapter(pool_connections=4, pool_maxsize=8)
bedlight_session.mount('http://', _bl_adapter)
bedlight_session.mount('https://', _bl_adapter)

_bl_host_cache = {'raw': None, 'url': None, 'ts': 0.0}
_bl_host_lock = threading.Lock()
_bl_sse_clients = set()
_bl_sse_lock = threading.Lock()
_bl_wake_event = threading.Event()
_bl_last_status_text = ''
_bl_worker_started = False

def get_local_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(('8.8.8.8', 1))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return '127.0.0.1'

def sync_tunnel_to_firebase(url):
    try:
        payload = json.dumps({
            "tunnelUrl": url,
            "tunnelUpdatedAt": datetime.now(timezone.utc).isoformat()
        }).encode('utf-8')
        req = urllib.request.Request(
            FIREBASE_URL,
            data=payload,
            headers={'Content-Type': 'application/json'},
            method='PATCH'
        )
        with urllib.request.urlopen(req, timeout=8) as resp:
            print(f"[+] Da cap nhat link HTTPS len Cloud: {url}")
    except Exception as e:
        print(f"[!] Khong the dong bo link HTTPS len Cloud: {e}")

def kill_existing_cloudflared():
    try:
        subprocess.run(['taskkill', '/F', '/IM', 'cloudflared.exe'],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except Exception:
        pass

def cleanup_tunnel():
    global tunnel_process
    if tunnel_process:
        try:
            tunnel_process.terminate()
            tunnel_process.wait(timeout=2)
        except Exception:
            try:
                tunnel_process.kill()
            except Exception:
                pass
        tunnel_process = None

atexit.register(cleanup_tunnel)

TUNNEL_CONFIG_FILE = os.path.join(SCRIPT_DIR, 'tunnel_config.json')

def load_tunnel_config():
    if os.path.exists(TUNNEL_CONFIG_FILE):
        try:
            with open(TUNNEL_CONFIG_FILE, 'r', encoding='utf-8') as f:
                return json.load(f)
        except Exception:
            pass
    return {}

def restart_tunnel_worker():
    _tunnel_restart_event.set()
    cleanup_tunnel()
    kill_existing_cloudflared()

def run_tunnel_worker():
    global CURRENT_TUNNEL_URL, tunnel_process
    url_regex = re.compile(r'https://[a-zA-Z0-9\-]+\.trycloudflare\.com')
    creationflags = 0
    if sys.platform == 'win32':
        creationflags = getattr(subprocess, 'CREATE_NO_WINDOW', 0x08000000)

    while True:
        _tunnel_restart_event.clear()
        cfg = load_tunnel_config()
        fixed_url = str(cfg.get('fixedUrl', '') or '').strip().rstrip('/')
        cf_token = str(cfg.get('cloudflareToken', '') or '').strip()

        if fixed_url and not cf_token:
            kill_existing_cloudflared()
            CURRENT_TUNNEL_URL = fixed_url
            print(f"[+] Su dung Fixed URL da cau hinh: {fixed_url}")
            sync_tunnel_to_firebase(fixed_url)
            update_tray_menu()
            _tunnel_restart_event.wait()
            continue

        if not os.path.exists(CLOUDFLARED_BIN):
            print(f"[!] Khong tim thay cloudflared.exe tai: {CLOUDFLARED_BIN}")
            _tunnel_restart_event.wait(timeout=15)
            continue

        kill_existing_cloudflared()
        if cf_token:
            if fixed_url:
                CURRENT_TUNNEL_URL = fixed_url
                print(f"[+] Khoi dong Cloudflare Named Tunnel -> {fixed_url}")
                sync_tunnel_to_firebase(fixed_url)
                update_tray_menu()
            cmd = [CLOUDFLARED_BIN, 'tunnel', 'run', '--token', cf_token]
        else:
            print("[+] Dang khoi dong Cloudflare Quick Tunnel chay ngam...")
            cmd = [CLOUDFLARED_BIN, 'tunnel', '--url', 'http://127.0.0.1:5000']

        try:
            tunnel_process = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                encoding='utf-8',
                errors='ignore',
                creationflags=creationflags
            )

            for line in iter(tunnel_process.stdout.readline, ''):
                if not line:
                    break
                if _tunnel_restart_event.is_set():
                    break
                m = url_regex.search(line)
                if m and not cf_token:
                    url = m.group(0).strip()
                    CURRENT_TUNNEL_URL = url
                    print(f"\n[CLOUDFLARE HTTPS SAN SANG]: {url}\n")
                    sync_tunnel_to_firebase(url)
                    update_tray_menu()

            tunnel_process.wait()
        except Exception as e:
            print(f"[!] Tunnel worker gap loi: {e}")
        finally:
            tunnel_process = None

        if not _tunnel_restart_event.is_set():
            time.sleep(5)

@app.route('/')
def serve_index():
    if os.path.exists(INDEX_HTML):
        return send_file(INDEX_HTML)
    return "EE Lab Server is running", 200

@app.route('/sw.js')
def serve_sw():
    sw_path = os.path.join(SCRIPT_DIR, 'sw.js')
    if os.path.isfile(sw_path):
        resp = send_file(sw_path, mimetype='application/javascript')
        resp.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate'
        return resp
    return jsonify({"error": "sw.js not found"}), 404

@app.route('/<path:filename>')
def serve_static(filename):
    full_path = os.path.join(SCRIPT_DIR, filename)
    if os.path.isfile(full_path):
        return send_from_directory(SCRIPT_DIR, filename)
    return jsonify({"error": "File not found"}), 404

def clean_image_url(url):
    if not url:
        return ''
    return url.strip().replace(' ', '%20')

# ================= 1. TIM ANH PINOUT (WP ELECTRONICS + BING FILTERED + WIKIMEDIA) =================
_PINOUT_WP_SITES = [
    'https://microcontrollerslab.com',
    'https://how2electronics.com',
    'https://lastminuteengineers.com',
    'https://randomnerdtutorials.com',
    'https://www.eleccircuit.com',
    'https://solderingmind.com',
    'https://deepbluembedded.com',
]
_PINOUT_BAD_URL_RE = re.compile(r'\b(logo|avatar|favicon|meme|wallpaper|banner|advert|icon-?16|sprite|emoji|cat-|teams)\b', re.I)
_PINOUT_SHOP_NOISE_RE = re.compile(r'(alicdn|aliexpress|susercontent|shopee|lazada|ebay|amazon|tokopedia|dhgate|banggood|\b\d+\s*pcs\b|lot\s+of\s+\d+)', re.I)
_PINOUT_TRUSTED_DOMAINS_RE = re.compile(
    r'(microcontrollerslab|how2electronics|lastminuteengineers|randomnerdtutorials|eleccircuit|solderingmind|deepbluembedded|components101|circuitdigest|electronicwings|wikimedia|wikipedia|ti\.com|espressif|allaboutcircuits|elprocus|playwithcircuit|rgelectrics|bettlink|jlcpcb|analog\.com)',
    re.I,
)
_MAJOR_SEMI_BRANDS_RE = re.compile(
    r'(Texas Instruments|Nexperia|STMicroelectronics|Espressif|Microchip|ON Semiconductor|onsemi|Infineon|NXP|Analog Devices|Toshiba|Diodes|Fairchild|ROHM|Vishay|Maxim)',
    re.I,
)
_PINOUT_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept-Language': 'en-US,en;q=0.9',
}


def _build_component_aliases(name=''):
    raw = str(name or '').strip()
    compact = re.sub(r'[^A-Z0-9]', '', raw.upper())
    out = []
    for cand in [
        raw.lower(),
        compact.lower(),
        re.sub(r'^(SN|MC|HD|DM|TC|HCF|HEF|MM|CD)(?=74|40|45)', '', compact).lower(),
    ]:
        if len(cand) >= 2 and cand not in out:
            out.append(cand)
    no_prefix = re.sub(r'^(SN|MC|HD|DM|TC|HCF|HEF|MM|CD)(?=74|40|45)', '', compact)
    no_suffix = re.sub(r'(?:N|P|D|DR|CN|CP|DT|PW)$', '', no_prefix)
    if len(no_suffix) >= 3 and no_suffix.lower() not in out:
        out.append(no_suffix.lower())
    return out


def _score_pinout_candidate(title, img_url, page_url, name, pkg='', require_diagram=False):
    url_str = clean_image_url(img_url)
    if not url_str or not url_str.startswith('http'):
        return None
    if _PINOUT_BAD_URL_RE.search(url_str) or _PINOUT_BAD_URL_RE.search(title or ''):
        return None

    hay_raw = f"{title or ''} {url_str} {page_url or ''}".lower()
    hay_compact = re.sub(r'[^a-z0-9]', '', hay_raw)
    aliases = _build_component_aliases(name)

    alias_matched = False
    exact_matched = False
    for idx, al in enumerate(aliases):
        al_compact = re.sub(r'[^a-z0-9]', '', al)
        if not al_compact:
            continue
        if al in hay_raw or al_compact in hay_compact:
            alias_matched = True
            if idx == 0:
                exact_matched = True
            break
    if not alias_matched:
        return None

    has_pinout = bool(re.search(r'pin[\s\-_]?out|pin[\s\-_]?diagram|pin[\s\-_]?config|pin[\s\-_]?desc|pin[\s\-_]?map|so-do-chan', hay_raw, re.I))
    has_diagram = bool(re.search(r'diagram|schematic|dip|package|chip|\bic\b|layout|gpio', hay_raw, re.I))
    if require_diagram and not has_pinout and not has_diagram:
        return None

    score = 50 if exact_matched else 35
    if has_pinout:
        score += 65
    if has_diagram:
        score += 25

    pkg_lo = str(pkg or '').lower()
    if re.search(r'\bdip\b', pkg_lo):
        if re.search(r'\bdip\b|dip[\-_]?\d+', hay_raw, re.I):
            score += 25
        if re.search(r'\b(smd|sop|soic|tssop|qfp)\b', hay_raw, re.I) and not re.search(r'\bdip\b', hay_raw, re.I):
            score -= 20
    elif re.search(r'\b(smd|sop|soic|tssop|qfp)\b', pkg_lo):
        if re.search(r'\b(smd|sop|soic|tssop|qfp)\b', hay_raw, re.I):
            score += 25
        if re.search(r'\bdip\b', hay_raw, re.I):
            score -= 20

    if _PINOUT_TRUSTED_DOMAINS_RE.search(f"{url_str} {page_url or ''}"):
        score += 20
    if _PINOUT_SHOP_NOISE_RE.search(f"{title or ''} {url_str} {page_url or ''}"):
        score -= 75
    return score


def _fetch_wp_site_pinouts(site, search_query, name, pkg='', require_diagram=False):
    try:
        r = requests.get(
            f"{site}/wp-json/wp/v2/media",
            params={'search': search_query, 'per_page': 5},
            headers=_PINOUT_HEADERS,
            timeout=4.5,
        )
        if not r.ok:
            return []
        data = r.json()
        if not isinstance(data, list):
            return []
        out = []
        for item in data:
            link = clean_image_url(item.get('source_url') or '')
            if not link or not re.search(r'\.(png|jpg|jpeg|webp|gif|svg)(?:\?|$)', link, re.I):
                continue
            sizes = (item.get('media_details') or {}).get('sizes') or {}
            thumb = clean_image_url(
                (sizes.get('medium') or {}).get('source_url')
                or (sizes.get('medium_large') or {}).get('source_url')
                or link
            )
            title = _clean_html_text((item.get('title') or {}).get('rendered') or item.get('alt_text') or name)
            page_url = clean_image_url(item.get('link') or '')
            score = _score_pinout_candidate(title, link, page_url, name, pkg, require_diagram)
            if score is not None:
                out.append({
                    'link': link,
                    'thumb': thumb,
                    'orig_link': link,
                    'title': title,
                    'score': score,
                    'source': re.sub(r'^https?://(?:www\.)?', '', site),
                })
        return out
    except Exception:
        return []


def _fetch_bing_pinouts(name, pkg=''):
    query = f"{name} {pkg} pinout diagram".strip()
    try:
        r = requests.get(
            'https://www.bing.com/images/search',
            params={'q': query, 'FORM': 'HDRSC2'},
            headers=_PINOUT_HEADERS,
            timeout=5.5,
        )
        if not r.ok:
            return []
        out = []
        for raw in re.findall(r'm="(\{[^"]+\})"', r.text):
            if len(out) >= 15:
                break
            try:
                data = json.loads(html.unescape(raw))
                turl = data.get('turl', '')
                murl = clean_image_url(data.get('murl', ''))
                purl = clean_image_url(data.get('purl', ''))
                title = _clean_html_text(data.get('t', name))
                score = _score_pinout_candidate(title, murl, purl, name, pkg, False)
                if score is None:
                    continue
                if turl and 'mm.bing.net' in turl:
                    base_turl = re.sub(r'&pid=.*', '', turl)
                    reliable_hd = f"{base_turl}&w=800&h=800&c=7&rs=1&p=0"
                    thumb = f"{base_turl}&w=200&h=200&c=7&rs=1&p=0"
                else:
                    reliable_hd = murl
                    thumb = turl or murl
                if reliable_hd.startswith('http'):
                    out.append({
                        'link': reliable_hd,
                        'thumb': thumb,
                        'orig_link': murl,
                        'title': title,
                        'score': score,
                        'source': 'bing',
                    })
            except Exception:
                continue
        return out
    except Exception:
        return []


def _fetch_wikimedia_pinouts(name, pkg=''):
    out = []
    for q in (f"{name} pinout", name):
        try:
            r = requests.get(
                'https://commons.wikimedia.org/w/api.php',
                params={
                    'action': 'query',
                    'generator': 'search',
                    'gsrsearch': q,
                    'gsrnamespace': 6,
                    'gsrlimit': 6,
                    'prop': 'imageinfo',
                    'iiprop': 'url|thumburl',
                    'iiurlwidth': 800,
                    'format': 'json',
                },
                headers=_PINOUT_HEADERS,
                timeout=5,
            )
            if not r.ok:
                continue
            pages = (r.json().get('query') or {}).get('pages') or {}
            for _, p in pages.items():
                info_list = p.get('imageinfo') or []
                if not info_list:
                    continue
                info = info_list[0]
                img_url = clean_image_url(info.get('thumburl') or info.get('url') or '')
                orig = clean_image_url(info.get('url') or img_url)
                title = re.sub(r'^File:', '', _clean_html_text(p.get('title', name)), flags=re.I)
                score = _score_pinout_candidate(title, orig, '', name, pkg, q == name)
                if score is not None and img_url:
                    out.append({
                        'link': img_url,
                        'thumb': img_url,
                        'orig_link': orig,
                        'title': title,
                        'score': score,
                        'source': 'wikimedia',
                    })
            if out:
                break
        except Exception:
            pass
    return out


def _find_best_jlcpcb_components(name, pkg=''):
    try:
        r = requests.post(
            'https://jlcpcb.com/api/overseas-pcb-order/v1/shoppingCart/smtGood/selectSmtComponentList',
            headers={**_PINOUT_HEADERS, 'Content-Type': 'application/json'},
            json={'keyword': str(name or '').strip(), 'pageSize': 8, 'currentPage': 1},
            timeout=7.5,
        )
        if not r.ok:
            return []
        items = ((r.json().get('data') or {}).get('componentPageInfo') or {}).get('list') or []
        aliases = _build_component_aliases(name)
        pkg_lo = str(pkg or '').lower()
        cands = []
        for it in items:
            lcsc = str(it.get('componentCode') or '').strip().upper()
            if not lcsc:
                continue
            model = _clean_html_text(it.get('componentModelEn') or '')
            brand = _clean_html_text(it.get('componentBrandEn') or '')
            pkg_spec = _clean_html_text(it.get('componentSpecificationEn') or '')
            m_compact = re.sub(r'[^a-z0-9]', '', model.lower())
            if not any(re.sub(r'[^a-z0-9]', '', al) in m_compact for al in aliases if re.sub(r'[^a-z0-9]', '', al)):
                continue
            score = 80
            if aliases and m_compact == re.sub(r'[^a-z0-9]', '', aliases[0]):
                score += 30
            if _MAJOR_SEMI_BRANDS_RE.search(brand):
                score += 30
            pkg_target = f"{pkg_spec} {model}"
            if re.search(r'\bdip\b', pkg_lo):
                if re.search(r'\bdip\b', pkg_target, re.I):
                    score += 45
                elif re.search(r'\b(so|sop|soic|tssop|qfn)\b', pkg_target, re.I):
                    score -= 25
            if re.search(r'\b(smd|sop|soic)\b', pkg_lo):
                if re.search(r'\b(so|sop|soic|tssop)\b', pkg_target, re.I):
                    score += 45
                elif re.search(r'\bdip\b', pkg_target, re.I):
                    score -= 25
            cands.append({'lcsc': lcsc, 'model': model, 'brand': brand, 'pkgSpec': pkg_spec, 'score': score})
        return sorted(cands, key=lambda x: x['score'], reverse=True)[:3]
    except Exception:
        return []


_EASYEDA_PIN_CACHE = {}


def _fetch_easyeda_pins(lcsc_code):
    code = str(lcsc_code or '').strip().upper()
    if not re.match(r'^C\d+$', code):
        return None
    if code in _EASYEDA_PIN_CACHE:
        return _EASYEDA_PIN_CACHE[code]
    try:
        r = requests.get(
            f"https://easyeda.com/api/products/{code}/components?version=6.4.19.5",
            headers=_PINOUT_HEADERS,
            timeout=7.5,
        )
        if not r.ok:
            return None
        res = r.json().get('result') or {}
        shapes = (res.get('dataStr') or {}).get('shape') or []
        if not isinstance(shapes, list):
            return None
        pin_map = {}
        for s in shapes:
            if not isinstance(s, str) or not s.startswith('P~'):
                continue
            segs = s.split('^^')
            s0 = segs[0].split('~') if len(segs) > 0 else []
            s3 = segs[3].split('~') if len(segs) > 3 else []
            s4 = segs[4].split('~') if len(segs) > 4 else []
            num = _clean_html_text(s0[3] if len(s0) > 3 else (s4[4] if len(s4) > 4 else ''))
            pname = _clean_html_text((s3[4] if len(s3) > 4 else '') or num)
            if num and num not in pin_map:
                pin_map[num] = {'num': num, 'name': pname or f"PIN{num}"}
        if len(pin_map) < 2:
            return None
        pins = list(pin_map.values())
        if all(p['num'].isdigit() for p in pins):
            pins.sort(key=lambda p: int(p['num']))
        result = {'title': _clean_html_text(res.get('title') or code), 'pins': pins}
        _EASYEDA_PIN_CACHE[code] = result
        return result
    except Exception:
        return None


def _classify_pin_role_colors(pin_name=''):
    u = str(pin_name or '').upper().strip()
    if re.match(r'^(VCC|VDD|V\+|VL|AVCC|PVCC|VIN|VBUS|3V3|5V|VS)$', u) or re.match(r'^V(CC|DD)', u):
        return '#fee2e2', '#ef4444', '#991b1b'
    if re.match(r'^(GND|VSS|V-|VEE|AGND|PGND|DGND|COM)$', u) or re.match(r'^(GND|VSS)', u):
        return '#e2e8f0', '#475569', '#0f172a'
    if re.match(r'^(NC|DNC|N\.C\.)$', u):
        return '#f1f5f9', '#94a3b8', '#64748b'
    if re.search(r'CLK|SHCP|STCP|OE|MR|RST|EN|CS|IN\d*|TRIG|THRES|CONT|SET|RESET|SEL|A\d+$', u):
        return '#e0f2fe', '#0284c7', '#075985'
    return '#d1fae5', '#059669', '#065f46'


def _render_ic_pinout_svg(title, pkg_spec, lcsc, pins):
    w = 640
    n = len(pins)
    all_seq = n >= 4 and n <= 40 and n % 2 == 0 and all(p['num'] == str(idx + 1) for idx, p in enumerate(pins))
    esc = lambda s: html.escape(str(s or ''), quote=True)
    sub = f"{pkg_spec + ' • ' if pkg_spec else ''}{n}-Pin Top View{' • ' + lcsc if lcsc else ''}"
    header_svg = (
        f'<rect x="0" y="0" width="{w}" height="100%" rx="14" fill="#ffffff"/>'
        f'<text x="{w / 2}" y="30" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="18" font-weight="700" fill="#0f172a">{esc(title or "IC Pinout")}</text>'
        f'<text x="{w / 2}" y="50" text-anchor="middle" font-family="Consolas, monospace" font-size="12" fill="#475569">{esc(sub)}</text>'
    )
    if all_seq:
        half = n // 2
        row_h = 34
        body_top = 72
        body_h = half * row_h + 20
        h = body_top + body_h + 34
        body_w = 190
        body_x = (w - body_w) // 2
        rows_svg = []
        for i in range(half):
            lp = pins[i]
            rp = pins[n - 1 - i]
            cy = body_top + 26 + i * row_h
            l_bg, l_bd, l_tx = _classify_pin_role_colors(lp['name'])
            r_bg, r_bd, r_tx = _classify_pin_role_colors(rp['name'])
            lt = lp['name'][:13] + '…' if len(lp['name']) > 14 else lp['name']
            rt = rp['name'][:13] + '…' if len(rp['name']) > 14 else rp['name']
            rows_svg.append(
                f'<rect x="{body_x - 24}" y="{cy - 6}" width="24" height="12" rx="2" fill="#94a3b8"/>'
                f'<text x="{body_x + 16}" y="{cy + 4}" text-anchor="start" font-family="Consolas, monospace" font-size="12" font-weight="700" fill="#e2e8f0">{esc(lp["num"])}</text>'
                f'<rect x="{body_x - 186}" y="{cy - 12}" width="154" height="24" rx="6" fill="{l_bg}" stroke="{l_bd}" stroke-width="1.4"/>'
                f'<text x="{body_x - 109}" y="{cy + 4}" text-anchor="middle" font-family="Consolas, monospace" font-size="12.5" font-weight="700" fill="{l_tx}">{esc(lt)}</text>'
                f'<rect x="{body_x + body_w}" y="{cy - 6}" width="24" height="12" rx="2" fill="#94a3b8"/>'
                f'<text x="{body_x + body_w - 16}" y="{cy + 4}" text-anchor="end" font-family="Consolas, monospace" font-size="12" font-weight="700" fill="#e2e8f0">{esc(rp["num"])}</text>'
                f'<rect x="{body_x + body_w + 32}" y="{cy - 12}" width="154" height="24" rx="6" fill="{r_bg}" stroke="{r_bd}" stroke-width="1.4"/>'
                f'<text x="{body_x + body_w + 109}" y="{cy + 4}" text-anchor="middle" font-family="Consolas, monospace" font-size="12.5" font-weight="700" fill="{r_tx}">{esc(rt)}</text>'
            )
        return (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">'
            f'{header_svg}'
            f'<rect x="{body_x}" y="{body_top}" width="{body_w}" height="{body_h}" rx="10" fill="#1e293b" stroke="#0f172a" stroke-width="2"/>'
            f'<path d="M {w / 2 - 18} {body_top} A 18 14 0 0 0 {w / 2 + 18} {body_top}" fill="#ffffff" stroke="#0f172a" stroke-width="1.5"/>'
            f'<circle cx="{body_x + 18}" cy="{body_top + 14}" r="4.5" fill="#f8fafc"/>'
            f'<text x="{w / 2}" y="{body_top + body_h / 2 + 4}" text-anchor="middle" font-family="Consolas, monospace" font-size="13" font-weight="700" fill="#64748b">{esc((title or "")[:14])}</text>'
            f'{"".join(rows_svg)}'
            f'<text x="{w / 2}" y="{h - 10}" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="10.5" fill="#64748b">Generated from EasyEDA / LCSC Official Symbol • EE Lab Inventory</text>'
            f'</svg>'
        )

    shown = pins[:64]
    cols = 1 if n <= 6 else 2
    rows = (len(shown) + cols - 1) // cols
    start_y = 72
    h = start_y + rows * 30 + 34
    cells = []
    for i, p in enumerate(shown):
        col_i = i % cols
        row_i = i // cols
        x = 150 if cols == 1 else (36 if col_i == 0 else 330)
        cw = 340 if cols == 1 else 274
        y = start_y + row_i * 30
        bg, bd, tx = _classify_pin_role_colors(p['name'])
        cells.append(
            f'<rect x="{x}" y="{y}" width="{cw}" height="24" rx="6" fill="{bg}" stroke="{bd}" stroke-width="1.3"/>'
            f'<text x="{x + 12}" y="{y + 16}" font-family="Consolas, monospace" font-size="12" font-weight="700" fill="#0f172a">#{esc(p["num"])}</text>'
            f'<text x="{x + 70}" y="{y + 16}" font-family="Consolas, monospace" font-size="12" font-weight="700" fill="{tx}">{esc(p["name"][:22])}</text>'
        )
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">'
        f'{header_svg}{"".join(cells)}'
        f'<text x="{w / 2}" y="{h - 10}" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="10.5" fill="#64748b">Generated from EasyEDA / LCSC Official Symbol • EE Lab Inventory</text>'
        f'</svg>'
    )


def _fetch_easyeda_pinout_item(name, pkg='', base_origin=''):
    if not base_origin:
        return None
    for cand in _find_best_jlcpcb_components(name, pkg)[:2]:
        sym = _fetch_easyeda_pins(cand['lcsc'])
        if sym and len(sym['pins']) >= 2:
            model_name = cand['model'] or name
            pkg_spec = cand['pkgSpec'] or pkg
            svg_url = (
                f"{base_origin}/api/pinout-svg?lcsc={urllib.parse.quote(cand['lcsc'])}"
                f"&name={urllib.parse.quote(model_name)}&pkg={urllib.parse.quote(pkg_spec)}"
            )
            return {
                'link': svg_url,
                'thumb': svg_url,
                'orig_link': svg_url,
                'title': f"{model_name} Pinout Diagram ({pkg_spec or str(len(sym['pins'])) + '-Pin'} • EasyEDA)",
                'source': 'easyeda-svg',
                'score': 142,
            }
    return None


def search_pinout_images(name, pkg='', base_origin=''):
    clean_name = str(name or '').strip()
    if not clean_name:
        return []

    merged = []
    with ThreadPoolExecutor(max_workers=10) as ex:
        futs = [
            ex.submit(_fetch_wp_site_pinouts, site, f"{clean_name} pinout", clean_name, pkg, False)
            for site in _PINOUT_WP_SITES
        ]
        futs.append(ex.submit(_fetch_bing_pinouts, clean_name, pkg))
        futs.append(ex.submit(_fetch_wikimedia_pinouts, clean_name, pkg))
        futs.append(ex.submit(_fetch_easyeda_pinout_item, clean_name, pkg, base_origin))
        for fut in futs:
            try:
                res = fut.result()
                if isinstance(res, list):
                    merged.extend(res)
                elif isinstance(res, dict) and res.get('link'):
                    merged.append(res)
            except Exception:
                pass

    if not merged:
        with ThreadPoolExecutor(max_workers=3) as ex:
            futs2 = [
                ex.submit(_fetch_wp_site_pinouts, site, clean_name, clean_name, pkg, True)
                for site in _PINOUT_WP_SITES[:3]
            ]
            for fut in futs2:
                try:
                    merged.extend(fut.result())
                except Exception:
                    pass

    dedup = {}
    for item in merged:
        key = (item.get('orig_link') or item['link']).split('?')[0].lower()
        if key not in dedup or item['score'] > dedup[key]['score']:
            dedup[key] = item

    sorted_items = sorted(dedup.values(), key=lambda x: x['score'], reverse=True)
    ranked = sorted_items[:6]
    easy_svg = next((it for it in sorted_items if it.get('source') == 'easyeda-svg'), None)
    if easy_svg and not any(it.get('source') == 'easyeda-svg' for it in ranked):
        ranked[-1] = easy_svg
    return [
        {k: it[k] for k in ('link', 'thumb', 'orig_link', 'title', 'source')}
        for it in ranked
    ]


# ================= 1.2 TIM DATASHEET PDF CHINH HANG =================
def _search_ti_direct_pdf(name):
    compact = re.sub(r'[^a-z0-9]', '', str(name or '').lower())
    no_prefix = re.sub(r'^(sn|mc|hd|dm|tc)(?=74|40|45)', '', compact)
    aliases = _build_component_aliases(name)
    slugs = []
    for s in (compact, no_prefix, f"sn{no_prefix}", aliases[-1] if aliases else ''):
        if len(s) >= 3 and s not in slugs:
            slugs.append(s)

    out = []
    for slug in slugs[:3]:
        target = f"https://www.ti.com/lit/ds/symlink/{slug}.pdf"
        try:
            r = requests.head(target, headers=_PINOUT_HEADERS, allow_redirects=True, timeout=4)
            if r.ok and 'pdf' in (r.headers.get('content-type') or '').lower():
                out.append({
                    'url': r.url or target,
                    'title': f"{slug.upper()} Official Datasheet (Texas Instruments)",
                    'brand': 'Texas Instruments',
                    'model': slug.upper(),
                    'package': '',
                    'source': 'ti.com',
                    'score': 160,
                })
        except Exception:
            pass
    return out


def _search_espressif_pdf(name):
    if not re.match(r'^esp(?:32|8266)', str(name or '').strip(), re.I):
        return []
    slug = re.sub(r'[^a-z0-9]+', '-', str(name or '').strip().lower()).strip('-')
    urls = list(dict.fromkeys([
        f"https://www.espressif.com/sites/default/files/documentation/{slug.replace('-', '_')}_datasheet_en.pdf",
        f"https://www.espressif.com/sites/default/files/documentation/{slug}_datasheet_en.pdf",
    ]))
    out = []
    for u in urls:
        try:
            r = requests.head(u, headers=_PINOUT_HEADERS, allow_redirects=True, timeout=4)
            if r.ok and 'pdf' in (r.headers.get('content-type') or '').lower():
                out.append({
                    'url': r.url or u,
                    'title': f"{name.upper()} Official Datasheet (Espressif)",
                    'brand': 'Espressif Systems',
                    'model': name.upper(),
                    'package': '',
                    'source': 'espressif.com',
                    'score': 165,
                })
        except Exception:
            pass
    return out


def _search_jlcpcb_datasheets(name, pkg=''):
    try:
        r = requests.post(
            'https://jlcpcb.com/api/overseas-pcb-order/v1/shoppingCart/smtGood/selectSmtComponentList',
            headers={**_PINOUT_HEADERS, 'Content-Type': 'application/json'},
            json={'keyword': str(name or '').strip(), 'pageSize': 8, 'currentPage': 1},
            timeout=6,
        )
        if not r.ok:
            return []
        items = ((r.json().get('data') or {}).get('componentPageInfo') or {}).get('list') or []
        aliases = _build_component_aliases(name)
        pkg_lo = str(pkg or '').lower()
        out = []
        for it in items:
            pdf_url = clean_image_url(it.get('dataManualUrl') or it.get('dataManualOfficialLink') or '')
            if not pdf_url or not pdf_url.startswith('http'):
                continue
            model = _clean_html_text(it.get('componentModelEn') or '')
            brand = _clean_html_text(it.get('componentBrandEn') or '')
            pkg_spec = _clean_html_text(it.get('componentSpecificationEn') or '')
            m_compact = re.sub(r'[^a-z0-9]', '', model.lower())

            if not any(re.sub(r'[^a-z0-9]', '', al) in m_compact for al in aliases if re.sub(r'[^a-z0-9]', '', al)):
                continue

            score = 80
            if aliases and m_compact == re.sub(r'[^a-z0-9]', '', aliases[0]):
                score += 35
            if _MAJOR_SEMI_BRANDS_RE.search(brand):
                score += 30
            if re.search(r'\.pdf(?:\?|$)', pdf_url, re.I):
                score += 15
            if re.search(r'\bdip\b', pkg_lo) and re.search(r'\bdip\b', f"{pkg_spec} {model}", re.I):
                score += 20
            if re.search(r'\b(smd|sop|soic)\b', pkg_lo) and re.search(r'\b(so|sop|soic)\b', f"{pkg_spec} {model}", re.I):
                score += 20

            out.append({
                'url': pdf_url,
                'title': f"{model or name}{f' — {brand}' if brand else ''}{f' ({pkg_spec})' if pkg_spec else ''}",
                'brand': brand,
                'model': model,
                'package': pkg_spec,
                'source': 'lcsc/jlcpcb',
                'score': score,
            })
        return out
    except Exception:
        return []


def search_datasheet_pdfs(name, pkg=''):
    clean_name = str(name or '').strip()
    if not clean_name:
        return {'ok': False, 'best': None, 'items': []}

    merged = []
    with ThreadPoolExecutor(max_workers=3) as ex:
        f1 = ex.submit(_search_ti_direct_pdf, clean_name)
        f2 = ex.submit(_search_espressif_pdf, clean_name)
        f3 = ex.submit(_search_jlcpcb_datasheets, clean_name, pkg)
        for fut in (f1, f2, f3):
            try:
                merged.extend(fut.result())
            except Exception:
                pass

    w74 = lookup_wiki_7400(clean_name)
    if w74 and w74.get('datasheet'):
        merged.append({
            'url': w74['datasheet'],
            'title': f"{clean_name} Datasheet (Wikipedia 7400)",
            'brand': '',
            'model': clean_name,
            'package': '',
            'source': 'wiki_7400',
            'score': 90,
        })

    dedup = {}
    for it in merged:
        key = it['url'].split('#')[0].lower()
        if key not in dedup or it['score'] > dedup[key]['score']:
            dedup[key] = it

    items = [
        {k: it[k] for k in ('url', 'title', 'brand', 'model', 'package', 'source')}
        for it in sorted(dedup.values(), key=lambda x: x['score'], reverse=True)[:5]
    ]
    return {'ok': len(items) > 0, 'best': items[0] if items else None, 'items': items}

# ================= 1.5 TRA CUU WIKIPEDIA TIENG VIET LOAT 7400 =================
WIKI_7400_CACHE_FILE = os.path.join(SCRIPT_DIR, 'wiki_7400_cache.json')
WIKI_7400_DATA = {}

def fetch_wiki_7400_from_web():
    """Cao bang danh sach IC loat 7400 truc tiep tu https://vi.wikipedia.org/wiki/Danh_sách_loạt_7400"""
    global WIKI_7400_DATA
    url = 'https://vi.wikipedia.org/wiki/Danh_s%C3%A1ch_lo%E1%BA%A1t_7400'
    headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept-Language': 'vi,en-US;q=0.9,en;q=0.8'
    }
    try:
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=10) as resp:
            html_text = resp.read().decode('utf-8', errors='ignore')
        
        pos = html_text.rfind('Danh_sách_IC')
        if pos == -1:
            pos = html_text.find('wikitable')
        if pos != -1:
            table_end = html_text.find('</table>', pos)
            table_html = html_text[pos:table_end] if table_end != -1 else html_text[pos:]
            rows = re.findall(r'<tr[^>]*>(.*?)</tr>', table_html, re.DOTALL)
            parsed = {}
            for r in rows:
                tds = re.findall(r'<td[^>]*>(.*?)</td>', r, re.DOTALL)
                if len(tds) >= 3:
                    code_raw = re.sub(r'<[^>]+>', '', tds[0]).strip()
                    count_raw = re.sub(r'<[^>]+>', '', tds[1]).strip()
                    desc_raw = re.sub(r'<[^>]+>', '', tds[2]).strip()
                    desc_clean = re.sub(r'\s+', ' ', desc_raw).strip()
                    ds_link = ''
                    if len(tds) >= 4:
                        m = re.search(r'href="(https?://[^"]+)"', tds[3])
                        if m:
                            ds_link = m.group(1)
                    if code_raw:
                        parsed[code_raw] = {
                            'desc': desc_clean,
                            'count': count_raw,
                            'datasheet': ds_link
                        }
            if parsed:
                WIKI_7400_DATA = parsed
                try:
                    with open(WIKI_7400_CACHE_FILE, 'w', encoding='utf-8') as f:
                        json.dump(parsed, f, ensure_ascii=False, indent=2)
                    print(f"[+] Da cap nhat thanh cong {len(parsed)} IC tu Wikipedia Loat 7400 Tieng Viet")
                except Exception as e:
                    print(f"[!] Loi luu cache wiki 7400: {e}")
                return parsed
    except Exception as e:
        print(f"[!] Khong the cao Wikipedia Loat 7400 tu web: {e}")
    return WIKI_7400_DATA

def load_wiki_7400_cache():
    global WIKI_7400_DATA
    if os.path.exists(WIKI_7400_CACHE_FILE):
        try:
            with open(WIKI_7400_CACHE_FILE, 'r', encoding='utf-8') as f:
                WIKI_7400_DATA = json.load(f)
            print(f"[+] Da tai {len(WIKI_7400_DATA)} IC tu cache Wikipedia Loat 7400")
            return
        except Exception:
            pass
    fetch_wiki_7400_from_web()

def normalize_74_candidates(raw_name):
    """
    Trich xuat cac ma ung vien tra cuu tren Wikipedia loat 7400 tu ten IC hoac so duoi
    VD: '74HC595' -> ['74595', '595']
        'SN74LS138N' -> ['74138', '138']
        '74HC04' -> ['7404', '04', '4']
        '595' -> ['74595', '595']
    """
    if not raw_name:
        return []
    clean = str(raw_name).strip().upper()
    clean = re.sub(r'\(.*?\)|\[.*?\]', '', clean)
    clean = re.sub(r'\b(DIP|SOP|SOIC|TSSOP|QFP|PDIP|CDIP)[\s\-_0-9]*\b', '', clean, flags=re.I)
    clean = re.sub(r'[\s\-_]', '', clean)
    stripped = re.sub(r'^(SN|MC|HD|DM|TC|HCF|HEF|MM|TI|GD|KS|UT|CD)', '', clean)

    candidates = []
    m = re.match(r'^(?:74|54)([A-Z]{0,4})?(\d{1,2}[A-Z]{1,2}\d{2,4}|\d{2,4})([A-Z]*)$', stripped)
    if m:
        num_part = m.group(2)
        candidates.append(f"74{num_part}")
        candidates.append(num_part)
        if len(num_part) == 1:
            candidates.append(f"740{num_part}")
        elif len(num_part) >= 3 and num_part.startswith('0'):
            candidates.append(f"74{num_part.lstrip('0')}")

    candidates.append(stripped)
    if not stripped.startswith('74'):
        candidates.append(f"74{stripped}")
        if len(stripped) == 1:
            candidates.append(f"740{stripped}")

    unique = []
    for c in candidates:
        if c and c not in unique:
            unique.append(c)
    return unique

def lookup_wiki_7400(name):
    if not WIKI_7400_DATA:
        load_wiki_7400_cache()
    candidates = normalize_74_candidates(name)
    for cand in candidates:
        if cand in WIKI_7400_DATA:
            res = dict(WIKI_7400_DATA[cand])
            res['code'] = cand
            return res
    return None

load_wiki_7400_cache()

# ================= 2. FLASK API ENDPOINTS =================
def _invalidate_bedlight_host_cache():
    with _bl_host_lock:
        _bl_host_cache['raw'] = None
        _bl_host_cache['url'] = None
        _bl_host_cache['ts'] = 0.0

def get_bedlight_raw_host():
    cfg = load_tunnel_config()
    raw = str(cfg.get('bedlightHost', '') or '').strip()
    return raw if raw else DEFAULT_BEDLIGHT_HOST

def get_bedlight_base_url():
    raw = get_bedlight_raw_host()
    now = time.monotonic()
    with _bl_host_lock:
        if _bl_host_cache['raw'] == raw and _bl_host_cache['url'] and (now - _bl_host_cache['ts'] < 30.0):
            return _bl_host_cache['url']

    normalized = raw.rstrip('/')
    if not normalized.startswith('http://') and not normalized.startswith('https://'):
        normalized = 'http://' + normalized

    parsed = urllib.parse.urlparse(normalized)
    host = parsed.hostname or DEFAULT_BEDLIGHT_HOST
    port = parsed.port
    scheme = parsed.scheme or 'http'

    resolved_host = host
    if host.endswith('.local'):
        try:
            resolved_host = socket.gethostbyname(host)
        except Exception:
            if host.lower() == DEFAULT_BEDLIGHT_HOST:
                resolved_host = DEFAULT_BEDLIGHT_FALLBACK_IP

    netloc = f"{resolved_host}:{port}" if port else resolved_host
    resolved_url = f"{scheme}://{netloc}"
    with _bl_host_lock:
        _bl_host_cache['raw'] = raw
        _bl_host_cache['url'] = resolved_url
        _bl_host_cache['ts'] = now
    return resolved_url

def _broadcast_bedlight_status(text):
    if not text:
        return
    with _bl_sse_lock:
        clients = list(_bl_sse_clients)
    for q in clients:
        try:
            if q.full():
                try:
                    q.get_nowait()
                except queue.Empty:
                    pass
            q.put_nowait(text)
        except Exception:
            pass

def _bedlight_sse_worker():
    global _bl_last_status_text
    while True:
        with _bl_sse_lock:
            has_clients = len(_bl_sse_clients) > 0
        if not has_clients:
            _bl_wake_event.wait(timeout=2.0)
            _bl_wake_event.clear()
            continue

        try:
            base = get_bedlight_base_url()
            r = bedlight_session.get(f"{base}/api/status", timeout=2.5)
            if r.status_code == 200 and r.text:
                if r.text != _bl_last_status_text or _bl_wake_event.is_set():
                    _bl_last_status_text = r.text
                    _broadcast_bedlight_status(r.text)
        except Exception:
            _invalidate_bedlight_host_cache()

        _bl_wake_event.wait(timeout=0.75)
        _bl_wake_event.clear()

def _ensure_bedlight_sse_worker():
    global _bl_worker_started
    with _bl_sse_lock:
        if not _bl_worker_started:
            t = threading.Thread(target=_bedlight_sse_worker, daemon=True)
            t.start()
            _bl_worker_started = True

def _notify_bedlight_change():
    _bl_wake_event.set()

@app.route('/health')
def health():
    return jsonify({
        'status': 'ok',
        'message': 'EE Lab Pinout Server is running',
        'port': 5000,
        'tunnelUrl': CURRENT_TUNNEL_URL,
        'localIp': get_local_ip(),
        'bedlightHost': get_bedlight_raw_host(),
        'bedlightUrl': get_bedlight_base_url()
    })

@app.route('/api/bedlight/config', methods=['GET', 'POST'])
def handle_bedlight_config():
    if request.method == 'POST':
        data = request.get_json(silent=True) or {}
        cfg = load_tunnel_config()
        host_val = str(data.get('bedlightHost', '') or '').strip()
        if host_val:
            cfg['bedlightHost'] = host_val
        else:
            cfg.pop('bedlightHost', None)
        try:
            with open(TUNNEL_CONFIG_FILE, 'w', encoding='utf-8') as f:
                json.dump(cfg, f, indent=2)
            _invalidate_bedlight_host_cache()
            return jsonify({
                'ok': True,
                'bedlightHost': get_bedlight_raw_host(),
                'bedlightUrl': get_bedlight_base_url()
            })
        except Exception as e:
            return jsonify({'ok': False, 'error': str(e)}), 500
    return jsonify({
        'ok': True,
        'bedlightHost': get_bedlight_raw_host(),
        'bedlightUrl': get_bedlight_base_url()
    })

@app.route('/api/bedlight/stream')
def stream_bedlight_status():
    _ensure_bedlight_sse_worker()
    q = queue.Queue(maxsize=4)
    with _bl_sse_lock:
        _bl_sse_clients.add(q)

    def gen():
        global _bl_last_status_text
        try:
            initial = _bl_last_status_text
            try:
                base = get_bedlight_base_url()
                r = bedlight_session.get(f"{base}/api/status", timeout=2.5)
                if r.status_code == 200 and r.text:
                    initial = r.text
                    _bl_last_status_text = initial
            except Exception:
                pass

            if initial:
                yield f"data: {initial}\n\n"
            else:
                yield "event: ping\ndata: {}\n\n"

            while True:
                try:
                    msg = q.get(timeout=15.0)
                    yield f"data: {msg}\n\n"
                except queue.Empty:
                    yield ": keepalive\n\n"
        finally:
            with _bl_sse_lock:
                _bl_sse_clients.discard(q)

    return Response(
        stream_with_context(gen()),
        mimetype='text/event-stream',
        headers={
            'Cache-Control': 'no-cache',
            'X-Accel-Buffering': 'no',
            'Connection': 'keep-alive'
        }
    )

@app.route('/api/bedlight/<path:subpath>', methods=['GET', 'POST'])
def proxy_bedlight_api(subpath):
    base = get_bedlight_base_url()
    target_url = f"{base}/api/{subpath}"
    qs = request.query_string.decode('utf-8', errors='ignore')
    if qs:
        target_url = f"{target_url}?{qs}"

    try:
        if request.method == 'POST':
            if subpath == 'gifs/upload' and request.files:
                file_obj = request.files.get('file') or next(iter(request.files.values()), None)
                if not file_obj:
                    return jsonify({'ok': False, 'error': 'Thieu file upload'}), 400
                file_obj.stream.seek(0)
                files = {'file': (file_obj.filename, file_obj.stream, file_obj.mimetype or 'image/gif')}
                resp = bedlight_session.post(target_url, files=files, timeout=60)
            elif subpath == 'ir/import' or request.is_json:
                raw_body = request.get_data()
                ctype = request.headers.get('Content-Type', 'application/json')
                resp = bedlight_session.post(
                    target_url,
                    data=raw_body,
                    headers={'Content-Type': ctype},
                    timeout=10
                )
            else:
                form_data = request.form.to_dict(flat=True)
                resp = bedlight_session.post(target_url, data=form_data, timeout=6)

            _notify_bedlight_change()
            if subpath in ('control', 'scene', 'sleeptimer', 'screen', 'settings', 'slots', 'ir/action', 'gifs/play'):
                threading.Timer(0.06, _notify_bedlight_change).start()

            return Response(
                resp.content,
                status=resp.status_code,
                content_type=resp.headers.get('Content-Type', 'application/json')
            )

        is_stream = subpath in ('gifs/raw', 'logs')
        resp = bedlight_session.get(target_url, timeout=12 if is_stream else 8, stream=is_stream)
        fwd_headers = {}
        for h in ('Content-Disposition', 'Cache-Control'):
            if h in resp.headers:
                fwd_headers[h] = resp.headers[h]

        if is_stream:
            def generate():
                try:
                    for chunk in resp.iter_content(chunk_size=4096):
                        if chunk:
                            yield chunk
                finally:
                    resp.close()

            return Response(
                stream_with_context(generate()),
                status=resp.status_code,
                content_type=resp.headers.get('Content-Type', 'application/octet-stream'),
                headers=fwd_headers
            )

        return Response(
            resp.content,
            status=resp.status_code,
            content_type=resp.headers.get('Content-Type', 'application/json'),
            headers=fwd_headers
        )
    except requests.RequestException as e:
        _invalidate_bedlight_host_cache()
        return jsonify({
            'ok': False,
            'error': 'Không kết nối được ESP32 Bedlight qua mạng LAN',
            'detail': str(e),
            'target': target_url
        }), 502

def _resolve_python_exe():
    exe = sys.executable or 'python'
    if exe.lower().endswith('pythonw.exe'):
        alt = exe[:-5] + '.exe'
        if os.path.isfile(alt):
            return alt
    return exe

def find_espota_script():
    candidates = [
        os.path.expanduser(r'~/.platformio/packages/framework-arduinoespressif32/tools/espota.py'),
    ]
    for c in candidates:
        if os.path.isfile(c):
            return c
    pkg_root = os.path.expanduser(r'~/.platformio/packages')
    if os.path.isdir(pkg_root):
        found = glob.glob(os.path.join(pkg_root, '**', 'espota.py'), recursive=True)
        if found:
            return found[0]
    return None

@app.route('/api/ota/targets', methods=['GET'])
def get_ota_targets():
    bl_parsed = urllib.parse.urlparse(get_bedlight_base_url())
    bl_ip = bl_parsed.hostname or DEFAULT_BEDLIGHT_FALLBACK_IP
    return jsonify({
        'ok': True,
        'espotaReady': bool(find_espota_script()),
        'targets': {
            'bedlight': bl_ip,
            'fft': DEFAULT_FFT_IP
        }
    })

@app.route('/api/ota/upload', methods=['POST'])
def handle_ota_upload():
    espota_path = find_espota_script()
    if not espota_path:
        return jsonify({'ok': False, 'error': 'Khong tim thay espota.py trong ~/.platformio/packages'}), 500

    file_obj = request.files.get('file') or (next(iter(request.files.values()), None) if request.files else None)
    if not file_obj or not file_obj.filename:
        return jsonify({'ok': False, 'error': 'Thieu tep firmware (.bin)'}), 400
    if not file_obj.filename.lower().endswith('.bin'):
        return jsonify({'ok': False, 'error': 'Chi ho tro dinh dang .bin'}), 400

    target = str(request.form.get('target', 'bedlight') or 'bedlight').strip().lower()
    if target == 'bedlight':
        target_ip = urllib.parse.urlparse(get_bedlight_base_url()).hostname or DEFAULT_BEDLIGHT_FALLBACK_IP
    elif target == 'fft':
        target_ip = DEFAULT_FFT_IP
    elif target == 'custom':
        target_ip = str(request.form.get('ip', '') or '').strip()
    else:
        return jsonify({'ok': False, 'error': f'Target khong hop le: {target}'}), 400

    if not target_ip or not re.match(r'^[a-zA-Z0-9.\-]+$', target_ip):
        return jsonify({'ok': False, 'error': 'Dia chi IP/Hostname muc tieu khong hop le'}), 400

    try:
        ota_port = int(request.form.get('port', 3232) or 3232)
    except Exception:
        ota_port = 3232

    tmp_path = None
    try:
        fd, tmp_path = tempfile.mkstemp(suffix='.bin', prefix='ee_ota_')
        os.close(fd)
        file_obj.save(tmp_path)
        size_bytes = os.path.getsize(tmp_path)
        if size_bytes <= 0 or size_bytes > 8 * 1024 * 1024:
            return jsonify({'ok': False, 'error': f'Kich thuoc firmware khong hop le ({size_bytes} bytes)'}), 400

        creationflags = getattr(subprocess, 'CREATE_NO_WINDOW', 0x08000000) if sys.platform == 'win32' else 0
        cmd = [_resolve_python_exe(), espota_path, '-i', target_ip, '-p', str(ota_port), '-f', tmp_path, '-r']
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=120, creationflags=creationflags)
        output = ((proc.stdout or '') + '\n' + (proc.stderr or '')).strip()
        ok = (proc.returncode == 0)
        return jsonify({
            'ok': ok,
            'target': target,
            'targetIp': target_ip,
            'port': ota_port,
            'sizeBytes': size_bytes,
            'returncode': proc.returncode,
            'output': output
        }), (200 if ok else 500)
    except subprocess.TimeoutExpired:
        return jsonify({'ok': False, 'targetIp': target_ip, 'error': 'Het thoi gian cho OTA (timeout 120s)'}), 504
    except Exception as e:
        return jsonify({'ok': False, 'targetIp': target_ip, 'error': str(e)}), 500
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except Exception:
                pass

@app.route('/api/tunnel')
def get_tunnel():
    return jsonify({
        'status': 'ok',
        'tunnelUrl': CURRENT_TUNNEL_URL,
        'localIp': get_local_ip(),
        'port': 5000
    })

@app.route('/api/tunnel/config', methods=['GET', 'POST'])
def handle_tunnel_config():
    global CURRENT_TUNNEL_URL
    if request.method == 'POST':
        data = request.get_json(silent=True) or {}
        try:
            cfg = load_tunnel_config()
            if 'fixedUrl' in data:
                furl = str(data.get('fixedUrl') or '').strip().rstrip('/')
                if furl:
                    cfg['fixedUrl'] = furl
                else:
                    cfg.pop('fixedUrl', None)
            if data.get('clearToken'):
                cfg.pop('cloudflareToken', None)
            elif 'cloudflareToken' in data:
                tok = str(data.get('cloudflareToken') or '').strip()
                if tok:
                    cfg['cloudflareToken'] = tok

            with open(TUNNEL_CONFIG_FILE, 'w', encoding='utf-8') as f:
                json.dump(cfg, f, indent=2)

            if cfg.get('fixedUrl'):
                CURRENT_TUNNEL_URL = cfg['fixedUrl']
                sync_tunnel_to_firebase(CURRENT_TUNNEL_URL)
                update_tray_menu()

            restart_tunnel_worker()
            mode = 'named' if cfg.get('cloudflareToken') else ('fixed' if cfg.get('fixedUrl') else 'quick')
            return jsonify({
                'status': 'ok',
                'ok': True,
                'mode': mode,
                'hasToken': bool(cfg.get('cloudflareToken')),
                'fixedUrl': cfg.get('fixedUrl', ''),
                'currentTunnelUrl': CURRENT_TUNNEL_URL
            })
        except Exception as e:
            return jsonify({'status': 'error', 'ok': False, 'message': str(e)}), 500
    else:
        cfg = load_tunnel_config()
        tok = str(cfg.get('cloudflareToken', '') or '').strip()
        mode = 'named' if tok else ('fixed' if cfg.get('fixedUrl') else 'quick')
        masked = f"{tok[:6]}...{tok[-4:]}" if len(tok) > 12 else ('***' if tok else '')
        return jsonify({
            'ok': True,
            'mode': mode,
            'fixedUrl': cfg.get('fixedUrl', ''),
            'hasToken': bool(tok),
            'tokenMasked': masked,
            'bedlightHost': cfg.get('bedlightHost', ''),
            'currentTunnelUrl': CURRENT_TUNNEL_URL
        })

@app.route('/api/pinout')
def get_pinout():
    name = request.args.get('name', '').strip()
    pkg = request.args.get('pkg', '').strip()
    if not name:
        return jsonify([])
    base_origin = request.host_url.rstrip('/')
    results = search_pinout_images(name, pkg, base_origin)
    return jsonify(results)


@app.route('/api/pinout-svg')
def get_pinout_svg():
    lcsc = request.args.get('lcsc', '').strip().upper()
    name = request.args.get('name', '').strip()
    pkg = request.args.get('pkg', '').strip()
    if not lcsc and name:
        cands = _find_best_jlcpcb_components(name, pkg)
        if cands:
            lcsc = cands[0]['lcsc']
            name = cands[0]['model'] or name
            pkg = cands[0]['pkgSpec'] or pkg
    sym = _fetch_easyeda_pins(lcsc) if lcsc else None
    if not sym:
        return Response('Pinout symbol not found', status=404)
    svg = _render_ic_pinout_svg(name or sym['title'], pkg, lcsc, sym['pins'])
    return Response(svg, mimetype='image/svg+xml', headers={'Cache-Control': 'public, max-age=86400'})


@app.route('/api/datasheet')
def get_datasheet():
    name = request.args.get('name', '').strip()
    pkg = request.args.get('pkg', '').strip()
    if not name:
        return jsonify({'ok': False, 'best': None, 'items': []})
    return jsonify(search_datasheet_pdfs(name, pkg))

@app.route('/api/wiki74')
def api_wiki_7400():
    q = request.args.get('name', '') or request.args.get('code', '')
    refresh = request.args.get('refresh', '') == '1'
    if refresh:
        data = fetch_wiki_7400_from_web()
        return jsonify({'status': 'ok', 'count': len(data)})
    if not q:
        return jsonify({'total': len(WIKI_7400_DATA), 'items': list(WIKI_7400_DATA.keys())[:50]})
    res = lookup_wiki_7400(q)
    if res:
        return jsonify({'found': True, **res})
    return jsonify({'found': False, 'message': 'Not found in Wikipedia 7400 list'})

@app.route('/api/desc')
def get_desc():
    name = request.args.get('name', '').strip()
    if not name:
        return jsonify({'desc': ''})
    
    # 0. TẦNG ƯU TIÊN 1: Tra cứu trực tiếp Wikipedia Tiếng Việt Loạt 7400 theo số đuôi (https://vi.wikipedia.org/wiki/Danh_sách_loạt_7400)
    w74 = lookup_wiki_7400(name)
    if w74 and w74.get('desc'):
        return jsonify({
            'desc': w74['desc'],
            'source': 'wiki_vi_7400',
            'code': w74.get('code', ''),
            'datasheet': w74.get('datasheet', ''),
            'count': w74.get('count', '')
        })

    headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
    }
    
    # 1. Thu Wikipedia Summary API
    for q_candidate in [name, re.sub(r'^(74|CD|SN74|MC74)[A-Z]+', r'\1', name), f"{name} integrated circuit"]:
        try:
            url = f"https://en.wikipedia.org/api/rest_v1/page/summary/{urllib.parse.quote(q_candidate)}"
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=4) as resp:
                data = json.loads(resp.read().decode('utf-8', errors='ignore'))
                extract = data.get('extract', '').strip()
                if extract:
                    # Lay cau dau tien
                    first_sent = extract.split('. ')[0].strip()
                    if first_sent and len(first_sent) < 180:
                        return jsonify({'desc': first_sent, 'source': 'wikipedia'})
        except Exception:
            pass

    # 2. Thu DuckDuckGo Instant Answer API
    try:
        ddg_url = f"https://api.duckduckgo.com/?q={urllib.parse.quote_plus(name + ' IC integrated circuit')}&format=json&no_html=1&skip_disambig=1"
        req = urllib.request.Request(ddg_url, headers=headers)
        with urllib.request.urlopen(req, timeout=4) as resp:
            data = json.loads(resp.read().decode('utf-8', errors='ignore'))
            abstract = data.get('AbstractText', '').strip() or data.get('Heading', '').strip()
            if abstract:
                first_sent = abstract.split('. ')[0].strip()
                return jsonify({'desc': first_sent, 'source': 'duckduckgo'})
    except Exception:
        pass

    return jsonify({'desc': '', 'source': 'none'})

# ================= 2.1 BỘ NHỚ CACHE & PROXY AI OVERVIEW (CHATGPT / LUNA 6.0) =================
AI_CACHE_FILE = os.path.join(SCRIPT_DIR, 'js', 'ai_cache.js')

def load_ai_cache_dict():
    """Doc du lieu cache tu file js/ai_cache.js"""
    if not os.path.exists(AI_CACHE_FILE):
        return {}
    try:
        with open(AI_CACHE_FILE, 'r', encoding='utf-8') as f:
            raw = f.read()
        m = re.search(r'const\s+AI_CACHE\s*=\s*(\{[\s\S]*?\});', raw)
        if m:
            return json.loads(m.group(1))
    except Exception as e:
        print(f"[!] Khong the doc ai_cache.js: {e}")
    return {}

def save_ai_cache_dict(cache_dict):
    """Ghi vinh vien du lieu cache vao file js/ai_cache.js"""
    try:
        os.makedirs(os.path.dirname(AI_CACHE_FILE), exist_ok=True)
        json_str = json.dumps(cache_dict, ensure_ascii=False, indent=2)
        content_to_write = f"""// =========================================================================\n// AI COMPONENT KNOWLEDGE CACHE (BỘ NHỚ LINH KIỆN ĐÃ TỪNG TRA CỨU AI)\n// Tự động lưu trữ vĩnh viễn trên máy - Tra cứu lại tốn 0 token, 0ms!\n// =========================================================================\n\nconst AI_CACHE = {json_str};\n\nif (typeof window !== 'undefined') {{\n  window.AI_CACHE = AI_CACHE;\n}}\n"""
        with open(AI_CACHE_FILE, 'w', encoding='utf-8') as f:
            f.write(content_to_write)
        print(f"[+] Da cap nhat ai_cache.js thanh cong ({len(cache_dict)} linh kien)")
        return True
    except Exception as e:
        print(f"[!] Loi ghi ai_cache.js: {e}")
        return False

def save_single_ai_cache_entry(name, data_item):
    if not name or not data_item:
        return
    clean_key = str(name).strip().upper()
    current = load_ai_cache_dict()
    current[clean_key] = {
        'name': data_item.get('name', clean_key).strip(),
        'desc': data_item.get('desc', '').strip(),
        'pkg': data_item.get('pkg', '').strip(),
        'cat': data_item.get('category', data_item.get('cat', '')).strip(),
        'subCat': data_item.get('subCategory', data_item.get('subCat', '')).strip(),
        'pinout': data_item.get('pinout', '').strip(),
        'savedAt': data_item.get('savedAt', '')
    }
    save_ai_cache_dict(current)

@app.route('/api/ai/cache', methods=['GET'])
def api_get_ai_cache():
    return jsonify(load_ai_cache_dict())

@app.route('/api/ai/cache/save', methods=['POST'])
def api_save_ai_cache():
    data = request.get_json(silent=True) or {}
    name = data.get('name', '').strip()
    if name:
        save_single_ai_cache_entry(name, data)
        return jsonify({'ok': True, 'saved': name})
    elif 'cache' in data and isinstance(data['cache'], dict):
        save_ai_cache_dict(data['cache'])
        return jsonify({'ok': True, 'count': len(data['cache'])})
    return jsonify({'ok': False, 'message': 'Thiếu dữ liệu cache'}), 400



@app.route('/api/ai/cache/delete', methods=['POST'])

def api_delete_ai_cache():

    data = request.get_json(silent=True) or {}

    name = data.get('name', '').strip()

    if not name:

        return jsonify({'ok': False, 'message': 'Thiếu tên linh kiện'}), 400

    clean_key = str(name).strip().upper()

    current = load_ai_cache_dict()

    deleted = False

    if clean_key in current:

        del current[clean_key]

        deleted = True

    alt_key = re.sub(r'[\s\-_]', '', clean_key)

    if alt_key in current:

        del current[alt_key]

        deleted = True

    if deleted:

        save_ai_cache_dict(current)

        return jsonify({'ok': True, 'deleted': clean_key})

    return jsonify({'ok': False, 'message': 'Không tìm thấy'}), 404



_GEMINI_ACTIVE_MODELS = [
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-4-hydrogen',
    'gemma-4-26b-a4b-it',
]
_GEMINI_DEPRECATED_RE = re.compile(r'^gemini-(?:1\.5|2\.0|2\.5)-', re.I)


def _normalize_gemini_model(raw_model=''):
    m = re.sub(r'^models/', '', str(raw_model or '').strip(), flags=re.I)
    if not m or _GEMINI_DEPRECATED_RE.match(m):
        return 'gemini-3.5-flash-lite'
    return m


def _get_gemini_candidate_models(preferred_model=''):
    primary = _normalize_gemini_model(preferred_model)
    out = []
    for m in [primary, *_GEMINI_ACTIVE_MODELS]:
        if m not in out:
            out.append(m)
    return out


def _ai_component_prompt(name):
    return f'Mã: "{name}". JSON: {{"desc":"<chức năng tiếng Việt <=60 ký tự>","pkg":"<kiểu chân>","cat":"<Logic IC|Analog / Op-Amp|MCU / Board|Cảm biến / Module|Công suất|Điện trở|Tụ điện|Diode / Transistor|Thụ động / Khác>","sub":"<nhóm con nếu có>"}}'


def _parse_ai_json_safe(raw_text=''):
    cleaned = re.sub(r'```json|```', '', str(raw_text or ''), flags=re.I).strip()
    m_json = re.search(r'(\{[\s\S]*\})', cleaned)
    if m_json:
        cleaned = m_json.group(1)
    return json.loads(cleaned)


def _extract_gemini_interaction_text(data):
    if not isinstance(data, dict):
        return ''
    steps = data.get('steps')
    if isinstance(steps, list):
        parts = []
        for step in steps:
            if isinstance(step, dict) and step.get('type') == 'model_output' and isinstance(step.get('content'), list):
                for item in step['content']:
                    if isinstance(item, dict) and item.get('type') == 'text' and isinstance(item.get('text'), str):
                        parts.append(item['text'])
        if parts:
            return '\n'.join(parts).strip()
    outputs = data.get('outputs')
    if isinstance(outputs, list):
        parts = [item['text'] for item in outputs if isinstance(item, dict) and item.get('type') == 'text' and isinstance(item.get('text'), str)]
        if parts:
            return '\n'.join(parts).strip()
    return ''


def _call_gemini_interactions(name, gemini_api_key, preferred_model=''):
    prompt = _ai_component_prompt(name)
    candidates = _get_gemini_candidate_models(preferred_model)
    last_err = ''
    rate_limited_models = []

    for model in candidates:
        is_gemma = bool(re.match(r'^gemma-', model, re.I))
        gen_cfg = {
            'temperature': 0.1,
            'max_output_tokens': 300,
        }
        if not is_gemma:
            gen_cfg['thinking_level'] = 'low' if 'hydrogen' in model.lower() else 'minimal'

        payload = {
            'model': model,
            'system_instruction': 'Kỹ sư điện tử. Trả JSON thuần túy, ngắn gọn tiếng Việt.',
            'input': prompt,
            'generation_config': gen_cfg,
            'store': False,
        }
        if not is_gemma:
            payload['response_format'] = {
                'type': 'text',
                'mime_type': 'application/json',
                'schema': {
                    'type': 'object',
                    'properties': {
                        'desc': {'type': 'string'},
                        'pkg': {'type': 'string'},
                        'cat': {'type': 'string'},
                        'sub': {'type': 'string'},
                    },
                    'required': ['desc', 'pkg', 'cat'],
                },
            }

        try:
            r = requests.post(
                'https://generativelanguage.googleapis.com/v1/interactions',
                headers={
                    'Content-Type': 'application/json',
                    'x-goog-api-key': gemini_api_key,
                },
                json=payload,
                timeout=25,
            )
            if r.ok:
                raw_text = _extract_gemini_interaction_text(r.json())
                parsed = _parse_ai_json_safe(raw_text)
                return {
                    'ok': True,
                    'desc': parsed.get('desc', ''),
                    'pkg': parsed.get('pkg', ''),
                    'category': parsed.get('cat', parsed.get('category', '')),
                    'subCategory': parsed.get('sub', parsed.get('subCategory', '')),
                    'modelUsed': model,
                    'cached': False,
                    'provider': 'gemini',
                    'rotatedFrom': model if model != candidates[0] else '',
                    'rateLimitedModels': rate_limited_models,
                }

            err_msg = f'HTTP {r.status_code}'
            try:
                err_msg = r.json().get('error', {}).get('message') or err_msg
            except Exception:
                if r.text:
                    err_msg = r.text[:220]
            last_err = f'{model}: {err_msg}'
            if r.status_code in (401, 403):
                return {'ok': False, 'message': f'Gemini API Key không hợp lệ ({err_msg})', 'rateLimitedModels': rate_limited_models}
            if r.status_code in (429, 503):
                rate_limited_models.append(model)
                continue
            if r.status_code in (400, 404):
                continue
        except Exception as e:
            last_err = f'{model}: {e}'

    return {
        'ok': False,
        'message': last_err or 'Tất cả model Gemini đang bận hoặc hết hạn mức',
        'rateLimitedModels': rate_limited_models,
    }


def _call_openai_overview(name, api_key, base_url, model):
    prompt = _ai_component_prompt(name)
    clean_base = (base_url or 'https://api.openai.com/v1').strip().rstrip('/')
    clean_model = (model or 'luna-6.0').strip() or 'luna-6.0'
    headers = {'Content-Type': 'application/json'}
    if api_key:
        headers['Authorization'] = f'Bearer {api_key}'
    r = requests.post(
        f'{clean_base}/chat/completions',
        headers=headers,
        json={
            'model': clean_model,
            'messages': [
                {'role': 'system', 'content': 'Kỹ sư điện tử. Trả JSON thuần túy.'},
                {'role': 'user', 'content': prompt},
            ],
            'temperature': 0.1,
            'max_tokens': 120,
        },
        timeout=35,
    )
    if not r.ok:
        msg = f'HTTP {r.status_code}'
        try:
            msg = r.json().get('error', {}).get('message') or msg
        except Exception:
            if r.text:
                msg = r.text[:220]
        return {'ok': False, 'message': msg, 'modelUsed': clean_model}

    raw_text = r.json().get('choices', [{}])[0].get('message', {}).get('content', '')
    parsed = _parse_ai_json_safe(raw_text)
    return {
        'ok': True,
        'desc': parsed.get('desc', ''),
        'pkg': parsed.get('pkg', ''),
        'category': parsed.get('cat', parsed.get('category', '')),
        'subCategory': parsed.get('sub', parsed.get('subCategory', '')),
        'modelUsed': clean_model,
        'cached': False,
        'provider': 'openai',
    }


@app.route('/api/ai/gemini-models', methods=['POST'])
def api_gemini_models():
    data = request.get_json(silent=True) or {}
    api_key = (data.get('apiKey') or '').strip()
    if not api_key:
        return jsonify({'ok': False, 'message': 'Thiếu Gemini API Key'}), 400
    try:
        r = requests.get(
            'https://generativelanguage.googleapis.com/v1/models?pageSize=100',
            headers={'x-goog-api-key': api_key},
            timeout=10,
        )
        if not r.ok:
            return jsonify({'ok': False, 'message': r.text[:220] or f'HTTP {r.status_code}'}), r.status_code
        models = []
        for m in r.json().get('models', []):
            mid = re.sub(r'^models/', '', str(m.get('name') or ''), flags=re.I)
            if mid and not _GEMINI_DEPRECATED_RE.match(mid) and re.match(r'^(gemini-[34]|gemma-[34])', mid, re.I) and not re.search(r'embedding|tts|image|omni|transcribe|live', mid, re.I):
                models.append(mid)
        return jsonify({'ok': True, 'models': models, 'recommended': _GEMINI_ACTIVE_MODELS})
    except Exception as e:
        return jsonify({'ok': False, 'message': str(e)}), 500


@app.route('/api/ai/overview', methods=['POST'])
def api_ai_overview():
    data = request.get_json(silent=True) or {}
    name = (data.get('name') or '').strip()
    skip_cache = bool(data.get('skipCache'))
    provider = (data.get('provider') or 'auto').strip().lower()
    gemini_key = (data.get('geminiApiKey') or '').strip()
    gemini_model = (data.get('geminiModel') or '').strip()
    openai_key = (data.get('openaiApiKey') or data.get('apiKey') or '').strip()

    if not name:
        return jsonify({'ok': False, 'message': 'Chưa có tên linh kiện'}), 400

    clean_key = name.upper()
    if not skip_cache:
        existing_cache = load_ai_cache_dict()
        if clean_key in existing_cache:
            c = existing_cache[clean_key]
            print(f"[+] Cache HIT cho {clean_key} (0 token)")
            return jsonify({
                'ok': True,
                'desc': c.get('desc', ''),
                'pkg': c.get('pkg', ''),
                'category': c.get('cat', ''),
                'subCategory': c.get('subCat', ''),
                'modelUsed': 'Bộ nhớ cache nội bộ (0 token)',
                'cached': True,
                'provider': 'cache',
            })

    try_gemini = provider in ('gemini', 'auto') and bool(gemini_key)
    try_openai = provider in ('openai', 'auto') and bool(openai_key)
    gemini_err = ''
    rate_limited_models = []

    if try_gemini:
        g_res = _call_gemini_interactions(name, gemini_key, gemini_model)
        rate_limited_models = g_res.get('rateLimitedModels') or []
        if g_res.get('ok'):
            if g_res.get('desc'):
                save_single_ai_cache_entry(name, g_res)
            return jsonify(g_res)
        gemini_err = g_res.get('message') or 'Gemini không phản hồi'
        if provider == 'gemini':
            return jsonify({'ok': False, 'message': gemini_err, 'rateLimitedModels': rate_limited_models}), 500
    elif provider == 'gemini':
        return jsonify({'ok': False, 'message': 'Chưa có Gemini API Key'}), 400

    if try_openai:
        try:
            o_res = _call_openai_overview(name, openai_key, data.get('baseUrl', ''), data.get('model', ''))
            if o_res.get('ok'):
                if gemini_err:
                    o_res['fallbackFrom'] = f'gemini ({gemini_err})'
                if rate_limited_models:
                    o_res['rateLimitedModels'] = rate_limited_models
                if o_res.get('desc'):
                    save_single_ai_cache_entry(name, o_res)
                return jsonify(o_res)
            msg = o_res.get('message') or 'ChatGPT/Luna lỗi'
            combined = f'Gemini lỗi ({gemini_err}) | ChatGPT/Luna lỗi ({msg})' if gemini_err else msg
            return jsonify({'ok': False, 'message': combined, 'rateLimitedModels': rate_limited_models}), 500
        except Exception as e:
            combined = f'Gemini lỗi ({gemini_err}) | ChatGPT/Luna lỗi ({e})' if gemini_err else str(e)
            return jsonify({'ok': False, 'message': combined, 'rateLimitedModels': rate_limited_models}), 500

    return jsonify({
        'ok': False,
        'message': gemini_err or 'Chưa cấu hình API Key cho Gemini hoặc ChatGPT/Luna',
        'rateLimitedModels': rate_limited_models,
    }), 400

# ================= 3. TIM KIEM SAN PHAM & GIA CHINH XAC 4 SHOP (TUYET NGA, HSHOP, CAKA, SHOPEE) =================
_MODULE_HINT_RE = re.compile(
    r'\b(module|board|kit|mach|esp32|esp8266|arduino|nano|uno|stm32|rp2040|sensor|oled|lcd|relay|dht|bme|bmp|mpu|hc-sr|ssd1306|ds18b20)\b',
    re.I,
)
_SHOP_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
}


def _clean_html_text(s=''):
    if not s:
        return ''
    txt = html.unescape(re.sub(r'<[^>]+>', ' ', str(s)))
    return re.sub(r'\s+', ' ', txt).strip()


def _strip_accents(s=''):
    s = str(s or '').replace('đ', 'd').replace('Đ', 'D')
    return ''.join(c for c in unicodedata.normalize('NFD', s) if unicodedata.category(c) != 'Mn')


def _parse_vnd_number(raw):
    if raw is None:
        return None
    if isinstance(raw, (int, float)):
        n = int(round(raw))
        return n if n > 0 else None
    s = str(raw).strip()
    if not s:
        return None
    m_dec = re.match(r'^(\d+)[.,](\d{1,2})$', s)
    if m_dec and int(m_dec.group(2)) == 0:
        n = int(m_dec.group(1))
        return n if n > 0 else None
    m = re.search(r'(\d{1,3}(?:[.,]\d{3})+|\d{3,})', s)
    if not m:
        return None
    digits = re.sub(r'[.,]', '', m.group(1))
    try:
        n = int(digits)
        return n if n > 0 else None
    except Exception:
        return None


def _format_vnd(num):
    n = _parse_vnd_number(num)
    if not n:
        return None
    return f"{n:,}".replace(',', '.') + '₫'


def _is_private_or_local_host(hostname=''):
    h = str(hostname or '').lower().strip('[]')
    if not h or h == 'localhost' or h.endswith('.local') or h.endswith('.internal'):
        return True
    if re.match(r'^(127\.|10\.|192\.168\.|0\.)', h):
        return True
    m172 = re.match(r'^172\.(\d+)\.', h)
    if m172 and 16 <= int(m172.group(1)) <= 31:
        return True
    if h == '::1' or h.startswith(('fe80:', 'fc', 'fd')):
        return True
    return False


def _get_friendly_shop_name(hostname=''):
    h = str(hostname or '').lower().lstrip('www.')
    if 'dientutuyetnga.com' in h:
        return 'Điện tử Tuyết Nga'
    if 'hshop.vn' in h:
        return 'HShop.vn'
    if 'caka.vn' in h:
        return 'Linh kiện Caka'
    if 'nshopvn.com' in h:
        return 'NShop'
    if 'thegioiic.com' in h:
        return 'TheGioiIC'
    if 'banlinhkien.com' in h:
        return 'Bán Linh Kiện'
    if 'shopee.vn' in h:
        return 'Shopee'
    return h or 'Shop ngoài'


def _parse_tuyetnga_cards(html_text):
    blocks = re.split(r'<div[^>]+class="[^"]*product-item[^"]*"', html_text, flags=re.I)[1:]
    cards = []
    seen = set()
    for raw in blocks:
        chunk = raw[:3500]
        m_link = (
            re.search(
                r'<div[^>]+class="[^"]*ProductDetails[^"]*"[^>]*>[\s\S]*?<a[^>]+href=[\'"](/products/[^\'"]+)[\'"][^>]*>([\s\S]*?)</a>',
                chunk,
                re.I,
            )
            or re.search(
                r'<a[^>]+href=[\'"](/products/[^\'"]+)[\'"][^>]*>[\s\S]*?(?:title|alt)=[\'"]([^\'"]+)[\'"]',
                chunk,
                re.I,
            )
        )
        if not m_link:
            continue
        rel_url = m_link.group(1).split('#')[0].split('?')[0].strip()
        title = _clean_html_text(m_link.group(2))
        if not rel_url or not title or rel_url in seen:
            continue
        seen.add(rel_url)

        m_price = (
            re.search(r'<div[^>]+class="[^"]*special-price[^"]*"[^>]*>([\s\S]*?)</div>', chunk, re.I)
            or re.search(r'<div[^>]+class="[^"]*ProductPrice[^"]*"[^>]*>([\s\S]*?)</div>', chunk, re.I)
        )
        price_num = _parse_vnd_number(_clean_html_text(m_price.group(1))) if m_price else None
        cards.append({
            'url': f"https://dientutuyetnga.com{rel_url}",
            'slug': rel_url,
            'title': title,
            'priceNum': price_num,
            'price': _format_vnd(price_num),
        })
    return cards


def _parse_sapo_cards(html_text, base_url):
    blocks = re.split(r'<div[^>]+class="[^"]*product-info[^"]*"', html_text, flags=re.I)[1:]
    cards = []
    seen = set()
    for raw in blocks:
        chunk = raw[:1600]
        m_name = re.search(
            r'<h3[^>]*class="[^"]*product-name[^"]*"[^>]*>[\s\S]*?<a[^>]+href=[\'"](/[^\'"]+)[\'"][^>]*?(?:title=[\'"]([^\'"]*)[\'"])?[^>]*>([\s\S]*?)</a>',
            chunk,
            re.I,
        )
        if not m_name:
            continue
        rel_url = m_name.group(1).split('#')[0].split('?')[0].strip()
        if not rel_url or rel_url.startswith('/search') or rel_url in seen:
            continue
        seen.add(rel_url)

        title = _clean_html_text(m_name.group(2) or m_name.group(3))
        if not title:
            continue

        m_pbox = re.search(r'<div[^>]*class="[^"]*price-box[^"]*"[^>]*>([\s\S]*?)</div>', chunk, re.I)
        price_box = m_pbox.group(1) if m_pbox else ''
        price_box = re.sub(r'<span[^>]*compare-price[^>]*>[\s\S]*?</span>', ' ', price_box, flags=re.I)
        price_num = _parse_vnd_number(_clean_html_text(price_box))
        cards.append({
            'url': f"{base_url}{rel_url}",
            'slug': rel_url,
            'title': title,
            'priceNum': price_num,
            'price': _format_vnd(price_num),
        })
    return cards


def _build_part_aliases(name):
    raw = str(name or '').strip()
    compact = re.sub(r'[^A-Z0-9]', '', raw.upper())
    aliases = [raw]
    stripped = re.sub(r'^(SN|MC|HD|DM|TC|HCF|HEF|CD)(?=74|40|45)', '', compact)
    if stripped and stripped != compact:
        aliases.append(stripped)
    return aliases


def _score_product_candidate(title, slug, name, clean_pkg='', req_pkg_type=None):
    title_norm = _strip_accents(title).lower()
    slug_norm = str(slug or '').lower()
    combined = f"{title_norm} {slug_norm.replace('-', ' ').replace('/', ' ')}"

    code_match_score = 0
    for idx, alias in enumerate(_build_part_aliases(name)):
        token = _strip_accents(alias).lower().strip()
        compact = re.sub(r'[^a-z0-9]', '', token)
        if not token or not compact:
            continue
        if re.search(rf'(?:^|[^a-z0-9]){re.escape(token)}(?:$|[^a-z0-9])', title_norm, re.I):
            code_match_score = max(code_match_score, 120 if idx == 0 else 100)
        elif compact in re.sub(r'[^a-z0-9]', '', title_norm):
            code_match_score = max(code_match_score, 90 if idx == 0 else 75)
        elif compact in re.sub(r'[^a-z0-9]', '', combined):
            code_match_score = max(code_match_score, 60)

    if code_match_score == 0:
        return False, -999, False

    score = float(code_match_score)
    user_wants_module = bool(_MODULE_HINT_RE.search(f"{name} {clean_pkg}"))
    is_title_module = bool(re.search(r'\b(mach|module|board|kit|bo mach|socket|de cam|test|shield)\b', title_norm, re.I))

    if not user_wants_module:
        if is_title_module:
            score -= 85
        if re.search(r'\bic\b|\bchip\b', title_norm, re.I):
            score += 35
    else:
        if is_title_module:
            score += 20
        if re.search(r'\b(shield|de ket noi|de cam|vo|hop|cap|pinout|adapter)\b', title_norm, re.I) and not re.search(r'\b(shield|adapter)\b', name, re.I):
            score -= 35

    pkg_match = True
    has_dip = bool(re.search(r'\b(dip|pdip|cdip|cam)\b|dip\d+', title_norm, re.I))
    has_smd = bool(re.search(r'\b(smd|sop|soic|tssop|ssop|qfp|lqfp|qfn|dan)\b|sop\d+', title_norm, re.I))
    if req_pkg_type == 'dip':
        if has_dip:
            score += 40
        if has_smd and not has_dip:
            score -= 50
            pkg_match = False
    elif req_pkg_type == 'smd':
        if has_smd:
            score += 40
        if has_dip and not has_smd:
            score -= 50
            pkg_match = False

    score -= min(len(title), 100) * 0.15
    return True, score, pkg_match


def _pick_best_variant(variants, req_pkg_type):
    if not isinstance(variants, list) or not variants:
        return None
    best = None
    best_score = -999
    for v in variants:
        if not isinstance(v, dict):
            continue
        v_title = _strip_accents(v.get('title') or '').lower()
        s = 0
        if v.get('available') is True:
            s += 20
        if req_pkg_type == 'dip':
            if re.search(r'\b(dip|cam)\b|dip\d+', v_title, re.I):
                s += 50
            if re.search(r'\b(smd|sop|soic|dan)\b|sop\d+', v_title, re.I):
                s -= 40
        elif req_pkg_type == 'smd':
            if re.search(r'\b(smd|sop|soic|dan)\b|sop\d+', v_title, re.I):
                s += 50
            if re.search(r'\b(dip|cam)\b|dip\d+', v_title, re.I):
                s -= 40
        if s > best_score:
            best_score = s
            best = v
    return best or variants[0]


def _extract_from_product_json(json_obj, req_pkg_type):
    if not isinstance(json_obj, dict):
        return None
    if json_obj.get('name') or isinstance(json_obj.get('variants'), list):
        variants = json_obj.get('variants') if isinstance(json_obj.get('variants'), list) else []
        chosen = _pick_best_variant(variants, req_pkg_type)
        price_num = _parse_vnd_number(
            (chosen or {}).get('price') if chosen else (json_obj.get('price') or json_obj.get('price_min'))
        )
        v_title = (chosen or {}).get('title') or ''
        variant_title = _clean_html_text(v_title) if v_title and v_title != 'Default Title' else ''
        return {
            'title': _clean_html_text(json_obj.get('name') or json_obj.get('title') or ''),
            'variantTitle': variant_title,
            'priceNum': price_num,
            'price': _format_vnd(price_num),
            'inStock': (chosen.get('available') is not False) if chosen else (json_obj.get('available') is not False),
        }
    haravan = json_obj.get('product')
    if isinstance(haravan, dict):
        variants = haravan.get('variants') if isinstance(haravan.get('variants'), list) else []
        chosen = _pick_best_variant(variants, req_pkg_type)
        price_num = _parse_vnd_number((chosen or {}).get('price') if chosen else haravan.get('price'))
        any_avail = any(
            isinstance(v, dict) and (v.get('available') is True or int(v.get('inventory_quantity') or 0) > 0)
            for v in variants
        )
        v_title = (chosen or {}).get('title') or ''
        variant_title = _clean_html_text(v_title) if v_title and v_title != 'Default Title' else ''
        return {
            'title': _clean_html_text(haravan.get('title') or haravan.get('name') or ''),
            'variantTitle': variant_title,
            'priceNum': price_num,
            'price': _format_vnd(price_num),
            'inStock': (chosen.get('available') is not False) if chosen else any_avail,
        }
    return None


def _verify_shop_product_json(product_url, req_pkg_type):
    clean = str(product_url or '').split('#')[0].split('?')[0].rstrip('/')
    if not clean:
        return None
    try:
        r = requests.get(
            f"{clean}.json",
            headers={**_SHOP_HEADERS, 'Accept': 'application/json,text/plain,*/*'},
            timeout=4.5,
        )
        if not r.ok:
            return None
        ct = r.headers.get('content-type', '')
        txt = r.text.strip()
        if 'json' not in ct and not txt.startswith('{'):
            return None
        return _extract_from_product_json(r.json(), req_pkg_type)
    except Exception:
        return None


def _scrape_structured_shop(shop_name, build_search_url, parse_cards, name, clean_pkg, req_pkg_type):
    bare_name = str(name or '').strip()
    is_module = bool(_MODULE_HINT_RE.search(f"{bare_name} {clean_pkg}"))
    short_pkg = 'DIP' if req_pkg_type == 'dip' else ('SMD' if req_pkg_type == 'smd' else '')
    fallback_url = build_search_url(f"{bare_name} {clean_pkg}".strip() if clean_pkg else bare_name)

    queries = [bare_name]
    if not is_module:
        queries.append(f"IC {bare_name}")
    elif short_pkg:
        queries.append(f"{bare_name} {short_pkg}")

    candidate_map = {}
    last_fetch_ok = False

    for q in queries:
        try:
            r = requests.get(build_search_url(q), headers=_SHOP_HEADERS, timeout=6)
            if not r.ok:
                continue
            last_fetch_ok = True
            for c in parse_cards(r.text):
                if c['url'] not in candidate_map:
                    valid, score, pkg_match = _score_product_candidate(
                        c['title'], c['slug'], bare_name, clean_pkg, req_pkg_type
                    )
                    if valid:
                        candidate_map[c['url']] = {**c, 'score': score, 'pkgMatch': pkg_match}
            if candidate_map:
                top = max(candidate_map.values(), key=lambda x: x['score'])
                if top['score'] >= 100 and top['pkgMatch']:
                    break
        except Exception:
            pass

    if not candidate_map:
        return {
            'name': shop_name,
            'url': fallback_url,
            'price': None,
            'priceNum': None,
            'available': False,
            'inStock': False,
            'verified': False,
            'isSearchFallback': True,
            'pkgMatch': False,
            'note': 'Không tìm thấy SP khớp' if last_fetch_ok else 'Không kết nối được shop',
        }

    best = max(candidate_map.values(), key=lambda x: x['score'])
    final_title = best['title']
    variant_title = ''
    price_num = best['priceNum']
    price = best['price']
    in_stock = True
    source = 'card'

    json_info = _verify_shop_product_json(best['url'], req_pkg_type)
    if json_info:
        if json_info.get('title'):
            final_title = json_info['title']
        if json_info.get('variantTitle'):
            variant_title = json_info['variantTitle']
        if json_info.get('priceNum'):
            price_num = json_info['priceNum']
            price = json_info['price']
        in_stock = json_info.get('inStock') is not False
        source = 'json'

    return {
        'name': shop_name,
        'title': final_title,
        'variantTitle': variant_title,
        'url': best['url'],
        'price': price,
        'priceNum': price_num,
        'available': True,
        'inStock': in_stock,
        'verified': True,
        'isSearchFallback': False,
        'pkgMatch': best['pkgMatch'],
        'source': source,
        'badgeText': variant_title or ('Đúng linh kiện' if best['pkgMatch'] else 'Khác kiểu chân'),
    }


def search_shop_products(name, pkg=''):
    clean_name = str(name or '').strip()
    clean_pkg = str(pkg or '').strip()
    query_exact = f"{clean_name} {clean_pkg}".strip() if clean_pkg else clean_name
    req_pkg_type = (
        'dip' if re.search(r'\bdip\b', clean_pkg, re.I)
        else ('smd' if re.search(r'\b(smd|sop|soic|tssop|qfp)\b', clean_pkg, re.I) else None)
    )

    with ThreadPoolExecutor(max_workers=3) as ex:
        f_tn = ex.submit(
            _scrape_structured_shop,
            'Điện tử Tuyết Nga',
            lambda q: f"https://dientutuyetnga.com/search?type=product&q={urllib.parse.quote_plus(q)}",
            _parse_tuyetnga_cards,
            clean_name,
            clean_pkg,
            req_pkg_type,
        )
        f_hs = ex.submit(
            _scrape_structured_shop,
            'HShop.vn',
            lambda q: f"https://hshop.vn/search?query={urllib.parse.quote_plus(q)}",
            lambda h: _parse_sapo_cards(h, 'https://hshop.vn'),
            clean_name,
            clean_pkg,
            req_pkg_type,
        )
        f_ck = ex.submit(
            _scrape_structured_shop,
            'Linh kiện Caka',
            lambda q: f"https://caka.vn/search?query={urllib.parse.quote_plus(q)}",
            lambda h: _parse_sapo_cards(h, 'https://caka.vn'),
            clean_name,
            clean_pkg,
            req_pkg_type,
        )
        tuyetnga = f_tn.result()
        hshop = f_hs.result()
        caka = f_ck.result()

    return {
        'isLive': True,
        'fetchedAt': datetime.now(timezone.utc).isoformat(),
        'tuyetnga': tuyetnga,
        'hshop': hshop,
        'caka': caka,
        'shopee': {
            'name': 'Shopee',
            'title': f"Tìm kiếm {query_exact} trên Shopee",
            'url': f"https://shopee.vn/search?keyword={urllib.parse.quote(query_exact)}",
            'price': None,
            'priceNum': None,
            'available': True,
            'verified': False,
            'isSearchFallback': True,
            'pkgMatch': True,
            'note': 'Mở tìm kiếm Shopee',
        },
    }


def _extract_price_from_html_page(html_text):
    title = ''
    m_og = (
        re.search(r'<meta[^>]+property=[\'"]og:title[\'"][^>]+content=[\'"]([^\'"]+)[\'"]', html_text, re.I)
        or re.search(r'<meta[^>]+content=[\'"]([^\'"]+)[\'"][^>]+property=[\'"]og:title[\'"]', html_text, re.I)
    )
    if m_og:
        title = _clean_html_text(m_og.group(1))
    if not title:
        m_h1 = re.search(r'<h1[^>]*>([\s\S]*?)</h1>', html_text, re.I) or re.search(r'<title[^>]*>([\s\S]*?)</title>', html_text, re.I)
        if m_h1:
            title = _clean_html_text(m_h1.group(1))

    price_num = None
    in_stock = True

    for m_ld in re.finditer(r'<script[^>]+type=[\'"]application/ld\+json[\'"][^>]*>([\s\S]*?)</script>', html_text, re.I):
        try:
            parsed = json.loads(m_ld.group(1).strip())
            nodes = parsed if isinstance(parsed, list) else [parsed]
            for node in nodes:
                if not isinstance(node, dict) or not node.get('offers'):
                    continue
                offers = node['offers']
                offer = offers[0] if isinstance(offers, list) and offers else (offers if isinstance(offers, dict) else {})
                p = _parse_vnd_number(offer.get('price') if offer.get('price') is not None else offer.get('lowPrice'))
                if p:
                    price_num = p
                    if offer.get('availability') and re.search(r'OutOfStock', str(offer.get('availability')), re.I):
                        in_stock = False
                    if not title and node.get('name'):
                        title = _clean_html_text(node['name'])
                    break
            if price_num:
                break
        except Exception:
            pass

    if not price_num:
        for m_meta in re.finditer(
            r'<meta[^>]+(?:property|itemprop|name)=[\'"](?:product:price:amount|og:price:amount|price)[\'"][^>]+content=[\'"]([^\'"]+)[\'"]',
            html_text,
            re.I,
        ):
            p = _parse_vnd_number(m_meta.group(1))
            if p:
                price_num = p
                break

    if not price_num:
        for pat in (
            r'<span[^>]+class=[\'"][^\'"]*product-price[^\'"]*[\'"][^>]*>([\s\S]*?)</span>',
            r'<div[^>]+class=[\'"][^\'"]*special-price[^\'"]*[\'"][^>]*>([\s\S]*?)</div>',
            r'<div[^>]+class=[\'"][^\'"]*price-box[^\'"]*[\'"][^>]*>([\s\S]*?)</div>',
            r'<span[^>]+class=[\'"][^\'"]*woocommerce-Price-amount[^\'"]*[\'"][^>]*>([\s\S]*?)</span>',
        ):
            m = re.search(pat, html_text, re.I)
            if m:
                p = _parse_vnd_number(_clean_html_text(m.group(1)))
                if p:
                    price_num = p
                    break

    return {'title': title, 'priceNum': price_num, 'price': _format_vnd(price_num), 'inStock': in_stock}


def scrape_product_url_price(target_url, pkg=''):
    try:
        parsed = urllib.parse.urlparse(str(target_url or '').strip())
    except Exception:
        return {'ok': False, 'message': 'Link sản phẩm không hợp lệ'}

    if parsed.scheme not in ('http', 'https') or _is_private_or_local_host(parsed.hostname):
        return {'ok': False, 'message': 'Không hỗ trợ đọc link nội bộ hoặc giao thức này'}

    req_pkg_type = (
        'dip' if re.search(r'\bdip\b', pkg, re.I)
        else ('smd' if re.search(r'\b(smd|sop|soic|tssop|qfp)\b', pkg, re.I) else None)
    )
    shop_name = _get_friendly_shop_name(parsed.hostname)
    href = parsed.geturl()

    if re.search(r'dientutuyetnga\.com|hshop\.vn|caka\.vn', parsed.hostname or '', re.I) and not parsed.path.startswith('/search'):
        json_info = _verify_shop_product_json(href, req_pkg_type)
        if json_info and json_info.get('priceNum'):
            return {
                'ok': True,
                'url': href,
                'title': json_info['title'],
                'variantTitle': json_info.get('variantTitle', ''),
                'price': json_info['price'],
                'priceNum': json_info['priceNum'],
                'shopName': shop_name,
                'inStock': json_info.get('inStock') is not False,
                'verified': True,
                'source': 'json',
            }

    try:
        r = requests.get(href, headers=_SHOP_HEADERS, timeout=7)
        if not r.ok:
            return {'ok': False, 'url': href, 'shopName': shop_name, 'message': f'Shop trả về HTTP {r.status_code}'}
        extracted = _extract_price_from_html_page(r.text)
        if extracted.get('priceNum'):
            return {
                'ok': True,
                'url': r.url or href,
                'title': extracted['title'],
                'variantTitle': '',
                'price': extracted['price'],
                'priceNum': extracted['priceNum'],
                'shopName': shop_name,
                'inStock': extracted['inStock'],
                'verified': True,
                'source': 'html',
            }
        return {
            'ok': False,
            'url': r.url or href,
            'title': extracted.get('title', ''),
            'shopName': shop_name,
            'message': 'Không đọc được giá trực tiếp từ trang này',
        }
    except Exception as e:
        return {'ok': False, 'url': href, 'shopName': shop_name, 'message': f'Lỗi kết nối tới shop: {e}'}


@app.route('/api/shops')
def get_shops():
    name = request.args.get('name', '').strip()
    pkg = request.args.get('pkg', '').strip()
    if not name:
        return jsonify({})
    results = search_shop_products(name, pkg)
    return jsonify(results)


@app.route('/api/shop-price')
def get_shop_price():
    target_url = request.args.get('url', '').strip()
    pkg = request.args.get('pkg', '').strip()
    if not target_url:
        return jsonify({'ok': False, 'message': 'Thiếu link sản phẩm'}), 400
    return jsonify(scrape_product_url_price(target_url, pkg))

def start_flask():
    app.run(host='0.0.0.0', port=5000, debug=False, use_reloader=False, threaded=True)

# ================= 3. SYSTEM TRAY (ICON GOC TASKBAR) =================
def create_chip_icon():
    img = Image.new('RGBA', (64, 64), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle([14, 14, 50, 50], radius=4, fill=(15, 23, 42), outline=(16, 185, 129), width=2)
    draw.ellipse([18, 18, 22, 22], fill=(16, 185, 129))
    for y in (20, 30, 40):
        draw.rectangle([6, y, 14, y+3], fill=(245, 158, 11))
        draw.rectangle([50, y, 58, y+3], fill=(245, 158, 11))
    return img

def is_startup_enabled():
    return os.path.exists(VBS_STARTUP_PATH)

def toggle_startup(icon, item):
    pythonw = os.path.join(os.path.dirname(sys.executable), 'pythonw.exe')
    if not os.path.exists(pythonw):
        pythonw = 'pythonw'

    script_path = os.path.abspath(__file__)

    if is_startup_enabled():
        try:
            os.remove(VBS_STARTUP_PATH)
        except Exception:
            pass
    else:
        try:
            vbs_content = f'''Set WshShell = CreateObject("WScript.Shell")\r\nWshShell.Run """{pythonw}"" ""{script_path}""", 0, False\r\n'''
            with open(VBS_STARTUP_PATH, 'w', encoding='utf-8') as f:
                f.write(vbs_content)
        except Exception as e:
            print(f"[!] Khong the tao startup vbs: {e}")

def copy_tunnel_url_to_clipboard(icon, item):
    if CURRENT_TUNNEL_URL:
        try:
            subprocess.run('clip', input=CURRENT_TUNNEL_URL.encode('utf-16le'), check=True)
            print(f"[+] Da copy link HTTPS vao Clipboard: {CURRENT_TUNNEL_URL}")
        except Exception as e:
            print(f"[!] Loi copy: {e}")

def build_tray_menu():
    local_ip = get_local_ip()
    tunnel_display = f"🌐 HTTPS ĐT: {CURRENT_TUNNEL_URL}" if CURRENT_TUNNEL_URL else "🌐 HTTPS ĐT: Đang tạo link..."

    return Menu(
        item('🟢 EE Lab Server (Port 5000)', lambda: None, enabled=False),
        item(f'📱 ĐT Wi-Fi: http://{local_ip}:5000', lambda: None, enabled=False),
        item(tunnel_display, lambda: None, enabled=False),
        item('📋 Copy link HTTPS cho ĐT', copy_tunnel_url_to_clipboard, enabled=bool(CURRENT_TUNNEL_URL)),
        Menu.SEPARATOR,
        item('🌐 Mở Kho Linh Kiện (Web)', open_web, default=True),
        item('🚀 Tự chạy khi bật máy (Startup)', toggle_startup, checked=lambda item: is_startup_enabled()),
        Menu.SEPARATOR,
        item('❌ Thoát Server', quit_server)
    )

def update_tray_menu():
    global tray_icon_ref
    if tray_icon_ref:
        try:
            tray_icon_ref.menu = build_tray_menu()
            if CURRENT_TUNNEL_URL:
                tray_icon_ref.title = f"EE Lab Server | HTTPS: {CURRENT_TUNNEL_URL}"
        except Exception:
            pass

def open_web(icon, item):
    webbrowser.open('http://localhost:5000')

def quit_server(icon, item):
    cleanup_tunnel()
    icon.stop()
    os._exit(0)

def main():
    global tray_icon_ref
    local_ip = get_local_ip()
    print("=" * 60)
    print("  EE LAB PINOUT & INVENTORY SERVER (DANG CHAY)")
    print("=" * 60)
    print(f"  [+] May tinh Laptop:    http://localhost:5000")
    print(f"  [+] Dien thoai (Wi-Fi): http://{local_ip}:5000")
    print("  (Server & Cloudflare Tunnel tu dong chay ngam cung Windows)")
    print("=" * 60)

    # 1. Chạy Flask Server trên port 5000
    flask_thread = threading.Thread(target=start_flask, daemon=True)
    flask_thread.start()

    # 2. Khởi động Cloudflare Tunnel ngầm và tự đẩy link lên Cloud
    tunnel_thread = threading.Thread(target=run_tunnel_worker, daemon=True)
    tunnel_thread.start()

    # 3. Tạo icon khay hệ thống (System Tray)
    icon_image = create_chip_icon()
    tray_icon_ref = pystray.Icon(
        "EELabPinoutServer",
        icon_image,
        f"EE Lab Server (Port 5000 | Wi-Fi: {local_ip}:5000)",
        build_tray_menu()
    )

    tray_icon_ref.run()

if __name__ == '__main__':
    main()
