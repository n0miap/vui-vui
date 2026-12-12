# EE Lab Inventory & Smart Bedlight PWA (`vui vui`) — Codebase Table of Contents (`AGENTS.md`)

> Read this map first to jump straight to `read_file(StartLine, EndLine)` instead of scanning the repo. Keep line ranges approximate (~±40 lines); update this file when adding/removing files, changing routes/tabs/contracts, or shifting major sections by >40 lines.

## Stack & PWA Rules
- **Stack**: Static PWA (Vanilla JS + Tailwind CDN + Lucide + Service Worker `sw.js`) + Firebase RTDB + Cloudflare Worker proxy (`cloudflare_worker/worker.js`).
- **PWA Cache Busting**: Any edit to JS/HTML/CSS requires bumping `CACHE_NAME` in `sw.js`, keeping `APP_SHELL` in sync, and bumping `?v=` query strings in `index.html`.

## File & Section Map
| File | Lines | Role & Key Sections (Approximate Ranges) |
| :--- | :--- | :--- |
| `index.html` | ~2279 | CSS & container queries (`L1-L135`), Auth Gate (`L138-L224`), Header & App Switcher (`L226-L373`), Inventory View (`L376-L424`), Bedlight/Projects/Proteus mount sections (`L426-L434`), Modals 1..12 (`L435-L2241`), Script includes `?v=` (`L2245-L2270`). |
| `sw.js` | ~68 | `CACHE_NAME`, `APP_SHELL`, network-first fetch handler (`ignoreSearch: true` fallback). |
| `manifest.json` | ~25 | PWA install manifest & icons. |
| `js/app.js` | ~1051 | Main Inventory controller: HTML/URL sanitization (`escapeHtml`/`safeHttpUrl`), parts list render, search/filter, add/edit part modal, category/stock actions. |
| `js/data.js` | ~1648 | Default boxes/parts/categories seed data + built-in IC/component knowledge dictionary (`lookupComponentKnowledge`, 74xx equivalents). |
| `js/auth.js` | ~1188 | Pure-JS + WebCrypto PBKDF2-SHA256 / AES-256-CTR / HMAC-SHA256 vault crypto (`L18-L375`), account login/register/unlock, owner detection (`isOwnerAccount`). |
| `js/cloud.js` | ~819 | Encrypted Firebase RTDB inventory vault sync (`saveData`, load/merge, conflict handling, JSON backup export/import). |
| `js/ai_cache.js` | ~10 | Client cache config stub for AI component lookup. |
| `js/ai.js` | ~1256 | Gemini/OpenAI component lookup, model cooldown/pacer (`L243-L322`), Firebase AI cache read/write (`L28-L240`), auto-description & pinout enrichment. |
| `js/knowledge_db.js` | ~792 | User/system knowledge base modal: CRUD entries, category filter, quick-add part to inventory, AI fetch. |
| `js/pinout.js` | ~894 | Auto-fill component description & pinout image lookup/scraper integration via Cloudflare Worker. |
| `js/boxes.js` | ~805 | Storage box grid designer, cell splitting (`dividedCells`), visual box map & slot picker. |
| `js/batch_scan.js` | ~904 | Batch enrich inventory items + 4-shop VN price comparison via Cloudflare Worker. |
| `js/achievement74.js` | ~1258 | 74xx IC collection achievement tracker & in-stock replacement/cross-reference modal. |
| `js/projects.js` | ~853 | Inventory-linked Projects & BOM tracker (breadboard projects list & BOM stock check). |
| `js/project_blueprints.js` | ~1833 | Structured theory, BOM & build checklists for `sap1_8bit` and `analog_computer`. |
| `js/projects_hub.js` | ~2245 | Projects Workspace renderer (`renderProjectsWorkspace`), BOM-to-inventory matcher (`phMatchBomToInventory`), subtab navigation (`phSelectSubTab`). |
| `js/projects_sim.js` | ~2218 | Interactive theory diagrams & module simulators (SAP-1 W-bus/ALU/Clock, Analog op-amp patchbay/integrator). |
| `js/projects_proteus.js` | ~1684 | Mini-Proteus Part 1–2: helpers, `PH_PROTEUS_MODELS` (24 ICs + I/O sources/probes), Single-IC Pin-Level Bench (`phRenderProteusIcBench`). |
| `js/projects_proteus_lib.js` | ~1628 | `PH_PROTEUS_PRESETS`, sandbox state globals, draft auto-save, personal circuit library & favorites (Local + Cloud Vault), keyboard shortcuts. |
| `js/projects_proteus_sim.js` | ~1730 | Iterative Netlist Propagation Solver (`phProteusSolveCircuit`, `phProteusWireColor`) & Proteus UI/wiring actions. |
| `js/projects_proteus_ui.js` | ~1809 | Canvas pan/marquee/drag, wire routing, SVG scene render, Inspector & `phRenderProteusSandbox`. |
| `js/projects_proteus_docs.js` | ~890 | IC pin descriptions, datasheet metadata & property inspector modal for Mini-Proteus. |
| `js/bedlight.js` | ~1575 | `BL_ACTIONS`/constants (`L1-L84`), transport/API helpers (`L85-L160`), `buildBedlightUI` 7-tab shell (`L161-L832`), app switcher & gateway connect (`L833-L960`), SSE/WS realtime (`L961-L1104`), tabs/Firebase cmd/`blPostForm`/controls/sliders (`L1105-L1269`), `blApplyStatus` & `blRefreshStatus` (`L1270-L1575`). |
| `js/bedlight_weather.js` | ~920 | Home weather, Phone GPS weather (MET Norway/Open-Meteo), Favorites CRUD & LCD view switch. |
| `js/bedlight_logs.js` | ~1206 | `blLoadLogs`/CSV parse (`L1-L89`), thresholds/autoRange/legends/events/tooltip (`L90-L257`), `blRenderChartsOnly` 3 synchronized canvases (`L258-L605`), span filter/KPI cards/live refresh/`blDrawLogs` (`L606-L810`), 14-day trend & 24h profile charts (`L811-L981`), `blRenderSleepAndUsageAnalysis` & CSV download/clear (`L982-L1206`). |
| `js/bedlight_tools.js` | ~873 | Settings/FFT/Climate/SCD40 (cal/reinit/selfTest)/Sleep/Slots/Loc (`L1-L240`), IR remote (`L241-L314`), GIF SD (`L315-L397`), Health Monitor (`L398-L520`), Tunnel/Host/OTA upload (`L521-L830`), startup & `DOMContentLoaded` (`L831-L873`). |
| `cloudflare_worker/worker.js` | ~1892 | Cloudflare Worker backend: pinout scraper/EasyEDA SVG renderer (`L175-L556`), datasheet PDF search (`L563-L936`), VN shop price scraper (`L937-L1257`), Gemini/OpenAI + Firebase AI cache (`L1297-L1578`), HTTP router (`L1579-L1892`). |

## Cross-Repo Contracts
- **Bedlight <-> Firmware**: `js/bedlight*.js` (`BL_ACTIONS`, `/api/*` payloads, Firebase RTDB paths under `/ee_lab_v2/bedlight`, `/logs/sleep.csv` backward-compatible 13-col format & `/logs/sleep_sessions.csv` 10-col format) must stay synced with `bedlight/include/WebDashboard.h` and `bedlight/include/FirebaseBridge.h`.
