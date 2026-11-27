// ============================================================================
// EE Lab Inventory - Cloudflare Worker 24/7 Scraper & AI Cache Proxy
// Thay thế hoàn toàn pinout_server.py (không cần bật Laptop 24/7)
// Triển khai miễn phí trên: https://dash.cloudflare.com -> Workers & Pages
// ============================================================================

const FIREBASE_AI_CACHE_URL =
  'https://nomiap-fe6e5-default-rtdb.asia-southeast1.firebasedatabase.app/ee_lab_v2/aiCache.json';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function jsonRes(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
    },
  });
}

function decodeHtml(str = '') {
  return str
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function cleanUrl(u = '') {
  return String(u || '').trim().replace(/ /g, '%20');
}

// ----------------------------------------------------------------------------
// 1. TÌM ẢNH PINOUT (BING HD CDN + WIKIMEDIA COMMONS FALLBACK)
// ----------------------------------------------------------------------------
async function searchPinoutImages(name, pkg = '') {
  const query = `${name} ${pkg} pinout diagram`.trim();
  const headers = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept-Language': 'en-US,en;q=0.9',
  };

  // Engine 1: Bing Images (link Microsoft CDN sắc nét, không bị CORS/hotlink block)
  try {
    const bingUrl = `https://www.bing.com/images/search?q=${encodeURIComponent(query)}&FORM=HDRSC2`;
    const r = await fetch(bingUrl, { headers, signal: AbortSignal.timeout(5500) });
    if (r.ok) {
      const page = await r.text();
      const items = [];
      const re = /m="(\{[^"]+\})"/g;
      let match;
      while ((match = re.exec(page)) !== null && items.length < 6) {
        try {
          const data = JSON.parse(decodeHtml(match[1]));
          const turl = data.turl || '';
          const murl = cleanUrl(data.murl || '');
          const title = data.t || name;
          let reliableHd = murl;
          let thumb = turl || murl;
          if (turl && turl.includes('mm.bing.net')) {
            const base = turl.replace(/&pid=.*/, '');
            reliableHd = `${base}&w=800&h=800&c=7&rs=1&p=0`;
            thumb = `${base}&w=200&h=200&c=7&rs=1&p=0`;
          }
          if (reliableHd && reliableHd.startsWith('http')) {
            items.push({ link: reliableHd, thumb, orig_link: murl, title });
          }
        } catch (_) {}
      }
      if (items.length > 0) return items;
    }
  } catch (_) {}

  // Engine 2: Wikimedia Commons
  try {
    const wikiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(name + ' pinout')}&gsrlimit=6&prop=imageinfo&iiprop=url|thumburl&iiurlwidth=800&format=json`;
    const r = await fetch(wikiUrl, { headers, signal: AbortSignal.timeout(5500) });
    if (r.ok) {
      const data = await r.json();
      const pages = data?.query?.pages || {};
      const items = [];
      for (const key of Object.keys(pages)) {
        const info = pages[key]?.imageinfo?.[0];
        if (!info) continue;
        const imgUrl = cleanUrl(info.thumburl || info.url);
        if (imgUrl) {
          items.push({
            link: imgUrl,
            thumb: imgUrl,
            orig_link: cleanUrl(info.url),
            title: pages[key].title || name,
          });
        }
      }
      if (items.length > 0) return items;
    }
  } catch (_) {}

  return [];
}

// ----------------------------------------------------------------------------
// 2. CÀO GIÁ & LINK 4 SHOP LINH KIỆN VN (TUYẾT NGA, HSHOP, CAKA, SHOPEE)
// ----------------------------------------------------------------------------
function extractProLinks(htmlText, patterns) {
  for (const re of patterns) {
    const out = [];
    let m;
    while ((m = re.exec(htmlText)) !== null) {
      out.push([m[1], m[2]]);
    }
    if (out.length > 0) return out;
  }
  return [];
}

async function scrapeGenericShop({ shopName, searchUrl, baseUrl, patterns, name, reqPkgType, headers }) {
  try {
    const res = await fetch(searchUrl, { headers, signal: AbortSignal.timeout(5500) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const htmlText = await res.text();
    const proLinks = extractProLinks(htmlText, patterns);
    const prices = Array.from(htmlText.matchAll(/(\d{1,3}(?:\.\d{3})+)\s*[₫đĐ]/g)).map((m) => m[1] + '₫');

    const nameLo = name.toLowerCase();
    const nameCompact = nameLo.replace(/-/g, '');
    let found = null;

    for (let idx = 0; idx < proLinks.length; idx++) {
      let [pUrl, pTitle] = proLinks[idx];
      const titleClean = decodeHtml(pTitle).trim();
      if (!pUrl.startsWith('http')) pUrl = baseUrl + pUrl;
      const tLo = titleClean.toLowerCase();
      if (tLo.includes(nameLo) || tLo.replace(/-/g, '').includes(nameCompact)) {
        let pkgMatch = true;
        if (reqPkgType === 'dip' && /\b(sop|smd|soic)\b/i.test(titleClean)) pkgMatch = false;
        else if (reqPkgType === 'smd' && /\bdip\b/i.test(titleClean)) pkgMatch = false;

        found = {
          name: shopName,
          title: titleClean,
          url: pUrl,
          price: idx < prices.length ? prices[idx] : null,
          available: true,
          pkgMatch,
        };
        if (pkgMatch) break;
      }
    }

    if (found && (found.pkgMatch || !reqPkgType)) return found;
  } catch (_) {}

  return { name: shopName, url: searchUrl, price: null, available: false, pkgMatch: false };
}

async function searchShopProducts(name, pkg = '') {
  const cleanPkg = (pkg || '').trim();
  const queryExact = cleanPkg ? `${name} ${cleanPkg}`.trim() : name.trim();
  const reqPkgType = /\bdip\b/i.test(cleanPkg)
    ? 'dip'
    : /\b(smd|sop|soic|qfp)\b/i.test(cleanPkg)
      ? 'smd'
      : null;

  const headers = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
  };

  const qEnc = encodeURIComponent(queryExact);
  const [tuyetnga, hshop, caka] = await Promise.all([
    scrapeGenericShop({
      shopName: 'Điện tử Tuyết Nga',
      searchUrl: `https://dientutuyetnga.com/tim-kiem?q=${qEnc}`,
      baseUrl: 'https://dientutuyetnga.com',
      patterns: [
        /<a[^>]+href="(\/[^"]*)"[^>]*title="([^"]+)"/g,
        /<h[34][^>]*>\s*<a[^>]+href="(\/[^"]*)"[^>]*>([^<]+)<\/a>/g,
      ],
      name,
      reqPkgType,
      headers,
    }),
    scrapeGenericShop({
      shopName: 'HShop.vn',
      searchUrl: `https://hshop.vn/search?q=${qEnc}`,
      baseUrl: 'https://hshop.vn',
      patterns: [
        /<a[^>]+href="(\/products\/[^"]*)"[^>]*>([^<]+)<\/a>/g,
        /<h3[^>]*>\s*<a[^>]+href="(\/products\/[^"]*)"[^>]*title="([^"]+)"/g,
      ],
      name,
      reqPkgType,
      headers,
    }),
    scrapeGenericShop({
      shopName: 'Linh kiện Caka',
      searchUrl: `https://caka.vn/search?query=${qEnc}`,
      baseUrl: 'https://caka.vn',
      patterns: [
        /<a[^>]+href="(\/[^"]*)"[^>]*class="[^"]*product[^"]*"[^>]*title="([^"]+)"/g,
        /<h[234][^>]*>\s*<a[^>]+href="(\/[^"]*)"[^>]*>([^<]+)<\/a>/g,
      ],
      name,
      reqPkgType,
      headers,
    }),
  ]);

  return {
    tuyetnga,
    hshop,
    caka,
    shopee: {
      name: 'Shopee',
      title: `Tìm kiếm ${queryExact} trên Shopee`,
      url: `https://shopee.vn/search?keyword=${qEnc}`,
      price: 'Nhiều mức giá',
      available: true,
      pkgMatch: true,
    },
  };
}

// ----------------------------------------------------------------------------
// 3. MÔ TẢ NHANH (WIKIPEDIA + DUCKDUCKGO)
// ----------------------------------------------------------------------------
async function fetchDescription(name) {
  const headers = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' };
  const cands = [
    name,
    name.replace(/^(74|CD|SN74|MC74)[A-Z]+/i, '$1'),
    `${name} integrated circuit`,
  ];
  for (const q of cands) {
    try {
      const r = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(q)}`, {
        headers,
        signal: AbortSignal.timeout(4000),
      });
      if (r.ok) {
        const d = await r.json();
        const ext = (d.extract || '').trim();
        if (ext) {
          const sent = ext.split('. ')[0].trim();
          if (sent && sent.length < 180) return { desc: sent, source: 'wikipedia' };
        }
      }
    } catch (_) {}
  }

  try {
    const r = await fetch(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(name + ' IC integrated circuit')}&format=json&no_html=1&skip_disambig=1`,
      { headers, signal: AbortSignal.timeout(4000) }
    );
    if (r.ok) {
      const d = await r.json();
      const abs = (d.AbstractText || d.Heading || '').trim();
      if (abs) return { desc: abs.split('. ')[0].trim(), source: 'duckduckgo' };
    }
  } catch (_) {}

  return { desc: '', source: 'none' };
}

// ----------------------------------------------------------------------------
// 4. AI CACHE & AI OVERVIEW (LƯU TRỰC TIẾP TRÊN FIREBASE REALTIME DB)
// ----------------------------------------------------------------------------
async function getFirebaseAiCache(env) {
  const url = env?.FIREBASE_AI_CACHE_URL || FIREBASE_AI_CACHE_URL;
  try {
    const r = await fetch(url, { cache: 'no-store' });
    if (r.ok) {
      const d = await r.json();
      return d && typeof d === 'object' ? d : {};
    }
  } catch (_) {}
  return {};
}

async function patchFirebaseAiCache(obj, env, method = 'PATCH') {
  const url = env?.FIREBASE_AI_CACHE_URL || FIREBASE_AI_CACHE_URL;
  const r = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(obj),
  });
  return r.ok;
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/' || path === '/health') {
      return jsonRes({
        status: 'ok',
        message: 'EE Lab Cloudflare Worker (24/7) is running',
        mode: 'cloudflare-worker',
      });
    }

    if (path === '/api/pinout' && request.method === 'GET') {
      const name = (url.searchParams.get('name') || '').trim();
      const pkg = (url.searchParams.get('pkg') || '').trim();
      if (!name) return jsonRes([]);
      return jsonRes(await searchPinoutImages(name, pkg));
    }

    if (path === '/api/shops' && request.method === 'GET') {
      const name = (url.searchParams.get('name') || '').trim();
      const pkg = (url.searchParams.get('pkg') || '').trim();
      if (!name) return jsonRes({});
      return jsonRes(await searchShopProducts(name, pkg));
    }

    if (path === '/api/desc' && request.method === 'GET') {
      const name = (url.searchParams.get('name') || '').trim();
      if (!name) return jsonRes({ desc: '' });
      return jsonRes(await fetchDescription(name));
    }

    if (path === '/api/ai/cache' && request.method === 'GET') {
      return jsonRes(await getFirebaseAiCache(env));
    }

    if (path === '/api/ai/cache/save' && request.method === 'POST') {
      const data = await request.json().catch(() => ({}));
      const name = (data.name || '').trim();
      if (name) {
        const key = name.toUpperCase();
        await patchFirebaseAiCache(
          {
            [key]: {
              name: (data.name || key).trim(),
              desc: (data.desc || '').trim(),
              pkg: (data.pkg || '').trim(),
              cat: (data.category || data.cat || '').trim(),
              subCat: (data.subCategory || data.subCat || '').trim(),
              pinout: (data.pinout || '').trim(),
              savedAt: data.savedAt || new Date().toISOString(),
            },
          },
          env,
          'PATCH'
        );
        return jsonRes({ ok: true, saved: key });
      }
      if (data.cache && typeof data.cache === 'object') {
        await patchFirebaseAiCache(data.cache, env, 'PUT');
        return jsonRes({ ok: true, count: Object.keys(data.cache).length });
      }
      return jsonRes({ ok: false, message: 'Thiếu dữ liệu cache' }, 400);
    }

    if (path === '/api/ai/cache/delete' && request.method === 'POST') {
      const data = await request.json().catch(() => ({}));
      const name = (data.name || '').trim();
      if (!name) return jsonRes({ ok: false, message: 'Thiếu tên linh kiện' }, 400);
      const cleanKey = name.toUpperCase();
      const cache = await getFirebaseAiCache(env);
      const altKey = cleanKey.replace(/[\s\-_]/g, '');
      let deleted = false;
      for (const k of [cleanKey, altKey]) {
        if (k in cache) {
          delete cache[k];
          deleted = true;
        }
      }
      if (deleted) {
        await patchFirebaseAiCache(cache, env, 'PUT');
        return jsonRes({ ok: true, deleted: cleanKey });
      }
      return jsonRes({ ok: false, message: 'Không tìm thấy' }, 404);
    }

    if (path === '/api/ai/overview' && request.method === 'POST') {
      const data = await request.json().catch(() => ({}));
      const name = (data.name || '').trim();
      const apiKey = (data.apiKey || '').trim();
      if (!name) return jsonRes({ ok: false, message: 'Chưa có tên linh kiện' }, 400);

      const cleanKey = name.toUpperCase();
      const cache = await getFirebaseAiCache(env);
      if (cache[cleanKey]) {
        const c = cache[cleanKey];
        return jsonRes({
          ok: true,
          desc: c.desc || '',
          pkg: c.pkg || '',
          category: c.cat || '',
          subCategory: c.subCat || '',
          modelUsed: 'Bộ nhớ cache Cloud (0 token)',
          cached: true,
          provider: 'openai',
        });
      }

      const baseUrl = (data.baseUrl || 'https://api.openai.com/v1').trim().replace(/\/$/, '');
      const model = (data.model || 'luna-6.0').trim() || 'luna-6.0';
      const prompt = `Mã: "${name}". JSON: {"desc":"<chức năng tiếng Việt <=60 ký tự>","pkg":"<kiểu chân>","cat":"<Logic IC|Analog / Op-Amp|MCU / Board|Cảm biến / Module|Công suất|Điện trở|Tụ điện|Diode / Transistor|Thụ động / Khác>","sub":"<nhóm con nếu có>"}`;
      const headers = { 'Content-Type': 'application/json' };
      if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

      try {
        const aiRes = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: 'Kỹ sư điện tử. Trả JSON thuần túy.' },
              { role: 'user', content: prompt },
            ],
            temperature: 0.1,
            max_tokens: 120,
          }),
          signal: AbortSignal.timeout(30000),
        });
        if (!aiRes.ok) {
          const errText = await aiRes.text();
          return jsonRes({ ok: false, message: errText || `HTTP ${aiRes.status}` }, 500);
        }
        const aiData = await aiRes.json();
        let rawText = aiData?.choices?.[0]?.message?.content || '';
        rawText = rawText.replace(/```json|```/g, '').trim();
        const mJson = rawText.match(/\{[\s\S]*?\}/);
        if (mJson) rawText = mJson[0];
        const parsed = JSON.parse(rawText);

        const resObj = {
          ok: true,
          desc: parsed.desc || '',
          pkg: parsed.pkg || '',
          category: parsed.cat || parsed.category || '',
          subCategory: parsed.sub || parsed.subCategory || '',
          modelUsed: model,
          cached: false,
          provider: 'openai',
        };
        if (resObj.desc) {
          await patchFirebaseAiCache(
            {
              [cleanKey]: {
                name: cleanKey,
                desc: resObj.desc,
                pkg: resObj.pkg,
                cat: resObj.category,
                subCat: resObj.subCategory,
                pinout: '',
                savedAt: new Date().toISOString(),
              },
            },
            env,
            'PATCH'
          );
        }
        return jsonRes(resObj);
      } catch (e) {
        return jsonRes({ ok: false, message: String(e?.message || e) }, 500);
      }
    }

    return jsonRes({ error: 'Not found' }, 404);
  },
};
