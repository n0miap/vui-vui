# EE Lab Inventory & Smart Bedlight PWA (`vui vui`) — Codebase Table of Contents (`AGENTS.md`)

> Read this map first to jump straight to `read_file(StartLine, EndLine)` instead of scanning the repo. Keep line ranges approximate (~±40 lines); update this file when adding/removing files, changing routes/tabs/contracts, or shifting major sections by >40 lines.

## Stack & PWA Rules
- **Stack**: Static PWA (Vanilla JS + Tailwind CDN + Lucide + Service Worker `sw.js`) + Firebase RTDB + Cloudflare Worker proxy (`cloudflare_worker/worker.js`).
- **PWA Cache Busting**: Any edit to JS/HTML/CSS requires bumping `CACHE_NAME` in `sw.js`, keeping `APP_SHELL` in sync, and bumping `?v=` query strings in `index.html`.

## File & Section Map
| File | Lines | Role & Key Sections (Approximate Ranges) |
| :--- | :--- | :--- |
| `index.html` | ~2279 | CSS & container queries (`L1-L135`), Auth Gate (`L138-L224`), Header (`L226-L373`), Inventory View (`L375-L424`), Bedlight/Projects/Proteus mount sections (`L426-L433`), Modals (`L435-L2241`), Script includes `?v=` (`L2246-L2278`). |
| `sw.js` | ~68 | `CACHE_NAME`, `APP_SHELL`, network-first fetch handler (`ignoreSearch: true` fallback). |
| `manifest.json` | ~25 | PWA install manifest & icons. |
| `js/app.js` | ~1066 | Main Inventory controller: HTML/URL sanitization (`escapeHtml`/`safeHttpUrl`), parts list render, search/filter, add/edit part modal, category/stock actions. |
| `js/data.js` | ~1616 | Default boxes/parts/categories seed data + built-in IC/component knowledge dictionary (`lookupComponentKnowledge`, 74xx equivalents). |
| `js/auth.js` | ~1158 | Pure-JS + WebCrypto PBKDF2-SHA256 / AES-256-CTR / HMAC-SHA256 vault crypto (`L18-L375`), account login/register/unlock, owner detection (`isOwnerAccount`). |
| `js/cloud.js` | ~802 | Encrypted Firebase RTDB inventory vault sync (`saveData`, load/merge, conflict handling, JSON backup export/import). |
| `js/ai_cache.js` | ~10 | Client cache config stub for AI component lookup. |
| `js/ai.js` | ~1259 | Gemini/OpenAI component lookup, model cooldown/pacer (`L243-L322`), Firebase AI cache read/write (`L28-L240`), auto-description & pinout enrichment. |
| `js/knowledge_db.js` | ~793 | User/system knowledge base modal: CRUD entries, category filter, quick-add part to inventory, AI fetch. |
| `js/pinout.js` | ~871 | Auto-fill component description & pinout image lookup/scraper integration via Cloudflare Worker. |
| `js/boxes.js` | ~798 | Storage box grid designer, cell splitting (`dividedCells`), visual box map & slot picker. |
| `js/batch_scan.js` | ~886 | Batch enrich inventory items + 4-shop VN price comparison via Cloudflare Worker. |
| `js/achievement74.js` | ~1259 | 74xx IC collection achievement tracker & in-stock replacement/cross-reference modal. |
| `js/projects.js` | ~852 | Inventory-linked Projects & BOM tracker (breadboard projects list & BOM stock check). |
| `js/project_blueprints.js` | ~1834 | Structured theory, BOM & build checklists for `sap1_8bit` and `analog_computer`. |
| `js/projects_hub.js` | ~2246 | Projects Workspace renderer (`renderProjectsWorkspace`), BOM-to-inventory matcher (`phMatchBomToInventory`), subtab navigation (`phSelectSubTab`). |
| `js/projects_sim.js` | ~2216 | Interactive theory diagrams & module simulators (SAP-1 W-bus/ALU/Clock, Analog op-amp patchbay/integrator). |
| `js/projects_proteus.js` | ~1684 | Mini-Proteus Part 1–2: helpers, `PH_PROTEUS_MODELS` (24 ICs + I/O sources/probes), Single-IC Pin-Level Bench (`phRenderProteusIcBench`). |
| `js/projects_proteus_lib.js` | ~1628 | `PH_PROTEUS_PRESETS`, sandbox state globals, draft auto-save, personal circuit library & favorites (Local + Cloud Vault), keyboard shortcuts. |
| `js/projects_proteus_sim.js` | ~1722 | Iterative Netlist Propagation Solver (`phProteusSolveCircuit`, `phProteusWireColor`) & Proteus UI/wiring actions. |
| `js/projects_proteus_ui.js` | ~1809 | Canvas pan/marquee/drag, wire routing, SVG scene render, Inspector & `phRenderProteusSandbox`. |
| `js/projects_proteus_docs.js` | ~891 | IC pin descriptions, datasheet metadata & property inspector modal for Mini-Proteus. |
| `js/bedlight.js` | ~1487 | Smart Bedlight core: globals (`L1-L83`), transport helpers (`direct`/`gateway`/`firebase`, `L84-L152`), HTML shell & 7 sub-tabs (`L206-L898`), SSE/WS realtime (`L899-L1091`), control/slider/status (`L1092-L1487`). |
| `js/bedlight_weather.js` | ~920 | Home weather, Phone GPS weather (MET Norway/Open-Meteo), Favorites CRUD & LCD view switch. |
| `js/bedlight_logs.js` | ~1102 | `/logs/sleep.csv` & `sleep_sessions.csv` loader/parser, timestamp span filter, 3 synchronized Canvas charts, 24/7 sleep analysis, 14-day trend, 24h profile, CSV download/clear. |
| `js/bedlight_tools.js` | ~777 | Settings/FFT/Climate/Slots/Loc save, IR remote, GIF SD, Health Monitor (`L1-L422`), OTA/Gateway/Tunnel/Startup & `DOMContentLoaded` (`L423-L777`). |
| `cloudflare_worker/worker.js` | ~1863 | Cloudflare Worker backend: pinout scraper/EasyEDA SVG renderer (`L175-L556`), datasheet PDF search (`L563-L936`), VN shop price scraper (`L937-L1257`), Gemini/OpenAI + Firebase AI cache (`L1297-L1578`), HTTP router (`L1579-L1863`). |

## Cross-Repo Contracts
- **Bedlight <-> Firmware**: `js/bedlight*.js` (`BL_ACTIONS`, `/api/*` payloads, Firebase RTDB paths under `/ee_lab_v2/bedlight`, `/logs/sleep.csv` backward-compatible 13-col format & `/logs/sleep_sessions.csv` 10-col format) must stay synced with `bedlight/include/WebDashboard.h` and `bedlight/include/FirebaseBridge.h`.
