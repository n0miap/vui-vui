// =========================================================================
// MODULE: CLOUD SYNC & BACKUP (ĐỒNG BỘ CLOUD FIREBASE & SAO LƯU DỮ LIỆU)
// =========================================================================

    // ================= LƯU TRỮ & ĐỒNG BỘ CLOUD (MÃ HÓA RIÊNG TƯ TỪNG NGƯỜI) =================
    async function saveData() {
      localStorage.setItem('ee_inventory_parts', JSON.stringify(parts));
      localStorage.setItem('ee_inventory_boxes', JSON.stringify(boxes));
      localStorage.setItem('ee_inventory_categories', JSON.stringify(categories));
      localStorage.setItem('ee_inventory_projects', JSON.stringify(projects));

      if (typeof isAuthenticated === 'function' && isAuthenticated()) {
        try {
          updateSyncBadge('syncing');
          const sess = window.eeAuthSession;
          const plainVault = {
            version: 3,
            updatedAt: new Date().toISOString(),
            boxes,
            parts,
            categories,
            projects,
            secrets: typeof collectUserSecretsForVault === 'function' ? collectUserSecretsForVault() : {},
          };
          const encryptedEnv = await encryptVaultJson(
            plainVault,
            _hexToBytes(sess.encKeyHex),
            _hexToBytes(sess.macKeyHex),
            sess.saltB64
          );
          try { localStorage.setItem(`ee_vault_cache_${sess.userId}`, JSON.stringify(encryptedEnv)); } catch (_) {}

          const vaultUrl = getCurrentVaultUrl();
          const res = await fetch(vaultUrl, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(encryptedEnv),
          });
          updateSyncBadge(res.ok ? 'synced' : 'error');
        } catch (e) {
          updateSyncBadge('error');
        }
        return;
      }

      if (cloudUrl) {
        updateSyncBadge('locked');
      }
    }

    async function _syncSharedWorkerUrlFromCloud() {
      const rootBase = typeof getFirebaseRootBase === 'function'
        ? getFirebaseRootBase()
        : 'https://nomiap-fe6e5-default-rtdb.asia-southeast1.firebasedatabase.app/ee_lab_v2';
      let workerCandidate = '';
      try {
        const wRes = await fetch(`${rootBase}/workerUrl.json`, { cache: 'no-store' });
        const w = wRes.ok ? await wRes.json() : null;
        if (w && typeof w === 'string' && w.startsWith('https://')) {
          workerCandidate = w.trim().replace(/\/$/, '');
        }
      } catch (_) {}

      if (workerCandidate && pinoutServerUrl !== workerCandidate) {
        pinoutServerUrl = workerCandidate;
        localStorage.setItem('ee_pinout_server_url', pinoutServerUrl);
        const sInput = document.getElementById('pinoutServerUrlInput');
        if (sInput) sInput.value = pinoutServerUrl;
      }
    }

    async function pullFromCloud(silent = false) {
      if (!cloudUrl) return;
      try {
        updateSyncBadge('syncing');
        await _syncSharedWorkerUrlFromCloud();

        if (typeof isAuthenticated === 'function' && isAuthenticated()) {
          const vaultUrl = getCurrentVaultUrl();
          const res = await fetch(vaultUrl, { cache: 'no-store' });
          const env = res.ok ? await res.json() : null;
          if (env && env.ct) {
            const sess = window.eeAuthSession;
            const data = await decryptVaultJson(
              env,
              _hexToBytes(sess.encKeyHex),
              _hexToBytes(sess.macKeyHex)
            );
            try { localStorage.setItem(`ee_vault_cache_${sess.userId}`, JSON.stringify(env)); } catch (_) {}

            if (Array.isArray(data.parts)) {
              if (silent && parts.length > 5 && data.parts.length < parts.length) {
                console.warn(`[Vault Sync] Kho trên máy (${parts.length}) nhiều hơn Cloud (${data.parts.length}). Tự động đồng bộ lên Cloud.`);
                await saveData();
                updateSyncBadge('synced');
                return;
              }
              if (!silent && parts.length > data.parts.length) {
                const confirmed = confirm(`⚠️ CẢNH BÁO: Kho trên thiết bị này đang có ${parts.length} linh kiện, nhưng trên Cloud chỉ có ${data.parts.length} linh kiện.\n\nBạn có chắc chắn muốn TẢI TỪ CLOUD VỀ và ghi đè máy không?`);
                if (!confirmed) {
                  updateSyncBadge('synced');
                  return;
                }
              }

              try {
                localStorage.setItem('ee_inventory_auto_backup', JSON.stringify({
                  savedAt: new Date().toISOString(),
                  boxes, parts, categories, projects,
                }));
              } catch (e) {}

              if (typeof applyDecodedVaultToMemory === 'function') {
                applyDecodedVaultToMemory(data);
              } else {
                parts = data.parts;
                if (Array.isArray(data.boxes)) boxes = data.boxes;
                if (Array.isArray(data.categories)) categories = data.categories;
                if (Array.isArray(data.projects)) projects = data.projects;
              }

              activePreviewBoxId = boxes[0]?.id || null;
              renderCategories();
              populateCategorySelect();
              populateProjectDatalist();
              renderProjectQuickChips();
              renderParts();
            }
            updateSyncBadge('synced');
            if (!silent) {
              closeSettingsModal();
              alert(`Đã tải và giải mã thành công ${parts.length} linh kiện & ${boxes.length} hộp của riêng bạn!`);
            }
            return;
          } else {
            await saveData();
            updateSyncBadge('synced');
            return;
          }
        }

        updateSyncBadge('locked');
      } catch (e) {
        updateSyncBadge('error');
        if (!silent) alert('Không kết nối được hoặc không giải mã được kho từ Cloud!');
      }
    }

    function restoreAutoBackup() {
      const bkpStr = localStorage.getItem('ee_inventory_auto_backup');
      if (!bkpStr) return alert('Chưa có bản lưu dự phòng nào trên máy này.');
      try {
        const bkp = JSON.parse(bkpStr);
        if (bkp && Array.isArray(bkp.parts)) {
          if (!confirm(`Bạn có muốn khôi phục lại bản lưu lúc ${new Date(bkp.savedAt || '').toLocaleString('vi-VN')} với ${bkp.parts.length} linh kiện không?`)) return;
          parts = bkp.parts;
          if (Array.isArray(bkp.boxes)) boxes = bkp.boxes;
          if (Array.isArray(bkp.categories)) categories = bkp.categories;
          if (Array.isArray(bkp.projects)) projects = bkp.projects;
          saveData();
          init();
          closeSettingsModal();
          alert(`Đã khôi phục thành công ${parts.length} linh kiện!`);
        }
      } catch (e) {
        alert('Lỗi đọc bản lưu dự phòng!');
      }
    }

    function updateSyncBadge(state) {
      const el = document.getElementById('syncStatus');
      if (!el) return;
      const authed = typeof isAuthenticated === 'function' && isAuthenticated();
      if (!cloudUrl) {
        el.innerHTML = `<span class="w-2 h-2 rounded-full bg-amber-400 inline-block"></span> Lưu trên máy (Local)`;
      } else if (!authed || state === 'locked') {
        el.innerHTML = `<span class="w-2 h-2 rounded-full bg-amber-400 inline-block"></span> Chờ đăng nhập mở khóa kho`;
      } else if (state === 'syncing') {
        el.innerHTML = `<span class="w-2 h-2 rounded-full bg-sky-400 animate-ping inline-block"></span> Đang mã hóa &amp; đồng bộ...`;
      } else if (state === 'error') {
        el.innerHTML = `<span class="w-2 h-2 rounded-full bg-rose-500 inline-block"></span> Lỗi kết nối Cloud`;
      } else {
        el.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-400 inline-block"></span> 🔒 Kho riêng đã mã hóa AES-256`;
      }
    }

    function switchSettingsTab(tab = 'cloud') {
      const tabs = ['cloud', 'server', 'backup', 'ai'];
      tabs.forEach(t => {
        const btn = document.getElementById('settingsTabBtn_' + t);
        const pane = document.getElementById('settingsTabPane_' + t);
        if (!btn || !pane) return;
        if (t === tab) {
          btn.className = 'px-3 py-2 text-xs font-semibold rounded-t-lg transition border-b-2 border-emerald-500 text-emerald-400 bg-slate-900 flex items-center gap-1.5 shrink-0';
          pane.classList.remove('hidden');
        } else {
          btn.className = 'px-3 py-2 text-xs font-semibold rounded-t-lg transition border-b-2 border-transparent text-slate-400 hover:text-slate-200 flex items-center gap-1.5 shrink-0';
          pane.classList.add('hidden');
        }
      });
      if (tab === 'ai') {
        if (typeof updateAiSettingsUI === 'function') updateAiSettingsUI();
      }
      if (typeof lucide !== 'undefined') lucide.createIcons();
    }

    function openSettingsModal(tab = 'cloud') {
      document.getElementById('cloudUrlInput').value = cloudUrl;
      const serverUrl = typeof pinoutServerUrl !== 'undefined' ? pinoutServerUrl : (localStorage.getItem('ee_pinout_server_url') || '');
      const sInput = document.getElementById('pinoutServerUrlInput');
      if (sInput) sInput.value = serverUrl;
      
      const badge = document.getElementById('currentServerTypeBadge');
      if (badge) {
        if (!serverUrl) {
          badge.textContent = 'Chưa thiết lập';
          badge.className = 'text-[10px] text-slate-400 bg-slate-800 px-1.5 py-0.5 rounded font-mono';
        } else if (serverUrl.includes('localhost') || serverUrl.includes('127.0.0.1')) {
          badge.textContent = 'Laptop (Local)';
          badge.className = 'text-[10px] text-emerald-300 bg-emerald-500/20 px-1.5 py-0.5 rounded font-mono';
        } else if (serverUrl.includes('workers.dev')) {
          badge.textContent = 'Cloudflare Worker 24/7';
          badge.className = 'text-[10px] text-emerald-300 bg-emerald-500/20 px-1.5 py-0.5 rounded font-mono';
        } else if (serverUrl.includes('trycloudflare.com')) {
          badge.textContent = 'Cloudflare HTTPS';
          badge.className = 'text-[10px] text-amber-300 bg-amber-500/20 px-1.5 py-0.5 rounded font-mono';
        } else if (serverUrl.includes('ngrok')) {
          badge.textContent = 'Ngrok Static Domain';
          badge.className = 'text-[10px] text-sky-300 bg-sky-500/20 px-1.5 py-0.5 rounded font-mono';
        } else {
          badge.textContent = 'Custom URL';
          badge.className = 'text-[10px] text-purple-300 bg-purple-500/20 px-1.5 py-0.5 rounded font-mono';
        }
      }

      if (typeof updateAiSettingsUI === 'function') {
        updateAiSettingsUI();
      }
      if (typeof loadBedlightHostSetting === 'function') {
        loadBedlightHostSetting();
      }

      switchSettingsTab(tab);
      document.getElementById('settingsModal').classList.remove('hidden');
      if (typeof lucide !== 'undefined') lucide.createIcons();
    }

    function closeSettingsModal() {
      document.getElementById('settingsModal').classList.add('hidden');
    }

    async function saveCloudConfig() {
      let url = document.getElementById('cloudUrlInput').value.trim();
      if (url && !url.endsWith('.json')) {
        url = url.replace(/\/$/, '') + '/ee_lab_v2.json';
      }
      cloudUrl = url;
      localStorage.setItem('ee_inventory_cloud_url', cloudUrl);
      if (cloudUrl) {
        if (typeof isAuthenticated === 'function' && isAuthenticated()) {
          await saveData();
          alert(`Đã lưu kết nối Cloud & đồng bộ kho mã hóa riêng (${parts.length} linh kiện, ${boxes.length} hộp)!`);
        } else {
          updateSyncBadge('locked');
        }
      } else {
        updateSyncBadge();
      }
      closeSettingsModal();
    }

    function copyCloudUrl() {
      let url = document.getElementById('cloudUrlInput').value.trim() || cloudUrl;
      if (!url) return alert('Chưa có đường link Cloud nào để copy!');
      if (!url.endsWith('.json')) {
        url = url.replace(/\/$/, '') + '/ee_lab_v2.json';
      }
      navigator.clipboard.writeText(url).then(() => {
        alert('Đã sao chép link Cloud:\n' + url + '\n\nHãy gửi link này qua điện thoại (Zalo/Tin nhắn) để dán vào cài đặt trên điện thoại nhé!');
      }).catch(() => {
        prompt('Hãy copy link Cloud dưới đây để gửi qua điện thoại:', url);
      });
    }

    function exportJSON() {
      const payload = { version: 2, exportedAt: new Date().toISOString(), boxes, parts, categories, projects };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ee-lab-v2-backup-${new Date().toISOString().slice(0,10)}.json`;
      a.click();
    }

    function importJSON(e) {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const imported = JSON.parse(event.target.result);
          if (imported && Array.isArray(imported.parts)) {
            parts = imported.parts;
            if (Array.isArray(imported.boxes)) boxes = imported.boxes;
            if (Array.isArray(imported.categories)) categories = imported.categories;
            if (Array.isArray(imported.projects)) projects = imported.projects;
          } else if (Array.isArray(imported)) {
            parts = imported;
          } else {
            return alert('Cấu trúc file JSON không đúng!');
          }
          init();
          saveData();
          closeSettingsModal();
          alert(`Đã khôi phục thành công ${boxes.length} sơ đồ hộp, ${categories.length} phân loại, ${projects.length} dự án và ${parts.length} mã linh kiện!`);
        } catch (err) {
          alert('File JSON không hợp lệ!');
        }
      };
      reader.readAsText(file);
    }

