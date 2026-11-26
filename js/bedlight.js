// =========================================================================
// MODULE: SMART BEDLIGHT & FFT PRO (TÍCH HỢP GATEWAY LAN / CLOUDFLARE SSE)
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
  [25, '25. FFT Ngủ/Max'], [26, '26. Bật/Tắt Tự động Đèn']
];

let blCurrentApp = sessionStorage.getItem('ee_active_workspace_app') || 'inventory';
let blSubTab = 0;
let blDomBuilt = false;
let blCfgInit = false;
let blLastIrVer = '';
let blCachedLogs = [];
let blSse = null;
let blPollTimer = null;
let blHeaderTimer = null;
let blSlideAt = 0;
let blWxLoaded = false;

function getBedlightApiBase() {
  if (
    window.location.port === '5000' ||
    window.location.hostname.endsWith('.trycloudflare.com') ||
    window.location.hostname.endsWith('.ngrok-free.app')
  ) {
    return window.location.origin;
  }
  if (typeof pinoutServerUrl !== 'undefined' && pinoutServerUrl) {
    return pinoutServerUrl.replace(/\/$/, '');
  }
  return 'http://localhost:5000';
}

function getBedlightFallbackHost() {
  return (localStorage.getItem('ee_bedlight_last_ip') || localStorage.getItem('ee_bedlight_host') || '192.168.100.205').trim();
}

function blIsHostedRemote() {
  return (
    window.location.protocol === 'https:' &&
    !window.location.hostname.endsWith('.trycloudflare.com') &&
    !window.location.hostname.endsWith('.ngrok-free.app') &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1'
  );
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
  const baseCloud = (typeof cloudUrl !== 'undefined' && cloudUrl)
    ? cloudUrl
    : (typeof DEFAULT_CLOUD_URL !== 'undefined'
        ? DEFAULT_CLOUD_URL
        : 'https://nomiap-fe6e5-default-rtdb.asia-southeast1.firebasedatabase.app/ee_lab_v2.json');
  const tunnelEndpoint = baseCloud.replace(/\/ee_lab_v2\.json$/i, '/ee_lab_v2/tunnelUrl.json').replace(/([^:])\/\/+/g, '$1/');
  const finalEndpoint = tunnelEndpoint.endsWith('tunnelUrl.json')
    ? tunnelEndpoint
    : 'https://nomiap-fe6e5-default-rtdb.asia-southeast1.firebasedatabase.app/ee_lab_v2/tunnelUrl.json';

  try {
    const res = await blFetchWithTimeout(finalEndpoint, { cache: 'no-store' }, 5000);
    if (!res.ok) return null;
    const raw = await res.json();
    if (typeof raw === 'string' && raw.trim().startsWith('https://')) {
      const freshUrl = raw.trim().replace(/\/$/, '');
      if (typeof pinoutServerUrl !== 'undefined') pinoutServerUrl = freshUrl;
      localStorage.setItem('ee_pinout_server_url', freshUrl);
      const sInput = blEl('pinoutServerUrlInput');
      if (sInput) sInput.value = freshUrl;
      return freshUrl;
    }
  } catch (e) {}
  return null;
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
            <p class="text-[11px] text-slate-400" id="blTopMeta">Đang kết nối qua Gateway...</p>
          </div>
        </div>
        <div class="flex items-center gap-2 flex-wrap">
          <span id="blConnBadge" class="text-[11px] px-2.5 py-1 rounded-full bg-slate-800 border border-slate-700 text-slate-300 font-medium">Đang kết nối SSE...</span>
          <button onclick="openSettingsModal('server')" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-xs flex items-center gap-1 transition">
            <i data-lucide="sliders" class="w-3.5 h-3.5 text-cyan-400"></i> Gateway &amp; IP
          </button>
        </div>
      </div>

      <!-- OFFLINE / ERROR BANNER -->
      <div id="blOfflineBanner" class="hidden bg-rose-950/40 border border-rose-500/40 rounded-2xl p-3 text-xs text-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <b class="text-rose-300">Chưa kết nối được ESP32 Bedlight qua Gateway.</b>
          <span id="blOfflineReason" class="text-rose-200/80 ml-1">Kiểm tra server Laptop hoặc địa chỉ IP Bedlight.</span>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button onclick="blManualReconnect()" class="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-medium">Thử lại</button>
          <a id="blLanFallbackLink" href="http://esp32-s3-bedlight.local" target="_blank" class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700">Mở trực tiếp LAN</a>
        </div>
      </div>

      <!-- 5 SUB-TABS -->
      <div class="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        <button onclick="blShowTab(0)" id="blTabBtn_0" class="whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-semibold border transition bg-cyan-600 text-white border-cyan-400">Điều khiển</button>
        <button onclick="blShowTab(1)" id="blTabBtn_1" class="whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-semibold border transition bg-slate-900 text-slate-400 border-slate-800 hover:text-white">Cài đặt</button>
        <button onclick="blShowTab(2)" id="blTabBtn_2" class="whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-semibold border transition bg-slate-900 text-slate-400 border-slate-800 hover:text-white">Remote IR</button>
        <button onclick="blShowTab(3)" id="blTabBtn_3" class="whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-semibold border transition bg-slate-900 text-slate-400 border-slate-800 hover:text-white">Thẻ SD &amp; GIF</button>
        <button onclick="blShowTab(4)" id="blTabBtn_4" class="whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-semibold border transition bg-slate-900 text-slate-400 border-slate-800 hover:text-white">Nhật ký &amp; Biểu đồ</button>
      </div>

      <!-- SUB-TAB 0: ĐIỀU KHIỂN -->
      <div id="blPane_0" class="flex flex-col gap-3">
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
              <input id="blLampSlider" type="range" min="0" max="255" value="0" oninput="blOnSlide('lamp', this.value)" onchange="blCtrl({lamp:this.value})" class="w-full accent-cyan-400 cursor-pointer">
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
              <input id="blFftBr" type="range" min="10" max="255" value="180" oninput="blOnSlide('fft_br', this.value)" onchange="blCtrl({fft_br:this.value})" class="w-full accent-cyan-400 cursor-pointer">
            </div>
            <div class="mb-2.5">
              <div class="text-xs text-slate-300 mb-1">Tốc độ hiệu ứng: <b id="blFftSpdLbl" class="text-cyan-300">100%</b></div>
              <input id="blFftSpd" type="range" min="10" max="200" value="100" oninput="blOnSlide('fft_spd', this.value)" onchange="blCtrl({fft_spd:this.value})" class="w-full accent-cyan-400 cursor-pointer">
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
            </div>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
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

          <!-- Thời tiết -->
          <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
            <div class="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-slate-800">
              <span class="text-xs font-bold text-cyan-400 uppercase tracking-wide">Thời tiết P. Bình Tiên, Q.6</span>
              <button onclick="blLoadWeather(true)" class="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200">Làm mới</button>
            </div>
            <div id="blWxHourly" class="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-center text-xs mb-2.5"><div class="col-span-6 text-slate-400">Đang tải...</div></div>
            <div id="blWxDaily" class="flex flex-col gap-1 text-xs"></div>
          </div>
        </div>
      </div>

      <!-- SUB-TAB 1: CÀI ĐẶT -->
      <div id="blPane_1" class="hidden flex flex-col gap-3">
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
            <div class="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-slate-800">
              <span class="text-xs font-bold text-cyan-400 uppercase tracking-wide">Cấu hình Hệ thống (NVS Flash)</span>
              <span id="blCfgLiveDist" class="text-[11px] px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-400">Radar: --</span>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Ngưỡng Radar (cm)<input id="blCMaxDist" type="number" min="50" max="600" class="mt-1 w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"></div>
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Trễ tắt Radar (giây)<input id="blCOffDelay" type="number" min="5" max="300" class="mt-1 w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"></div>
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Sáng đèn ngủ (5..205)<input id="blCNightBr" type="number" min="5" max="205" class="mt-1 w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"></div>
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Giờ tối (15..20h)<input id="blCEveH" type="number" min="15" max="20" class="mt-1 w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"></div>
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Giờ đêm (20..23h)<input id="blCNigH" type="number" min="20" max="23" class="mt-1 w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"></div>
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Giờ tắt hẳn (0..4h)<input id="blCCurH" type="number" min="0" max="4" class="mt-1 w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"></div>
              <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Giờ thức dậy (5..9h)<input id="blCWakH" type="number" min="5" max="9" class="mt-1 w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"></div>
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

        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
            <div class="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-slate-800">
              <span class="text-xs font-bold text-cyan-400 uppercase tracking-wide">Tọa độ Thời tiết</span>
              <button onclick="blSetBinhTien()" class="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200">Mặc định Bình Tiên Q.6</button>
            </div>
            <div class="flex flex-wrap items-center gap-2 text-xs">
              <span>Vĩ độ</span>
              <input id="blLatIn" type="text" class="w-28 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-mono">
              <span>Kinh độ</span>
              <input id="blLonIn" type="text" class="w-28 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-mono">
              <button onclick="blSaveLoc()" class="px-3 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-600 border border-cyan-500 text-white font-medium">Lưu &amp; Cập nhật</button>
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
      </div>

      <!-- SUB-TAB 2: REMOTE IR -->
      <div id="blPane_2" class="hidden">
        <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
          <div class="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-slate-800">
            <span class="text-xs font-bold text-cyan-400 uppercase tracking-wide">Cài đặt 25 Phím Remote IR</span>
            <span id="blIrLastBadge" class="text-[11px] px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-300">Mã vừa bấm: --</span>
          </div>
          <div class="flex flex-wrap items-center gap-2 text-xs mb-2">
            <button onclick="blIrOp('save')" class="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 text-white font-medium">Lưu 25 phím vào Flash</button>
            <button onclick="if(confirm('Khôi phục 25 phím về mặc định (chưa lưu Flash)?'))blIrOp('reset')" class="px-3 py-1.5 rounded-lg bg-amber-800 hover:bg-amber-700 border border-amber-500 text-white font-medium">Mặc định</button>
            <button onclick="blExportIr()" class="px-3 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-600 border border-cyan-500 text-white font-medium">Xuất .json</button>
            <input id="blIrFile" type="file" accept=".json,application/json" class="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-xs max-w-[210px]">
            <button onclick="blImportIr()" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white">Khôi phục .json</button>
          </div>
          <div id="blIrStatusMsg" class="text-xs text-slate-400 mb-2">Bấm [Học] rồi chĩa remote vào mắt thu IR trên Bedlight để gán mã trực tiếp.</div>
          <div id="blIrList" class="flex flex-col gap-1.5 max-h-[460px] overflow-y-auto pr-1"></div>
        </div>
      </div>

      <!-- SUB-TAB 3: THẺ SD & GIF -->
      <div id="blPane_3" class="hidden">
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
      <div id="blPane_4" class="hidden">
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
              <button onclick="blClearLogs()" class="px-2.5 py-1 rounded-lg bg-rose-800 hover:bg-rose-700 border border-rose-500 text-white">Xóa nhật ký cũ</button>
            </div>
          </div>
          <div id="blLogStats" class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs mb-3"></div>
          <canvas id="blLogChart" width="960" height="240" class="w-full h-60 bg-slate-950 border border-slate-800 rounded-xl block"></canvas>
          <div id="blLogInfo" class="text-xs text-slate-400 mt-2">Vàng: Nhiệt độ (°C) | Xanh dương: Độ ẩm (%) | Nền xanh: Radar có người | Vạch cam: Đèn | Vạch ngọc: Quạt</div>
        </div>
      </div>
    </div>
  `;

  if (typeof lucide !== 'undefined') lucide.createIcons();
  blDomBuilt = true;
}

function updateAppSwitcherStyles() {
  const isBed = blCurrentApp === 'bedlight';
  const activeCls = 'bg-emerald-600 text-white border-emerald-400 shadow-md shadow-emerald-950/50';
  const activeBedCls = 'bg-cyan-600 text-white border-cyan-400 shadow-md shadow-cyan-950/50';
  const idleCls = 'bg-slate-800/80 text-slate-300 border-slate-700 hover:text-white hover:bg-slate-800';

  const invBtn = blEl('appSwitchBtn_inventory');
  const bedBtn = blEl('appSwitchBtn_bedlight');
  if (invBtn) invBtn.className = `flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition whitespace-nowrap ${!isBed ? activeCls : idleCls}`;
  if (bedBtn) bedBtn.className = `flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition whitespace-nowrap ${isBed ? activeBedCls : idleCls}`;
}

async function switchWorkspaceApp(targetApp) {
  blCurrentApp = targetApp === 'bedlight' ? 'bedlight' : 'inventory';
  sessionStorage.setItem('ee_active_workspace_app', blCurrentApp);
  updateAppSwitcherStyles();

  const invIds = [
    'inventoryDesktopActions',
    'inventoryMobileQuick',
    'inventoryHeaderSection',
    'inventoryMainSection'
  ];
  invIds.forEach(id => {
    const el = blEl(id);
    if (!el) return;
    if (blCurrentApp === 'bedlight') el.classList.add('hidden');
    else el.classList.remove('hidden');
  });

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

  const curBase = getBedlightApiBase();
  if (
    blIsHostedRemote() &&
    (!curBase || curBase.startsWith('http://') || curBase.includes('trycloudflare.com'))
  ) {
    await blRefreshTunnelFast();
  }

  await blRefreshStatus(true);
  startBedlightRealtime();
  if (!blWxLoaded) {
    blWxLoaded = true;
    blLoadWeather(false);
  }
  if (blSubTab === 2) blLoadIrList();
  if (blSubTab === 3) blLoadGifs();
  if (blSubTab === 4) blLoadLogs();
}

function startBedlightRealtime() {
  stopBedlightRealtime();
  const base = getBedlightApiBase();
  if (window.location.protocol === 'https:' && base.startsWith('http://')) {
    return;
  }
  const badge = blEl('blConnBadge');
  try {
    blSse = new EventSource(base + '/api/bedlight/stream');
    blSse.onopen = () => {
      if (badge) {
        badge.textContent = 'SSE Realtime';
        badge.className = 'text-[11px] px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-medium';
      }
    };
    blSse.onmessage = (ev) => {
      try {
        if (!ev.data || ev.data === '{}') return;
        const data = JSON.parse(ev.data);
        blApplyStatus(data);
        const banner = blEl('blOfflineBanner');
        if (banner) banner.classList.add('hidden');
      } catch (e) {}
    };
    blSse.onerror = async () => {
      if (badge) {
        badge.textContent = 'Polling (3s)';
        badge.className = 'text-[11px] px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 font-medium';
      }
      if (blIsHostedRemote()) {
        const fresh = await blRefreshTunnelFast();
        if (fresh && fresh !== base && blCurrentApp === 'bedlight') {
          startBedlightRealtime();
          return;
        }
      }
      if (!blPollTimer) {
        blPollTimer = setInterval(() => {
          if (blCurrentApp === 'bedlight') blRefreshStatus(false);
        }, 3000);
      }
    };
  } catch (e) {
    blPollTimer = setInterval(() => {
      if (blCurrentApp === 'bedlight') blRefreshStatus(false);
    }, 3000);
  }
}

function stopBedlightRealtime() {
  if (blSse) {
    try { blSse.close(); } catch (e) {}
    blSse = null;
  }
  if (blPollTimer) {
    clearInterval(blPollTimer);
    blPollTimer = null;
  }
}

async function blManualReconnect() {
  await blRefreshTunnelFast();
  if (typeof refreshTunnelUrlFromFirebase === 'function') {
    await refreshTunnelUrlFromFirebase();
  }
  await blRefreshStatus(true);
  startBedlightRealtime();
}

function blShowTab(idx) {
  blSubTab = idx;
  for (let i = 0; i < 5; i++) {
    const pane = blEl('blPane_' + i);
    const btn = blEl('blTabBtn_' + i);
    if (pane) pane.classList.toggle('hidden', i !== idx);
    if (btn) {
      btn.className = i === idx
        ? 'whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-semibold border transition bg-cyan-600 text-white border-cyan-400'
        : 'whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-semibold border transition bg-slate-900 text-slate-400 border-slate-800 hover:text-white';
    }
  }
  if (idx === 2) blLoadIrList();
  if (idx === 3) blLoadGifs();
  if (idx === 4) blLoadLogs();
}

async function blFetch(path, options = {}, allowRetry = true) {
  let base = getBedlightApiBase();
  if (window.location.protocol === 'https:' && base.startsWith('http://')) {
    const fresh = await blRefreshTunnelFast();
    if (fresh) base = fresh;
  }

  const expectsJson = path === 'status' || path === 'weather' || path === 'gifs' || path === 'ir/list';
  try {
    const res = await blFetchWithTimeout(base + '/api/bedlight/' + path, options, 8000);
    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || (expectsJson && ctype.includes('text/html'))) {
      throw new Error(`HTTP ${res.status} từ Gateway`);
    }
    return res;
  } catch (err) {
    if (allowRetry) {
      const updated = await blRefreshTunnelFast();
      const altBase = updated || base;
      if (altBase && altBase !== base) {
        const res2 = await blFetchWithTimeout(altBase + '/api/bedlight/' + path, options, 8000);
        const ctype2 = (res2.headers.get('content-type') || '').toLowerCase();
        if (!res2.ok || (expectsJson && ctype2.includes('text/html'))) {
          throw new Error(`HTTP ${res2.status} từ Gateway mới`);
        }
        return res2;
      }
    }
    throw err;
  }
}

async function blPostForm(path, obj) {
  const body = new URLSearchParams(obj).toString();
  const res = await blFetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });
  setTimeout(() => blRefreshStatus(false), 120);
  return res;
}

function blCtrl(p) { return blPostForm('control', p); }
function blScene(s) { return blPostForm('scene', { scene: s }); }
function blSetSleep(m) { return blPostForm('sleeptimer', { min: m }); }
function blScr(c, v) { return blPostForm('screen', v !== undefined ? { cmd: c, val: v } : { cmd: c }); }

function blOnSlide(key, val) {
  if (key === 'lamp' && blEl('blLampPct')) blEl('blLampPct').textContent = Math.round(val * 100 / 255) + '%';
  if (key === 'fft_br' && blEl('blFftBrLbl')) blEl('blFftBrLbl').textContent = val;
  if (key === 'fft_spd' && blEl('blFftSpdLbl')) blEl('blFftSpdLbl').textContent = val + '%';
  const now = Date.now();
  if (now - blSlideAt >= 65) {
    blSlideAt = now;
    const p = {};
    p[key] = val;
    blCtrl(p);
  }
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

function blApplyStatus(d) {
  if (!d || typeof d.lamp === 'undefined') return;
  if (d.ip) {
    localStorage.setItem('ee_bedlight_last_ip', d.ip);
    const lanLink = blEl('blLanFallbackLink');
    if (lanLink) lanLink.href = 'http://' + d.ip;
  }
  blUpdateHeaderChip(d, true);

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
  const maxD = Math.max(50, d.settings?.maxDist || 250);
  blEl('blRadarFill').style.width = Math.min(100, (d.dist * 100) / 600) + '%';
  blEl('blRadarMark').style.left = Math.min(100, (maxD * 100) / 600) + '%';
  blEl('blRadarDistTxt').textContent = `Khoảng cách: ${d.dist} cm / Ngưỡng cài: ${maxD} cm`;

  blEl('blLampVal').textContent = d.lamp > 0 ? `${Math.round(d.lamp * 100 / 255)}% (${d.lamp})` : 'TẮT';
  blEl('blLampPct').textContent = `${Math.round(d.lamp * 100 / 255)}%`;
  if (document.activeElement !== blEl('blLampSlider')) blEl('blLampSlider').value = d.lamp;
  blEl('blFanVal').textContent = d.fan ? 'ĐANG BẬT' : 'TẮT';

  const sm = blEl('blSleepMeta');
  sm.textContent = d.sleepRemSec >= 0 ? `Hẹn giờ còn: ${Math.floor(d.sleepRemSec / 60)}p ${d.sleepRemSec % 60}s` : 'Hẹn giờ: Tắt';
  sm.className = `text-[11px] px-2.5 py-0.5 rounded-full border ${d.sleepRemSec >= 0 ? 'bg-amber-500/15 border-amber-500/40 text-amber-300' : 'bg-slate-800 border-slate-700 text-slate-400'}`;

  const fb = blEl('blFftBadge');
  fb.textContent = d.fftOnline ? (d.fftOn ? 'TRỰC TUYẾN (BẬT)' : 'TRỰC TUYẾN (TẮT)') : 'NGOẠI TUYẾN';
  fb.className = `text-[11px] px-2.5 py-0.5 rounded-full border ${d.fftOnline ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : 'bg-amber-500/15 border-amber-500/40 text-amber-300'}`;

  blEl('blFftMode').textContent = d.fftMode == 2 ? 'TỰ ĐỘNG SYNC' : (d.fftMode == 1 ? 'THỦ CÔNG' : 'TẮT');
  blEl('blFftTheme').textContent = `Chủ đề ${d.fftTheme}`;
  blEl('blFftTrack').textContent = d.fftTrack || '--';
  blEl('blFftBrLbl').textContent = d.fftBr;
  if (document.activeElement !== blEl('blFftBr')) blEl('blFftBr').value = d.fftBr;
  blEl('blFftSpdLbl').textContent = d.fftSpd + '%';
  if (document.activeElement !== blEl('blFftSpd')) blEl('blFftSpd').value = d.fftSpd;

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
    <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">RAM trống: <b class="text-white">${d.freeHeapKb} KB</b></div>
    <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Wi-Fi RSSI: <b class="text-white">${d.rssi} dBm</b></div>
    <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Nhiệt độ chip: <b class="text-white">${Number(d.chipTemp || 0).toFixed(1)} °C</b></div>
    <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Tên miền: <b class="text-white">${d.host}.local</b></div>
    <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Địa chỉ IP: <b class="text-white">${d.ip}</b></div>
  `;

  if (!blCfgInit && d.settings) {
    blCfgInit = true;
    blEl('blCMaxDist').value = d.settings.maxDist;
    blEl('blCOffDelay').value = d.settings.offDelay;
    blEl('blCNightBr').value = d.settings.nightBr;
    blEl('blCEveH').value = d.settings.eveHour;
    blEl('blCNigH').value = d.settings.nigHour;
    blEl('blCCurH').value = d.settings.curHour;
    blEl('blCWakH').value = d.settings.wakHour;
    blEl('blLatIn').value = d.lat;
    blEl('blLonIn').value = d.lon;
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
}

async function blRefreshStatus(showOfflineBanner = false) {
  try {
    const res = await blFetch('status', { cache: 'no-store' });
    const data = await res.json();
    if (!res.ok || data.ok === false) throw new Error(data.error || 'Lỗi Gateway');
    blApplyStatus(data);
    const banner = blEl('blOfflineBanner');
    if (banner) banner.classList.add('hidden');
    return true;
  } catch (e) {
    blUpdateHeaderChip(null, false);
    if (showOfflineBanner && blDomBuilt) {
      const banner = blEl('blOfflineBanner');
      const reason = blEl('blOfflineReason');
      if (banner) banner.classList.remove('hidden');
      if (reason) reason.textContent = `${e.message || 'Không kết nối được Gateway'} (Gateway: ${getBedlightApiBase()})`;
    }
    return false;
  }
}

async function blLoadWeather(force) {
  try {
    if (force) await blScr('wx_refresh');
    const r = await blFetch('weather');
    const w = await r.json();
    if (!blEl('blWxHourly')) return;
    if (!w.valid) {
      blEl('blWxHourly').innerHTML = '<div class="col-span-6 text-slate-400">Đang tải dữ liệu thời tiết...</div>';
      blEl('blWxDaily').innerHTML = '';
      return;
    }
    blEl('blWxHourly').innerHTML = (w.hourly || []).map((h, i) =>
      `<div class="bg-slate-950/70 border border-slate-800 rounded-lg py-1.5 px-1">
        <div class="${i ? 'text-slate-400' : 'text-cyan-400 font-semibold'}">${i ? String(h.hour).padStart(2, '0') + 'h' : 'Bây giờ'}</div>
        <b class="text-sm text-white">${h.temp}°C</b>
        <div class="text-[11px] ${h.rain >= 30 ? 'text-sky-400' : 'text-slate-500'}">${h.rain}% mưa</div>
      </div>`
    ).join('');

    const dows = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
    const ds = w.daily || [];
    let mn = 99, mx = -99;
    ds.forEach(x => { if (x.min < mn) mn = x.min; if (x.max > mx) mx = x.max; });
    const sp = Math.max(1, mx - mn);
    const wTxt = c => c == 0 ? 'Nắng' : c <= 3 ? 'Có mây' : c <= 48 ? 'Sương' : c <= 57 ? 'Mưa nhẹ' : c <= 82 ? 'Có mưa' : 'Giông';

    blEl('blWxDaily').innerHTML = ds.map((x, i) => {
      const l = Math.round(((x.min - mn) * 100) / sp);
      const wid = Math.max(8, Math.round(((x.max - x.min) * 100) / sp));
      const nm = i === 0 ? `H.Nay ${x.day}/${x.month}` : `${dows[x.dow] || '--'} ${x.day}/${x.month}`;
      const col = i === 0 ? 'text-cyan-400' : (x.dow === 0 ? 'text-amber-400' : 'text-white');
      return `<div class="grid grid-cols-[80px_58px_36px_28px_1fr_38px] items-center gap-1.5 bg-slate-950/70 border border-slate-800/80 rounded-lg px-2 py-1">
        <b class="${col}">${nm}</b>
        <span class="text-slate-400">${wTxt(x.code)}</span>
        <span class="${x.rain >= 40 ? 'text-sky-400' : 'text-slate-500'}">${x.rain}%</span>
        <span class="text-sky-300 text-right">${x.min}°</span>
        <div class="h-1.5 bg-slate-800 rounded-full relative overflow-hidden">
          <div class="absolute top-0 bottom-0 bg-gradient-to-r from-sky-400 to-amber-400 rounded-full" style="left:${l}%;width:${Math.min(100 - l, wid)}%"></div>
        </div>
        <b class="text-amber-300 text-right">${x.max}°C</b>
      </div>`;
    }).join('');
  } catch (e) {}
}

async function blSaveSettings(reset) {
  const body = reset ? { reset: 1 } : {
    maxDist: blEl('blCMaxDist').value,
    offDelay: blEl('blCOffDelay').value,
    nightBr: blEl('blCNightBr').value,
    eveHour: blEl('blCEveH').value,
    nigHour: blEl('blCNigH').value,
    curHour: blEl('blCCurH').value,
    wakHour: blEl('blCWakH').value
  };
  const r = await blPostForm('settings', body);
  blCfgInit = false;
  blEl('blCfgSaveMsg').textContent = r.ok ? 'Đã lưu cấu hình vào Flash NVS!' : 'Lỗi lưu cấu hình!';
}

async function blSaveSlots() {
  const body = {
    s0: blEl('blSlot0').value,
    s1: blEl('blSlot1').value,
    s2: blEl('blSlot2').value,
    s3: blEl('blSlot3').value,
    s4: blEl('blSlot4').value
  };
  const r = await blPostForm('slots', body);
  blEl('blSlotMsg').textContent = r.ok ? 'Đã lưu 5 ô nút bấm vào Flash NVS!' : 'Lỗi lưu nút bấm!';
}

function blSetBinhTien() {
  blEl('blLatIn').value = '10.7492';
  blEl('blLonIn').value = '106.6425';
}

async function blSaveLoc() {
  const r = await blPostForm('location', {
    lat: blEl('blLatIn').value.trim(),
    lon: blEl('blLonIn').value.trim()
  });
  blEl('blLocMsg').textContent = r.ok ? 'Đã cập nhật tọa độ và đang tải lại thời tiết!' : 'Lỗi cập nhật tọa độ!';
  setTimeout(() => blLoadWeather(false), 2000);
}

async function blLoadIrList() {
  try {
    const r = await blFetch('ir/list');
    const d = await r.json();
    const st = blEl('blIrStatusMsg');
    if (d.learnIdx >= 0) {
      st.textContent = `>>> ĐANG CHỜ BẤM REMOTE CHO PHÍM #${d.learnIdx + 1} <<<`;
      st.className = 'text-xs text-amber-400 font-semibold mb-2';
    } else if (d.unsaved) {
      st.textContent = '* CÓ THAY ĐỔI CHƯA LƯU FLASH! Nhớ bấm [Lưu 24 phím vào Flash].';
      st.className = 'text-xs text-amber-400 mb-2';
    } else {
      st.textContent = 'Sẵn sàng. Bấm [Học] hoặc sửa mã HEX rồi bấm [Lưu 24 phím vào Flash].';
      st.className = 'text-xs text-slate-400 mb-2';
    }
    blEl('blIrList').innerHTML = (d.keys || []).map(k =>
      `<div class="grid grid-cols-1 sm:grid-cols-[180px_115px_auto_auto_auto] items-center gap-2 bg-slate-950/70 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs">
        <b class="text-slate-100 truncate">${k.label}</b>
        <input id="blIrh${k.index}" type="text" value="${k.codeHex}" onchange="blIrSet(${k.index}, this.value)" class="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-200 font-mono">
        <div class="flex gap-1.5">
          <button onclick="blIrOp('learn', ${k.index})" class="px-2.5 py-1 rounded ${d.learnIdx === k.index ? 'bg-amber-700 border-amber-500' : 'bg-cyan-700 border-cyan-500'} border text-white">${d.learnIdx === k.index ? 'Hủy học' : 'Học'}</button>
          <button onclick="blIrOp('test', ${k.index})" class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">Thử</button>
          <button onclick="blIrOp('clear', ${k.index})" class="px-2.5 py-1 rounded bg-rose-800 hover:bg-rose-700 border border-rose-500 text-white">Xóa</button>
        </div>
      </div>`
    ).join('');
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
  const r = await blFetch('ir/export');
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
  const f = blEl('blIrFile').files[0];
  if (!f) return alert('Chọn tệp JSON sao lưu IR!');
  const r = await blFetch('ir/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: await f.text()
  });
  blEl('blIrStatusMsg').textContent = r.ok ? 'Đã khôi phục và lưu 24 phím IR vào Flash!' : 'Tệp JSON không hợp lệ!';
  blLoadIrList();
}

async function blLoadGifs() {
  try {
    const r = await blFetch('gifs');
    const d = await r.json();
    const el = blEl('blGifList');
    if (!d.mounted) {
      el.innerHTML = '<div class="col-span-full text-xs text-slate-400">Chưa cắm thẻ microSD trên ESP32.</div>';
      return;
    }
    if (!d.files || !d.files.length) {
      el.innerHTML = '<div class="col-span-full text-xs text-slate-400">Chưa có tệp .gif nào trong /gifs.</div>';
      return;
    }
    const base = getBedlightApiBase();
    el.innerHTML = d.files.map(f => {
      const safeName = encodeURIComponent(f.name);
      const jsName = f.name.replace(/'/g, "\\'");
      return `<div class="bg-slate-950/70 border border-slate-800 rounded-xl p-2.5 flex flex-col gap-2 text-center">
        <img src="${base}/api/bedlight/gifs/raw?name=${safeName}" loading="lazy" alt="${f.name}" class="w-full h-24 object-contain bg-black rounded-lg">
        <div class="text-xs break-all text-slate-200"><b>${f.name}</b> <span class="text-slate-400">(${Math.round(f.size / 1024)}KB)</span></div>
        <div class="flex justify-center gap-1.5 text-xs">
          <button onclick="blPlayGif('${jsName}')" class="px-2.5 py-1 rounded bg-cyan-700 hover:bg-cyan-600 border border-cyan-500 text-white">Phát</button>
          <button onclick="blDelGif('${jsName}')" class="px-2.5 py-1 rounded bg-rose-800 hover:bg-rose-700 border border-rose-500 text-white">Xóa</button>
        </div>
      </div>`;
    }).join('');
  } catch (e) {}
}

async function blUploadGifs() {
  const files = Array.from(blEl('blGifFile').files || []);
  if (!files.length) return alert('Chọn ít nhất 1 tệp .gif!');
  const base = getBedlightApiBase();
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    await new Promise(res => {
      const fd = new FormData();
      fd.append('file', f, f.name);
      const xhr = new XMLHttpRequest();
      xhr.upload.onprogress = e => {
        if (e.lengthComputable) {
          blEl('blUpProg').textContent = `Đang tải (${i + 1}/${files.length}) ${f.name}: ${Math.round(e.loaded * 100 / e.total)}%`;
        }
      };
      xhr.onload = () => res();
      xhr.onerror = () => res();
      xhr.open('POST', base + '/api/bedlight/gifs/upload');
      xhr.send(fd);
    });
  }
  blEl('blUpProg').textContent = `Đã tải lên xong ${files.length} tệp GIF!`;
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

async function blLoadLogs() {
  try {
    const r = await blFetch('logs');
    const txt = await r.text();
    blCachedLogs = txt.trim().split('\n').slice(1).filter(Boolean).map(l => {
      const p = l.split(',');
      return {
        ts: p[0],
        t: parseFloat(p[1]) || 0,
        h: parseFloat(p[2]) || 0,
        occ: (parseInt(p[4], 10) || 0) > 0,
        lamp: (parseInt(p[6], 10) || 0) > 0,
        fan: (parseInt(p[7], 10) || 0) > 0
      };
    });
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
  if (rows.length < 2) {
    blEl('blLogStats').innerHTML = '';
    blEl('blLogInfo').textContent = 'Chưa đủ dữ liệu trong /logs/sleep.csv';
    return;
  }
  let tSum = 0, hSum = 0, tMin = 99, tMax = -99, occN = 0, lampN = 0, fanN = 0;
  rows.forEach(r => {
    tSum += r.t; hSum += r.h;
    if (r.t < tMin) tMin = r.t;
    if (r.t > tMax) tMax = r.t;
    if (r.occ) occN++;
    if (r.lamp) lampN++;
    if (r.fan) fanN++;
  });
  blEl('blLogStats').innerHTML = `
    <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Nhiệt độ TB: <b class="text-white">${(tSum / rows.length).toFixed(1)}°C</b> (${tMin.toFixed(1)}-${tMax.toFixed(1)}°C)</div>
    <div class="bg-slate-950/70 border border-slate-800 rounded-lg p-2">Độ ẩm TB: <b class="text-white">${Math.round(hSum / rows.length)}%</b></div>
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
    vals.forEach((v, i) => {
      const x = padL + (i * W) / (vals.length - 1);
      const y = padT + H - ((Math.max(mn, Math.min(mx, v)) - mn) / Math.max(1, mx - mn)) * H;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.stroke();
  };
  plot(rows.map(x => x.h), 20, 100, '#38bdf8');
  plot(rows.map(x => x.t), 18, 42, '#facc15');
  ctx.fillStyle = '#8fa1bc'; ctx.font = '11px sans-serif';
  ctx.fillText('42°C', 4, padT + 8); ctx.fillText('18°C', 4, padT + H);
  ctx.fillText('100%', c.width - 34, padT + 8); ctx.fillText('20%', c.width - 30, padT + H);
  ctx.fillText(rows[0].ts.slice(5, 16), padL, c.height - 4);
  ctx.fillText(rows[rows.length - 1].ts.slice(5, 16), c.width - padR - 74, c.height - 4);
  blEl('blLogInfo').textContent = `Hiển thị ${rows.length} mẫu (${rows[0].ts} -> ${rows[rows.length - 1].ts})`;
}

async function blDownloadCsv() {
  const r = await blFetch('logs?download=1');
  const txt = await r.text();
  const blob = new Blob([txt], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'sleep.csv';
  a.click();
  URL.revokeObjectURL(url);
}

async function blClearLogs() {
  if (confirm('Xóa toàn bộ tệp /logs/sleep.csv trên thẻ SD?')) {
    await blPostForm('logs/clear', {});
    blCachedLogs = [];
    blDrawLogs();
  }
}

// --- Tích hợp Tab 2. Server & ĐT trong Settings Modal ---
async function loadBedlightHostSetting() {
  const inp = blEl('bedlightHostInput');
  if (!inp) return;
  inp.value = getBedlightFallbackHost();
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

async function saveBedlightHostSetting() {
  const inp = blEl('bedlightHostInput');
  const st = blEl('bedlightConnStatus');
  if (!inp) return;
  const val = inp.value.trim() || 'esp32-s3-bedlight.local';
  localStorage.setItem('ee_bedlight_host', val);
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

window.addEventListener('DOMContentLoaded', () => {
  setTimeout(async () => {
    if (blIsHostedRemote()) {
      await blRefreshTunnelFast();
    }
    if (blCurrentApp === 'bedlight') {
      switchWorkspaceApp('bedlight');
    } else {
      updateAppSwitcherStyles();
      blRefreshStatus(false);
    }
    blHeaderTimer = setInterval(() => {
      if (blCurrentApp !== 'bedlight') blRefreshStatus(false);
    }, 15000);
  }, 150);
});
