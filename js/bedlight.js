// =========================================================================
// MODULE: SMART BEDLIGHT & FFT PRO (3 CHẾ ĐỘ: DIRECT ESP32 / GATEWAY / FIREBASE 24/7)
// =========================================================================

const BL_ACTIONS = [
  [1, '1. Bật/Tắt Đèn'], [2, '2. Bật/Tắt Quạt'], [3, '3. Đèn Ngủ/Max'],
  [4, '4. Giảm sáng (-)'], [5, '5. Tăng sáng (+)'], [6, '6. Đèn Tối đa 100%'],
  [7, '7. Tắt tất cả'], [8, '8. Mở GIF'], [9, '9. Tháo/Đọc SD'],
  [10, '10. FFT Bật/Tắt'], [11, '11. Bật/Tắt Tự động FFT'], [12, '12. FFT Tăng sáng'],
  [13, '13. FFT Giảm sáng'], [14, '14. FFT Tăng tốc'], [15, '15. FFT Giảm tốc'],
  [16, '16. FFT Chủ đề <'], [17, '17. FFT Chủ đề >'], [18, '18. Chủ đề 0: F1'],
  [19, '19. Chủ đề 1: Lửa'], [20, '20. Chủ đề 2: Mưa'], [21, '21. Chủ đề 3: Sóng'],
  [22, '22. Chủ đề 4: Nyan'], [23, '23. Chủ đề 5: Bánh kem'], [24, '24. Bật Quạt ON'],
  [25, '25. FFT Ngủ/Max'], [26, '26. Bật/Tắt Tự động Đèn'],
  [27, '27. Màn hình < Trái'], [28, '28. Màn hình Phải >'],
  [29, '29. Chủ đề 6: Sao băng'], [30, '30. Chủ đề 7: Phòng ngủ'],
  [31, '31. Bảng Trạng thái']
];

let blCurrentApp = sessionStorage.getItem('ee_active_workspace_app') || 'inventory';
let blSubTab = 0;
let blDomBuilt = false;
let blCfgInit = false;
let blLastIrVer = '';
let blCachedLogs = [];
let blCachedSessions = [];
let blSse = null;
let blPollTimer = null;
let blWsReconnectTimer = null;
let blHeaderTimer = null;
let blSlideAt = 0;
let blSlideTailTimer = null;
let blWxLoaded = false;
let blLastHealthAt = 0;
let blCfgHoldUntilMs = 0;
let blLcdWxViewIdx = -1;
const blSliderHoldUntil = { lamp: 0, fft_br: 0, fft_spd: 0 };

const BL_PHONE_WX_INTERVAL_MS = 60000;
const BL_DEFAULT_HOME_LOC = { lat: '10.7492', lon: '106.6425', name: 'P. Bình Tiên, Q.6' };
let blHomeLoc = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem('ee_bedlight_home_loc') || 'null');
    if (saved && saved.lat && saved.lon) return Object.assign({}, BL_DEFAULT_HOME_LOC, saved);
  } catch (e) {}
  return Object.assign({}, BL_DEFAULT_HOME_LOC);
})();
let blHomeLocOverrideUntilMs = 0;
let blHomeWxLastAt = 0;
let blPhoneWxTimer = null;
let blPhoneWxBusy = false;
let blPhoneLastCoords = null; // { lat, lon, accuracy, name, updatedAt }
let blGeoNameCache = {};

const BL_MAX_FAV_LOCS = 8;
const BL_FAV_STORAGE_KEY = 'ee_bedlight_fav_locs';
let blFavLocs = (() => {
  try {
    const s = JSON.parse(localStorage.getItem(BL_FAV_STORAGE_KEY) || 'null');
    if (s && Array.isArray(s.items)) return s.items;
    if (Array.isArray(s)) return s;
  } catch (e) {}
  return [];
})();
let blFavUpdatedAt = (() => {
  try {
    const s = JSON.parse(localStorage.getItem(BL_FAV_STORAGE_KEY) || 'null');
    return Number(s?.updatedAt || 0);
  } catch (e) {}
  return 0;
})();
let blFavLoadedRemote = false;
let blFavWeatherCache = {}; // id -> { weather, fetchedAt }
let blFavExpandedIds = {};
let blGeoSearchResults = [];

function blIsHostedRemote() {
  return (
    window.location.protocol === 'https:' &&
    (window.location.hostname.endsWith('.github.io') ||
     window.location.hostname.endsWith('.netlify.app') ||
     window.location.hostname.endsWith('.vercel.app') ||
     window.location.hostname.endsWith('.pages.dev'))
  );
}

function getBedlightTransportMode() {
  if (window.location.port === '5000') return 'gateway';
  if (
    window.location.protocol === 'http:' &&
    window.location.hostname &&
    (!window.location.port || window.location.port === '80') &&
    !window.location.hostname.match(/^(localhost|127\.0\.0\.1)$/i)
  ) {
    return 'direct';
  }
  return 'firebase';
}

function blGetFirebaseBase() {
  const defaultBase = 'https://nomiap-fe6e5-default-rtdb.asia-southeast1.firebasedatabase.app/ee_lab_v2/bedlight';
  const raw = (typeof cloudUrl !== 'undefined' && cloudUrl)
    ? cloudUrl
    : (typeof DEFAULT_CLOUD_URL !== 'undefined' ? DEFAULT_CLOUD_URL : '');
  try {
    if (raw && raw.includes('firebase')) {
      return new URL(raw).origin + '/ee_lab_v2/bedlight';
    }
  } catch (e) {}
  return defaultBase;
}

function getBedlightApiBase() {
  const mode = getBedlightTransportMode();
  if (mode === 'direct' || mode === 'gateway') {
    return window.location.origin;
  }
  if (typeof pinoutServerUrl !== 'undefined' && pinoutServerUrl && pinoutServerUrl.includes(':5000')) {
    return pinoutServerUrl.replace(/\/$/, '');
  }
  return 'http://' + getBedlightFallbackHost();
}

function getBedlightFallbackHost() {
  return (localStorage.getItem('ee_bedlight_last_ip') || localStorage.getItem('ee_bedlight_host') || '192.168.100.205').trim();
}

async function blFetchWithTimeout(url, options = {}, timeoutMs = 6000) {
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, Object.assign({}, options, { signal: ctrl.signal }));
  } finally {
    clearTimeout(tid);
  }
}

async function blRefreshTunnelFast() {
  return blGetFirebaseBase();
}

function blEl(id) {
  return document.getElementById(id);
}

function blFmtUptime(s) {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return (d ? d + 'n ' : '') + h + 'g ' + m + 'p ' + (s % 60) + 's';
}

function buildBedlightUI() {
  if (blDomBuilt) return;
  const host = blEl('bedlightAppView');
  if (!host) return;

  const slotOptions = BL_ACTIONS.map(a => `<option value="${a[0]}">${a[1]}</option>`).join('');
  const slotSelectsHtml = [0, 1, 2, 3, 4].map(i =>
    `<div class="bg-slate-900/90 border border-slate-800 rounded-lg p-2.5">
      <div class="text-[11px] text-slate-400 mb-1">Ô nút ${i + 1}</div>
      <select id="blSlot${i}" class="w-full bg-slate-950 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none">${slotOptions}</select>
    </div>`
  ).join('');

  host.innerHTML = `
    <div class="flex flex-col gap-3">
      <!-- TOP STATUS BAR -->
      <div class="bg-slate-900/95 border border-slate-800 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2.5">
          <div class="p-2 rounded-xl bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
            <i data-lucide="lamp-desk" class="w-5 h-5"></i>
          </div>
          <div>
            <h2 class="text-sm sm:text-base font-bold text-white leading-tight">Smart Bedlight &amp; LED Matrix FFT Pro</h2>
            <p class="text-[11px] text-slate-400" id="blTopMeta">Đang kết nối ESP32 Bedlight...</p>
          </div>
        </div>
        <div class="flex items-center gap-2 flex-wrap">
          <span id="blConnBadge" class="text-[11px] px-2.5 py-1 rounded-full bg-slate-800 border border-slate-700 text-slate-300 font-medium">Đang kết nối...</span>
          <button onclick="openSettingsModal('server')" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-xs flex items-center gap-1 transition">
            <i data-lucide="sliders" class="w-3.5 h-3.5 text-cyan-400"></i> Server &amp; IP
          </button>
        </div>
      </div>

      <!-- OFFLINE / ERROR BANNER -->
      <div id="blOfflineBanner" class="hidden bg-rose-950/40 border border-rose-500/40 rounded-2xl p-3 text-xs text-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <b class="text-rose-300">Chưa kết nối được ESP32 Bedlight.</b>
          <span id="blOfflineReason" class="text-rose-200/80 ml-1">Kiểm tra nguồn / WiFi của ESP32 hoặc mở trực tiếp LAN.</span>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button onclick="blManualReconnect()" class="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-medium">Thử lại</button>
          <a id="blLanFallbackLink" href="http://esp32-s3-bedlight.local" target="_blank" class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700">Mở trực tiếp LAN</a>
        </div>
      </div>

      <!-- 7 SUB-TABS -->
      <div role="tablist" aria-label="Mục điều khiển Bedlight" class="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        <button type="button" role="tab" aria-selected="true" onclick="blShowTab(0)" id="blTabBtn_0" class="relative shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-semibold border transition bg-cyan-600 text-white border-cyan-400 after:content-[''] after:absolute after:inset-x-3 after:bottom-0.5 after:border-b-2 after:border-cyan-200">Điều khiển</button>
        <button type="button" role="tab" aria-selected="false" onclick="blShowTab(6)" id="blTabBtn_6" class="relative shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-semibold border transition bg-slate-900 text-slate-400 border-slate-800 hover:text-white">Thời tiết</button>
        <button type="button" role="tab" aria-selected="false" onclick="blShowTab(1)" id="blTabBtn_1" class="relative shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-semibold border transition bg-slate-900 text-slate-400 border-slate-800 hover:text-white">Cài đặt Đèn</button>
        <button type="button" role="tab" aria-selected="false" onclick="blShowTab(5)" id="blTabBtn_5" class="relative shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-semibold border transition bg-slate-900 text-slate-400 border-slate-800 hover:text-white">Cài đặt FFT</button>
        <button type="button" role="tab" aria-selected="false" onclick="blShowTab(2)" id="blTabBtn_2" class="relative shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-semibold border transition bg-slate-900 text-slate-400 border-slate-800 hover:text-white">Remote IR</button>
        <button type="button" role="tab" aria-selected="false" onclick="blShowTab(3)" id="blTabBtn_3" class="relative shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-semibold border transition bg-slate-900 text-slate-400 border-slate-800 hover:text-white">Thẻ SD &amp; GIF</button>
        <button type="button" role="tab" aria-selected="false" onclick="blShowTab(4)" id="blTabBtn_4" class="relative shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-semibold border transition bg-slate-900 text-slate-400 border-slate-800 hover:text-white">Nhật ký &amp; Biểu đồ</button>
      </div>

      <!-- SUB-TAB 0: ĐIỀU KHIỂN -->
      <div id="blPane_0" role="tabpanel" aria-labelledby="blTabBtn_0" class="flex flex-col gap-3">
        <!-- Quick Scenes & Sleep Timer -->
        <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
          <div class="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-slate-800">
            <span class="text-xs font-bold text-cyan-400 uppercase tracking-wide">Kịch bản nhanh (Quick Scenes)</span>
            <span id="blSleepMeta" class="text-[11px] px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-400">Hẹn giờ: Tắt</span>
          </div>
          <div class="flex flex-wrap gap-2">
            <button onclick="blScene('work')" class="px-3 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-600 border border-cyan-500 text-white text-xs font-medium transition">Học / Làm việc</button>
            <button onclick="blScene('chill')" class="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 text-white text-xs font-medium transition">Thư giãn / Nghe nhạc</button>
            <button onclick="blScene('sleep')" class="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-600 border border-amber-500 text-white text-xs font-medium transition">Đi ngủ</button>
            <button onclick="blScene('off')" class="px-3 py-1.5 rounded-lg bg-rose-800 hover:bg-rose-700 border border-rose-500 text-white text-xs font-medium transition">Tắt hết cả phòng</button>
          </div>
          <div class="flex flex-wrap items-center gap-1.5 mt-2.5 text-xs">
            <span class="text-slate-400 mr-1">Hẹn giờ đi ngủ (tự mờ dần 60s cuối):</span>
            <button onclick="blSetSleep(15)" class="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">15p</button>
            <button onclick="blSetSleep(30)" class="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">30p</button>
            <button onclick="blSetSleep(45)" class="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">45p</button>
            <button onclick="blSetSleep(60)" class="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">60p</button>
            <button onclick="blSetSleep(0)" class="px-2.5 py-1 rounded-md bg-rose-900/70 hover:bg-rose-800 border border-rose-600 text-rose-200">Hủy</button>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <!-- Bedlight & Radar -->
          <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
            <div class="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-slate-800">
              <span class="text-xs font-bold text-cyan-400 uppercase tracking-wide">Đèn ngủ &amp; Cảm biến Radar HLK</span>
              <span id="blRadarBadge" class="text-[11px] px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-400">--</span>
            </div>
            <div class="grid grid-cols-2 gap-2 text-xs mb-2.5">
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Đèn ngủ: <b id="blLampVal" class="text-white">--</b></div>
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Quạt: <b id="blFanVal" class="text-white">--</b></div>
            </div>
            <div class="relative h-3 bg-slate-950 border border-slate-800 rounded-full overflow-hidden mb-1">
              <div id="blRadarFill" class="h-full bg-gradient-to-r from-emerald-500 to-cyan-400 transition-all duration-200" style="width:0%"></div>
              <div id="blRadarMark" class="absolute top-0 bottom-0 w-0.5 bg-amber-400" title="Ngưỡng tối đa"></div>
            </div>
            <div id="blRadarDistTxt" class="text-[11px] text-slate-400 mb-3">Khoảng cách: -- cm</div>
            <div class="mb-3">
              <div class="text-xs text-slate-300 mb-1">Độ sáng đèn: <b id="blLampPct" class="text-amber-300">0%</b></div>
              <input id="blLampSlider" type="range" min="0" max="255" value="0" oninput="blOnSlide('lamp', this.value)" onchange="blCommitSlide('lamp', this.value)" class="w-full accent-cyan-400 cursor-pointer">
            </div>
            <div class="flex flex-wrap gap-1.5 text-xs">
              <button id="blAutoModeBtn" onclick="blCtrl({action:26})" class="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 text-white font-semibold transition">Tự động Đèn: ĐANG BẬT</button>
              <button onclick="blCtrl({action:1})" class="px-3 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-600 border border-cyan-500 text-white">Bật/Tắt Đèn</button>
              <button onclick="blCtrl({action:2})" class="px-3 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-600 border border-cyan-500 text-white">Bật/Tắt Quạt</button>
              <button onclick="blCtrl({action:3})" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">Ngủ / Tối đa</button>
              <button onclick="blCtrl({action:7})" class="px-3 py-1.5 rounded-lg bg-rose-800 hover:bg-rose-700 border border-rose-500 text-white">Tắt Tất Cả</button>
            </div>
          </div>

          <!-- LED Matrix FFT -->
          <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
            <div class="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-slate-800">
              <span class="text-xs font-bold text-cyan-400 uppercase tracking-wide">Bảng LED Matrix FFT 32x16</span>
              <span id="blFftBadge" class="text-[11px] px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-400">--</span>
            </div>
            <div class="grid grid-cols-2 gap-2 text-xs mb-2">
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Chế độ: <b id="blFftMode" class="text-white">--</b></div>
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Chủ đề: <b id="blFftTheme" class="text-white">--</b></div>
            </div>
            <div class="text-xs text-amber-300 mb-2 truncate">Đang phát: <b id="blFftTrack">--</b></div>
            <div class="mb-2">
              <div class="text-xs text-slate-300 mb-1">Độ sáng LED: <b id="blFftBrLbl" class="text-cyan-300">180</b></div>
              <input id="blFftBr" type="range" min="10" max="255" value="180" oninput="blOnSlide('fft_br', this.value)" onchange="blCommitSlide('fft_br', this.value)" class="w-full accent-cyan-400 cursor-pointer">
            </div>
            <div class="mb-2.5">
              <div class="text-xs text-slate-300 mb-1">Tốc độ hiệu ứng: <b id="blFftSpdLbl" class="text-cyan-300">100%</b></div>
              <input id="blFftSpd" type="range" min="10" max="200" value="100" oninput="blOnSlide('fft_spd', this.value)" onchange="blCommitSlide('fft_spd', this.value)" class="w-full accent-cyan-400 cursor-pointer">
            </div>
            <div class="flex flex-wrap gap-1.5 text-xs mb-2">
              <button onclick="blCtrl({fft_power:'toggle'})" class="px-2.5 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-600 border border-cyan-500 text-white">Bật/Tắt FFT</button>
              <button id="blFftAutoBtn" onclick="blCtrl({action:11})" class="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 text-white font-semibold transition">Tự động FFT: ĐANG BẬT</button>
              <button onclick="blCtrl({action:25})" class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">Ngủ/Max FFT</button>
            </div>
            <div class="flex flex-wrap gap-1.5 text-xs" id="blThemeBtns">
              <button onclick="blCtrl({fft_theme:0})" class="px-2.5 py-1 rounded-md bg-slate-800 border border-slate-700 text-slate-200">0:F1</button>
              <button onclick="blCtrl({fft_theme:1})" class="px-2.5 py-1 rounded-md bg-slate-800 border border-slate-700 text-slate-200">1:Lửa</button>
              <button onclick="blCtrl({fft_theme:2})" class="px-2.5 py-1 rounded-md bg-slate-800 border border-slate-700 text-slate-200">2:Mưa</button>
              <button onclick="blCtrl({fft_theme:3})" class="px-2.5 py-1 rounded-md bg-slate-800 border border-slate-700 text-slate-200">3:Sóng</button>
              <button onclick="blCtrl({fft_theme:4})" class="px-2.5 py-1 rounded-md bg-slate-800 border border-slate-700 text-slate-200">4:Nyan</button>
              <button onclick="blCtrl({fft_theme:5})" class="px-2.5 py-1 rounded-md bg-slate-800 border border-slate-700 text-slate-200">5:Bánh kem</button>
              <button onclick="blCtrl({fft_theme:6})" class="px-2.5 py-1 rounded-md bg-slate-800 border border-slate-700 text-slate-200">6:Sao băng</button>
              <button onclick="blCtrl({fft_theme:7})" class="px-2.5 py-1 rounded-md bg-slate-800 border border-slate-700 text-slate-200">7:Phòng</button>
            </div>
          </div>
        </div>

        <!-- Môi trường Phòng ngủ (SHT45 • SCD40 • DS3231) -->
        <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2.5 border-b border-slate-800">
            <span class="text-xs font-bold text-cyan-400 uppercase tracking-wide">Môi trường Phòng Ngủ (SHT45 • SCD40 • DS3231)</span>
            <div class="flex items-center gap-2">
              <span id="blFanAutoLbl" class="text-[11px] px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-cyan-300">Auto Quạt: --</span>
              <span id="blRoomBadge" class="text-[11px] px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-400">CHỜ DỮ LIỆU</span>
            </div>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2.5">
              <div class="text-[11px] text-slate-400 mb-0.5">Nhiệt độ phòng</div>
              <b id="blRoomTemp" class="text-base text-amber-300">--</b>
            </div>
            <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2.5">
              <div class="text-[11px] text-slate-400 mb-0.5">Độ ẩm phòng</div>
              <b id="blRoomHum" class="text-base text-cyan-300">--</b>
            </div>
            <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2.5">
              <div class="text-[11px] text-slate-400 mb-0.5">Nồng độ CO2</div>
              <b id="blRoomCo2" class="text-base text-white">--</b>
            </div>
            <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2.5">
              <div class="text-[11px] text-slate-400 mb-1">Cụm I2C (IO8/9 FFT)</div>
              <div id="blRoomSensors" class="flex flex-wrap gap-1 text-[10px]">--</div>
            </div>
          </div>
        </div>

        <!-- Màn hình 2.8" -->
        <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
          <div class="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-slate-800">
            <span class="text-xs font-bold text-cyan-400 uppercase tracking-wide">Màn hình 2.8&quot; &amp; Hệ thống</span>
            <span id="blTabMeta" class="text-[11px] px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-400">Tab 0</span>
          </div>
          <div class="flex flex-wrap gap-1.5 text-xs mb-2">
            <button onclick="blScr('tab',0)" class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">Chính</button>
            <button onclick="blScr('tab',5)" class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">Thời tiết</button>
            <button onclick="blScr('tab',2)" class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">GIF</button>
            <button onclick="blScr('tab',3)" class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">FFT</button>
            <button onclick="blScr('tab',1)" class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">Cài đặt</button>
            <button onclick="blScr('tab',4)" class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">Học IR</button>
            <button onclick="blScr('tab',6)" class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">Giám sát</button>
          </div>
          <div class="flex flex-wrap gap-1.5 text-xs">
            <button onclick="blScr('wake')" class="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 text-white">Sáng LCD</button>
            <button onclick="blScr('blank')" class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">Tắt nền LCD</button>
            <button onclick="blScr('gif_next')" class="px-2.5 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-600 border border-cyan-500 text-white">Đổi GIF</button>
            <button onclick="blScr('gif_pin')" id="blPinBtn" class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">Ghim GIF</button>
            <button onclick="blScr('gif_hud')" id="blHudBtn" class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">HUD GIF</button>
            <button onclick="if(confirm('Khởi động lại ESP32 Bedlight?'))blScr('reboot')" class="px-2.5 py-1.5 rounded-lg bg-rose-800 hover:bg-rose-700 border border-rose-500 text-white">Khởi động lại</button>
          </div>
        </div>
      </div>

      <!-- SUB-TAB 1: CÀI ĐẶT -->
      <div id="blPane_1" role="tabpanel" aria-labelledby="blTabBtn_1" class="hidden flex flex-col gap-3">
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
            <div class="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-slate-800">
              <span class="text-xs font-bold text-cyan-400 uppercase tracking-wide">Cấu hình Hệ thống (NVS Flash)</span>
              <span id="blCfgLiveDist" class="text-[11px] px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-400">Radar: --</span>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Ngưỡng Radar (cm)<input id="blCMaxDist" type="number" min="0" max="1000" step="1" class="mt-1 w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"></div>
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Trễ tắt Radar (giây)<input id="blCOffDelay" type="number" min="0" max="3600" step="1" class="mt-1 w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"></div>
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Sáng đèn ngủ (0..255)<input id="blCNightBr" type="number" min="0" max="255" step="1" class="mt-1 w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"></div>
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Giờ tối (HH:MM)<input id="blCEveT" type="time" class="mt-1 w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"></div>
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Giờ đêm (HH:MM)<input id="blCNigT" type="time" class="mt-1 w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"></div>
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Giờ tắt hẳn (HH:MM)<input id="blCCurT" type="time" class="mt-1 w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"></div>
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Giờ thức dậy (HH:MM)<input id="blCWakT" type="time" class="mt-1 w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"></div>
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Sáng LCD ngày (0..255)<input id="blCLcdBrAct" type="number" min="0" max="255" step="1" class="mt-1 w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"></div>
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Sáng LCD đêm (0..255)<input id="blCLcdBrDim" type="number" min="0" max="255" step="1" class="mt-1 w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"></div>
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Tự mờ LCD sau (0=Tắt, s)<input id="blCLcdDimSec" type="number" min="0" max="3600" step="1" class="mt-1 w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"></div>
            </div>
            <div class="flex gap-2 mt-3 text-xs">
              <button onclick="blSaveSettings(false)" class="px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 text-white font-medium">Lưu vào Flash</button>
              <button onclick="if(confirm('Khôi phục cấu hình mặc định?'))blSaveSettings(true)" class="px-3.5 py-2 rounded-lg bg-amber-800 hover:bg-amber-700 border border-amber-500 text-white font-medium">Mặc định</button>
            </div>
            <div id="blCfgSaveMsg" class="text-xs text-emerald-400 mt-2"></div>
          </div>

          <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
            <div class="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-slate-800">
              <span class="text-xs font-bold text-cyan-400 uppercase tracking-wide">Tùy biến 5 Nút bấm nhanh Màn hình</span>
              <button onclick="blSaveSlots()" class="px-3 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 text-white text-xs">Lưu 5 nút</button>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">${slotSelectsHtml}</div>
            <div id="blSlotMsg" class="text-xs text-emerald-400 mt-2"></div>
          </div>
        </div>

        <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2.5 border-b border-slate-800">
            <span class="text-xs font-bold text-cyan-400 uppercase tracking-wide">Tự động Quạt theo Môi trường (SHT45 + SCD40)</span>
            <span id="blFanCliBadge" class="text-[11px] px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-300">--</span>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <label class="bg-slate-950/70 border border-slate-800 rounded-lg p-2 flex items-center gap-2 cursor-pointer">
              <input id="blCFanCliEn" type="checkbox" class="accent-cyan-400">
              <span>Bật Auto Nhiệt/CO2</span>
            </label>
            <label class="bg-slate-950/70 border border-slate-800 rounded-lg p-2 flex items-center gap-2 cursor-pointer">
              <input id="blCFanSlpEn" type="checkbox" class="accent-cyan-400">
              <span>Chạy lúc Ngủ sâu</span>
            </label>
            <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Ngưỡng Nhiệt BẬT (°C)<input id="blCFanTempOn" type="number" min="20" max="38" step="0.5" class="mt-1 w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"></div>
            <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Ngưỡng CO2 BẬT (ppm)<input id="blCFanCo2On" type="number" min="600" max="2500" step="50" class="mt-1 w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"></div>
          </div>
          <div class="flex flex-wrap items-center gap-2 mt-3 text-xs">
            <button onclick="blSaveClimateSettings(false)" class="px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 text-white font-medium">Lưu Auto Quạt</button>
            <button onclick="if(confirm('Khôi phục cài đặt Auto Quạt về mặc định?'))blSaveClimateSettings(true)" class="px-3.5 py-2 rounded-lg bg-amber-800 hover:bg-amber-700 border border-amber-500 text-white font-medium">Mặc định Auto</button>
            <button onclick="blCalibrateScd40()" class="px-3.5 py-2 rounded-lg bg-cyan-700 hover:bg-cyan-600 border border-cyan-500 text-white font-medium">Hiệu chuẩn SCD40 (400 ppm)</button>
            <span class="text-[11px] text-slate-400">Hysteresis tắt: -1.0°C &amp; -150 ppm (giữ tối thiểu 3 phút).</span>
          </div>
          <div id="blFanCliSaveMsg" class="text-xs text-emerald-400 mt-2"></div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
            <div class="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-slate-800">
              <span class="text-xs font-bold text-cyan-400 uppercase tracking-wide">Tọa độ Thời tiết (Ở nhà)</span>
              <button onclick="blSetBinhTien()" class="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200">Mặc định Bình Tiên Q.6</button>
            </div>
            <div class="flex flex-wrap items-center gap-2 text-xs">
              <span>Tên</span>
              <input id="blLocNameIn" type="text" placeholder="P. Bình Tiên, Q.6" class="w-40 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white">
              <span>Vĩ độ</span>
              <input id="blLatIn" type="text" class="w-24 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-mono">
              <span>Kinh độ</span>
              <input id="blLonIn" type="text" class="w-24 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-mono">
              <button onclick="blSaveLoc()" class="px-3 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-600 border border-cyan-500 text-white font-medium">Lưu &amp; Cập nhật</button>
              <button onclick="blSyncHomeToPhoneLocation()" class="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 text-white font-medium">Lấy từ ĐT</button>
            </div>
            <div id="blLocMsg" class="text-xs text-emerald-400 mt-2"></div>
          </div>

          <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
            <div class="pb-2 mb-2.5 border-b border-slate-800">
              <span class="text-xs font-bold text-cyan-400 uppercase tracking-wide">Sức khỏe Hệ thống (ESP32-S3)</span>
            </div>
            <div id="blSysHealth" class="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs"></div>
          </div>
        </div>

        <!-- GIÁM SÁT CHẨN ĐOÁN 2 ESP32 & NHẬT KÝ SỰ CỐ -->
        <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2.5 border-b border-slate-800">
            <span class="text-xs font-bold text-cyan-400 uppercase tracking-wide">Giám sát 2 ESP32 &amp; Nhật ký Sự cố (RAM + SD)</span>
            <div class="flex flex-wrap gap-1.5 text-xs">
              <button onclick="blScr('tab',6)" class="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">Mở trên LCD</button>
              <button onclick="blLoadHealth()" class="px-2.5 py-1 rounded-md bg-cyan-800 hover:bg-cyan-700 border border-cyan-500 text-white">Làm mới</button>
              <button onclick="blClearHealthLogs()" class="px-2.5 py-1 rounded-md bg-rose-900 hover:bg-rose-800 border border-rose-500 text-white">Xóa Log</button>
            </div>
          </div>
          <div id="blDualHealthCards" class="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs mb-3">
            <div class="text-slate-400">Đang tải dữ liệu giám sát...</div>
          </div>
          <div class="border-t border-slate-800 pt-2.5">
            <div class="flex items-center justify-between mb-1.5">
              <span class="text-[11px] font-semibold text-slate-300 uppercase tracking-wide">Sự kiện gần nhất (Reset / Brownout / Giới hạn dòng / Wi-Fi / ESP-NOW)</span>
              <span id="blHealthMeta" class="text-[11px] text-slate-400 font-mono">--</span>
            </div>
            <div id="blHealthEvents" class="max-h-56 overflow-y-auto flex flex-col gap-1 text-xs font-mono"></div>
          </div>
        </div>

        <!-- WEB OTA UPLOADER -->
        <div class="bg-slate-900 border border-amber-500/30 rounded-2xl p-3.5">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2.5 border-b border-slate-800">
            <span class="text-xs font-bold text-amber-400 uppercase tracking-wide">Nạp Firmware OTA qua Wi-Fi (LAN)</span>
            <span id="blOtaHint" class="text-[11px] text-slate-400 font-mono">Gateway -> ArduinoOTA :3232</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs mb-2">
            <div>
              <span class="text-slate-400 block mb-1">Bo mạch đích</span>
              <select id="blOtaTarget" onchange="blOnOtaTargetChange()" class="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100">
                <option value="bedlight">Smart Bedlight (192.168.100.205)</option>
                <option value="fft">LED Matrix FFT 32x16 (192.168.100.145)</option>
                <option value="custom">IP / Hostname tùy chỉnh</option>
              </select>
            </div>
            <div id="blOtaCustomIpWrap" class="hidden">
              <span class="text-slate-400 block mb-1">IP tùy chỉnh</span>
              <input id="blOtaCustomIp" type="text" placeholder="192.168.100.x" class="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-mono">
            </div>
            <div class="sm:col-span-2" id="blOtaFileWrap">
              <span class="text-slate-400 block mb-1">Chọn file firmware.bin</span>
              <div class="flex flex-wrap gap-2">
                <input id="blOtaFile" type="file" accept=".bin,application/octet-stream" class="flex-1 min-w-[180px] bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-slate-200">
                <button id="blOtaBtn" onclick="blStartOtaUpload()" class="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 border border-amber-400 text-white font-semibold">Nạp Firmware OTA</button>
              </div>
            </div>
          </div>
          <div id="blOtaStatus" class="text-xs text-slate-400">Chọn đúng file .bin của Bedlight hoặc ESP32 FFT rồi bấm Nạp (không cần mở VS Code / PlatformIO).</div>
          <pre id="blOtaLog" class="hidden mt-2 bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-[11px] text-slate-300 font-mono max-h-40 overflow-auto whitespace-pre-wrap"></pre>
        </div>
      </div>

      <!-- SUB-TAB 2: REMOTE IR -->
      <div id="blPane_2" role="tabpanel" aria-labelledby="blTabBtn_2" class="hidden">
        <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
          <div class="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-slate-800">
            <span class="text-xs font-bold text-cyan-400 uppercase tracking-wide">Cài đặt 30 Phím Remote IR</span>
            <span id="blIrLastBadge" class="text-[11px] px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-300">Mã vừa bấm: --</span>
          </div>
          <div class="flex flex-wrap items-center gap-2 text-xs mb-2">
            <button onclick="blIrOp('save')" class="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 text-white font-medium">Lưu 30 phím vào Flash</button>
            <button onclick="if(confirm('Khôi phục 30 phím về mặc định (chưa lưu Flash)?'))blIrOp('reset')" class="px-3 py-1.5 rounded-lg bg-amber-800 hover:bg-amber-700 border border-amber-500 text-white font-medium">Mặc định</button>
            <button onclick="blExportIr()" class="px-3 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-600 border border-cyan-500 text-white font-medium">Xuất .json</button>
            <input id="blIrFile" type="file" accept=".json,application/json" class="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-xs max-w-[210px]">
            <button onclick="blImportIr()" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white">Khôi phục .json</button>
          </div>
          <div id="blIrStatusMsg" class="text-xs text-slate-400 mb-2">Bấm [Học] rồi chĩa remote vào mắt thu IR trên Bedlight để gán mã trực tiếp.</div>
          <div id="blIrList" class="flex flex-col gap-1.5 max-h-[460px] overflow-y-auto pr-1"></div>
        </div>
      </div>

      <!-- SUB-TAB 3: THẺ SD & GIF -->
      <div id="blPane_3" role="tabpanel" aria-labelledby="blTabBtn_3" class="hidden">
        <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2.5 border-b border-slate-800">
            <span class="text-xs font-bold text-cyan-400 uppercase tracking-wide">Quản lý Thẻ SD &amp; Thư viện GIF (/gifs)</span>
            <div class="flex gap-1.5 text-xs">
              <button onclick="blScr('sd_toggle')" id="blSdBtn" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">Tháo / Đọc SD</button>
              <button onclick="blLoadGifs()" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">Tải lại</button>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2 text-xs mb-3">
            <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Trạng thái SD: <b id="blSdStat" class="text-white">--</b></div>
            <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Dung lượng đã dùng: <b id="blSdCap" class="text-white">--</b></div>
          </div>
          <div class="flex flex-wrap gap-2 items-center mb-2 text-xs">
            <input id="blGifFile" type="file" accept=".gif,image/gif" multiple class="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200">
            <button onclick="blUploadGifs()" class="px-3.5 py-2 rounded-lg bg-cyan-700 hover:bg-cyan-600 border border-cyan-500 text-white font-medium">Tải lên nhiều GIF</button>
          </div>
          <div id="blUpProg" class="text-xs text-slate-400 mb-3">Chọn 1 hoặc nhiều tệp .gif (khuyến nghị &lt;= 320x240) để tải lên qua Wi-Fi hoặc Tunnel.</div>
          <div id="blGifList" class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5"></div>
        </div>
      </div>

      <!-- SUB-TAB 4: NHẬT KÝ & BIỂU ĐỒ -->
      <div id="blPane_4" role="tabpanel" aria-labelledby="blTabBtn_4" class="hidden">
        <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2.5 border-b border-slate-800">
            <span class="text-xs font-bold text-cyan-400 uppercase tracking-wide">Nhật ký Giấc ngủ &amp; Môi trường (/logs/sleep.csv)</span>
            <div class="flex flex-wrap gap-1.5 text-xs">
              <select id="blLogSpan" onchange="blDrawLogs()" class="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-slate-200">
                <option value="72">6 giờ gần nhất</option>
                <option value="144">12 giờ gần nhất</option>
                <option value="288" selected>24 giờ gần nhất</option>
                <option value="2000">Tất cả</option>
              </select>
              <button onclick="blLoadLogs()" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">Tải lại</button>
              <button onclick="blDownloadCsv()" class="px-2.5 py-1 rounded-lg bg-cyan-700 hover:bg-cyan-600 border border-cyan-500 text-white">Tải CSV</button>
              <button onclick="blDownloadSessionsCsv()" class="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 text-white">Tải Lịch sử Ngủ</button>
              <button onclick="blClearLogs()" class="px-2.5 py-1 rounded-lg bg-rose-800 hover:bg-rose-700 border border-rose-500 text-white">Xóa log thô</button>
              <button onclick="blClearSleepSessions()" class="px-2.5 py-1 rounded-lg bg-rose-950 hover:bg-rose-900 border border-rose-700 text-rose-200">Xóa LS Ngủ</button>
            </div>
          </div>
          <div id="blLogStats" class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs mb-3"></div>
          <canvas id="blLogChart" width="960" height="240" class="w-full h-60 bg-slate-950 border border-slate-800 rounded-xl block"></canvas>
          <div id="blLogInfo" class="text-xs text-slate-400 mt-2">Vàng: Nhiệt độ (°C) | Xanh dương: Độ ẩm (%) | Tím: CO2 (ppm) | Nền xanh: Có người | Vạch cam: Đèn | Vạch ngọc: Quạt</div>
          <div id="blSleepAnalysis" class="mt-3 flex flex-col gap-3"></div>
        </div>
      </div>

      <!-- SUB-TAB 5: CÀI ĐẶT FFT -->
      <div id="blPane_5" role="tabpanel" aria-labelledby="blTabBtn_5" class="hidden flex flex-col gap-3">
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
            <div class="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-slate-800">
              <span class="text-xs font-bold text-cyan-400 uppercase tracking-wide">Cài đặt Độ sáng Tự động FFT (NVS Flash)</span>
              <span id="blFftCfgBadge" class="text-[11px] px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-400">--</span>
            </div>
            <div class="grid grid-cols-2 gap-2 text-xs">
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">
                Ban ngày (từ giờ thức dậy)
                <div class="mt-1.5 font-bold text-cyan-300">LUÔN FULL 100% (255)</div>
              </div>
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">
                Sáng Chiều tối (0..255, 0=Tắt) <b id="blCFftEvePct" class="text-cyan-300">--</b>
                <input id="blCFftEveBr" type="number" min="0" max="255" step="1" oninput="blEl('blCFftEvePct').textContent=this.value==0?'Tắt':Math.round(this.value*100/255)+'%'" class="mt-1 w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white">
              </div>
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">
                Sáng Ban đêm (0..255, cap 18) <b id="blCFftNightPct" class="text-cyan-300">--</b>
                <input id="blCFftNightBr" type="number" min="0" max="255" step="1" oninput="blEl('blCFftNightPct').textContent=this.value==0?'Tắt':Math.round(this.value*100/255)+'%'" class="mt-1 w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white">
              </div>
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">
                Tốc độ hiệu ứng (%) <b id="blCFftSpdPct" class="text-cyan-300">--</b>
                <input id="blCFftSpdIn" type="number" min="10" max="200" step="5" onchange="blCtrl({fft_spd:this.value})" class="mt-1 w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white">
              </div>
            </div>
            <div class="flex gap-2 mt-3 text-xs">
              <button onclick="blSaveFftSettings(false)" class="px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 text-white font-medium">Lưu cài đặt FFT</button>
              <button onclick="if(confirm('Khôi phục cài đặt FFT về mặc định?'))blSaveFftSettings(true)" class="px-3.5 py-2 rounded-lg bg-amber-800 hover:bg-amber-700 border border-amber-500 text-white font-medium">Mặc định FFT</button>
            </div>
            <div id="blFftCfgSaveMsg" class="text-xs text-emerald-400 mt-2"></div>
            <div id="blFftSchedSummary" class="text-[11px] text-slate-400 mt-1.5">Khung giờ dùng chung từ tab Cài đặt Đèn (Ban đêm giữ nguyên Theme hiện tại và chỉ giảm sáng).</div>
          </div>

          <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
            <div class="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-slate-800">
              <span class="text-xs font-bold text-cyan-400 uppercase tracking-wide">Trạng thái &amp; Tự động FFT</span>
            </div>
            <div class="grid grid-cols-2 gap-2 text-xs mb-3">
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">ESP-NOW: <b id="blFftCfgOnline" class="text-white">--</b></div>
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Chế độ: <b id="blFftCfgMode" class="text-white">--</b></div>
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Chủ đề: <b id="blFftCfgTheme" class="text-white">--</b></div>
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Độ sáng Slider: <b id="blFftCfgManBr" class="text-white">--</b></div>
            </div>
            <div class="flex flex-wrap gap-2 text-xs">
              <button id="blFftCfgAutoBtn" onclick="blCtrl({action:11})" class="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 text-white font-semibold transition">Tự động FFT: --</button>
              <button onclick="blCtrl({fft_power:'toggle'})" class="px-3 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-600 border border-cyan-500 text-white">Bật/Tắt nhanh FFT</button>
            </div>
            <div class="text-[11px] text-slate-400 mt-2.5">Khi bật Tự động FFT, bảng LED tự đổi độ sáng theo Ban ngày / Chiều tối / Ban đêm và tắt lúc giới nghiêm hoặc khi rời phòng.</div>
          </div>
        </div>
      </div>

      <!-- SUB-TAB 6: THỜI TIẾT (2 NHÁNH: Ở NHÀ + THEO ĐIỆN THOẠI) -->
      <div id="blPane_6" role="tabpanel" aria-labelledby="blTabBtn_6" class="hidden flex flex-col gap-3">
        <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-bold text-cyan-400 uppercase tracking-wide">Dự báo Thời tiết — 2 Nhánh</h3>
              <p class="text-[11px] text-slate-400 mt-0.5">Màn hình LCD Bedlight chỉ hiển thị thời tiết Ở nhà. Nhánh Điện thoại tự cập nhật GPS &amp; thời tiết mỗi 1 phút.</p>
            </div>
            <div class="flex flex-wrap items-center gap-2 text-xs">
              <button type="button" onclick="blRefreshAllWeather()" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium transition flex items-center gap-1.5">
                <i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i> Làm mới tất cả
              </button>
              <button type="button" id="blSyncHomeBtn" onclick="blSyncHomeToPhoneLocation()" class="px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 text-white font-semibold transition flex items-center gap-1.5">
                <i data-lucide="map-pin" class="w-3.5 h-3.5"></i> Cập nhật vị trí Nhà theo Điện thoại
              </button>
            </div>
          </div>
          <div id="blHomeSyncMsg" class="hidden text-xs mt-2.5 px-3 py-2 rounded-xl border"></div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <!-- CARD 1: Ở NHÀ (ĐỒNG BỘ LCD) -->
          <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex flex-col gap-2.5">
            <div class="flex items-start justify-between gap-2 pb-2 border-b border-slate-800">
              <div class="min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">Ở NHÀ · LCD</span>
                  <span id="blHomeLcdBadge" class="hidden text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">Đang hiện LCD</span>
                  <span id="blHomeWxName" class="text-sm font-bold text-white truncate">P. Bình Tiên, Q.6</span>
                </div>
                <div id="blHomeWxMeta" class="text-[11px] text-slate-400 mt-1 font-mono">--</div>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <button type="button" onclick="blShowLocationOnLcd(0)" title="Xem vị trí Ở nhà trên màn hình LCD Bedlight" class="px-2.5 py-1 rounded-lg bg-cyan-800/80 hover:bg-cyan-700 border border-cyan-500/60 text-xs text-cyan-100 font-medium transition">LCD</button>
                <button type="button" id="blHomeRefreshBtn" onclick="blLoadHomeWeather(true)" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 transition">Làm mới</button>
              </div>
            </div>
            <div id="blHomeRainBanner" class="hidden px-3 py-2 rounded-xl bg-sky-900/60 border border-sky-400/50 text-sky-100 text-xs font-medium"></div>
            <div id="blHomeWxCurrent" class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs"></div>
            <div id="blHomeWxHourly" class="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-center text-xs"><div class="col-span-full text-slate-400">Đang tải...</div></div>
            <div id="blHomeWxDaily" class="flex flex-col gap-1 text-xs"></div>
          </div>

          <!-- CARD 2: THEO ĐIỆN THOẠI (DI ĐỘNG) -->
          <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex flex-col gap-2.5">
            <div class="flex items-start justify-between gap-2 pb-2 border-b border-slate-800">
              <div class="min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">ĐIỆN THOẠI · TỰ ĐỘNG 1P</span>
                  <span id="blPhoneWxName" class="text-sm font-bold text-white truncate">Chưa xác định vị trí</span>
                </div>
                <div id="blPhoneWxMeta" class="text-[11px] text-slate-400 mt-1 font-mono">Mở tab để định vị GPS &amp; cập nhật mỗi 1 phút</div>
              </div>
              <button type="button" id="blPhoneRefreshBtn" onclick="blLoadPhoneWeather(true)" class="shrink-0 px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 text-xs text-white font-medium transition">Làm mới</button>
            </div>
            <div id="blPhoneWxError" class="hidden px-3 py-2 rounded-xl bg-rose-950/60 border border-rose-500/50 text-rose-200 text-xs"></div>
            <div id="blPhoneRainBanner" class="hidden px-3 py-2 rounded-xl bg-sky-900/60 border border-sky-400/50 text-sky-100 text-xs font-medium"></div>
            <div id="blPhoneWxCurrent" class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs"></div>
            <div id="blPhoneWxHourly" class="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-center text-xs"><div class="col-span-full text-slate-400">Đang chờ định vị GPS điện thoại...</div></div>
            <div id="blPhoneWxDaily" class="flex flex-col gap-1 text-xs"></div>
            <div class="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2 flex-wrap">
              <span class="text-[11px] text-slate-400">Lưu vị trí hiện tại hoặc cập nhật Nhà:</span>
              <div class="flex flex-wrap gap-1.5">
                <button type="button" onclick="blPrefillFavFromPhone(true)" class="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 text-xs text-white font-medium transition">Lưu vào Ưa thích</button>
                <button type="button" onclick="blSyncHomeToPhoneLocation()" class="px-3 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-600 border border-cyan-500 text-xs text-white font-medium transition">Đặt vị trí này làm Nhà (Đồng bộ LCD)</button>
              </div>
            </div>
          </div>
        </div>

        <!-- SECTION 3: VỊ TRÍ ƯA THÍCH (THEO DÕI TỪ XA & XEM TRÊN LCD) -->
        <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex flex-col gap-3">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-800">
            <div>
              <div class="flex items-center gap-2 flex-wrap">
                <span class="text-xs font-bold text-cyan-400 uppercase tracking-wide">Vị trí ưa thích (Theo dõi từ xa &amp; Xem trên LCD)</span>
                <span id="blFavCountBadge" class="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-cyan-300 font-mono">0/8</span>
              </div>
              <p class="text-[11px] text-slate-400 mt-0.5">Lưu tối đa 8 địa điểm với tên riêng để theo dõi từ xa trên web và bấm <b>&lt; / &gt;</b> xem trực tiếp trên màn hình LCD Bedlight.</p>
            </div>
            <div class="flex flex-wrap items-center gap-1.5 text-xs">
              <button type="button" id="blFavRefreshBtn" onclick="blRefreshAllFavorites(true)" class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 transition">Làm mới</button>
              <button type="button" onclick="blToggleAddFavPanel()" class="px-3 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-600 border border-cyan-500 text-white font-semibold transition">+ Thêm vị trí</button>
            </div>
          </div>

          <div id="blFavLcdMsg" class="hidden text-xs px-3 py-2 rounded-xl border"></div>

          <!-- FORM THÊM VỊ TRÍ ƯA THÍCH -->
          <div id="blAddFavPanel" class="hidden bg-slate-950/80 border border-cyan-500/40 rounded-xl p-3 flex flex-col gap-2.5 text-xs">
            <div class="flex flex-wrap items-center gap-2">
              <input id="blFavSearchIn" type="text" placeholder="Tìm theo tên địa điểm (vd: Da Lat, Quan 1, Ha Noi)..." onkeydown="if(event.key==='Enter'){event.preventDefault();blSearchGeoLocations();}" class="flex-1 min-w-[200px] bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white focus:border-cyan-500 focus:outline-none">
              <button type="button" onclick="blSearchGeoLocations()" class="px-3 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-600 border border-cyan-500 text-white font-medium">Tìm</button>
              <button type="button" onclick="blPrefillFavFromPhone(false)" class="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 text-white font-medium">Lấy từ vị trí Điện thoại</button>
            </div>
            <div id="blFavSearchResults" class="hidden flex flex-wrap gap-1.5"></div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <span class="text-slate-400 block mb-1">Tên hiển thị</span>
                <input id="blFavNameIn" type="text" maxlength="40" placeholder="VD: Công ty / Trường học" class="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white">
              </div>
              <div>
                <span class="text-slate-400 block mb-1">Vĩ độ (Lat)</span>
                <input id="blFavLatIn" type="text" placeholder="10.7721" class="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-mono">
              </div>
              <div>
                <span class="text-slate-400 block mb-1">Kinh độ (Lon)</span>
                <input id="blFavLonIn" type="text" placeholder="106.6579" class="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-mono">
              </div>
            </div>
            <div class="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button type="button" onclick="blToggleAddFavPanel(false)" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300">Đóng</button>
              <button type="button" onclick="blAddFavoriteLocation()" class="px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 text-white font-semibold">Lưu vị trí ưa thích</button>
            </div>
            <div id="blFavFormMsg" class="hidden text-xs"></div>
          </div>

          <!-- LƯỚI DANH SÁCH VỊ TRÍ ƯA THÍCH -->
          <div id="blFavGrid" class="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs"></div>
        </div>
      </div>
    </div>
  `;

  if (typeof lucide !== 'undefined') lucide.createIcons();
  blDomBuilt = true;
  blRestoreCachedPhoneWeather();
  blRenderFavGrid();
}

function updateAppSwitcherStyles() {
  const isBed = blCurrentApp === 'bedlight';
  const isProj = blCurrentApp === 'projects';
  const isProt = blCurrentApp === 'proteus';
  const isInv = !isBed && !isProj && !isProt;
  const activeCls = 'bg-emerald-600 text-white border-emerald-400 shadow-md shadow-emerald-950/50';
  const activeProjCls = 'bg-violet-600 text-white border-violet-400 shadow-md shadow-violet-950/50';
  const activeProtCls = 'bg-sky-600 text-white border-sky-400 shadow-md shadow-sky-950/50';
  const activeBedCls = 'bg-cyan-600 text-white border-cyan-400 shadow-md shadow-cyan-950/50';
  const idleCls = 'bg-slate-800/80 text-slate-300 border-slate-700 hover:text-white hover:bg-slate-800';

  const invBtn = blEl('appSwitchBtn_inventory');
  const projBtn = blEl('appSwitchBtn_projects');
  const protBtn = blEl('appSwitchBtn_proteus');
  const bedBtn = blEl('appSwitchBtn_bedlight');
  if (invBtn) invBtn.className = `flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition whitespace-nowrap ${isInv ? activeCls : idleCls}`;
  if (projBtn) projBtn.className = `flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition whitespace-nowrap ${isProj ? activeProjCls : idleCls}`;
  if (protBtn) protBtn.className = `flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition whitespace-nowrap ${isProt ? activeProtCls : idleCls}`;
  const hideBed = typeof isOwnerAccount === 'function' && !isOwnerAccount();
  if (bedBtn) bedBtn.className = `${hideBed ? 'hidden ' : ''}flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition whitespace-nowrap ${isBed ? activeBedCls : idleCls}`;
}

async function switchWorkspaceApp(targetApp) {
  if (targetApp === 'bedlight' && typeof isOwnerAccount === 'function' && !isOwnerAccount()) {
    targetApp = 'inventory';
  }
  if (targetApp === 'bedlight') blCurrentApp = 'bedlight';
  else if (targetApp === 'projects') blCurrentApp = 'projects';
  else if (targetApp === 'proteus') blCurrentApp = 'proteus';
  else blCurrentApp = 'inventory';

  sessionStorage.setItem('ee_active_workspace_app', blCurrentApp);
  updateAppSwitcherStyles();

  const showInventory = blCurrentApp === 'inventory';
  const desktopActions = blEl('inventoryDesktopActions');
  if (desktopActions) {
    if (!showInventory) {
      desktopActions.classList.add('hidden');
      desktopActions.classList.remove('sm:flex');
    } else {
      desktopActions.classList.add('hidden', 'sm:flex');
    }
  }

  const invIds = [
    'inventoryMobileQuick',
    'inventoryHeaderSection',
    'inventoryMainSection'
  ];
  invIds.forEach(id => {
    const el = blEl(id);
    if (!el) return;
    if (!showInventory) el.classList.add('hidden');
    else el.classList.remove('hidden');
  });

  const projView = blEl('projectsAppView');
  if (projView) {
    if (blCurrentApp === 'projects') {
      if (typeof renderProjectsWorkspace === 'function') renderProjectsWorkspace();
      projView.classList.remove('hidden');
    } else {
      if (typeof phStopSimLoop === 'function') phStopSimLoop();
      projView.classList.add('hidden');
    }
  }

  const protView = blEl('proteusAppView');
  if (protView) {
    if (blCurrentApp === 'proteus') {
      if (typeof renderProteusWorkspace === 'function') renderProteusWorkspace();
      protView.classList.remove('hidden');
    } else {
      if (typeof phProteusStopAutoClock === 'function') phProteusStopAutoClock();
      if (typeof phProteusFlushDraftSave === 'function') phProteusFlushDraftSave();
      if (typeof phProteusClosePropModal === 'function') phProteusClosePropModal();
      protView.classList.add('hidden');
    }
  }

  const bedView = blEl('bedlightAppView');
  if (blCurrentApp === 'bedlight') {
    buildBedlightUI();
    if (bedView) bedView.classList.remove('hidden');
    await ensureBedlightGatewayAndConnect();
  } else {
    if (bedView) bedView.classList.add('hidden');
    stopBedlightRealtime();
  }
}

async function ensureBedlightGatewayAndConnect() {
  const lanLink = blEl('blLanFallbackLink');
  if (lanLink) lanLink.href = 'http://' + getBedlightFallbackHost();

  await blRefreshStatus(true);
  startBedlightRealtime();
  if (!blWxLoaded) {
    blWxLoaded = true;
    blLoadHomeWeather(false);
  }
  if (blSubTab === 1) { blLoadOtaTargets(); blLoadHealth(); }
  if (blSubTab === 2) blLoadIrList();
  if (blSubTab === 3) blLoadGifs();
  if (blSubTab === 4) blLoadLogs();
  if (blSubTab === 6) {
    blLoadHomeWeather(false);
    blLoadPhoneWeather(false);
    blStartPhoneWeatherAuto();
    blLoadFavorites(true).then(() => blRefreshAllFavorites(false));
  }
}

let blWs = null;
function blSetConnBadge(text, state = 'ok') {
  const badge = blEl('blConnBadge');
  if (!badge) return;
  badge.textContent = text;
  if (state === 'ok') {
    badge.className = 'text-[11px] px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-medium';
  } else if (state === 'warn') {
    badge.className = 'text-[11px] px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 font-medium';
  } else {
    badge.className = 'text-[11px] px-2.5 py-1 rounded-full bg-rose-500/15 border border-rose-500/40 text-rose-300 font-medium';
  }
}

function startBedlightRealtime() {
  stopBedlightRealtime();
  const mode = getBedlightTransportMode();
  const base = getBedlightApiBase();

  if (mode === 'direct') {
    try {
      blWs = new WebSocket(`ws://${window.location.hostname}:81/`);
      blWs.onopen = () => {
        blSetConnBadge('Direct LAN WS', 'ok');
        if (blPollTimer) {
          clearInterval(blPollTimer);
          blPollTimer = null;
        }
      };
      blWs.onmessage = (ev) => {
        try {
          if (!ev.data) return;
          blApplyStatus(JSON.parse(ev.data));
          const banner = blEl('blOfflineBanner');
          if (banner) banner.classList.add('hidden');
        } catch (e) {}
      };
      blWs.onerror = () => blSetConnBadge('LAN Polling (2s)', 'warn');
      blWs.onclose = () => {
        blWs = null;
        blSetConnBadge('LAN Polling (2s)', 'warn');
        if (!blPollTimer) {
          blPollTimer = setInterval(() => {
            if (blCurrentApp === 'bedlight') blRefreshStatus(false);
          }, 2000);
        }
        if (!blWsReconnectTimer && blCurrentApp === 'bedlight') {
          blWsReconnectTimer = setTimeout(() => {
            blWsReconnectTimer = null;
            if (blCurrentApp === 'bedlight' && getBedlightTransportMode() === 'direct') {
              startBedlightRealtime();
            }
          }, 5000);
        }
      };
      return;
    } catch (e) {}
  }

  if (mode === 'gateway') {
    try {
      blSse = new EventSource(base + '/api/bedlight/stream');
      blSse.onopen = () => blSetConnBadge('Gateway SSE', 'ok');
      blSse.onmessage = (ev) => {
        try {
          if (!ev.data || ev.data === '{}') return;
          blApplyStatus(JSON.parse(ev.data));
          const banner = blEl('blOfflineBanner');
          if (banner) banner.classList.add('hidden');
        } catch (e) {}
      };
      blSse.onerror = () => {
        blSetConnBadge('Gateway Polling', 'warn');
        if (!blPollTimer) {
          blPollTimer = setInterval(() => {
            if (blCurrentApp === 'bedlight') blRefreshStatus(false);
          }, 3000);
        }
      };
      return;
    } catch (e) {}
  }

  // Chế độ Firebase 24/7 (không cần bật Laptop)
  const fbBase = blGetFirebaseBase();
  try {
    blSse = new EventSource(fbBase + '/status.json');
    blSse.addEventListener('put', (ev) => {
      try {
        const pkg = JSON.parse(ev.data);
        if (pkg && pkg.data && typeof pkg.data === 'object') {
          const age = pkg.data.epoch ? Math.abs(Math.floor(Date.now() / 1000) - Number(pkg.data.epoch)) : 0;
          if (pkg.path === '/' || !pkg.path) {
            blApplyStatus(pkg.data, age < 45);
          } else {
            blRefreshStatus(false);
          }
          blSetConnBadge(age < 45 ? 'Firebase 24/7' : 'ESP32 Ngoại tuyến', age < 45 ? 'ok' : 'warn');
          const banner = blEl('blOfflineBanner');
          if (banner) banner.classList.add('hidden');
        }
      } catch (e) {}
    });
    blSse.addEventListener('patch', () => blRefreshStatus(false));
    blSse.onerror = () => blSetConnBadge('Firebase Polling', 'warn');
  } catch (e) {}

  blPollTimer = setInterval(() => {
    if (blCurrentApp === 'bedlight') blRefreshStatus(false);
  }, 12000);
}

function stopBedlightRealtime(stopHeader = false) {
  blStopPhoneWeatherAuto();
  if (blWsReconnectTimer) {
    clearTimeout(blWsReconnectTimer);
    blWsReconnectTimer = null;
  }
  if (blSlideTailTimer) {
    clearTimeout(blSlideTailTimer);
    blSlideTailTimer = null;
  }
  if (blWs) {
    try { blWs.onclose = null; blWs.close(); } catch (e) {}
    blWs = null;
  }
  if (blSse) {
    try { blSse.close(); } catch (e) {}
    blSse = null;
  }
  if (blPollTimer) {
    clearInterval(blPollTimer);
    blPollTimer = null;
  }
  if (stopHeader) {
    if (blHeaderTimer) {
      clearInterval(blHeaderTimer);
      blHeaderTimer = null;
    }
    blCfgInit = false;
  }
}

async function blManualReconnect() {
  await blRefreshStatus(true);
  startBedlightRealtime();
}

function blShowTab(idx) {
  blSubTab = idx;
  for (let i = 0; i < 7; i++) {
    const pane = blEl('blPane_' + i);
    const btn = blEl('blTabBtn_' + i);
    const isAct = i === idx;
    if (pane) pane.classList.toggle('hidden', !isAct);
    if (btn) {
      btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
      btn.className = isAct
        ? "relative shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-semibold border transition bg-cyan-600 text-white border-cyan-400 after:content-[''] after:absolute after:inset-x-3 after:bottom-0.5 after:border-b-2 after:border-cyan-200"
        : 'relative shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-semibold border transition bg-slate-900 text-slate-400 border-slate-800 hover:text-white';
      if (isAct && typeof btn.scrollIntoView === 'function') {
        try { btn.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) {}
      }
    }
  }
  if (idx === 1) { blLoadOtaTargets(); blLoadHealth(); }
  if (idx === 2) blLoadIrList();
  if (idx === 3) blLoadGifs();
  if (idx === 4) blLoadLogs();
  if (idx === 6) {
    if (!blHomeWxLastAt || (Date.now() - blHomeWxLastAt >= 60000)) {
      blLoadHomeWeather(false);
    }
    if (!blPhoneLastCoords || (Date.now() - blPhoneLastCoords.updatedAt >= BL_PHONE_WX_INTERVAL_MS)) {
      blLoadPhoneWeather(false);
    }
    blStartPhoneWeatherAuto();
    if (!blFavLoadedRemote) blLoadFavorites(true).then(() => blRefreshAllFavorites(false));
    else blRefreshAllFavorites(false);
  } else {
    blStopPhoneWeatherAuto();
  }
}

async function blSendFirebaseCmd(payload) {
  const fbBase = blGetFirebaseBase();
  const body = Object.assign({
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
  }, payload);
  const res = await blFetchWithTimeout(fbBase + '/cmds.json', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }, 6000);
  if (!res.ok) throw new Error(`Firebase HTTP ${res.status}`);
  return res;
}

async function blFetch(path, options = {}) {
  const mode = getBedlightTransportMode();
  const base = getBedlightApiBase();
  const prefix = (mode === 'direct') ? '/api/' : '/api/bedlight/';
  const res = await blFetchWithTimeout(base + prefix + path, options, 8000);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

function blCoerceIntFields(obj, keys) {
  const out = Object.assign({}, obj);
  keys.forEach((k) => {
    if (out[k] !== undefined && out[k] !== null && out[k] !== '') {
      const n = Number(out[k]);
      if (Number.isFinite(n)) out[k] = Math.round(n);
    }
  });
  return out;
}

async function blPostForm(path, obj) {
  if (getBedlightTransportMode() === 'direct' && blWs && blWs.readyState === WebSocket.OPEN) {
    let wsPayload = null;
    if (path === 'control') wsPayload = Object.assign({ type: 'ctrl' }, blCoerceIntFields(obj, ['lamp', 'fan', 'action', 'fft_br', 'fft_spd', 'fft_theme']));
    else if (path === 'scene') wsPayload = { type: 'scene', scene: String(obj.scene || '') };
    else if (path === 'sleeptimer') wsPayload = { type: 'sleep', min: Number(obj.min || 0) };
    else if (path === 'screen') wsPayload = Object.assign({ type: 'screen', cmd: String(obj.cmd || '') }, obj.val !== undefined ? { val: Number(obj.val) } : {});
    if (wsPayload) {
      try {
        blWs.send(JSON.stringify(wsPayload));
        return { ok: true, via: 'ws' };
      } catch (e) {}
    }
  }
  if (getBedlightTransportMode() === 'firebase') {
    if (path === 'control') {
      return blSendFirebaseCmd(Object.assign({ op: 'control' }, blCoerceIntFields(obj, ['lamp', 'fan', 'action', 'fft_br', 'fft_spd', 'fft_theme'])));
    }
    if (path === 'scene') return blSendFirebaseCmd({ op: 'scene', scene: obj.scene });
    if (path === 'sleeptimer') return blSendFirebaseCmd({ op: 'sleeptimer', min: Number(obj.min || 0) });
    if (path === 'screen') return blSendFirebaseCmd(Object.assign({ op: 'screen' }, blCoerceIntFields(obj, ['val'])));
    if (path === 'settings') return blSendFirebaseCmd(Object.assign({ op: 'settings' }, blCoerceIntFields(obj, ['reset', 'maxDist', 'offDelay', 'nightBr', 'fftDayBr', 'fftEveBr', 'fftNightBr', 'eveHour', 'eveMin', 'nigHour', 'nigMin', 'curHour', 'curMin', 'wakHour', 'wakMin', 'lcdBrAct', 'lcdBrDim', 'lcdDimSec', 'fanCliEn', 'fanTempOnX10', 'fanCo2On', 'fanSlpEn'])));
    if (path === 'slots') return blSendFirebaseCmd(Object.assign({ op: 'slots' }, blCoerceIntFields(obj, ['s0', 's1', 's2', 's3', 's4'])));
    if (path === 'location') return blSendFirebaseCmd({ op: 'location', lat: String(obj.lat || ''), lon: String(obj.lon || ''), name: String(obj.name || '') });
    if (path === 'ir/action') {
      const idxNum = (obj.idx !== undefined && obj.idx !== null && obj.idx !== '') ? Number(obj.idx) : undefined;
      const r = await blSendFirebaseCmd({ op: 'ir_action', op2: obj.op, idx: idxNum, hex: obj.hex });
      setTimeout(() => blLoadIrList(), 900);
      return r;
    }
    if (path === 'gifs/play') return blSendFirebaseCmd({ op: 'gif_play', name: obj.name });
    if (path === 'logs/clear') return blSendFirebaseCmd({ op: 'logs_clear', scope: obj.scope || 'raw' });
    if (path === 'scd40/calibrate') return blSendFirebaseCmd({ op: 'scd40_frc' });
    if (path === 'health/clear') return blSendFirebaseCmd({ op: 'health_clear' });
    if (path === 'gifs/delete') {
      alert('Xóa file GIF trên thẻ SD chỉ thực hiện khi mở trực tiếp http://' + getBedlightFallbackHost() + ' trong Wi-Fi nhà.');
      return { ok: false };
    }
  }
  const body = new URLSearchParams(obj).toString();
  const res = await blFetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });
  setTimeout(() => blRefreshStatus(false), 150);
  return res;
}

function blCtrl(p) { return blPostForm('control', blCoerceIntFields(p, ['lamp', 'fan', 'action', 'fft_br', 'fft_spd', 'fft_theme'])); }
function blScene(s) { return blPostForm('scene', { scene: s }); }
function blSetSleep(m) { return blPostForm('sleeptimer', { min: Number(m || 0) }); }
function blScr(c, v) { return blPostForm('screen', v !== undefined ? { cmd: c, val: Number(v) } : { cmd: c }); }

function blOnSlide(key, val) {
  const numVal = Number(val);
  blSliderHoldUntil[key] = Date.now() + 2000;
  if (key === 'lamp' && blEl('blLampPct')) blEl('blLampPct').textContent = Math.round(numVal * 100 / 255) + '%';
  if (key === 'fft_br' && blEl('blFftBrLbl')) blEl('blFftBrLbl').textContent = numVal;
  if (key === 'fft_spd' && blEl('blFftSpdLbl')) blEl('blFftSpdLbl').textContent = numVal + '%';
  const throttleMs = (getBedlightTransportMode() === 'firebase') ? 220 : 65;
  const now = Date.now();
  const sendNow = () => {
    const p = {};
    p[key] = numVal;
    blCtrl(p);
  };
  if (now - blSlideAt >= throttleMs) {
    blSlideAt = now;
    sendNow();
  }
  if (blSlideTailTimer) clearTimeout(blSlideTailTimer);
  blSlideTailTimer = setTimeout(() => {
    blSlideTailTimer = null;
    blSlideAt = Date.now();
    sendNow();
  }, throttleMs + 40);
}

function blCommitSlide(key, val) {
  const numVal = Number(val);
  blSliderHoldUntil[key] = Date.now() + 2000;
  if (blSlideTailTimer) {
    clearTimeout(blSlideTailTimer);
    blSlideTailTimer = null;
  }
  const p = {};
  p[key] = numVal;
  blCtrl(p);
}

function blUpdateHeaderChip(d, online) {
  const chip = blEl('blHeaderBadge');
  if (!chip) return;
  if (online && d) {
    const tStr = d.wxValid ? ` ${Number(d.temp).toFixed(1)}°C` : '';
    chip.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block"></span><span>${tStr || 'Online'}</span>`;
    chip.className = 'inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-mono';
  } else {
    chip.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-slate-500 inline-block"></span>`;
    chip.className = 'inline-flex items-center text-[10px] px-1 py-0.5 rounded-full bg-slate-800 text-slate-400';
  }
}

function blApplyStatus(d, isOnline = true) {
  if (!d || typeof d.lamp === 'undefined') return;
  if (d.ip) {
    localStorage.setItem('ee_bedlight_last_ip', d.ip);
    const lanLink = blEl('blLanFallbackLink');
    if (lanLink) lanLink.href = 'http://' + d.ip;
  }
  blUpdateHeaderChip(d, isOnline);

  if (!blDomBuilt) return;
  blEl('blTopMeta').textContent = `${d.time || '--:--:--'} | RSSI: ${d.rssi}dBm | SD: ${d.sd ? 'OK' : '--'} | ${d.ip}`;
  const ab = blEl('blAutoModeBtn');
  if (ab) {
    const autoOn = d.autoMode !== false;
    ab.textContent = autoOn ? 'Tự động Đèn: ĐANG BẬT' : 'Tự động Đèn: ĐANG TẮT';
    ab.className = autoOn
      ? 'px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 text-white font-semibold transition'
      : 'px-3 py-1.5 rounded-lg bg-rose-800 hover:bg-rose-700 border border-rose-500 text-white font-semibold transition';
  }
  const fbBtn = blEl('blFftAutoBtn');
  if (fbBtn) {
    const fftAutoOn = d.fftAutoMode !== false;
    fbBtn.textContent = fftAutoOn ? 'Tự động FFT: ĐANG BẬT' : 'Tự động FFT: ĐANG TẮT';
    fbBtn.className = fftAutoOn
      ? 'px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 text-white font-semibold transition'
      : 'px-2.5 py-1.5 rounded-lg bg-rose-800 hover:bg-rose-700 border border-rose-500 text-white font-semibold transition';
  }

  const rb = blEl('blRadarBadge');
  rb.textContent = d.radar ? `CÓ NGƯỜI (${d.dist}cm)` : (d.cd >= 0 ? `TẮT SAU ${d.cd}s` : 'PHÒNG TRỐNG');
  rb.className = `text-[11px] px-2.5 py-0.5 rounded-full border font-medium ${d.radar ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : 'bg-slate-800 border-slate-700 text-slate-400'}`;

  blEl('blCfgLiveDist').textContent = `Radar: ${d.radar ? d.dist + 'cm' : 'Trống'}`;
  const maxD = Math.max(0, Number(d.settings?.maxDist ?? 250));
  blEl('blRadarFill').style.width = Math.min(100, (d.dist * 100) / 600) + '%';
  blEl('blRadarMark').style.left = Math.min(100, (maxD * 100) / 600) + '%';
  blEl('blRadarDistTxt').textContent = `Khoảng cách: ${d.dist} cm / Ngưỡng cài: ${maxD} cm`;

  blEl('blLampVal').textContent = d.lamp > 0 ? `${Math.round(d.lamp * 100 / 255)}% (${d.lamp})` : 'TẮT';
  if (Date.now() >= blSliderHoldUntil.lamp) {
    blEl('blLampPct').textContent = `${Math.round(d.lamp * 100 / 255)}%`;
    if (document.activeElement !== blEl('blLampSlider')) blEl('blLampSlider').value = d.lamp;
  }
  blEl('blFanVal').textContent = d.fan ? 'ĐANG BẬT' : 'TẮT';

  const sm = blEl('blSleepMeta');
  sm.textContent = d.sleepRemSec >= 0 ? `Hẹn giờ còn: ${Math.floor(d.sleepRemSec / 60)}p ${d.sleepRemSec % 60}s` : 'Hẹn giờ: Tắt';
  sm.className = `text-[11px] px-2.5 py-0.5 rounded-full border ${d.sleepRemSec >= 0 ? 'bg-amber-500/15 border-amber-500/40 text-amber-300' : 'bg-slate-800 border-slate-700 text-slate-400'}`;

  const fb = blEl('blFftBadge');
  fb.textContent = d.fftOnline ? (d.fftOn ? 'TRỰC TUYẾN (BẬT)' : 'TRỰC TUYẾN (TẮT)') : 'NGOẠI TUYẾN';
  fb.className = `text-[11px] px-2.5 py-0.5 rounded-full border ${d.fftOnline ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : 'bg-amber-500/15 border-amber-500/40 text-amber-300'}`;

  const fftModeTxt = d.fftMode == 2 ? (d.fftOn ? 'TỰ ĐỘNG SYNC' : 'TỰ ĐỘNG (TẮT)') : (d.fftMode == 1 ? (d.fftAutoMode !== false ? 'THỦ CÔNG (TẠM)' : 'THỦ CÔNG') : 'TẮT');
  blEl('blFftMode').textContent = fftModeTxt;
  const blThemeLabels = ['0: F1', '1: Lửa', '2: Mưa', '3: Sóng', '4: Nyan', '5: Bánh kem', '6: Sao băng', '7: Phòng ngủ'];
  blEl('blFftTheme').textContent = blThemeLabels[d.fftTheme] || `Chủ đề ${d.fftTheme}`;
  if (blEl('blFanAutoLbl')) blEl('blFanAutoLbl').textContent = `Auto Quạt: ${d.fanAutoReason || '--'}`;
  if (blEl('blFanCliBadge')) blEl('blFanCliBadge').textContent = d.fanAutoReason || '--';
  if (blEl('blRoomBadge')) {
    const rm = d.room || {};
    const ok = !!rm.valid;
    const co2 = Number(rm.co2 || 0);
    const rb2 = blEl('blRoomBadge');
    rb2.textContent = !ok ? 'CHỜ DỮ LIỆU' : (co2 >= 1200 ? 'CO2 CAO!' : (co2 >= 800 ? 'HƠI BÍ' : 'THOÁNG MÁT'));
    rb2.className = `text-[11px] px-2.5 py-0.5 rounded-full border font-medium ${!ok ? 'bg-slate-800 border-slate-700 text-slate-400' : (co2 >= 1200 ? 'bg-rose-500/20 border-rose-500/50 text-rose-300' : (co2 >= 800 ? 'bg-amber-500/15 border-amber-500/40 text-amber-300' : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'))}`;
    blEl('blRoomTemp').textContent = rm.hasTemp ? `${Number(rm.temp).toFixed(1)} °C` : '--';
    blEl('blRoomHum').textContent = (ok && Number(rm.hum) > 0) ? `${Number(rm.hum).toFixed(1)} %` : '--';
    const co2El = blEl('blRoomCo2');
    co2El.textContent = co2 > 0 ? `${co2} ppm` : '--';
    co2El.className = `text-base ${co2 >= 1200 ? 'text-rose-400' : (co2 >= 800 ? 'text-amber-300' : (co2 > 0 ? 'text-emerald-300' : 'text-white'))}`;
    const mkChip = (name, st, warn = false) => `<span class="px-1.5 py-0.5 rounded border ${st ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : (warn ? 'bg-amber-500/15 border-amber-500/40 text-amber-300' : 'bg-slate-900 border-slate-700 text-slate-500')}">${name}</span>`;
    blEl('blRoomSensors').innerHTML =
      mkChip('SHT45', !!rm.shtOk) +
      mkChip('SCD40', !!rm.scdOk) +
      mkChip(rm.rtcValid ? 'DS3231' : (rm.rtcOk ? 'RTC:0' : 'DS3231'), !!rm.rtcValid, !!rm.rtcOk && !rm.rtcValid) +
      mkChip('PAJ7620', !!rm.pajOk);
  }
  if (Date.now() >= blHomeLocOverrideUntilMs && d.lat && d.lon) {
    const nextHome = {
      lat: String(d.lat),
      lon: String(d.lon),
      name: String(d.locName || blHomeLoc.name || BL_DEFAULT_HOME_LOC.name)
    };
    const changed = nextHome.lat !== blHomeLoc.lat || nextHome.lon !== blHomeLoc.lon || nextHome.name !== blHomeLoc.name;
    blHomeLoc = nextHome;
    if (changed) {
      try { localStorage.setItem('ee_bedlight_home_loc', JSON.stringify(blHomeLoc)); } catch (e) {}
    }
    if (blEl('blHomeWxName')) blEl('blHomeWxName').textContent = blHomeLoc.name;
    if (blPhoneLastCoords && blEl('blPhoneWxMeta')) {
      const distTxt = blFormatDistFromHome(blPhoneLastCoords.lat, blPhoneLastCoords.lon);
      const tStr = new Date(blPhoneLastCoords.updatedAt).toLocaleTimeString('vi-VN');
      blEl('blPhoneWxMeta').textContent = `${blPhoneLastCoords.lat.toFixed(4)}, ${blPhoneLastCoords.lon.toFixed(4)} (±${Math.round(blPhoneLastCoords.accuracy || 0)}m) · ${distTxt} · ${tStr}`;
    }
  }
  const homeRainBanner = blEl('blHomeRainBanner');
  if (homeRainBanner) {
    const rp = Number(d.rainAlertPct || 0);
    if (rp >= 70) {
      homeRainBanner.textContent = `Cảnh báo mưa sắp tới tại nhà (3h tới): xác suất ${rp}% — nhớ mang áo mưa / đóng cửa sổ!`;
      homeRainBanner.classList.remove('hidden');
    } else if (!homeRainBanner.dataset.wxSource) {
      homeRainBanner.classList.add('hidden');
    }
  }
  blEl('blFftTrack').textContent = d.fftTrack || '--';
  if (Date.now() >= blSliderHoldUntil.fft_br) {
    blEl('blFftBrLbl').textContent = d.fftBr;
    if (document.activeElement !== blEl('blFftBr')) blEl('blFftBr').value = d.fftBr;
  }
  if (Date.now() >= blSliderHoldUntil.fft_spd) {
    blEl('blFftSpdLbl').textContent = d.fftSpd + '%';
    if (document.activeElement !== blEl('blFftSpd')) blEl('blFftSpd').value = d.fftSpd;
  }

  const fftCfgBadge = blEl('blFftCfgBadge');
  if (fftCfgBadge) {
    fftCfgBadge.textContent = d.fftOnline ? (d.fftOn ? 'ON' : 'OFF') : 'OFFLINE';
    fftCfgBadge.className = `text-[11px] px-2.5 py-0.5 rounded-full border ${d.fftOnline ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : 'bg-amber-500/15 border-amber-500/40 text-amber-300'}`;
    blEl('blFftCfgOnline').textContent = d.fftOnline ? 'Đã kết nối' : 'Mất kết nối';
    blEl('blFftCfgMode').textContent = fftModeTxt;
    blEl('blFftCfgTheme').textContent = blThemeLabels[d.fftTheme] || `Chủ đề ${d.fftTheme}`;
    blEl('blFftCfgManBr').textContent = `${d.fftBr} (${Math.round(d.fftBr * 100 / 255)}%)`;
    blEl('blCFftSpdPct').textContent = d.fftSpd + '%';
    if (document.activeElement !== blEl('blCFftSpdIn')) blEl('blCFftSpdIn').value = d.fftSpd;
    const fcab = blEl('blFftCfgAutoBtn');
    if (fcab) {
      const fon = d.fftAutoMode !== false;
      fcab.textContent = fon ? 'Tự động FFT: ĐANG BẬT' : 'Tự động FFT: ĐANG TẮT';
      fcab.className = fon
        ? 'px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 text-white font-semibold transition'
        : 'px-3 py-1.5 rounded-lg bg-rose-800 hover:bg-rose-700 border border-rose-500 text-white font-semibold transition';
    }
  }

  Array.from(blEl('blThemeBtns').children).forEach((b, i) => {
    const active = d.fftOnline && d.fftTheme === i;
    b.className = active
      ? 'px-2.5 py-1 rounded-md bg-cyan-700 border border-cyan-400 text-white'
      : 'px-2.5 py-1 rounded-md bg-slate-800 border border-slate-700 text-slate-200';
  });

  blEl('blTabMeta').textContent = `Tab ${d.curTab}${d.screenBlanked ? ' (LCD Tắt)' : ''}`;
  blEl('blPinBtn').textContent = d.gifPinned ? 'Bỏ ghim GIF' : 'Ghim GIF';
  blEl('blHudBtn').textContent = d.gifHud ? 'Ẩn HUD' : 'Hiện HUD';
  blEl('blSdStat').textContent = d.sd ? 'Đã kết nối' : 'Đã ngắt / Không có';
  blEl('blSdCap').textContent = d.sd ? `${d.sdUsedMb} / ${d.sdTotalMb} MB` : '--';
  blEl('blSdBtn').textContent = d.sd ? 'Tháo Thẻ SD' : 'Đọc lại Thẻ SD';

  blEl('blSysHealth').innerHTML = `
    <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Thời gian chạy: <b class="text-white">${blFmtUptime(d.uptimeSec || 0)}</b></div>
    <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">RAM trống: <b class="text-white">${Number(d.freeHeapKb || 0)} KB</b></div>
    <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Wi-Fi RSSI: <b class="text-white">${Number(d.rssi || 0)} dBm</b></div>
    <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Nhiệt độ chip: <b class="text-white">${Number(d.chipTemp || 0).toFixed(1)} °C</b></div>
    <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Tên miền: <b class="text-white">${blEscHtml(d.host || '')}.local</b></div>
    <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Địa chỉ IP: <b class="text-white">${blEscHtml(d.ip || '')}</b></div>
  `;

  const nextWxViewIdx = (d.wxViewIdx !== undefined && d.wxViewIdx !== null) ? Number(d.wxViewIdx) : -1;
  if (nextWxViewIdx !== blLcdWxViewIdx) {
    blLcdWxViewIdx = nextWxViewIdx;
    const hBadge = blEl('blHomeLcdBadge');
    if (hBadge) hBadge.classList.toggle('hidden', blLcdWxViewIdx !== 0);
    if (blEl('blFavGrid')) blRenderFavGrid();
  }

  if (!blCfgInit && d.settings && Date.now() >= blCfgHoldUntilMs) {
    blCfgInit = true;
    const fmtHM = (h, m) => String(Math.max(0, Math.min(23, Number(h) || 0))).padStart(2, '0') + ':' + String(Math.max(0, Math.min(59, Number(m) || 0))).padStart(2, '0');
    blEl('blCMaxDist').value = d.settings.maxDist;
    blEl('blCOffDelay').value = d.settings.offDelay;
    blEl('blCNightBr').value = d.settings.nightBr;
    blEl('blCEveT').value = fmtHM(d.settings.eveHour, d.settings.eveMin ?? 0);
    blEl('blCNigT').value = fmtHM(d.settings.nigHour, d.settings.nigMin ?? 0);
    blEl('blCCurT').value = fmtHM(d.settings.curHour, d.settings.curMin ?? 0);
    blEl('blCWakT').value = fmtHM(d.settings.wakHour, d.settings.wakMin ?? 0);
    if (blEl('blCLcdBrAct')) blEl('blCLcdBrAct').value = d.settings.lcdBrAct ?? 220;
    if (blEl('blCLcdBrDim')) blEl('blCLcdBrDim').value = d.settings.lcdBrDim ?? 15;
    if (blEl('blCLcdDimSec')) blEl('blCLcdDimSec').value = d.settings.lcdDimSec ?? 25;
    if (blEl('blCFftEveBr')) {
      const fe = d.settings.fftEveBr ?? 255, fn = d.settings.fftNightBr ?? 160;
      blEl('blCFftEveBr').value = fe;
      blEl('blCFftNightBr').value = fn;
      blEl('blCFftEvePct').textContent = fe == 0 ? 'Tắt' : Math.round(fe * 100 / 255) + '%';
      blEl('blCFftNightPct').textContent = fn == 0 ? 'Tắt' : Math.round(fn * 100 / 255) + '%';
      blEl('blFftSchedSummary').textContent = `Khung giờ: Ngày FULL 100% (${fmtHM(d.settings.wakHour, d.settings.wakMin ?? 0)}→${fmtHM(d.settings.eveHour, d.settings.eveMin ?? 0)}) | Tối ${fmtHM(d.settings.eveHour, d.settings.eveMin ?? 0)}→${fmtHM(d.settings.nigHour, d.settings.nigMin ?? 0)} | Đêm giữ Theme & giảm sáng (${fmtHM(d.settings.nigHour, d.settings.nigMin ?? 0)}→${fmtHM(d.settings.curHour, d.settings.curMin ?? 0)})`;
    }
    if (blEl('blCFanCliEn')) {
      blEl('blCFanCliEn').checked = d.settings.fanCliEn !== false;
      blEl('blCFanSlpEn').checked = !!d.settings.fanSlpEn;
      blEl('blCFanTempOn').value = Number(d.settings.fanTempOn ?? 28.5).toFixed(1);
      blEl('blCFanCo2On').value = Number(d.settings.fanCo2On ?? 1000);
    }
    blEl('blLatIn').value = d.lat;
    blEl('blLonIn').value = d.lon;
    if (blEl('blLocNameIn')) blEl('blLocNameIn').value = d.locName || BL_DEFAULT_HOME_LOC.name;
    if (d.slots) {
      d.slots.forEach((v, i) => {
        const s = blEl('blSlot' + i);
        if (s) s.value = v;
      });
    }
  }

  const irSig = `${d.webIrLearnIdx}|${d.irUnsaved}|${d.lastIrHex}`;
  if (d.lastIrHex) blEl('blIrLastBadge').textContent = 'Mã vừa bấm: ' + d.lastIrHex;
  if (blSubTab === 2 && irSig !== blLastIrVer) {
    blLastIrVer = irSig;
    blLoadIrList();
  }
  if (blSubTab === 1 && Date.now() - blLastHealthAt >= 4500) {
    blLoadHealth();
  }
}

async function blRefreshStatus(showOfflineBanner = false) {
  const mode = getBedlightTransportMode();
  try {
    let data = null;
    let isOnline = true;
    if (mode === 'firebase') {
      const res = await blFetchWithTimeout(blGetFirebaseBase() + '/status.json', { cache: 'no-store' }, 6000);
      if (!res.ok) throw new Error(`Firebase HTTP ${res.status}`);
      data = await res.json();
      if (!data || typeof data.lamp === 'undefined') {
        throw new Error('ESP32 chưa đẩy trạng thái lên Firebase');
      }
      const age = data.epoch ? Math.abs(Math.floor(Date.now() / 1000) - Number(data.epoch)) : 0;
      isOnline = age < 45;
      blSetConnBadge(isOnline ? 'Firebase 24/7' : 'ESP32 Ngoại tuyến', isOnline ? 'ok' : 'warn');
    } else {
      const res = await blFetch('status', { cache: 'no-store' });
      data = await res.json();
      if (!res.ok || data.ok === false) throw new Error(data.error || 'Lỗi ESP32');
      if (mode === 'direct') blSetConnBadge('Direct LAN', 'ok');
    }
    blApplyStatus(data, isOnline);
    const banner = blEl('blOfflineBanner');
    if (banner) banner.classList.add('hidden');
    return true;
  } catch (e) {
    blUpdateHeaderChip(null, false);
    if (mode === 'firebase') blSetConnBadge('Offline', 'bad');
    if (showOfflineBanner && blDomBuilt) {
      const banner = blEl('blOfflineBanner');
      const reason = blEl('blOfflineReason');
      if (banner) banner.classList.remove('hidden');
      if (reason) reason.textContent = `${e.message || 'Không kết nối được ESP32 Bedlight'}`;
    }
    return false;
  }
}

function blWeatherCodeText(c) {
  const code = Number(c || 0);
  if (code === 0) return 'Nắng';
  if (code <= 3) return 'Có mây';
  if (code <= 48) return 'Sương mù';
  if (code <= 57) return 'Mưa nhẹ';
  if (code <= 67) return 'Có mưa';
  if (code <= 77) return 'Tuyết';
  if (code <= 82) return 'Mưa rào';
  return 'Giông';
}

function blCalcRainAlertPct(w) {
  if (!w || !w.valid) return 0;
  let maxP = Math.max(0, Math.min(100, Number(w.rainProb || 0)));
  (w.hourly || []).slice(0, 2).forEach((h) => {
    const p = Math.max(0, Math.min(100, Number(h.rain || 0)));
    if (p > maxP) maxP = p;
  });
  return maxP >= 70 ? Math.round(maxP) : 0;
}

function blDistanceKm(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function blFormatDistFromHome(lat, lon) {
  const hLat = parseFloat(blHomeLoc.lat);
  const hLon = parseFloat(blHomeLoc.lon);
  if (!Number.isFinite(hLat) || !Number.isFinite(hLon)) return '';
  const km = blDistanceKm(lat, lon, hLat, hLon);
  if (km < 0.25) return `Đang ở gần nhà (~${Math.round(km * 1000)} m)`;
  if (km < 1) return `Cách nhà ${Math.round(km * 1000)} m`;
  return `Cách nhà ${km.toFixed(1)} km`;
}

let blOpenMeteoBlockedUntilMs = 0;

function blMetSymbolToWmo(sym) {
  const s = String(sym || '');
  if (s.includes('thunder')) return 95;
  if (s.includes('heavyrain')) return 65;
  if (s.includes('rain') || s.includes('sleet')) return 61;
  if (s.includes('drizzle')) return 51;
  if (s.includes('fog')) return 45;
  if (s.includes('cloudy')) return 3;
  if (s.includes('fair') || s.includes('partly')) return 1;
  if (s.includes('clearsky')) return 0;
  return 3;
}

function blMetRainProb(mm, sym) {
  if (mm >= 2.0) return 90;
  if (mm >= 0.8) return 75;
  if (mm >= 0.3) return 55;
  if (mm >= 0.1) return 35;
  const s = String(sym || '');
  if (s.includes('thunder')) return 80;
  if (s.includes('rain') || s.includes('sleet')) return 60;
  return 0;
}

async function blFetchMetNorwayWeather(lat, lon) {
  const url = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${Number(lat).toFixed(4)}&lon=${Number(lon).toFixed(4)}`;
  const res = await blFetchWithTimeout(url, { cache: 'no-store' }, 8000);
  if (!res.ok) throw new Error(`MET Norway HTTP ${res.status}`);
  const j = await res.json();
  const ts = j?.properties?.timeseries || [];
  if (!ts.length) throw new Error('MET Norway empty');

  const f0 = ts[0];
  const i0 = f0?.data?.instant?.details || {};
  const n1 = f0?.data?.next_1_hours;
  const n6 = f0?.data?.next_6_hours;
  const sym0 = n1?.summary?.symbol_code || n6?.summary?.symbol_code || '';
  const pr0 = Number(n1?.details?.precipitation_amount ?? n6?.details?.precipitation_amount ?? 0);

  const hourly = [];
  for (let idx = 0; idx < ts.length && hourly.length < 6; idx += 3) {
    const e = ts[idx];
    const dt = new Date(e.time);
    const e1 = e?.data?.next_1_hours;
    const e6 = e?.data?.next_6_hours;
    const sym = e1?.summary?.symbol_code || e6?.summary?.symbol_code || '';
    const pr = Number(e1?.details?.precipitation_amount ?? e6?.details?.precipitation_amount ?? 0);
    hourly.push({
      hour: dt.getHours(),
      temp: Math.round(Number(e?.data?.instant?.details?.air_temperature ?? 0)),
      rain: blMetRainProb(pr, sym),
      code: blMetSymbolToWmo(sym)
    });
  }

  const dMap = new Map();
  ts.forEach((e) => {
    const dt = new Date(e.time);
    const k = `${dt.getFullYear()}-${dt.getMonth() + 1}-${dt.getDate()}`;
    if (!dMap.has(k)) {
      if (dMap.size >= 7) return;
      dMap.set(k, {
        month: dt.getMonth() + 1,
        day: dt.getDate(),
        dow: dt.getDay(),
        min: 999,
        max: -999,
        rain: 0,
        code: 0,
        hasDay: false
      });
    }
    const o = dMap.get(k);
    const t = Number(e?.data?.instant?.details?.air_temperature ?? 0);
    const hr = dt.getHours();
    if (t < o.min) o.min = t;
    if (t > o.max) o.max = t;
    const e6 = e?.data?.next_6_hours;
    const e1 = e?.data?.next_1_hours;
    const sym = e6?.summary?.symbol_code || e1?.summary?.symbol_code || '';
    const pr = Number(e6?.details?.precipitation_amount ?? e1?.details?.precipitation_amount ?? 0);
    const rp = blMetRainProb(pr, sym);
    const wmo = blMetSymbolToWmo(sym);
    if (rp > o.rain) o.rain = rp;
    if (!o.hasDay || (hr >= 10 && hr <= 16) || wmo > o.code) {
      if (hr >= 10 && hr <= 16) o.hasDay = true;
      if (wmo >= o.code || (hr >= 10 && hr <= 16)) o.code = wmo;
    }
  });

  const daily = Array.from(dMap.values()).map((o) => ({
    month: o.month,
    day: o.day,
    dow: o.dow,
    min: Math.round(o.min < 900 ? o.min : 0),
    max: Math.round(o.max > -900 ? o.max : 0),
    rain: o.rain,
    code: o.code
  }));

  return {
    valid: true,
    temp: Number(i0.air_temperature ?? 0),
    hum: Math.round(Number(i0.relative_humidity ?? 0)),
    feelsLike: null,
    windKmh: i0.wind_speed !== undefined ? Number(i0.wind_speed) * 3.6 : null,
    rainProb: blMetRainProb(pr0, sym0),
    rainMm: pr0,
    weatherCode: blMetSymbolToWmo(sym0),
    lat: String(lat),
    lon: String(lon),
    hourly,
    daily
  };
}

async function blFetchOpenMeteoWeather(lat, lon) {
  if (Date.now() >= blOpenMeteoBlockedUntilMs) {
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&current=temperature_2m,relative_humidity_2m,apparent_temperature,rain,weather_code,wind_speed_10m&hourly=temperature_2m,precipitation_probability,weather_code&forecast_hours=16&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=7&timezone=auto`;
      const res = await blFetchWithTimeout(url, { cache: 'no-store' }, 8000);
      if (res.status === 429) {
        const ra = parseInt(res.headers.get('Retry-After') || '1800', 10);
        blOpenMeteoBlockedUntilMs = Date.now() + Math.max(900, Math.min(21600, Number.isFinite(ra) ? ra : 1800)) * 1000;
        throw new Error('Open-Meteo HTTP 429');
      }
      if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
      const j = await res.json();
      const h = j.hourly || {};
      const d = j.daily || {};
      const c = j.current || {};

      const hourly = [];
      for (let idx = 0; idx < 16 && hourly.length < 6; idx += 3) {
        if (h.time && h.time[idx]) {
          hourly.push({
            hour: parseInt(String(h.time[idx]).slice(11, 13), 10) || 0,
            temp: Math.round(Number(h.temperature_2m?.[idx] ?? 0)),
            rain: Math.max(0, Math.min(100, Math.round(Number(h.precipitation_probability?.[idx] ?? 0)))),
            code: Number(h.weather_code?.[idx] ?? 0)
          });
        }
      }

      const daily = (d.time || []).slice(0, 7).map((ds, i) => {
        const parts = String(ds).split('-').map(Number);
        const dt = new Date(parts[0] || 2026, (parts[1] || 1) - 1, parts[2] || 1);
        return {
          month: parts[1] || 1,
          day: parts[2] || 1,
          dow: dt.getDay(),
          min: Math.round(Number(d.temperature_2m_min?.[i] ?? 0)),
          max: Math.round(Number(d.temperature_2m_max?.[i] ?? 0)),
          rain: Math.max(0, Math.min(100, Math.round(Number(d.precipitation_probability_max?.[i] ?? 0)))),
          code: Number(d.weather_code?.[i] ?? 0)
        };
      });

      return {
        valid: true,
        temp: Number(c.temperature_2m ?? 0),
        hum: Math.round(Number(c.relative_humidity_2m ?? 0)),
        feelsLike: c.apparent_temperature !== undefined ? Number(c.apparent_temperature) : null,
        windKmh: c.wind_speed_10m !== undefined ? Number(c.wind_speed_10m) : null,
        rainProb: hourly[0]?.rain ?? 0,
        rainMm: Number(c.rain ?? 0),
        weatherCode: Number(c.weather_code ?? 0),
        lat: String(lat),
        lon: String(lon),
        hourly,
        daily
      };
    } catch (e) {}
  }
  return blFetchMetNorwayWeather(lat, lon);
}

async function blReverseGeocode(lat, lon) {
  const key = `${Number(lat).toFixed(3)},${Number(lon).toFixed(3)}`;
  if (blGeoNameCache[key]) return blGeoNameCache[key];
  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&localityLanguage=vi`;
    const res = await blFetchWithTimeout(url, {}, 5000);
    if (res.ok) {
      const g = await res.json();
      const abbr = (s) => String(s || '')
        .replace(/^Phường\s+/i, 'P. ')
        .replace(/^Quận\s+/i, 'Q. ')
        .replace(/^Thành phố\s+/i, 'TP. ')
        .replace(/^Thị xã\s+/i, 'TX. ')
        .replace(/^Huyện\s+/i, 'H. ')
        .trim();
      const parts = [abbr(g.locality), abbr(g.city || g.principalSubdivision)]
        .filter((v, i, arr) => v && arr.indexOf(v) === i);
      if (parts.length) {
        const label = parts.slice(0, 2).join(', ');
        blGeoNameCache[key] = label;
        return label;
      }
    }
  } catch (e) {}
  return `${Number(lat).toFixed(4)}, ${Number(lon).toFixed(4)}`;
}

function blGetPhonePosition(highAccuracyOnly = false) {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext) {
      return reject(new Error('Trình duyệt yêu cầu mở qua HTTPS (PWA) hoặc localhost để đọc GPS điện thoại.'));
    }
    if (!navigator.geolocation) {
      return reject(new Error('Trình duyệt không hỗ trợ định vị GPS (Geolocation).'));
    }
    navigator.geolocation.getCurrentPosition(
      resolve,
      (err) => {
        if (!highAccuracyOnly && (err.code === 2 || err.code === 3)) {
          navigator.geolocation.getCurrentPosition(
            resolve,
            (err2) => reject(new Error(err2.code === 1 ? 'Bạn chưa cấp quyền vị trí (GPS) cho trang web.' : (err2.message || 'Không lấy được vị trí GPS.'))),
            { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
          );
          return;
        }
        if (err.code === 1) {
          reject(new Error('Bạn chưa cấp quyền vị trí (GPS) cho trang web. Hãy bật quyền Vị trí trong trình duyệt.'));
        } else {
          reject(new Error(err.message || 'Không thể xác định vị trí GPS điện thoại.'));
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: highAccuracyOnly ? 0 : 25000 }
    );
  });
}

function blRenderWeatherBranch(prefix, w, opts = {}) {
  const rainEl = blEl(`bl${prefix}RainBanner`);
  const curEl = blEl(`bl${prefix}WxCurrent`);
  const hEl = blEl(`bl${prefix}WxHourly`);
  const dEl = blEl(`bl${prefix}WxDaily`);
  if (!hEl || !dEl) return;

  if (!w || !w.valid) {
    if (rainEl) rainEl.classList.add('hidden');
    if (curEl) curEl.innerHTML = '';
    hEl.innerHTML = `<div class="col-span-full text-slate-400">${blEscHtml(opts.emptyText || 'Đang tải dữ liệu thời tiết...')}</div>`;
    dEl.innerHTML = '';
    return;
  }

  if (rainEl) {
    const rp = blCalcRainAlertPct(w);
    rainEl.dataset.wxSource = '1';
    if (rp >= 70) {
      rainEl.textContent = `${opts.rainPrefix || 'Cảnh báo mưa sắp tới'} (3h tới): xác suất ${rp}% — nhớ mang áo mưa / đóng cửa sổ!`;
      rainEl.classList.remove('hidden');
    } else {
      rainEl.classList.add('hidden');
    }
  }

  if (curEl) {
    const extraLbl = (w.feelsLike !== null && w.feelsLike !== undefined)
      ? `<div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Cảm giác: <b class="text-white">${Number(w.feelsLike).toFixed(1)}°C</b>${w.windKmh !== null ? ` · Gió ${Math.round(w.windKmh)}km/h` : ''}</div>`
      : `<div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Mưa hiện tại: <b class="text-sky-300">${Number(w.rainMm || 0).toFixed(1)} mm</b> (${w.rainProb ?? 0}%)</div>`;
    curEl.innerHTML = `
      <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Nhiệt độ: <b class="text-amber-300">${Number(w.temp || 0).toFixed(1)}°C</b></div>
      <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Trạng thái: <b class="text-cyan-300">${blEscHtml(blWeatherCodeText(w.weatherCode))}</b></div>
      <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Độ ẩm: <b class="text-white">${w.hum ?? '--'}%</b></div>
      ${extraLbl}
    `;
  }

  hEl.innerHTML = (w.hourly || []).map((h, i) =>
    `<div class="bg-slate-950/70 border border-slate-800 rounded-lg py-1.5 px-1">
      <div class="${i ? 'text-slate-400' : 'text-cyan-400 font-semibold'}">${i ? String(Number(h.hour || 0)).padStart(2, '0') + 'h' : 'Bây giờ'}</div>
      <b class="text-sm text-white">${Number(h.temp || 0)}°C</b>
      <div class="text-[11px] ${Number(h.rain || 0) >= 30 ? 'text-sky-400' : 'text-slate-500'}">${Number(h.rain || 0)}% mưa</div>
    </div>`
  ).join('');

  const dows = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const ds = w.daily || [];
  let mn = 99;
  let mx = -99;
  ds.forEach((x) => { if (x.min < mn) mn = x.min; if (x.max > mx) mx = x.max; });
  const sp = Math.max(1, mx - mn);

  dEl.innerHTML = ds.map((x, i) => {
    const xMin = Number(x.min || 0);
    const xMax = Number(x.max || 0);
    const xRain = Number(x.rain || 0);
    const l = Math.round(((xMin - mn) * 100) / sp);
    const wid = Math.max(8, Math.round(((xMax - xMin) * 100) / sp));
    const nm = i === 0 ? `H.Nay ${Number(x.day)}/${Number(x.month)}` : `${dows[x.dow] || '--'} ${Number(x.day)}/${Number(x.month)}`;
    const col = i === 0 ? 'text-cyan-400' : (x.dow === 0 ? 'text-amber-400' : 'text-white');
    return `<div class="grid grid-cols-[80px_58px_36px_28px_1fr_38px] items-center gap-1.5 bg-slate-950/70 border border-slate-800/80 rounded-lg px-2 py-1">
      <b class="${col}">${blEscHtml(nm)}</b>
      <span class="text-slate-400">${blEscHtml(blWeatherCodeText(x.code))}</span>
      <span class="${xRain >= 40 ? 'text-sky-400' : 'text-slate-500'}">${xRain}%</span>
      <span class="text-sky-300 text-right">${xMin}°</span>
      <div class="h-1.5 bg-slate-800 rounded-full relative overflow-hidden">
        <div class="absolute top-0 bottom-0 bg-gradient-to-r from-sky-400 to-amber-400 rounded-full" style="left:${l}%;width:${Math.min(100 - l, wid)}%"></div>
      </div>
      <b class="text-amber-300 text-right">${xMax}°C</b>
    </div>`;
  }).join('');
}

async function blLoadHomeWeather(force) {
  const btn = blEl('blHomeRefreshBtn');
  if (btn) btn.textContent = 'Đang tải...';
  try {
    const mode = getBedlightTransportMode();
    if (force) {
      try {
        await blScr('wx_refresh');
        await new Promise((r) => setTimeout(r, 1800));
      } catch (e) {}
    }

    let w = null;
    let sourceLabel = 'Đồng bộ ESP32 (LCD)';
    try {
      const r = (mode === 'firebase')
        ? await blFetchWithTimeout(blGetFirebaseBase() + '/weather.json', { cache: 'no-store' }, 6000)
        : await blFetch('weather');
      if (r.ok) {
        const espW = await r.json();
        if (espW && espW.valid) {
          w = espW;
          if (Date.now() >= blHomeLocOverrideUntilMs && espW.lat && espW.lon) {
            blHomeLoc = {
              lat: String(espW.lat),
              lon: String(espW.lon),
              name: String(espW.locName || blHomeLoc.name || BL_DEFAULT_HOME_LOC.name)
            };
            try { localStorage.setItem('ee_bedlight_home_loc', JSON.stringify(blHomeLoc)); } catch (e) {}
          }
        }
      }
    } catch (e) {}

    if (!w || !w.valid) {
      w = await blFetchOpenMeteoWeather(blHomeLoc.lat, blHomeLoc.lon);
      sourceLabel = 'Open-Meteo trực tiếp (ESP32 ngoại tuyến)';
    }

    blHomeWxLastAt = Date.now();
    if (blEl('blHomeWxName')) blEl('blHomeWxName').textContent = blHomeLoc.name || BL_DEFAULT_HOME_LOC.name;
    if (blEl('blHomeWxMeta')) {
      blEl('blHomeWxMeta').textContent = `${blHomeLoc.lat}, ${blHomeLoc.lon} · ${sourceLabel} · ${new Date().toLocaleTimeString('vi-VN')}`;
    }
    blRenderWeatherBranch('Home', w, { rainPrefix: 'Cảnh báo mưa sắp tới tại nhà' });
  } catch (e) {
    if (blEl('blHomeWxMeta')) {
      blEl('blHomeWxMeta').textContent = `${blHomeLoc.lat}, ${blHomeLoc.lon} · Lỗi tải thời tiết (${e.message || 'Offline'})`;
    }
  } finally {
    if (btn) btn.textContent = 'Làm mới';
  }
}

const blLoadWeather = blLoadHomeWeather;

function blRestoreCachedPhoneWeather() {
  try {
    const cached = JSON.parse(localStorage.getItem('ee_bedlight_phone_wx_cache') || 'null');
    if (cached && cached.coords && cached.weather && cached.weather.valid) {
      blPhoneLastCoords = cached.coords;
      if (blEl('blPhoneWxName')) blEl('blPhoneWxName').textContent = cached.coords.name || 'Vị trí gần đây';
      if (blEl('blPhoneWxMeta')) {
        const distTxt = blFormatDistFromHome(cached.coords.lat, cached.coords.lon);
        const tStr = new Date(cached.coords.updatedAt).toLocaleTimeString('vi-VN');
        blEl('blPhoneWxMeta').textContent = `${Number(cached.coords.lat).toFixed(4)}, ${Number(cached.coords.lon).toFixed(4)} (±${Math.round(cached.coords.accuracy || 0)}m) · ${distTxt} · Lưu lúc ${tStr}`;
      }
      blRenderWeatherBranch('Phone', cached.weather, { rainPrefix: 'Cảnh báo mưa nơi bạn đang đứng' });
    }
  } catch (e) {}
}

async function blLoadPhoneWeather(manual = false) {
  if (blPhoneWxBusy || !blEl('blPhoneWxHourly')) return;
  blPhoneWxBusy = true;
  const btn = blEl('blPhoneRefreshBtn');
  const errEl = blEl('blPhoneWxError');
  if (btn) btn.textContent = manual ? 'Đang định vị...' : 'Đang tải...';

  try {
    const pos = await blGetPhonePosition(Boolean(manual));
    const lat = pos.coords.latitude;
    const lon = pos.coords.longitude;
    const accuracy = Math.round(pos.coords.accuracy || 0);

    const [w, placeName] = await Promise.all([
      blFetchOpenMeteoWeather(lat, lon),
      blReverseGeocode(lat, lon)
    ]);

    blPhoneLastCoords = { lat, lon, accuracy, name: placeName, updatedAt: Date.now() };
    try {
      localStorage.setItem('ee_bedlight_phone_wx_cache', JSON.stringify({ coords: blPhoneLastCoords, weather: w }));
    } catch (e) {}

    if (errEl) errEl.classList.add('hidden');
    if (blEl('blPhoneWxName')) blEl('blPhoneWxName').textContent = placeName;
    if (blEl('blPhoneWxMeta')) {
      const distTxt = blFormatDistFromHome(lat, lon);
      const tStr = new Date(blPhoneLastCoords.updatedAt).toLocaleTimeString('vi-VN');
      blEl('blPhoneWxMeta').textContent = `${lat.toFixed(4)}, ${lon.toFixed(4)} (±${accuracy}m) · ${distTxt} · ${tStr}`;
    }
    blRenderWeatherBranch('Phone', w, { rainPrefix: 'Cảnh báo mưa nơi bạn đang đứng' });
  } catch (e) {
    if (errEl) {
      errEl.textContent = e.message || 'Không lấy được vị trí điện thoại.';
      errEl.classList.remove('hidden');
    }
  } finally {
    blPhoneWxBusy = false;
    if (btn) btn.textContent = 'Làm mới';
  }
}

function blStartPhoneWeatherAuto() {
  blStopPhoneWeatherAuto();
  blPhoneWxTimer = setInterval(() => {
    if (!document.hidden && blCurrentApp === 'bedlight' && blSubTab === 6) {
      blLoadPhoneWeather(false);
    }
  }, BL_PHONE_WX_INTERVAL_MS);
}

function blStopPhoneWeatherAuto() {
  if (blPhoneWxTimer) {
    clearInterval(blPhoneWxTimer);
    blPhoneWxTimer = null;
  }
}

function blRefreshAllWeather() {
  blLoadHomeWeather(true);
  blLoadPhoneWeather(true);
  blRefreshAllFavorites(true);
}

async function blSyncHomeToPhoneLocation() {
  const homeEl = blEl('blHomeSyncMsg');
  const locEl = blEl('blLocMsg');
  const setMsg = (txt, tone = 'info') => {
    if (homeEl) {
      homeEl.textContent = txt;
      homeEl.classList.remove('hidden');
      homeEl.className = tone === 'ok'
        ? 'text-xs mt-2.5 px-3 py-2 rounded-xl border bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
        : (tone === 'err'
          ? 'text-xs mt-2.5 px-3 py-2 rounded-xl border bg-rose-950/50 border-rose-500/40 text-rose-200'
          : 'text-xs mt-2.5 px-3 py-2 rounded-xl border bg-cyan-950/50 border-cyan-500/40 text-cyan-200');
    }
    if (locEl) {
      locEl.textContent = txt;
      locEl.className = `text-xs mt-2 ${tone === 'err' ? 'text-rose-400' : (tone === 'ok' ? 'text-emerald-400' : 'text-cyan-300')}`;
    }
  };

  try {
    setMsg('Đang lấy tọa độ GPS chính xác cao từ điện thoại...', 'info');
    const pos = await blGetPhonePosition(true);
    const latNum = pos.coords.latitude;
    const lonNum = pos.coords.longitude;
    const latStr = latNum.toFixed(5);
    const lonStr = lonNum.toFixed(5);
    const accM = Math.round(pos.coords.accuracy || 0);
    const locName = await blReverseGeocode(latNum, lonNum);

    if (!confirm(`Cập nhật vị trí Ở nhà thành:\n${locName}\nTọa độ: ${latStr}, ${lonStr} (sai số ±${accM} m)\n\nMàn hình LCD Bedlight sẽ hiển thị thời tiết theo vị trí này?`)) {
      setMsg('Đã hủy cập nhật vị trí Ở nhà.', 'info');
      return;
    }

    setMsg(`Đang gửi tọa độ Nhà mới (${locName}) lên ESP32 Bedlight...`, 'info');
    const r = await blPostForm('location', { lat: latStr, lon: lonStr, name: locName });
    if (r && r.ok === false) throw new Error('ESP32 từ chối cập nhật vị trí');

    blHomeLoc = { lat: latStr, lon: lonStr, name: locName };
    blHomeLocOverrideUntilMs = Date.now() + 8000;
    try { localStorage.setItem('ee_bedlight_home_loc', JSON.stringify(blHomeLoc)); } catch (e) {}

    if (blEl('blLatIn')) blEl('blLatIn').value = latStr;
    if (blEl('blLonIn')) blEl('blLonIn').value = lonStr;
    if (blEl('blLocNameIn')) blEl('blLocNameIn').value = locName;
    if (blEl('blHomeWxName')) blEl('blHomeWxName').textContent = locName;
    if (blEl('blHomeWxMeta')) blEl('blHomeWxMeta').textContent = `${latStr}, ${lonStr} · Đang đồng bộ ESP32...`;

    setMsg(`✓ Đã cập nhật vị trí Ở nhà thành ${locName} (${latStr}, ${lonStr}). Đang đồng bộ LCD...`, 'ok');

    try {
      const previewW = await blFetchOpenMeteoWeather(latStr, lonStr);
      if (blEl('blHomeWxMeta')) {
        blEl('blHomeWxMeta').textContent = `${latStr}, ${lonStr} · Xem trước Open-Meteo (chờ ESP32 đồng bộ LCD)`;
      }
      blRenderWeatherBranch('Home', previewW, { rainPrefix: 'Cảnh báo mưa sắp tới tại nhà' });
    } catch (e) {}

    if (blPhoneLastCoords && blEl('blPhoneWxMeta')) {
      const distTxt = blFormatDistFromHome(blPhoneLastCoords.lat, blPhoneLastCoords.lon);
      const tStr = new Date(blPhoneLastCoords.updatedAt).toLocaleTimeString('vi-VN');
      blEl('blPhoneWxMeta').textContent = `${blPhoneLastCoords.lat.toFixed(4)}, ${blPhoneLastCoords.lon.toFixed(4)} (±${Math.round(blPhoneLastCoords.accuracy || 0)}m) · ${distTxt} · ${tStr}`;
    }

    setTimeout(() => blLoadHomeWeather(false), 2500);
    setTimeout(() => blLoadHomeWeather(false), 5500);
  } catch (e) {
    setMsg(`✕ Không thể cập nhật vị trí Nhà: ${e.message || e}`, 'err');
  }
}

function blSaveFavoritesLocal() {
  try {
    localStorage.setItem(BL_FAV_STORAGE_KEY, JSON.stringify({ updatedAt: blFavUpdatedAt, items: blFavLocs }));
  } catch (e) {}
}

function blSetFavLcdMsg(txt, tone = 'ok') {
  const el = blEl('blFavLcdMsg');
  if (!el) return;
  el.textContent = txt;
  el.classList.remove('hidden');
  el.className = tone === 'err'
    ? 'text-xs px-3 py-2 rounded-xl border bg-rose-950/50 border-rose-500/40 text-rose-200'
    : 'text-xs px-3 py-2 rounded-xl border bg-cyan-950/50 border-cyan-500/40 text-cyan-200';
}

function blSetFavFormMsg(txt, tone = 'info') {
  const el = blEl('blFavFormMsg');
  if (!el) return;
  el.textContent = txt;
  el.classList.remove('hidden');
  el.className = tone === 'err' ? 'text-xs text-rose-400' : (tone === 'ok' ? 'text-xs text-emerald-400' : 'text-xs text-cyan-300');
}

function blToggleAddFavPanel(forceOpen) {
  const panel = blEl('blAddFavPanel');
  if (!panel) return;
  const open = (forceOpen !== undefined) ? Boolean(forceOpen) : panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !open);
  if (open) {
    const msg = blEl('blFavFormMsg');
    if (msg) msg.classList.add('hidden');
  }
}

async function blShowLocationOnLcd(viewIdx) {
  try {
    await blScr('wx_loc', Number(viewIdx || 0));
    const label = viewIdx === 0 ? (blHomeLoc.name || 'Ở nhà') : (blFavLocs[viewIdx - 1]?.name || `#${viewIdx}`);
    blSetFavLcdMsg(`✓ Đã gửi lệnh hiển thị "${label}" lên màn hình LCD Bedlight.`, 'ok');
  } catch (e) {
    blSetFavLcdMsg(`✕ Không gửi được lệnh LCD (${e.message || 'Offline'}).`, 'err');
  }
}

async function blLoadFavorites(forceRemote = false) {
  blRenderFavGrid();
  if (blFavLoadedRemote && !forceRemote) return;
  try {
    const mode = getBedlightTransportMode();
    const res = (mode === 'firebase')
      ? await blFetchWithTimeout(blGetFirebaseBase() + '/favorites.json', { cache: 'no-store' }, 6000)
      : await blFetch('favorites');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const remote = await res.json();
    blFavLoadedRemote = true;
    if (remote && typeof remote === 'object' && ('updatedAt' in remote || Array.isArray(remote.items))) {
      const remUpd = Number(remote.updatedAt || 0);
      const remItems = Array.isArray(remote.items) ? remote.items : [];
      if (remUpd >= blFavUpdatedAt || (blFavUpdatedAt === 0 && !blFavLocs.length)) {
        blFavLocs = remItems.slice(0, BL_MAX_FAV_LOCS);
        blFavUpdatedAt = remUpd;
        blSaveFavoritesLocal();
        blRenderFavGrid();
      } else if (blFavUpdatedAt > remUpd || blFavLocs.length > 0) {
        await blSaveFavoritesToCloudAndDevice(blFavLocs);
      }
    } else if (!remote && blFavLocs.length > 0) {
      await blSaveFavoritesToCloudAndDevice(blFavLocs);
    }
  } catch (e) {}
}

async function blSaveFavoritesToCloudAndDevice(nextItems) {
  blFavLocs = Array.isArray(nextItems) ? nextItems.slice(0, BL_MAX_FAV_LOCS) : [];
  blFavUpdatedAt = Math.max(Math.floor(Date.now() / 1000), Number(blFavUpdatedAt || 0) + 1);
  blSaveFavoritesLocal();
  blRenderFavGrid();

  const payload = { updatedAt: blFavUpdatedAt, items: blFavLocs };
  const mode = getBedlightTransportMode();
  if (mode === 'firebase') {
    const res = await blFetchWithTimeout(blGetFirebaseBase() + '/favorites.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }, 6000);
    if (!res.ok) throw new Error(`Firebase HTTP ${res.status}`);
    blFavLoadedRemote = true;
    try { await blSendFirebaseCmd({ op: 'fav_sync' }); } catch (e) {}
  } else {
    const res = await blFetch('favorites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    blFavLoadedRemote = true;
  }
}

async function blSearchGeoLocations() {
  const q = (blEl('blFavSearchIn')?.value || '').trim();
  const resEl = blEl('blFavSearchResults');
  if (!q) return blSetFavFormMsg('Nhập tên địa điểm cần tìm trước!', 'err');
  blSetFavFormMsg('Đang tìm kiếm tọa độ địa điểm...', 'info');
  if (resEl) resEl.classList.add('hidden');
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=vi&format=json`;
    const r = await blFetchWithTimeout(url, {}, 6000);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    const list = Array.isArray(j.results) ? j.results : [];
    blGeoSearchResults = list;
    if (!list.length) {
      blSetFavFormMsg('Không tìm thấy địa điểm khớp. Thử từ khóa khác hoặc nhập Lat/Lon trực tiếp.', 'err');
      return;
    }
    if (resEl) {
      resEl.innerHTML = list.map((it, idx) => {
        const sub = [it.admin1, it.country].filter(Boolean).join(', ');
        return `<button type="button" onclick="blSelectGeoResult(${idx})" class="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-left text-slate-200 transition">
          <b class="text-cyan-300">${blEscHtml(it.name)}</b>${sub ? ` <span class="text-slate-400">(${blEscHtml(sub)})</span>` : ''}
          <span class="text-[10px] text-slate-500 font-mono ml-1">${Number(it.latitude).toFixed(4)}, ${Number(it.longitude).toFixed(4)}</span>
        </button>`;
      }).join('');
      resEl.classList.remove('hidden');
    }
    blSetFavFormMsg('Chọn 1 địa điểm bên trên để điền tự động.', 'ok');
  } catch (e) {
    blSetFavFormMsg(`Lỗi tìm kiếm địa điểm: ${e.message || e}`, 'err');
  }
}

function blSelectGeoResult(idx) {
  const it = blGeoSearchResults[idx];
  if (!it) return;
  if (blEl('blFavNameIn')) blEl('blFavNameIn').value = it.name || '';
  if (blEl('blFavLatIn')) blEl('blFavLatIn').value = Number(it.latitude).toFixed(5);
  if (blEl('blFavLonIn')) blEl('blFavLonIn').value = Number(it.longitude).toFixed(5);
  if (blEl('blFavSearchResults')) blEl('blFavSearchResults').classList.add('hidden');
  blSetFavFormMsg(`Đã chọn "${it.name}". Đặt tên riêng nếu muốn rồi bấm Lưu.`, 'ok');
}

async function blPrefillFavFromPhone(openPanel = true) {
  if (openPanel) {
    blToggleAddFavPanel(true);
    const panel = blEl('blAddFavPanel');
    if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  try {
    let lat, lon, name;
    if (blPhoneLastCoords && (Date.now() - blPhoneLastCoords.updatedAt < 30000)) {
      lat = blPhoneLastCoords.lat;
      lon = blPhoneLastCoords.lon;
      name = blPhoneLastCoords.name;
    } else {
      blSetFavFormMsg('Đang lấy GPS từ điện thoại...', 'info');
      const pos = await blGetPhonePosition(false);
      lat = pos.coords.latitude;
      lon = pos.coords.longitude;
      name = await blReverseGeocode(lat, lon);
    }
    if (blEl('blFavNameIn')) blEl('blFavNameIn').value = name || 'Vị trí của tôi';
    if (blEl('blFavLatIn')) blEl('blFavLatIn').value = Number(lat).toFixed(5);
    if (blEl('blFavLonIn')) blEl('blFavLonIn').value = Number(lon).toFixed(5);
    blSetFavFormMsg('Đã điền tọa độ điện thoại. Đặt tên gợi nhớ rồi bấm Lưu vị trí ưa thích.', 'ok');
  } catch (e) {
    blSetFavFormMsg(e.message || 'Không lấy được GPS điện thoại.', 'err');
  }
}

async function blAddFavoriteLocation() {
  const name = (blEl('blFavNameIn')?.value || '').trim();
  const latNum = parseFloat((blEl('blFavLatIn')?.value || '').trim());
  const lonNum = parseFloat((blEl('blFavLonIn')?.value || '').trim());

  if (!name) return blSetFavFormMsg('Vui lòng nhập Tên hiển thị!', 'err');
  if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90 || !Number.isFinite(lonNum) || lonNum < -180 || lonNum > 180) {
    return blSetFavFormMsg('Vĩ độ (-90..90) hoặc Kinh độ (-180..180) không hợp lệ!', 'err');
  }
  if (blFavLocs.length >= BL_MAX_FAV_LOCS) {
    return blSetFavFormMsg(`Tối đa ${BL_MAX_FAV_LOCS} vị trí ưa thích. Hãy xóa bớt trước khi thêm.`, 'err');
  }

  const item = {
    id: `fav_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    name: name.slice(0, 40),
    lat: latNum.toFixed(5),
    lon: lonNum.toFixed(5)
  };
  try {
    await blSaveFavoritesToCloudAndDevice(blFavLocs.concat([item]));
    if (blEl('blFavNameIn')) blEl('blFavNameIn').value = '';
    if (blEl('blFavLatIn')) blEl('blFavLatIn').value = '';
    if (blEl('blFavLonIn')) blEl('blFavLonIn').value = '';
    blToggleAddFavPanel(false);
    blSetFavLcdMsg(`✓ Đã lưu "${item.name}" vào Firebase & đồng bộ với LCD Bedlight.`, 'ok');
    blLoadFavoriteWeather(item.id, true);
  } catch (e) {
    blSetFavFormMsg(`Lỗi lưu vị trí: ${e.message || e}`, 'err');
  }
}

async function blRenameFavorite(id) {
  const item = blFavLocs.find((x) => x.id === id);
  if (!item) return;
  const next = prompt('Nhập tên mới cho vị trí ưa thích:', item.name);
  if (next === null) return;
  const clean = next.trim().slice(0, 40);
  if (!clean) return;
  try {
    const nextList = blFavLocs.map((x) => (x.id === id ? Object.assign({}, x, { name: clean }) : x));
    await blSaveFavoritesToCloudAndDevice(nextList);
  } catch (e) {
    blSetFavLcdMsg(`✕ Lỗi đổi tên: ${e.message || e}`, 'err');
  }
}

async function blDeleteFavorite(id) {
  const item = blFavLocs.find((x) => x.id === id);
  if (!item) return;
  if (!confirm(`Xóa vị trí ưa thích "${item.name}"?`)) return;
  try {
    delete blFavWeatherCache[id];
    delete blFavExpandedIds[id];
    await blSaveFavoritesToCloudAndDevice(blFavLocs.filter((x) => x.id !== id));
  } catch (e) {
    blSetFavLcdMsg(`✕ Lỗi xóa vị trí: ${e.message || e}`, 'err');
  }
}

function blToggleFavDaily(id) {
  blFavExpandedIds[id] = !blFavExpandedIds[id];
  blRenderFavGrid();
}

async function blLoadFavoriteWeather(id, force = false) {
  const item = blFavLocs.find((x) => x.id === id);
  if (!item) return;
  const cached = blFavWeatherCache[id];
  if (!force && cached && (Date.now() - cached.fetchedAt < 60000)) return;
  try {
    const w = await blFetchOpenMeteoWeather(item.lat, item.lon);
    blFavWeatherCache[id] = { weather: w, fetchedAt: Date.now() };
    blRenderFavGrid();
  } catch (e) {}
}

async function blRefreshAllFavorites(force = false) {
  const btn = blEl('blFavRefreshBtn');
  if (btn) btn.textContent = 'Đang tải...';
  try {
    await Promise.all(blFavLocs.map((it) => blLoadFavoriteWeather(it.id, force)));
  } finally {
    if (btn) btn.textContent = 'Làm mới';
  }
}

function blRenderFavGrid() {
  const badge = blEl('blFavCountBadge');
  if (badge) badge.textContent = `${blFavLocs.length}/${BL_MAX_FAV_LOCS}`;
  const grid = blEl('blFavGrid');
  if (!grid) return;

  if (!blFavLocs.length) {
    grid.innerHTML = `<div class="col-span-full bg-slate-950/60 border border-dashed border-slate-800 rounded-xl p-4 text-center text-slate-400">
      Chưa có vị trí ưa thích nào. Bấm <b class="text-cyan-300">+ Thêm vị trí</b> hoặc <b class="text-emerald-300">Lưu vào Ưa thích</b> từ thẻ Điện thoại để theo dõi từ xa và xem trên LCD.
    </div>`;
    return;
  }

  const dows = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  grid.innerHTML = blFavLocs.map((it, idx) => {
    const cached = blFavWeatherCache[it.id];
    const w = cached && cached.weather && cached.weather.valid ? cached.weather : null;
    const rainAlert = w ? blCalcRainAlertPct(w) : 0;
    const distHome = blFormatDistFromHome(parseFloat(it.lat), parseFloat(it.lon));
    let distPhone = '';
    if (blPhoneLastCoords && Number.isFinite(blPhoneLastCoords.lat) && Number.isFinite(blPhoneLastCoords.lon)) {
      const km = blDistanceKm(parseFloat(it.lat), parseFloat(it.lon), blPhoneLastCoords.lat, blPhoneLastCoords.lon);
      distPhone = km < 1 ? `Cách ĐT ${Math.round(km * 1000)} m` : `Cách ĐT ${km.toFixed(1)} km`;
    }
    const metaParts = [`${it.lat}, ${it.lon}`];
    if (distHome) metaParts.push(distHome);
    if (distPhone) metaParts.push(distPhone);
    if (cached) metaParts.push(new Date(cached.fetchedAt).toLocaleTimeString('vi-VN'));

    const expanded = Boolean(blFavExpandedIds[it.id]);
    let dailyHtml = '';
    if (w && expanded && Array.isArray(w.daily) && w.daily.length) {
      let mn = 99;
      let mx = -99;
      w.daily.forEach((x) => { if (x.min < mn) mn = x.min; if (x.max > mx) mx = x.max; });
      const sp = Math.max(1, mx - mn);
      dailyHtml = `<div class="flex flex-col gap-1 pt-1">` + w.daily.map((x, i) => {
        const xMin = Number(x.min || 0);
        const xMax = Number(x.max || 0);
        const xRain = Number(x.rain || 0);
        const l = Math.round(((xMin - mn) * 100) / sp);
        const wid = Math.max(8, Math.round(((xMax - xMin) * 100) / sp));
        const nm = i === 0 ? `H.Nay ${Number(x.day)}/${Number(x.month)}` : `${dows[x.dow] || '--'} ${Number(x.day)}/${Number(x.month)}`;
        const col = i === 0 ? 'text-cyan-400' : (x.dow === 0 ? 'text-amber-400' : 'text-white');
        return `<div class="grid grid-cols-[76px_54px_34px_26px_1fr_36px] items-center gap-1 bg-slate-900/80 border border-slate-800/80 rounded-lg px-2 py-1 text-[11px]">
          <b class="${col}">${blEscHtml(nm)}</b>
          <span class="text-slate-400">${blEscHtml(blWeatherCodeText(x.code))}</span>
          <span class="${xRain >= 40 ? 'text-sky-400' : 'text-slate-500'}">${xRain}%</span>
          <span class="text-sky-300 text-right">${xMin}°</span>
          <div class="h-1.5 bg-slate-800 rounded-full relative overflow-hidden">
            <div class="absolute top-0 bottom-0 bg-gradient-to-r from-sky-400 to-amber-400 rounded-full" style="left:${l}%;width:${Math.min(100 - l, wid)}%"></div>
          </div>
          <b class="text-amber-300 text-right">${xMax}°C</b>
        </div>`;
      }).join('') + `</div>`;
    }

    const wxHtml = w
      ? `${rainAlert >= 70 ? `<div class="px-2.5 py-1.5 rounded-lg bg-sky-900/60 border border-sky-400/50 text-sky-100 text-[11px] font-medium">Cảnh báo mưa 3h tới: ${rainAlert}%</div>` : ''}
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px]">
          <div class="bg-slate-900/90 border border-slate-800 rounded-lg p-1.5">Nhiệt độ: <b class="text-amber-300">${Number(w.temp || 0).toFixed(1)}°C</b></div>
          <div class="bg-slate-900/90 border border-slate-800 rounded-lg p-1.5">Trạng thái: <b class="text-cyan-300">${blEscHtml(blWeatherCodeText(w.weatherCode))}</b></div>
          <div class="bg-slate-900/90 border border-slate-800 rounded-lg p-1.5">Độ ẩm: <b class="text-white">${w.hum ?? '--'}%</b></div>
          <div class="bg-slate-900/90 border border-slate-800 rounded-lg p-1.5">Cảm giác: <b class="text-white">${w.feelsLike !== null ? Number(w.feelsLike).toFixed(1) + '°C' : '--'}</b>${w.windKmh !== null ? ` · ${Math.round(w.windKmh)}km/h` : ''}</div>
        </div>
        <div class="grid grid-cols-3 sm:grid-cols-6 gap-1 text-center text-[11px]">
          ${(w.hourly || []).map((h, i) => `<div class="bg-slate-900/80 border border-slate-800 rounded-lg py-1 px-1">
            <div class="${i ? 'text-slate-400' : 'text-cyan-400 font-semibold'}">${i ? String(Number(h.hour || 0)).padStart(2, '0') + 'h' : 'Bây giờ'}</div>
            <b class="text-white">${Number(h.temp || 0)}°C</b>
            <div class="text-[10px] ${Number(h.rain || 0) >= 30 ? 'text-sky-400' : 'text-slate-500'}">${Number(h.rain || 0)}%</div>
          </div>`).join('')}
        </div>
        <button type="button" data-id="${blEscHtml(it.id)}" onclick="blToggleFavDaily(this.dataset.id)" class="self-start text-[11px] text-cyan-300 hover:text-cyan-200 underline underline-offset-2">
          ${expanded ? 'Ẩn dự báo 7 ngày' : 'Xem dự báo 7 ngày'}
        </button>
        ${dailyHtml}`
      : `<div class="text-[11px] text-slate-400 py-2">Đang tải dữ liệu thời tiết Open-Meteo...</div>`;

    const isLcdActive = (blLcdWxViewIdx === idx + 1);
    return `<div class="bg-slate-950/75 border ${isLcdActive ? 'border-emerald-500/60' : 'border-slate-800'} rounded-xl p-3 flex flex-col gap-2">
      <div class="flex items-start justify-between gap-2 pb-1.5 border-b border-slate-800/80">
        <div class="min-w-0">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">ƯA THÍCH #${idx + 1}</span>
            ${isLcdActive ? `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">Đang hiện LCD</span>` : ''}
            <span class="text-sm font-bold text-white truncate">${blEscHtml(it.name)}</span>
          </div>
          <div class="text-[10px] text-slate-400 font-mono mt-0.5">${blEscHtml(metaParts.join(' · '))}</div>
        </div>
        <div class="flex flex-wrap gap-1 shrink-0 text-[11px]">
          <button type="button" data-id="${blEscHtml(it.id)}" onclick="blLoadFavoriteWeather(this.dataset.id, true)" class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">Làm mới</button>
          <button type="button" onclick="blShowLocationOnLcd(${idx + 1})" class="px-2 py-1 rounded bg-cyan-800/80 hover:bg-cyan-700 border border-cyan-500/60 text-cyan-100 font-medium">LCD</button>
          <button type="button" data-id="${blEscHtml(it.id)}" onclick="blRenameFavorite(this.dataset.id)" class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">Đổi tên</button>
          <button type="button" data-id="${blEscHtml(it.id)}" onclick="blDeleteFavorite(this.dataset.id)" class="px-2 py-1 rounded bg-rose-900/70 hover:bg-rose-800 border border-rose-600/60 text-rose-200">Xóa</button>
        </div>
      </div>
      ${wxHtml}
    </div>`;
  }).join('');
}

async function blSaveSettings(reset) {
  const parseHM = v => { const p = String(v || '0:0').split(':'); return [parseInt(p[0], 10) || 0, parseInt(p[1], 10) || 0]; };
  const [eh, em] = parseHM(blEl('blCEveT').value);
  const [nh, nm] = parseHM(blEl('blCNigT').value);
  const [ch, cm] = parseHM(blEl('blCCurT').value);
  const [wh, wm] = parseHM(blEl('blCWakT').value);
  const body = reset ? { reset: 1 } : {
    maxDist: Number(blEl('blCMaxDist').value),
    offDelay: Number(blEl('blCOffDelay').value),
    nightBr: Number(blEl('blCNightBr').value),
    eveHour: eh, eveMin: em,
    nigHour: nh, nigMin: nm,
    curHour: ch, curMin: cm,
    wakHour: wh, wakMin: wm,
    lcdBrAct: Number(blEl('blCLcdBrAct').value),
    lcdBrDim: Number(blEl('blCLcdBrDim').value),
    lcdDimSec: Number(blEl('blCLcdDimSec').value)
  };
  try {
    const r = await blPostForm('settings', body);
    const ok = !r || r.ok !== false;
    if (ok) {
      blCfgHoldUntilMs = Date.now() + 3000;
      blCfgInit = false;
    }
    blEl('blCfgSaveMsg').textContent = ok ? 'Đã lưu cấu hình vào Flash NVS!' : 'Lỗi lưu cấu hình!';
  } catch (e) {
    blEl('blCfgSaveMsg').textContent = 'Lỗi lưu cấu hình: ' + (e.message || e);
  }
}

async function blSaveFftSettings(reset) {
  const body = reset ? { reset: 2 } : {
    fftEveBr: Number(blEl('blCFftEveBr').value),
    fftNightBr: Number(blEl('blCFftNightBr').value)
  };
  try {
    const r = await blPostForm('settings', body);
    const ok = !r || r.ok !== false;
    if (ok) {
      blCfgHoldUntilMs = Date.now() + 3000;
      blCfgInit = false;
    }
    blEl('blFftCfgSaveMsg').textContent = ok ? 'Đã lưu cài đặt FFT vào Flash NVS!' : 'Lỗi lưu cài đặt FFT!';
  } catch (e) {
    blEl('blFftCfgSaveMsg').textContent = 'Lỗi lưu cài đặt FFT: ' + (e.message || e);
  }
}

async function blSaveClimateSettings(reset) {
  const tOn = Number(blEl('blCFanTempOn').value) || 28.5;
  const body = reset ? { reset: 3 } : {
    fanCliEn: blEl('blCFanCliEn').checked ? 1 : 0,
    fanSlpEn: blEl('blCFanSlpEn').checked ? 1 : 0,
    fanTempOnX10: Math.round(tOn * 10),
    fanCo2On: Number(blEl('blCFanCo2On').value) || 1000
  };
  try {
    const r = await blPostForm('settings', body);
    const ok = !r || r.ok !== false;
    if (ok) {
      blCfgHoldUntilMs = Date.now() + 3000;
      blCfgInit = false;
    }
    blEl('blFanCliSaveMsg').textContent = ok ? 'Đã lưu cài đặt Auto Quạt vào Flash NVS!' : 'Lỗi lưu Auto Quạt!';
  } catch (e) {
    blEl('blFanCliSaveMsg').textContent = 'Lỗi lưu Auto Quạt: ' + (e.message || e);
  }
}

async function blCalibrateScd40() {
  if (!confirm('Đưa cụm cảm biến ra nơi thoáng ngoài trời (~400 ppm) khoảng 2-3 phút rồi bấm OK để hiệu chuẩn SCD40?')) return;
  try {
    const r = await blPostForm('scd40/calibrate', {});
    const ok = !r || r.ok !== false;
    blEl('blFanCliSaveMsg').textContent = ok
      ? 'Đã gửi lệnh hiệu chuẩn SCD40 (400 ppm) sang node FFT!'
      : 'Lỗi gửi lệnh hiệu chuẩn!';
  } catch (e) {
    blEl('blFanCliSaveMsg').textContent = 'Lỗi hiệu chuẩn SCD40: ' + (e.message || e);
  }
}

async function blSaveSlots() {
  const body = {
    s0: Number(blEl('blSlot0').value),
    s1: Number(blEl('blSlot1').value),
    s2: Number(blEl('blSlot2').value),
    s3: Number(blEl('blSlot3').value),
    s4: Number(blEl('blSlot4').value)
  };
  try {
    const r = await blPostForm('slots', body);
    const ok = !r || r.ok !== false;
    blEl('blSlotMsg').textContent = ok ? 'Đã lưu 5 ô nút bấm vào Flash NVS!' : 'Lỗi lưu nút bấm!';
  } catch (e) {
    blEl('blSlotMsg').textContent = 'Lỗi lưu nút bấm: ' + (e.message || e);
  }
}

function blSetBinhTien() {
  blEl('blLatIn').value = BL_DEFAULT_HOME_LOC.lat;
  blEl('blLonIn').value = BL_DEFAULT_HOME_LOC.lon;
  if (blEl('blLocNameIn')) blEl('blLocNameIn').value = BL_DEFAULT_HOME_LOC.name;
}

async function blSaveLoc() {
  const lat = blEl('blLatIn').value.trim();
  const lon = blEl('blLonIn').value.trim();
  const name = blEl('blLocNameIn') ? blEl('blLocNameIn').value.trim() : '';
  const la = Number(lat), lo = Number(lon);
  if (!lat || !lon || !Number.isFinite(la) || !Number.isFinite(lo) || la < -90 || la > 90 || lo < -180 || lo > 180) {
    blEl('blLocMsg').textContent = 'Vĩ độ (-90..90) hoặc Kinh độ (-180..180) không hợp lệ!';
    return;
  }
  try {
    const r = await blPostForm('location', { lat, lon, name });
    const ok = !r || r.ok !== false;
    blEl('blLocMsg').textContent = ok ? 'Đã cập nhật tọa độ Nhà và đang tải lại thời tiết!' : 'Lỗi cập nhật tọa độ!';
    if (ok) {
      blHomeLoc = { lat, lon, name: name || blHomeLoc.name || BL_DEFAULT_HOME_LOC.name };
      blHomeLocOverrideUntilMs = Date.now() + 8000;
      try { localStorage.setItem('ee_bedlight_home_loc', JSON.stringify(blHomeLoc)); } catch (e) {}
      if (blEl('blHomeWxName')) blEl('blHomeWxName').textContent = blHomeLoc.name;
      setTimeout(() => blLoadHomeWeather(false), 2200);
    }
  } catch (e) {
    blEl('blLocMsg').textContent = 'Lỗi cập nhật tọa độ: ' + (e.message || e);
  }
}

async function blLoadIrList() {
  try {
    const mode = getBedlightTransportMode();
    const r = (mode === 'firebase')
      ? await blFetchWithTimeout(blGetFirebaseBase() + '/ir.json', { cache: 'no-store' }, 6000)
      : await blFetch('ir/list');
    const d = await r.json();
    if (!d) return;
    const st = blEl('blIrStatusMsg');
    if (d.learnIdx >= 0) {
      st.textContent = `>>> ĐANG CHỜ BẤM REMOTE CHO PHÍM #${d.learnIdx + 1} <<<`;
      st.className = 'text-xs text-amber-400 font-semibold mb-2';
    } else if (d.unsaved) {
      st.textContent = '* CÓ THAY ĐỔI CHƯA LƯU FLASH! Nhớ bấm [Lưu 30 phím vào Flash].';
      st.className = 'text-xs text-amber-400 mb-2';
    } else {
      st.textContent = 'Sẵn sàng. Bấm [Học] hoặc sửa mã HEX rồi bấm [Lưu 30 phím vào Flash].';
      st.className = 'text-xs text-slate-400 mb-2';
    }
    blEl('blIrList').innerHTML = (d.keys || []).map(k => {
      const idx = Number(k.index);
      return `<div class="grid grid-cols-1 sm:grid-cols-[180px_115px_auto_auto_auto] items-center gap-2 bg-slate-950/70 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs">
        <b class="text-slate-100 truncate">${blEscHtml(k.label)}</b>
        <input id="blIrh${idx}" type="text" value="${blEscHtml(k.codeHex)}" onchange="blIrSet(${idx}, this.value)" class="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-200 font-mono">
        <div class="flex gap-1.5">
          <button onclick="blIrOp('learn', ${idx})" class="px-2.5 py-1 rounded ${d.learnIdx === idx ? 'bg-amber-700 border-amber-500' : 'bg-cyan-700 border-cyan-500'} border text-white">${d.learnIdx === idx ? 'Hủy học' : 'Học'}</button>
          <button onclick="blIrOp('test', ${idx})" class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">Thử</button>
          <button onclick="blIrOp('clear', ${idx})" class="px-2.5 py-1 rounded bg-rose-800 hover:bg-rose-700 border border-rose-500 text-white">Xóa</button>
        </div>
      </div>`;
    }).join('');
  } catch (e) {}
}

async function blIrOp(op, idx) {
  await blPostForm('ir/action', idx !== undefined ? { op, idx } : { op });
  blLoadIrList();
}

async function blIrSet(idx, hex) {
  await blPostForm('ir/action', { op: 'set', idx, hex });
  blLoadIrList();
}

async function blExportIr() {
  const mode = getBedlightTransportMode();
  const r = (mode === 'firebase')
    ? await blFetchWithTimeout(blGetFirebaseBase() + '/ir.json', { cache: 'no-store' }, 6000)
    : await blFetch('ir/export');
  const txt = await r.text();
  const blob = new Blob([txt], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'bedlight_ir_backup.json';
  a.click();
  URL.revokeObjectURL(url);
}

async function blImportIr() {
  if (getBedlightTransportMode() === 'firebase') {
    return alert('Khôi phục tệp .json cần thực hiện khi mở trực tiếp http://' + getBedlightFallbackHost() + ' trong Wi-Fi nhà.');
  }
  const f = blEl('blIrFile').files[0];
  if (!f) return alert('Chọn tệp JSON sao lưu IR!');
  const r = await blFetch('ir/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: await f.text()
  });
  blEl('blIrStatusMsg').textContent = r.ok ? 'Đã khôi phục và lưu 30 phím IR vào Flash!' : 'Tệp JSON không hợp lệ!';
  blLoadIrList();
}

async function blLoadGifs() {
  try {
    const mode = getBedlightTransportMode();
    const r = (mode === 'firebase')
      ? await blFetchWithTimeout(blGetFirebaseBase() + '/gifs.json', { cache: 'no-store' }, 6000)
      : await blFetch('gifs');
    const d = await r.json();
    const el = blEl('blGifList');
    if (!d || !d.mounted) {
      el.innerHTML = '<div class="col-span-full text-xs text-slate-400">Chưa cắm thẻ microSD trên ESP32.</div>';
      return;
    }
    if (!d.files || !d.files.length) {
      el.innerHTML = '<div class="col-span-full text-xs text-slate-400">Chưa có tệp .gif nào trong /gifs.</div>';
      return;
    }
    const base = getBedlightApiBase();
    const rawPrefix = (mode === 'direct') ? '/api/' : '/api/bedlight/';
    el.innerHTML = d.files.map(f => {
      const safeName = encodeURIComponent(f.name);
      const escName = blEscHtml(f.name);
      const thumbHtml = (mode === 'firebase')
        ? `<div class="w-full h-24 bg-slate-900 rounded-lg flex flex-col items-center justify-center text-cyan-400 border border-slate-800"><span class="text-xs font-mono font-bold">GIF</span><span class="text-[10px] text-slate-500 mt-1">Xem trước ở Wi-Fi nhà</span></div>`
        : `<img src="${base}${rawPrefix}gifs/raw?name=${safeName}" loading="lazy" alt="${escName}" class="w-full h-24 object-contain bg-black rounded-lg">`;
      return `<div class="bg-slate-950/70 border border-slate-800 rounded-xl p-2.5 flex flex-col gap-2 text-center">
        ${thumbHtml}
        <div class="text-xs break-all text-slate-200"><b>${escName}</b> <span class="text-slate-400">(${Math.round(Number(f.size || 0) / 1024)}KB)</span></div>
        <div class="flex justify-center gap-1.5 text-xs">
          <button data-gif="${escName}" onclick="blPlayGif(this.dataset.gif)" class="px-2.5 py-1 rounded bg-cyan-700 hover:bg-cyan-600 border border-cyan-500 text-white">Phát</button>
          ${mode === 'firebase' ? '' : `<button data-gif="${escName}" onclick="blDelGif(this.dataset.gif)" class="px-2.5 py-1 rounded bg-rose-800 hover:bg-rose-700 border border-rose-500 text-white">Xóa</button>`}
        </div>
      </div>`;
    }).join('');
  } catch (e) {}
}

async function blUploadGifs() {
  const mode = getBedlightTransportMode();
  if (mode === 'firebase') {
    return alert('Tải tệp .gif lên thẻ SD cần mở trực tiếp http://' + getBedlightFallbackHost() + ' khi chung Wi-Fi nhà.');
  }
  const files = Array.from(blEl('blGifFile').files || []);
  if (!files.length) return alert('Chọn ít nhất 1 tệp .gif!');
  const base = getBedlightApiBase();
  const prefix = (mode === 'direct') ? '/api/' : '/api/bedlight/';
  let okCount = 0;
  let failCount = 0;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const ok = await new Promise(res => {
      const fd = new FormData();
      fd.append('file', f, f.name);
      const xhr = new XMLHttpRequest();
      xhr.upload.onprogress = e => {
        if (e.lengthComputable) {
          blEl('blUpProg').textContent = `Đang tải (${i + 1}/${files.length}) ${f.name}: ${Math.round(e.loaded * 100 / e.total)}%`;
        }
      };
      xhr.onload = () => res(xhr.status >= 200 && xhr.status < 300);
      xhr.onerror = () => res(false);
      xhr.open('POST', base + prefix + 'gifs/upload');
      xhr.send(fd);
    });
    if (ok) okCount++; else failCount++;
  }
  blEl('blUpProg').textContent = failCount
    ? `Đã tải ${okCount}/${files.length} tệp GIF (thất bại ${failCount} tệp).`
    : `Đã tải lên xong ${okCount} tệp GIF!`;
  blEl('blGifFile').value = '';
  blLoadGifs();
}

async function blDelGif(n) {
  if (confirm('Xóa ' + n + ' khỏi thẻ SD?')) {
    await blPostForm('gifs/delete', { name: n });
    blLoadGifs();
  }
}

function blPlayGif(n) {
  return blPostForm('gifs/play', { name: n });
}

function blEscHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

async function blLoadHealth() {
  blLastHealthAt = Date.now();
  try {
    const mode = getBedlightTransportMode();
    let d = null;
    if (mode === 'firebase') {
      const r = await blFetchWithTimeout(blGetFirebaseBase() + '/health.json', { cache: 'no-store' }, 6000);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      d = await r.json();
    } else {
      const r = await blFetch('health', { cache: 'no-store' });
      d = await r.json();
    }
    if (d && (d.bedlight || d.fft)) {
      blRenderHealth(d);
    }
  } catch (e) {
    const cards = blEl('blDualHealthCards');
    if (cards && cards.innerHTML.includes('Đang tải')) {
      cards.innerHTML = `<div class="text-slate-400">Chưa đọc được dữ liệu giám sát (${blEscHtml(e.message || 'Offline')})</div>`;
    }
  }
}

function blRenderHealth(d) {
  const cards = blEl('blDualHealthCards');
  const evEl = blEl('blHealthEvents');
  const metaEl = blEl('blHealthMeta');
  if (!cards || !evEl) return;

  const isCrash = (code) => [4, 5, 6, 7, 9].includes(Number(code));
  const bed = d.bedlight || {};
  const fft = d.fft || {};
  const bCrash = isCrash(bed.resetCode);
  const fCrash = isCrash(fft.resetCode);
  const pwrPct = fft.online ? Math.max(0, Math.min(100, Number(fft.powerScalePct || 0))) : 0;
  const pwrColor = !fft.online ? 'bg-slate-600' : (pwrPct >= 90 ? 'bg-emerald-500' : (pwrPct >= 65 ? 'bg-amber-400' : 'bg-rose-500'));

  cards.innerHTML = `
    <div class="bg-slate-950/75 border ${bCrash ? 'border-rose-500/60' : 'border-slate-800'} rounded-xl p-3 flex flex-col gap-2">
      <div class="flex items-center justify-between gap-2">
        <div class="font-bold text-cyan-300">1. ESP32-S3 BEDLIGHT</div>
        <span class="px-2 py-0.5 rounded-full text-[11px] font-semibold border ${bCrash ? 'bg-rose-500/20 border-rose-500/50 text-rose-300' : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'}">
          ${blEscHtml(bed.resetReason || '--')} · Boot #${Number(bed.bootCount || 0)}
        </span>
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[11px]">
        <div class="bg-slate-900 border border-slate-800 rounded p-1.5">Uptime: <b class="text-white">${blFmtUptime(bed.uptimeSec || 0)}</b></div>
        <div class="bg-slate-900 border border-slate-800 rounded p-1.5">Heap: <b class="text-white">${Number(bed.freeHeapKb || 0)}/${Number(bed.minFreeHeapKb || 0)} KB</b></div>
        <div class="bg-slate-900 border border-slate-800 rounded p-1.5">Nhiệt: <b class="text-white">${Number(bed.chipTemp || 0).toFixed(1)}°C</b></div>
        <div class="bg-slate-900 border border-slate-800 rounded p-1.5">Wi-Fi: <b class="text-white">${Number(bed.rssi || 0)} dBm</b></div>
        <div class="bg-slate-900 border border-slate-800 rounded p-1.5">Rớt Wi-Fi / FB: <b class="${(bed.wifiDrops || bed.fbFails) ? 'text-amber-300' : 'text-white'}">${Number(bed.wifiDrops || 0)} / ${Number(bed.fbFails || 0)}</b></div>
        <div class="bg-slate-900 border border-slate-800 rounded p-1.5">Lỗi ESP-NOW / SD: <b class="text-white">${Number(bed.espNowFails || 0)} · ${bed.sdMounted ? 'SD OK' : 'NO SD'}</b></div>
      </div>
    </div>

    <div class="bg-slate-950/75 border ${!fft.online ? 'border-amber-500/50' : (fCrash ? 'border-rose-500/60' : 'border-slate-800')} rounded-xl p-3 flex flex-col gap-2">
      <div class="flex items-center justify-between gap-2">
        <div class="font-bold text-amber-300">2. ESP32-S3 LED MATRIX FFT</div>
        <span class="px-2 py-0.5 rounded-full text-[11px] font-semibold border ${!fft.online ? 'bg-amber-500/20 border-amber-500/50 text-amber-300' : (fCrash ? 'bg-rose-500/20 border-rose-500/50 text-rose-300' : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300')}">
          ${fft.online ? `${blEscHtml(fft.resetReason || '--')} · Boot #${Number(fft.bootCount || 0)}` : 'MẤT KẾT NỐI'}
        </span>
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[11px]">
        <div class="bg-slate-900 border border-slate-800 rounded p-1.5">Uptime: <b class="text-white">${blFmtUptime(fft.uptimeSec || 0)}</b></div>
        <div class="bg-slate-900 border border-slate-800 rounded p-1.5">Heap: <b class="text-white">${Number(fft.freeHeapKb || 0)}/${Number(fft.minFreeHeapKb || 0)} KB</b></div>
        <div class="bg-slate-900 border border-slate-800 rounded p-1.5">Nhiệt: <b class="text-white">${Number(fft.chipTemp || 0).toFixed(1)}°C</b></div>
        <div class="bg-slate-900 border border-slate-800 rounded p-1.5">Rớt Wi-Fi / NOW: <b class="${(fft.wifiDrops || fft.espNowFails) ? 'text-amber-300' : 'text-white'}">${Number(fft.wifiDrops || 0)} / ${Number(fft.espNowFails || 0)}</b></div>
        <div class="bg-slate-900 border border-slate-800 rounded p-1.5">PAJ7620 / I2C Rec: <b class="text-white">${fft.pajOk ? 'OK' : 'ERR'} · ${Number(fft.i2cRecoveries || 0)}</b></div>
        <div class="bg-slate-900 border border-slate-800 rounded p-1.5">Max Frame / Br: <b class="text-white">${Number(fft.maxFrameMs || 0)}ms · ${Number(fft.hwBrightness || 0)}</b></div>
        <div class="bg-slate-900 border border-slate-800 rounded p-1.5 col-span-2 sm:col-span-3">Cảm biến I2C: <b class="text-cyan-300">SHT45:${fft.shtOk ? 'OK' : '--'} · SCD40:${fft.scdOk ? 'OK' : '--'} · DS3231:${fft.rtcValid ? 'OK' : (fft.rtcOk ? '0' : '--')}</b></div>
      </div>
      <div class="bg-slate-900 border border-slate-800 rounded p-2">
        <div class="flex items-center justify-between text-[11px] mb-1">
          <span class="text-slate-300">Auto Power Limiter (Ngưỡng ${Number(fft.maxLedMa || 1800)} mA)</span>
          <b class="font-mono ${!fft.online ? 'text-slate-400' : (pwrPct < 85 ? 'text-amber-300' : 'text-emerald-300')}">${fft.online ? `${Number(fft.estCurrentMa || 0)} mA (${pwrPct}%)` : '--'}</b>
        </div>
        <div class="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
          <div class="h-full ${pwrColor} transition-all" style="width:${pwrPct}%"></div>
        </div>
      </div>
    </div>
  `;

  const evs = Array.isArray(d.events) ? d.events : [];
  if (metaEl) metaEl.textContent = `${evs.length} sự kiện (RAM + /logs/health.csv)`;
  if (!evs.length) {
    evEl.innerHTML = `<div class="text-slate-500 text-xs py-2">Chưa có sự cố hay reset nào được ghi nhận.</div>`;
    return;
  }
  evEl.innerHTML = evs.map(ev => {
    const lvl = String(ev.lvl || 'INFO').toUpperCase();
    const lvlCls = lvl === 'CRIT'
      ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
      : (lvl === 'WARN' ? 'bg-amber-500/20 text-amber-300 border-amber-500/40' : 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30');
    const devCls = ev.dev === 'FFT' ? 'text-amber-300' : 'text-cyan-300';
    return `<div class="flex items-start gap-2 bg-slate-950/70 border border-slate-800/80 rounded-lg px-2.5 py-1.5">
      <span class="text-[10px] px-1.5 py-0.5 rounded border font-bold shrink-0 ${lvlCls}">${blEscHtml(lvl)}</span>
      <span class="text-[11px] font-bold shrink-0 ${devCls}">[${blEscHtml(ev.dev || '?')}]</span>
      <span class="text-[11px] text-slate-400 shrink-0">${blEscHtml(ev.ts || '')}</span>
      <span class="text-[11px] text-slate-200 break-words">${blEscHtml(ev.msg || '')}</span>
    </div>`;
  }).join('');
}

async function blClearHealthLogs() {
  if (!confirm('Xóa nhật ký sự cố trong RAM và tệp /logs/health.csv trên thẻ SD?')) return;
  try {
    await blPostForm('health/clear', {});
    setTimeout(blLoadHealth, 500);
  } catch (e) {
    alert('Lỗi xóa log: ' + (e.message || e));
  }
}

async function blLoadLogs() {
  try {
    const mode = getBedlightTransportMode();
    let txt = '';
    let sTxt = '';
    if (mode === 'firebase') {
      const r = await blFetchWithTimeout(blGetFirebaseBase() + '/logs.json', { cache: 'no-store' }, 6000);
      const d = await r.json();
      txt = (d && d.csv) ? String(d.csv) : '';
      sTxt = (d && d.sessions) ? String(d.sessions) : '';
    } else {
      const [r1, r2] = await Promise.all([blFetch('logs'), blFetch('sleep_sessions').catch(() => null)]);
      txt = await r1.text();
      if (r2 && r2.ok) sTxt = await r2.text();
    }
    blCachedLogs = txt.trim().split('\n').slice(1).filter(Boolean).map(l => {
      const p = l.split(',');
      const rs = (p[4] || '').trim();
      const lampBr = parseInt(p[6], 10) || 0;
      const outT = parseFloat(p[1]) || 0;
      const outH = parseFloat(p[2]) || 0;
      const rt = (p.length >= 9 && p[8].trim() !== '') ? parseFloat(p[8]) : NaN;
      const rh = (p.length >= 10 && p[9].trim() !== '') ? parseFloat(p[9]) : NaN;
      const co2 = (p.length >= 11 && p[10].trim() !== '') ? (parseInt(p[10], 10) || 0) : 0;
      return {
        ts: p[0],
        t: isNaN(rt) ? outT : rt,
        h: isNaN(rh) ? outH : rh,
        co2,
        occ: !!(rs && rs !== 'NONE' && rs !== '0'),
        lampBr,
        lamp: lampBr > 0,
        fan: (parseInt(p[7], 10) || 0) > 0
      };
    });
    blCachedSessions = sTxt.trim().split('\n').slice(1).filter(Boolean).map(l => {
      const p = l.split(',');
      if (p.length < 4) return null;
      const sMs = new Date(String(p[0] || '').replace(' ', 'T')).getTime();
      const eMs = new Date(String(p[1] || '').replace(' ', 'T')).getTime();
      if (isNaN(sMs) || isNaN(eMs)) return null;
      return {
        startTS: p[0],
        endTS: p[1],
        sMs,
        eMs,
        durMin: parseInt(p[2], 10) || 0,
        type: String(p[3] || 'SHORT').trim(),
        avgTemp: parseFloat(p[4]) || 0,
        avgHum: parseInt(p[5], 10) || 0,
        avgCo2: parseInt(p[6], 10) || 0,
        maxCo2: parseInt(p[7], 10) || 0,
        fanPct: parseInt(p[8], 10) || 0,
        saved: true
      };
    }).filter(Boolean);
    blDrawLogs();
  } catch (e) {}
}

function blDrawLogs() {
  const c = blEl('blLogChart');
  if (!c) return;
  const ctx = c.getContext('2d');
  const span = parseInt(blEl('blLogSpan').value, 10) || 288;
  const rows = blCachedLogs.slice(-span);
  ctx.clearRect(0, 0, c.width, c.height);
  if (rows.length >= 2) {
    let tSum = 0, hSum = 0, tMin = 99, tMax = -99, occN = 0, lampN = 0, fanN = 0, co2Sum = 0, co2N = 0, co2Max = 0;
    rows.forEach(r => {
      tSum += r.t; hSum += r.h;
      if (r.t < tMin) tMin = r.t;
      if (r.t > tMax) tMax = r.t;
      if (r.occ) occN++;
      if (r.lamp) lampN++;
      if (r.fan) fanN++;
      if (r.co2 > 0) {
        co2Sum += r.co2; co2N++;
        if (r.co2 > co2Max) co2Max = r.co2;
      }
    });
    const co2Stat = co2N ? ` · CO2 ${Math.round(co2Sum / co2N)} (Đỉnh ${co2Max})` : '';
    blEl('blLogStats').innerHTML = `
      <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Nhiệt độ TB: <b class="text-white">${(tSum / rows.length).toFixed(1)}°C</b> (${tMin.toFixed(1)}-${tMax.toFixed(1)}°C)</div>
      <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Độ ẩm / CO2: <b class="text-white">${Math.round(hSum / rows.length)}%</b><span class="text-purple-300">${co2Stat}</span></div>
      <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Có người: <b class="text-white">${Math.round(occN * 100 / rows.length)}%</b></div>
      <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Đèn / Quạt bật: <b class="text-white">${Math.round(lampN * 100 / rows.length)}% / ${Math.round(fanN * 100 / rows.length)}%</b></div>
    `;
    const padL = 38, padR = 38, padT = 16, padB = 30, W = c.width - padL - padR, H = c.height - padT - padB;
    rows.forEach((rw, i) => {
      const x = padL + (i * W) / Math.max(1, rows.length - 1), bw = Math.max(2, W / rows.length);
      if (rw.occ) { ctx.fillStyle = 'rgba(34,197,94,0.14)'; ctx.fillRect(x, padT, bw, H); }
      if (rw.lamp) { ctx.fillStyle = '#f59e0b'; ctx.fillRect(x, padT + H + 2, bw, 3); }
      if (rw.fan) { ctx.fillStyle = '#00d2ff'; ctx.fillRect(x, padT + H + 6, bw, 3); }
    });
    ctx.strokeStyle = '#223047';
    ctx.beginPath(); ctx.rect(padL, padT, W, H); ctx.stroke();
    const plot = (vals, mn, mx, col) => {
      ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.beginPath();
      let started = false;
      vals.forEach((v, i) => {
        if (v === null) { started = false; return; }
        const x = padL + (i * W) / (vals.length - 1);
        const y = padT + H - ((Math.max(mn, Math.min(mx, v)) - mn) / Math.max(1, mx - mn)) * H;
        started ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        started = true;
      });
      ctx.stroke();
    };
    plot(rows.map(x => x.h), 20, 100, '#38bdf8');
    plot(rows.map(x => x.t), 18, 42, '#facc15');
    if (co2N) plot(rows.map(x => x.co2 > 0 ? x.co2 : null), 400, 2000, '#c084fc');
    ctx.fillStyle = '#8fa1bc'; ctx.font = '11px sans-serif';
    ctx.fillText('42°C', 4, padT + 8); ctx.fillText('18°C', 4, padT + H);
    ctx.fillText('100%', c.width - 34, padT + 8); ctx.fillText('20%', c.width - 30, padT + H);
    ctx.fillText(rows[0].ts.slice(5, 16), padL, c.height - 4);
    ctx.fillText(rows[rows.length - 1].ts.slice(5, 16), c.width - padR - 74, c.height - 4);
    blEl('blLogInfo').textContent = `Hiển thị ${rows.length} mẫu (${rows[0].ts} -> ${rows[rows.length - 1].ts})`;
  } else {
    blEl('blLogStats').innerHTML = '';
    blEl('blLogInfo').textContent = 'Chưa đủ dữ liệu trong /logs/sleep.csv';
  }
  blRenderSleepAndUsageAnalysis(blCachedLogs, blCachedSessions);
}

function blRenderSleepAndUsageAnalysis(allRows, savedSessions) {
  const host = blEl('blSleepAnalysis');
  if (!host) return;

  const daily = {};
  const blocks = [];
  let curBlk = null;
  const pad2 = n => String(n).padStart(2, '0');
  const fmtDt = ms => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  };
  const fmtDur = mins => {
    const m = Math.max(0, Math.round(mins));
    const h = Math.floor(m / 60), rm = m % 60;
    return h > 0 ? `${h}g ${rm}p` : `${rm}p`;
  };

  (allRows || []).forEach((rw, i) => {
    const dt = new Date(String(rw.ts || '').replace(' ', 'T'));
    if (isNaN(dt.getTime())) return;
    const ms = dt.getTime();
    let stepMin = 5;
    if (i > 0) {
      const prevDt = new Date(String(allRows[i - 1].ts || '').replace(' ', 'T'));
      const diff = (dt - prevDt) / 60000;
      if (diff >= 1 && diff <= 15) stepMin = diff;
    }

    const dayKey = `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
    if (!daily[dayKey]) daily[dayKey] = { lampMin: 0, fanMin: 0, occMin: 0, tSum: 0, n: 0 };
    if (rw.lamp) daily[dayKey].lampMin += stepMin;
    if (rw.fan) daily[dayKey].fanMin += stepMin;
    if (rw.occ) daily[dayKey].occMin += stepMin;
    daily[dayKey].tSum += rw.t;
    daily[dayKey].n += 1;

    // Quét 24/7 (cả đêm, ngủ trưa, ngủ ngắn) miễn có người và đèn tắt/ngủ dịu
    if (rw.occ && (rw.lampBr || 0) <= 65) {
      if (curBlk && (ms - curBlk.eMs) <= 20 * 60000) {
        curBlk.eMs = ms;
        curBlk.tSum += rw.t;
        curBlk.hSum += rw.h;
        curBlk.n += 1;
        if (rw.co2 > 0) {
          curBlk.cSum += rw.co2;
          curBlk.cN += 1;
          if (rw.co2 > curBlk.cMax) curBlk.cMax = rw.co2;
        }
        if (rw.fan) curBlk.fN += 1;
      } else {
        if (curBlk) blocks.push(curBlk);
        curBlk = {
          sMs: ms, eMs: ms, tSum: rw.t, hSum: rw.h, n: 1,
          cSum: rw.co2 > 0 ? rw.co2 : 0, cN: rw.co2 > 0 ? 1 : 0, cMax: rw.co2 || 0,
          fN: rw.fan ? 1 : 0
        };
      }
    }
  });
  if (curBlk) blocks.push(curBlk);

  const sessionList = (savedSessions || []).map(s => Object.assign({}, s));
  blocks.forEach(b => {
    const durMin = Math.round((b.eMs - b.sMs) / 60000);
    if (durMin < 25) return;
    const dup = sessionList.some(m => !(b.eMs < m.sMs - 15 * 60000 || b.sMs > m.eMs + 15 * 60000));
    if (dup) return;
    const stH = new Date(b.sMs).getHours();
    const type = (durMin >= 240 || stH >= 20 || stH <= 5) ? 'NIGHT'
               : ((stH >= 11 && stH <= 16) ? 'NAP' : 'SHORT');
    sessionList.push({
      startTS: fmtDt(b.sMs),
      endTS: fmtDt(b.eMs),
      sMs: b.sMs,
      eMs: b.eMs,
      durMin,
      type,
      avgTemp: b.tSum / b.n,
      avgHum: Math.round(b.hSum / b.n),
      avgCo2: b.cN ? Math.round(b.cSum / b.cN) : 0,
      maxCo2: b.cMax,
      fanPct: Math.round((b.fN * 100) / b.n),
      saved: false
    });
  });
  sessionList.sort((a, b) => b.sMs - a.sMs);

  const dayKeys = Object.keys(daily).sort().slice(-7);
  let weekLampMin = 0, weekFanMin = 0, maxBarH = 1;
  dayKeys.forEach(k => {
    weekLampMin += daily[k].lampMin;
    weekFanMin += daily[k].fanMin;
    const lh = daily[k].lampMin / 60, fh = daily[k].fanMin / 60;
    if (lh > maxBarH) maxBarH = lh;
    if (fh > maxBarH) maxBarH = fh;
  });

  const nightOnly = sessionList.filter(x => x.type === 'NIGHT' || x.durMin >= 180);
  const avgSleepMin = nightOnly.length
    ? nightOnly.reduce((a, b) => a + b.durMin, 0) / nightOnly.length
    : (sessionList.length ? sessionList.reduce((a, b) => a + b.durMin, 0) / sessionList.length : 0);
  const latest = sessionList[0];

  const typeBadge = t => {
    if (t === 'NIGHT') return '<span class="px-1.5 py-0.5 rounded bg-indigo-500/20 border border-indigo-500/40 text-indigo-300 text-[10px]">Ngủ đêm</span>';
    if (t === 'NAP') return '<span class="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px]">Ngủ trưa</span>';
    return '<span class="px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 text-[10px]">Ngủ ngắn</span>';
  };

  const sessionRowsHtml = sessionList.length
    ? sessionList.slice(0, 60).map(n => `
      <tr class="border-t border-slate-800/80">
        <td class="py-1.5 pr-2 font-mono text-slate-300 whitespace-nowrap">${blEscHtml(n.startTS.slice(5, 10))}</td>
        <td class="py-1.5 px-1.5">${typeBadge(n.type)}</td>
        <td class="py-1.5 px-2 text-cyan-300 font-medium whitespace-nowrap">${blEscHtml(n.startTS.slice(11, 16))} → ${blEscHtml(n.endTS.slice(11, 16))}</td>
        <td class="py-1.5 px-2 text-white font-semibold whitespace-nowrap">${fmtDur(n.durMin)}</td>
        <td class="py-1.5 px-2 text-amber-300 whitespace-nowrap">${n.avgTemp > 0 ? n.avgTemp.toFixed(1) + '°' : '--'}/${n.avgHum > 0 ? n.avgHum + '%' : '--'}</td>
        <td class="py-1.5 px-2 text-purple-300 whitespace-nowrap">${n.avgCo2 > 0 ? `${n.avgCo2} (${n.maxCo2})` : '--'}</td>
        <td class="py-1.5 pl-2 text-right text-slate-300">${n.fanPct}%</td>
      </tr>`).join('')
    : '<tr><td colspan="7" class="py-2 text-slate-500 text-center">Chưa có phiên ngủ nào (>= 25 phút với Radar có người &amp; đèn tắt/ngủ).</td></tr>';

  const usageBarsHtml = dayKeys.slice().reverse().map(k => {
    const lh = daily[k].lampMin / 60;
    const fh = daily[k].fanMin / 60;
    const lw = Math.round((lh / maxBarH) * 100);
    const fw = Math.round((fh / maxBarH) * 100);
    return `
      <div class="grid grid-cols-[48px_1fr_78px] items-center gap-2 text-[11px]">
        <span class="font-mono text-slate-400">${k.slice(5)}</span>
        <div class="flex flex-col gap-1">
          <div class="h-1.5 bg-slate-900 rounded-full overflow-hidden"><div class="h-full bg-amber-400 rounded-full" style="width:${lw}%"></div></div>
          <div class="h-1.5 bg-slate-900 rounded-full overflow-hidden"><div class="h-full bg-cyan-400 rounded-full" style="width:${fw}%"></div></div>
        </div>
        <span class="text-right font-mono text-slate-300">${lh.toFixed(1)}g / ${fh.toFixed(1)}g</span>
      </div>`;
  }).join('');

  host.innerHTML = `
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
      <div class="bg-slate-950/70 border border-slate-800 rounded-xl p-2.5">
        <div class="text-slate-400 text-[11px]">Ngủ TB / đêm (${sessionList.length} phiên)</div>
        <b class="text-sm text-emerald-300">${avgSleepMin > 0 ? fmtDur(avgSleepMin) : '--'}</b>
      </div>
      <div class="bg-slate-950/70 border border-slate-800 rounded-xl p-2.5">
        <div class="text-slate-400 text-[11px]">Phiên gần nhất (24/7)</div>
        <b class="text-sm text-white">${latest ? `${latest.startTS.slice(5, 16)} (${fmtDur(latest.durMin)})` : '--'}</b>
      </div>
      <div class="bg-slate-950/70 border border-slate-800 rounded-xl p-2.5">
        <div class="text-slate-400 text-[11px]">Tổng Đèn (${dayKeys.length}n)</div>
        <b class="text-sm text-amber-300">${(weekLampMin / 60).toFixed(1)} giờ</b>
      </div>
      <div class="bg-slate-950/70 border border-slate-800 rounded-xl p-2.5">
        <div class="text-slate-400 text-[11px]">Tổng Quạt (${dayKeys.length}n)</div>
        <b class="text-sm text-cyan-300">${(weekFanMin / 60).toFixed(1)} giờ</b>
      </div>
    </div>
    <div class="grid grid-cols-1 lg:grid-cols-5 gap-3 text-xs">
      <div class="lg:col-span-3 bg-slate-950/70 border border-slate-800 rounded-xl p-3">
        <div class="font-semibold text-emerald-400 mb-2">Lịch sử Giấc ngủ (Đêm + Trưa + Ngắn — Lưu dài hạn)</div>
        <div class="max-h-60 overflow-y-auto">
          <table class="w-full text-left border-collapse text-[11px]">
            <thead><tr class="text-slate-400"><th>Ngày</th><th class="px-1.5">Loại</th><th class="px-2">Giờ</th><th class="px-2">Ngủ</th><th class="px-2">T/Ẩm</th><th class="px-2">CO2</th><th class="text-right">Quạt</th></tr></thead>
            <tbody>${sessionRowsHtml}</tbody>
          </table>
        </div>
      </div>
      <div class="lg:col-span-2 bg-slate-950/70 border border-slate-800 rounded-xl p-3">
        <div class="flex items-center justify-between mb-2">
          <span class="font-semibold text-cyan-400">Thời gian bật Đèn / Quạt (7 ngày)</span>
          <span class="text-[10px] text-slate-400"><span class="text-amber-400">■</span> Đèn &nbsp;<span class="text-cyan-400">■</span> Quạt</span>
        </div>
        <div class="flex flex-col gap-2">${usageBarsHtml || '<div class="text-slate-500">Chưa có dữ liệu.</div>'}</div>
      </div>
    </div>
  `;
}

async function blDownloadCsv() {
  let txt = '';
  if (getBedlightTransportMode() === 'firebase') {
    const r = await blFetchWithTimeout(blGetFirebaseBase() + '/logs.json', { cache: 'no-store' }, 6000);
    const d = await r.json();
    txt = (d && d.csv) ? String(d.csv) : '';
  } else {
    const r = await blFetch('logs?download=1');
    txt = await r.text();
  }
  const blob = new Blob([txt], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'sleep.csv';
  a.click();
  URL.revokeObjectURL(url);
}

async function blDownloadSessionsCsv() {
  let txt = '';
  if (getBedlightTransportMode() === 'firebase') {
    const r = await blFetchWithTimeout(blGetFirebaseBase() + '/logs.json', { cache: 'no-store' }, 6000);
    const d = await r.json();
    txt = (d && d.sessions) ? String(d.sessions) : '';
  } else {
    const r = await blFetch('sleep_sessions?download=1');
    txt = await r.text();
  }
  const blob = new Blob([txt], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'sleep_sessions.csv';
  a.click();
  URL.revokeObjectURL(url);
}

async function blClearLogs() {
  if (confirm('Xóa tệp log thô /logs/sleep.csv (vẫn giữ nguyên lịch sử giấc ngủ đã lưu)?')) {
    await blPostForm('logs/clear', { scope: 'raw' });
    blCachedLogs = [];
    blDrawLogs();
  }
}

async function blClearSleepSessions() {
  if (confirm('Xóa toàn bộ lịch sử các giấc ngủ đã lưu (/logs/sleep_sessions.csv)?')) {
    await blPostForm('logs/clear', { scope: 'sessions' });
    blCachedSessions = [];
    blDrawLogs();
  }
}

// --- Tích hợp Tab 2. Server & ĐT trong Settings Modal ---
async function loadBedlightHostSetting() {
  const inp = blEl('bedlightHostInput');
  if (inp) {
    inp.value = getBedlightFallbackHost();
    if (getBedlightTransportMode() === 'gateway') {
      try {
        const res = await fetch(getBedlightApiBase() + '/api/bedlight/config');
        if (res.ok) {
          const cfg = await res.json();
          if (cfg.bedlightHost) {
            inp.value = cfg.bedlightHost;
            localStorage.setItem('ee_bedlight_host', cfg.bedlightHost);
          }
        }
      } catch (e) {}
    }
  }
  loadTunnelConfigSetting();
}

async function loadTunnelConfigSetting() {
  const urlIn = blEl('tunnelFixedUrlInput');
  const tokIn = blEl('tunnelCfTokenInput');
  const badge = blEl('tunnelModeBadge');
  const st = blEl('tunnelConfigStatus');
  if (!urlIn || !tokIn) return;
  if (getBedlightTransportMode() !== 'gateway') return;
  try {
    const res = await fetch(getBedlightApiBase() + '/api/tunnel/config');
    if (!res.ok) return;
    const d = await res.json();
    urlIn.value = d.fixedUrl || '';
    tokIn.value = '';
    tokIn.placeholder = d.hasToken
      ? `Đã lưu Token (${d.tokenMasked}) — để trống nếu giữ nguyên`
      : 'Dán Cloudflare Tunnel Token (eyJh...) — để trống nếu dùng Quick Tunnel';
    if (badge) {
      badge.textContent = d.mode === 'named' ? 'Named Token' : (d.mode === 'fixed' ? 'Fixed URL' : 'Quick Tunnel');
      badge.className = d.mode === 'named'
        ? 'text-[10px] text-emerald-300 bg-emerald-500/20 px-1.5 py-0.5 rounded font-mono'
        : 'text-[10px] text-amber-300 bg-amber-500/20 px-1.5 py-0.5 rounded font-mono';
    }
    if (st && d.currentTunnelUrl) {
      st.textContent = `HTTPS hiện tại: ${d.currentTunnelUrl}`;
      st.className = 'text-[11px] text-center text-slate-400 font-medium';
    }
  } catch (e) {}
}

async function saveTunnelConfigSetting() {
  const urlIn = blEl('tunnelFixedUrlInput');
  const tokIn = blEl('tunnelCfTokenInput');
  const st = blEl('tunnelConfigStatus');
  if (!urlIn || !tokIn) return;
  const fixedUrl = urlIn.value.trim();
  const cloudflareToken = tokIn.value.trim();
  const payload = { fixedUrl };
  if (cloudflareToken) payload.cloudflareToken = cloudflareToken;

  if (st) {
    st.textContent = 'Đang lưu và khởi động lại Cloudflare Tunnel...';
    st.className = 'text-[11px] text-center text-sky-400 font-medium';
  }
  try {
    const res = await fetch(getBedlightApiBase() + '/api/tunnel/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const d = await res.json();
    if (res.ok && d.ok) {
      tokIn.value = '';
      if (st) {
        st.textContent = `✓ Đã chuyển sang chế độ ${d.mode}. Tunnel đang chạy!`;
        st.className = 'text-[11px] text-center text-emerald-400 font-medium';
      }
      setTimeout(loadTunnelConfigSetting, 1500);
    } else if (st) {
      st.textContent = d.message || 'Lỗi lưu cấu hình Tunnel!';
      st.className = 'text-[11px] text-center text-rose-400 font-medium';
    }
  } catch (e) {
    if (st) {
      st.textContent = 'Không kết nối được tới Gateway Laptop.';
      st.className = 'text-[11px] text-center text-rose-400 font-medium';
    }
  }
}

async function resetTunnelToQuickMode() {
  const st = blEl('tunnelConfigStatus');
  if (!confirm('Xóa Fixed URL / Token và quay về Cloudflare Quick Tunnel tự động?')) return;
  try {
    const res = await fetch(getBedlightApiBase() + '/api/tunnel/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fixedUrl: '', clearToken: true })
    });
    const d = await res.json();
    if (res.ok && d.ok) {
      if (blEl('tunnelFixedUrlInput')) blEl('tunnelFixedUrlInput').value = '';
      if (blEl('tunnelCfTokenInput')) blEl('tunnelCfTokenInput').value = '';
      if (st) {
        st.textContent = '✓ Đang khởi động lại Quick Tunnel (~4 giây)...';
        st.className = 'text-[11px] text-center text-amber-300 font-medium';
      }
      setTimeout(loadTunnelConfigSetting, 4000);
    }
  } catch (e) {}
}

function blOnOtaTargetChange() {
  const sel = blEl('blOtaTarget');
  const wrap = blEl('blOtaCustomIpWrap');
  const fWrap = blEl('blOtaFileWrap');
  if (!sel || !wrap) return;
  const isCustom = sel.value === 'custom';
  wrap.classList.toggle('hidden', !isCustom);
  if (fWrap) fWrap.className = isCustom ? '' : 'sm:col-span-2';
}

async function blLoadOtaTargets() {
  const mode = getBedlightTransportMode();
  const sel = blEl('blOtaTarget');
  const hint = blEl('blOtaHint');
  const st = blEl('blOtaStatus');
  if (mode === 'direct') {
    if (sel) {
      sel.disabled = false;
      sel.options[0].textContent = `Smart Bedlight (${window.location.hostname} - Direct Web OTA)`;
      sel.options[1].textContent = `LED Matrix FFT 32x16 (192.168.100.145 - Direct Web OTA)`;
    }
    if (hint) hint.textContent = 'Update.h Direct ESP32 (Không cần PC)';
    return;
  }
  if (mode === 'firebase') {
    if (sel) sel.disabled = true;
    if (hint) hint.textContent = 'Chỉ dùng ở Wi-Fi nhà';
    if (st) st.textContent = `Để nạp Firmware OTA, mở trực tiếp http://${getBedlightFallbackHost()} khi đang ở Wi-Fi nhà.`;
    return;
  }
  if (sel) sel.disabled = false;
  try {
    const r = await blFetchWithTimeout(getBedlightApiBase() + '/api/ota/targets', {}, 4000);
    if (!r.ok) return;
    const d = await r.json();
    if (sel && d.targets) {
      sel.options[0].textContent = `Smart Bedlight (${d.targets.bedlight || '192.168.100.205'})`;
      sel.options[1].textContent = `LED Matrix FFT 32x16 (${d.targets.fft || '192.168.100.145'})`;
    }
    if (hint) hint.textContent = d.espotaReady ? 'espota.py sẵn sàng (Port 3232)' : 'Thiếu espota.py trên PC';
  } catch (e) {}
}

async function blStartOtaUpload() {
  const mode = getBedlightTransportMode();
  if (mode === 'firebase') {
    return alert(`Để nạp Firmware OTA an toàn, mở trực tiếp http://${getBedlightFallbackHost()} trên Wi-Fi nhà!`);
  }
  const sel = blEl('blOtaTarget');
  const fileEl = blEl('blOtaFile');
  const customEl = blEl('blOtaCustomIp');
  const st = blEl('blOtaStatus');
  const logEl = blEl('blOtaLog');
  const btn = blEl('blOtaBtn');
  if (!sel || !fileEl || !fileEl.files || !fileEl.files.length) {
    return alert('Vui lòng chọn tệp firmware (.bin) trước!');
  }
  const f = fileEl.files[0];
  if (!f.name.toLowerCase().endsWith('.bin')) {
    return alert('Chỉ hỗ trợ tệp firmware định dạng .bin!');
  }
  const target = sel.value;
  const customIp = customEl ? customEl.value.trim() : '';
  if (target === 'custom' && !customIp) {
    return alert('Nhập địa chi IP của ESP32 cần nạp!');
  }
  const label = sel.options[sel.selectedIndex]?.textContent || target;
  if (!confirm(`Xác nhận nạp OTA tệp "${f.name}" (${Math.round(f.size / 1024)} KB) tới:\n${label}?`)) return;

  const fd = new FormData();
  fd.append('file', f, f.name);
  if (mode === 'gateway') {
    fd.append('target', target);
    if (target === 'custom') fd.append('ip', customIp);
  }

  if (btn) btn.disabled = true;
  if (st) {
    st.textContent = `Đang nạp OTA tới ${label}... Vui lòng không tắt nguồn ESP32!`;
    st.className = 'text-xs text-amber-300 font-semibold';
  }
  if (logEl) { logEl.classList.add('hidden'); logEl.textContent = ''; }

  try {
    let d = {};
    let ok = false;
    if (mode === 'direct') {
      const otaUrl = (target === 'fft')
        ? 'http://192.168.100.145/api/ota/firmware'
        : (target === 'custom'
            ? `${customIp.startsWith('http') ? customIp.replace(/\/+$/, '') : 'http://' + customIp}/api/ota/firmware`
            : `${window.location.origin}/api/ota/firmware`);
      d = await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.upload.onprogress = e => {
          if (e.lengthComputable && st) {
            st.textContent = `Đang đẩy firmware trực tiếp lên ESP32: ${Math.round((e.loaded * 100) / e.total)}%`;
          }
        };
        xhr.onload = () => {
          try { resolve(JSON.parse(xhr.responseText || '{}')); } catch (e) { resolve({ ok: xhr.status === 200 }); }
        };
        xhr.onerror = () => reject(new Error('Mất kết nối trong lúc nạp OTA'));
        xhr.open('POST', otaUrl);
        xhr.send(fd);
      });
      ok = Boolean(d && d.ok);
    } else {
      const res = await blFetchWithTimeout(getBedlightApiBase() + '/api/ota/upload', { method: 'POST', body: fd }, 125000);
      d = await res.json();
      ok = res.ok && d.ok;
    }

    if (ok) {
      if (st) {
        st.textContent = `✓ Nạp OTA thành công (${Math.round((d.sizeBytes || f.size) / 1024)} KB)! ESP32 đang khởi động lại...`;
        st.className = 'text-xs text-emerald-400 font-semibold';
      }
    } else {
      if (st) {
        st.textContent = `✕ Nạp OTA thất bại: ${d.error || 'Kiểm tra nguồn / WiFi ESP32'}`;
        st.className = 'text-xs text-rose-400 font-semibold';
      }
    }
    if (logEl && d.output) {
      logEl.textContent = d.output;
      logEl.classList.remove('hidden');
    }
  } catch (e) {
    if (st) {
      st.textContent = `✕ Lỗi nạp OTA: ${e.message || e}`;
      st.className = 'text-xs text-rose-400 font-semibold';
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function saveBedlightHostSetting() {
  const inp = blEl('bedlightHostInput');
  const st = blEl('bedlightConnStatus');
  if (!inp) return;
  const val = inp.value.trim() || 'esp32-s3-bedlight.local';
  localStorage.setItem('ee_bedlight_host', val);
  if (getBedlightTransportMode() !== 'gateway') {
    if (st) {
      st.textContent = '✓ Đã lưu địa chỉ Bedlight trên trình duyệt.';
      st.className = 'text-[11px] text-center text-emerald-400 font-medium';
    }
    return;
  }
  if (st) {
    st.textContent = 'Đang lưu cấu hình Bedlight lên Gateway...';
    st.className = 'text-[11px] text-center text-sky-400 font-medium';
  }
  try {
    const res = await fetch(getBedlightApiBase() + '/api/bedlight/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bedlightHost: val })
    });
    const d = await res.json();
    if (res.ok && d.ok) {
      testBedlightGatewayConnection();
    } else if (st) {
      st.textContent = 'Lỗi lưu IP Bedlight lên Gateway.';
      st.className = 'text-[11px] text-center text-rose-400 font-medium';
    }
  } catch (e) {
    if (st) {
      st.textContent = 'Đã lưu ở trình duyệt (Chưa nối được tới Gateway Laptop).';
      st.className = 'text-[11px] text-center text-amber-400 font-medium';
    }
  }
}

async function testBedlightGatewayConnection() {
  const st = blEl('bedlightConnStatus');
  if (st) {
    st.textContent = 'Đang kiểm tra kết nối ESP32 Bedlight...';
    st.className = 'text-[11px] text-center text-sky-400 font-medium';
  }
  const ok = await blRefreshStatus(false);
  if (st) {
    st.textContent = ok
      ? '✓ Kết nối ESP32 Bedlight thành công qua Gateway!'
      : '✕ Chưa liên lạc được ESP32 Bedlight (Kiểm tra IP hoặc Wi-Fi).';
    st.className = `text-[11px] text-center font-medium ${ok ? 'text-emerald-400' : 'text-rose-400'}`;
  }
}

function onBedlightTunnelUpdated() {
  if (blCurrentApp === 'bedlight') {
    ensureBedlightGatewayAndConnect();
  } else {
    blRefreshStatus(false);
  }
}

function startOwnerBedlightOnUnlock() {
  if (typeof isOwnerAccount === 'function' && !isOwnerAccount()) return;
  if (blCurrentApp === 'bedlight') {
    switchWorkspaceApp('bedlight');
  } else if (blCurrentApp === 'projects') {
    switchWorkspaceApp('projects');
  } else if (blCurrentApp === 'proteus') {
    switchWorkspaceApp('proteus');
  } else {
    updateAppSwitcherStyles();
    blRefreshStatus(false);
  }
  if (blHeaderTimer) clearInterval(blHeaderTimer);
  blHeaderTimer = setInterval(() => {
    if (typeof isOwnerAccount === 'function' && !isOwnerAccount()) return;
    if (blCurrentApp !== 'bedlight') blRefreshStatus(false);
  }, 15000);
}

window.addEventListener('DOMContentLoaded', () => {
  if (!window._blVisBound) {
    window._blVisBound = true;
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && blCurrentApp === 'bedlight' && blSubTab === 6) {
        if (!blPhoneLastCoords || (Date.now() - blPhoneLastCoords.updatedAt >= BL_PHONE_WX_INTERVAL_MS)) {
          blLoadPhoneWeather(false);
        }
      }
    });
  }
  setTimeout(async () => {
    if (typeof initAuthGate === 'function') {
      if (typeof isOwnerAccount === 'function' && isOwnerAccount()) {
        startOwnerBedlightOnUnlock();
      }
      return;
    }
    startOwnerBedlightOnUnlock();
  }, 150);
});
