// =========================================================================
// EE Lab Workspace — Single-IC Pin-Level Bench (24 ICs) & Mini-Proteus Sandbox
// Supports Digital TTL (16 SAP-1 ICs), Analog/Mixed (8 ICs), Sources, Probes,
// Pin-to-Pin Wiring, Dragging, Iterative Netlist Propagation & Contention Check
// =========================================================================

function phPrEsc(str) {
  if (typeof phEsc === 'function') return phEsc(str);
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function phPrBit(v, def = 0) {
  if (v === 1 || v === true) return 1;
  if (v === 0 || v === false) return 0;
  if (typeof v === 'number' && Number.isFinite(v)) return v >= 2.4 ? 1 : 0;
  return def;
}

function phPrVolt(v, def = 0) {
  if (v === true) return 5.0;
  if (v === false) return 0.0;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return def;
}

function phPrClamp(v, lo = -12.5, hi = 12.5) {
  return Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : 0));
}

function phPrFmtRk(rk) {
  const r = Math.round(phPrClamp(Number(rk), 0.1, 1000) * 10) / 10;
  return Math.abs(r - Math.round(r)) < 0.05 ? String(Math.round(r)) : r.toFixed(1);
}

function phPrPinIsAnalogOut(model) {
  if (!model) return false;
  return !!model.analogOut || model.kind === 'analog' || model.code === 'DG412DJ' || model.code === 'CD4066' || model.code === 'LM311';
}

function phPrPinExpectsAnalog(model, pin) {
  if (!model || !pin) return false;
  if (model.code === 'VOLTMETER' || model.code === 'DMM_V' || model.code === 'SCOPE_MINI' || model.code === 'SCOPE_M') return true;
  if (model.kind === 'analog') return true;
  if (model.code === 'NE555' && (pin.id === 'TRIG' || pin.id === 'THRES')) return true;
  if (model.code === 'DG412DJ' && (pin.id === 'S1' || pin.id === 'S2')) return true;
  if ((model.code === 'LM311' || model.code === 'LM393') && (pin.id === 'VP' || pin.id === 'VN')) return true;
  if (model.code === 'CD4066' && pin.id === 'IN') return true;
  if (model.code === 'DAC0808' && pin.id === 'VREF') return true;
  if (model.code === 'ADC0804' && (pin.id === 'VIN' || pin.id === 'VREF')) return true;
  if (model.code === '74LS14') return true;
  return false;
}

// =========================================================================
// PART 1: UNIVERSAL IC & LAB COMPONENT BEHAVIORAL MODELS (ALL 24 ICs + 15 TOOLS)
// =========================================================================
const PH_PROTEUS_MODELS = {
  // ---------- VIRTUAL LAB POWER RAILS, PULL RESISTORS, SOURCES & PROBES ----------
  JUNCTION: {
    code: 'DOT', label: 'Điểm bẻ góc / Nối nhánh chữ T (Junction / T-Tap)', kind: 'junction', domain: 'both', w: 16, h: 16,
    pins: [{ id: 'J', label: 'J', side: 'C', dir: 'bi' }],
    initState: () => ({}),
    eval() { return { outputs: {}, note: '' }; }
  },
  VCC_5V: {
    code: '+5V', label: 'Nguồn +5V (VCC / Power Rail / Logic 1)', kind: 'source', domain: 'both', analogOut: true, rail: 'vcc', strength: 'strong', w: 88, h: 48,
    pins: [{ id: 'OUT', label: '+5V', side: 'R', dir: 'out' }],
    initState: () => ({}),
    eval() { return { outputs: { OUT: 5.0 }, note: '+5.0V (HIGH)' }; }
  },
  GND: {
    code: 'GND', label: 'Mass 0V (Ground / GND / Logic 0)', kind: 'source', domain: 'both', analogOut: true, rail: 'gnd', strength: 'strong', w: 88, h: 48,
    pins: [{ id: 'OUT', label: '0V', side: 'R', dir: 'out' }],
    initState: () => ({}),
    eval() { return { outputs: { OUT: 0.0 }, note: '0.0V (GND)' }; }
  },
  VCC_12V: {
    code: '+12V', label: 'Nguồn Analog +12V (VCC+ / Rail Dương)', kind: 'source', domain: 'analog', analogOut: true, rail: 'vcc12', strength: 'strong', w: 92, h: 48,
    pins: [{ id: 'OUT', label: '+12V', side: 'R', dir: 'out' }],
    initState: () => ({}),
    eval() { return { outputs: { OUT: 12.0 }, note: '+12.0V (Rail+)' }; }
  },
  VEE_N12V: {
    code: '-12V', label: 'Nguồn Analog -12V (VEE- / Rail Âm)', kind: 'source', domain: 'analog', analogOut: true, rail: 'vee12', strength: 'strong', w: 92, h: 48,
    pins: [{ id: 'OUT', label: '-12V', side: 'R', dir: 'out' }],
    initState: () => ({}),
    eval() { return { outputs: { OUT: -12.0 }, note: '-12.0V (Rail-)' }; }
  },
  PULL_UP: {
    code: 'R_PU', label: 'Điện trở Kéo Lên 4.7kΩ → +5V (Pull-up yếu cho Open-Collector / Bus)', kind: 'source', domain: 'both', analogOut: true, rail: 'pullup', strength: 'weak', conductance: 1 / 4.7, w: 98, h: 50,
    pins: [{ id: 'OUT', label: '4.7k↑', side: 'R', dir: 'out' }],
    initState: () => ({ rk: 4.7 }),
    eval(_in, st) {
      const rk = phPrClamp(Number(st.rk ?? 4.7), 0.1, 1000);
      return { outputs: { OUT: 5.0 }, note: `${phPrFmtRk(rk)}kΩ → +5V` };
    }
  },
  PULL_DOWN: {
    code: 'R_PD', label: 'Điện trở Kéo Xuống 10kΩ → GND (Pull-down yếu cho Bus / Input)', kind: 'source', domain: 'both', analogOut: true, rail: 'pulldown', strength: 'weak', conductance: 1 / 10.0, w: 98, h: 50,
    pins: [{ id: 'OUT', label: '10k↓', side: 'R', dir: 'out' }],
    initState: () => ({ rk: 10.0 }),
    eval(_in, st) {
      const rk = phPrClamp(Number(st.rk ?? 10.0), 0.1, 1000);
      return { outputs: { OUT: 0.0 }, note: `${phPrFmtRk(rk)}kΩ → GND` };
    }
  },
  INPUT_BIT: {
    code: 'SW_BIT', label: 'Công tắc 1-bit', kind: 'source', domain: 'sap1', w: 96, h: 46,
    pins: [{ id: 'OUT', label: 'OUT', side: 'R', dir: 'out' }],
    initState: () => ({ val: 0 }),
    eval(_in, st) { return { outputs: { OUT: st.val ? 1 : 0 }, note: `Bit = ${st.val ? 1 : 0}` }; }
  },
  INPUT_4BIT: {
    code: 'DIP_4B', label: 'DIP Switch 4-bit', kind: 'source', domain: 'sap1', w: 112, h: 108,
    pins: [
      { id: 'D0', label: 'D0', side: 'R', dir: 'out' },
      { id: 'D1', label: 'D1', side: 'R', dir: 'out' },
      { id: 'D2', label: 'D2', side: 'R', dir: 'out' },
      { id: 'D3', label: 'D3', side: 'R', dir: 'out' }
    ],
    initState: () => ({ val: 5 }),
    eval(_in, st) {
      const v = st.val & 0x0F;
      return {
        outputs: { D0: v & 1, D1: (v >> 1) & 1, D2: (v >> 2) & 1, D3: (v >> 3) & 1 },
        note: `0x${v.toString(16).toUpperCase()} (${v})`
      };
    }
  },
  CLOCK_GEN: {
    code: 'CLK_GEN', label: 'Nguồn xung CLK', kind: 'source', domain: 'both', w: 104, h: 52,
    pins: [{ id: 'CLK', label: 'CLK', side: 'R', dir: 'out' }],
    initState: () => ({ val: 0, pulses: 0 }),
    eval(_in, st, clkPulse) {
      if (clkPulse) { st.val = 1; st.pulses = (st.pulses || 0) + 1; }
      return { outputs: { CLK: st.val ? 1 : 0 }, note: `Xung #${st.pulses || 0}` };
    }
  },
  LED_PROBE: {
    code: 'LED', label: 'Đèn LED Logic', kind: 'probe', domain: 'sap1', w: 92, h: 46,
    pins: [{ id: 'IN', label: 'IN', side: 'L', dir: 'in' }],
    initState: () => ({ last: 'Z' }),
    eval(inp, st) {
      st.last = inp.IN ?? 'Z';
      return { outputs: {}, note: st.last === 'ERR' ? 'CLASH!' : st.last === 'Z' ? 'Hi-Z' : (phPrBit(st.last) ? 'HIGH (1)' : 'LOW (0)') };
    }
  },
  HEX_DISPLAY: {
    code: 'HEX_7S', label: 'Màn hình Hex 4-bit', kind: 'probe', domain: 'sap1', w: 112, h: 108,
    pins: [
      { id: 'D0', label: 'D0', side: 'L', dir: 'in' },
      { id: 'D1', label: 'D1', side: 'L', dir: 'in' },
      { id: 'D2', label: 'D2', side: 'L', dir: 'in' },
      { id: 'D3', label: 'D3', side: 'L', dir: 'in' }
    ],
    initState: () => ({ hex: '0', dec: 0, hiZ: false, err: false }),
    eval(inp, st) {
      const raw = [inp.D0, inp.D1, inp.D2, inp.D3];
      st.err = raw.some(x => x === 'ERR');
      st.hiZ = !st.err && raw.every(x => x === undefined || x === 'Z');
      const v = (phPrBit(inp.D0) | (phPrBit(inp.D1) << 1) | (phPrBit(inp.D2) << 2) | (phPrBit(inp.D3) << 3)) & 0x0F;
      st.dec = v;
      st.hex = st.err ? 'E' : st.hiZ ? '-' : v.toString(16).toUpperCase();
      return { outputs: {}, note: st.err ? 'BUS ERR' : st.hiZ ? 'Hi-Z' : `${st.hex}h (${v})` };
    }
  },
  DC_SOURCE: {
    code: 'DC_POT', label: 'Nguồn DC / Pot ±10V', kind: 'source', domain: 'analog', analogOut: true, w: 118, h: 56,
    pins: [{ id: 'VOUT', label: 'Vout', side: 'R', dir: 'out' }],
    initState: () => ({ v: 4.0 }),
    eval(_in, st) {
      const v = phPrClamp(st.v, -12, 12);
      return { outputs: { VOUT: v }, note: `${v >= 0 ? '+' : ''}${v.toFixed(1)}V` };
    }
  },
  VOLTMETER: {
    code: 'DMM_V', label: 'Vôn kế DMM (±12V)', kind: 'probe', domain: 'analog', w: 124, h: 58,
    pins: [{ id: 'VIN', label: 'Vin', side: 'L', dir: 'in' }],
    initState: () => ({ v: 0, hiZ: true, sat: false, err: false }),
    eval(inp, st) {
      if (inp.VIN === 'ERR') {
        st.err = true; st.hiZ = false; st.sat = false;
        return { outputs: {}, note: 'ERR! NGẮN MẠCH' };
      }
      st.err = false;
      if (inp.VIN === undefined || inp.VIN === 'Z') {
        st.hiZ = true; st.sat = false;
        return { outputs: {}, note: 'Hi-Z' };
      }
      st.hiZ = false;
      st.v = phPrVolt(inp.VIN, 0);
      st.sat = Math.abs(st.v) >= 11.8;
      return { outputs: {}, note: `${st.v >= 0 ? '+' : ''}${st.v.toFixed(2)}V` };
    }
  },
  WAVE_GEN: {
    code: 'WAVE_GEN', label: 'Nguồn Sóng Sin/Tam giác ±10V', kind: 'source', domain: 'analog', analogOut: true, w: 126, h: 64,
    pins: [{ id: 'VOUT', label: 'Vout', side: 'R', dir: 'out' }],
    initState: () => ({ wave: 'sine', amp: 8.0, phase: 0, stepDeg: 30 }),
    eval(_in, st, clkPulse) {
      const step = Number(st.stepDeg) || 30;
      if (clkPulse) st.phase = ((Number(st.phase) || 0) + step) % 360;
      const amp = phPrClamp(Number(st.amp ?? 8.0), 0.5, 10.0);
      const p = ((Number(st.phase) || 0) % 360 + 360) % 360;
      let v = 0;
      if (st.wave === 'sq') v = p < 180 ? amp : -amp;
      else if (st.wave === 'tri') {
        const t = p / 360;
        v = amp * (t < 0.25 ? 4 * t : t < 0.75 ? 2 - 4 * t : 4 * t - 4);
      } else {
        v = amp * Math.sin((p * Math.PI) / 180);
      }
      v = phPrClamp(v, -12, 12);
      st.last = v;
      const wLbl = st.wave === 'sq' ? 'Vuông' : st.wave === 'tri' ? 'Tam giác' : 'Sin';
      return { outputs: { VOUT: v }, note: `${wLbl} ${v >= 0 ? '+' : ''}${v.toFixed(2)}V (${Math.round(p)}°)` };
    }
  },
  SCOPE_MINI: {
    code: 'SCOPE_M', label: 'Mini-Scope (40 mẫu)', kind: 'probe', domain: 'analog', w: 168, h: 98,
    pins: [{ id: 'VIN', label: 'Vin', side: 'L', dir: 'in' }],
    initState: () => ({ samples: [], last: 0, hiZ: true, err: false }),
    eval(inp, st) {
      if (!Array.isArray(st.samples)) st.samples = [];
      if (inp.VIN === 'ERR') {
        st.err = true; st.hiZ = false;
        return { outputs: {}, note: 'ERR! NGẮN MẠCH' };
      }
      st.err = false;
      if (inp.VIN === undefined || inp.VIN === 'Z') {
        st.hiZ = true;
        return { outputs: {}, note: `Hi-Z (${st.samples.length} mẫu)` };
      }
      st.hiZ = false;
      st.last = phPrVolt(inp.VIN, 0);
      if (st.samples.length === 0) st.samples.push(st.last);
      return { outputs: {}, note: `${st.last >= 0 ? '+' : ''}${st.last.toFixed(2)}V (${st.samples.length}/40)` };
    }
  },

  // ---------- 16 DIGITAL TTL ICs (SAP-1) ----------
  '74LS00': {
    code: '74LS00', label: 'Quad 2-in NAND', kind: 'digital', domain: 'sap1', w: 130, h: 120,
    pins: [
      { id: '1A', label: '1A(1)', side: 'L', dir: 'in' }, { id: '1B', label: '1B(2)', side: 'L', dir: 'in' },
      { id: '2A', label: '2A(4)', side: 'L', dir: 'in' }, { id: '2B', label: '2B(5)', side: 'L', dir: 'in' },
      { id: '1Y', label: '1Y(3)', side: 'R', dir: 'out' }, { id: '2Y', label: '2Y(6)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const y1 = (phPrBit(i['1A']) & phPrBit(i['1B'])) ? 0 : 1;
      const y2 = (phPrBit(i['2A']) & phPrBit(i['2B'])) ? 0 : 1;
      return { outputs: { '1Y': y1, '2Y': y2 }, note: `1Y=${y1}, 2Y=${y2} (NAND)` };
    }
  },
  '74LS04': {
    code: '74LS04', label: 'Hex Inverter (NOT)', kind: 'digital', domain: 'sap1', w: 124, h: 98,
    pins: [
      { id: '1A', label: '1A(1)', side: 'L', dir: 'in' }, { id: '2A', label: '2A(3)', side: 'L', dir: 'in' }, { id: '3A', label: '3A(5)', side: 'L', dir: 'in' },
      { id: '1Y', label: '1Y(2)', side: 'R', dir: 'out' }, { id: '2Y', label: '2Y(4)', side: 'R', dir: 'out' }, { id: '3Y', label: '3Y(6)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const y1 = phPrBit(i['1A']) ^ 1, y2 = phPrBit(i['2A']) ^ 1, y3 = phPrBit(i['3A']) ^ 1;
      return { outputs: { '1Y': y1, '2Y': y2, '3Y': y3 }, note: `~A = ${y1}${y2}${y3}` };
    }
  },
  '74LS08': {
    code: '74LS08', label: 'Quad 2-in AND', kind: 'digital', domain: 'sap1', w: 130, h: 120,
    pins: [
      { id: '1A', label: '1A(1)', side: 'L', dir: 'in' }, { id: '1B', label: '1B(2)', side: 'L', dir: 'in' },
      { id: '2A', label: '2A(4)', side: 'L', dir: 'in' }, { id: '2B', label: '2B(5)', side: 'L', dir: 'in' },
      { id: '1Y', label: '1Y(3)', side: 'R', dir: 'out' }, { id: '2Y', label: '2Y(6)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const y1 = phPrBit(i['1A']) & phPrBit(i['1B']);
      const y2 = phPrBit(i['2A']) & phPrBit(i['2B']);
      return { outputs: { '1Y': y1, '2Y': y2 }, note: `1Y=${y1}, 2Y=${y2} (AND)` };
    }
  },
  '74LS32': {
    code: '74LS32', label: 'Quad 2-in OR', kind: 'digital', domain: 'sap1', w: 130, h: 120,
    pins: [
      { id: '1A', label: '1A(1)', side: 'L', dir: 'in' }, { id: '1B', label: '1B(2)', side: 'L', dir: 'in' },
      { id: '2A', label: '2A(4)', side: 'L', dir: 'in' }, { id: '2B', label: '2B(5)', side: 'L', dir: 'in' },
      { id: '1Y', label: '1Y(3)', side: 'R', dir: 'out' }, { id: '2Y', label: '2Y(6)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const y1 = phPrBit(i['1A']) | phPrBit(i['1B']);
      const y2 = phPrBit(i['2A']) | phPrBit(i['2B']);
      return { outputs: { '1Y': y1, '2Y': y2 }, note: `1Y=${y1}, 2Y=${y2} (OR)` };
    }
  },
  '74LS86': {
    code: '74LS86', label: 'Quad 2-in XOR (Bù 2)', kind: 'digital', domain: 'sap1', w: 138, h: 146,
    pins: [
      { id: 'SU', label: 'SU(B-com)', side: 'L', dir: 'in' },
      { id: 'A0', label: 'A0(1)', side: 'L', dir: 'in' }, { id: 'A1', label: 'A1(4)', side: 'L', dir: 'in' },
      { id: 'A2', label: 'A2(9)', side: 'L', dir: 'in' }, { id: 'A3', label: 'A3(12)', side: 'L', dir: 'in' },
      { id: 'Y0', label: 'Y0(3)', side: 'R', dir: 'out' }, { id: 'Y1', label: 'Y1(6)', side: 'R', dir: 'out' },
      { id: 'Y2', label: 'Y2(8)', side: 'R', dir: 'out' }, { id: 'Y3', label: 'Y3(11)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const su = phPrBit(i.SU);
      const y0 = phPrBit(i.A0) ^ su, y1 = phPrBit(i.A1) ^ su, y2 = phPrBit(i.A2) ^ su, y3 = phPrBit(i.A3) ^ su;
      return { outputs: { Y0: y0, Y1: y1, Y2: y2, Y3: y3 }, note: su ? 'SU=1: Đảo 4 bit B' : 'SU=0: Giữ nguyên B' };
    }
  },
  '74LS138': {
    code: '74LS138', label: '3-to-8 Decoder (~Y)', kind: 'digital', domain: 'sap1', w: 148, h: 196,
    pins: [
      { id: 'A', label: 'A(1)', side: 'L', dir: 'in' }, { id: 'B', label: 'B(2)', side: 'L', dir: 'in' }, { id: 'C', label: 'C(3)', side: 'L', dir: 'in' },
      { id: 'G1', label: 'G1(6)', side: 'L', dir: 'in' }, { id: 'G2', label: '~G2(4,5)', side: 'L', dir: 'in' },
      { id: 'Y0', label: '~Y0(15)', side: 'R', dir: 'out' }, { id: 'Y1', label: '~Y1(14)', side: 'R', dir: 'out' },
      { id: 'Y2', label: '~Y2(13)', side: 'R', dir: 'out' }, { id: 'Y3', label: '~Y3(12)', side: 'R', dir: 'out' },
      { id: 'Y4', label: '~Y4(11)', side: 'R', dir: 'out' }, { id: 'Y5', label: '~Y5(10)', side: 'R', dir: 'out' },
      { id: 'Y6', label: '~Y6(9)', side: 'R', dir: 'out' }, { id: 'Y7', label: '~Y7(7)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const en = phPrBit(i.G1, 1) === 1 && phPrBit(i.G2, 0) === 0;
      const idx = phPrBit(i.A) | (phPrBit(i.B) << 1) | (phPrBit(i.C) << 2);
      const out = { Y0: 1, Y1: 1, Y2: 1, Y3: 1, Y4: 1, Y5: 1, Y6: 1, Y7: 1 };
      if (en && idx <= 7) out[`Y${idx}`] = 0;
      return { outputs: out, note: en ? `Active ~Y${idx}=0` : 'Disabled (G1=1,~G2=0)' };
    }
  },
  '74LS157': {
    code: '74LS157', label: 'Quad 2→1 MUX', kind: 'digital', domain: 'sap1', w: 140, h: 158,
    pins: [
      { id: 'S', label: 'S(1)', side: 'L', dir: 'in' }, { id: 'G', label: '~G(15)', side: 'L', dir: 'in' },
      { id: 'A0', label: '1A(2)', side: 'L', dir: 'in' }, { id: 'B0', label: '1B(3)', side: 'L', dir: 'in' },
      { id: 'A1', label: '2A(5)', side: 'L', dir: 'in' }, { id: 'B1', label: '2B(6)', side: 'L', dir: 'in' },
      { id: 'Y0', label: '1Y(4)', side: 'R', dir: 'out' }, { id: 'Y1', label: '2Y(7)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const g = phPrBit(i.G, 0), s = phPrBit(i.S, 0);
      if (g === 1) return { outputs: { Y0: 0, Y1: 0 }, note: '~G=1 → Xuất 0' };
      const y0 = s ? phPrBit(i.B0) : phPrBit(i.A0);
      const y1 = s ? phPrBit(i.B1) : phPrBit(i.A1);
      return { outputs: { Y0: y0, Y1: y1 }, note: s ? 'Chọn kênh B' : 'Chọn kênh A' };
    }
  },
  '74LS257': {
    code: '74LS257', label: 'Quad 2→1 MUX (Hi-Z)', kind: 'digital', domain: 'sap1', w: 146, h: 158,
    pins: [
      { id: 'S', label: 'S(1)', side: 'L', dir: 'in' }, { id: 'OE', label: '~OE(15)', side: 'L', dir: 'in' },
      { id: 'A0', label: '1A(2)', side: 'L', dir: 'in' }, { id: 'B0', label: '1B(3)', side: 'L', dir: 'in' },
      { id: 'A1', label: '2A(5)', side: 'L', dir: 'in' }, { id: 'B1', label: '2B(6)', side: 'L', dir: 'in' },
      { id: 'Y0', label: '1Y(4)', side: 'R', dir: 'out' }, { id: 'Y1', label: '2Y(7)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const oe = phPrBit(i.OE, 0), s = phPrBit(i.S, 0);
      if (oe === 1) return { outputs: { Y0: 'Z', Y1: 'Z' }, note: '~OE=1 → Hi-Z an toàn Bus' };
      const y0 = s ? phPrBit(i.B0) : phPrBit(i.A0);
      const y1 = s ? phPrBit(i.B1) : phPrBit(i.A1);
      return { outputs: { Y0: y0, Y1: y1 }, note: s ? 'Chọn B → Y' : 'Chọn A → Y' };
    }
  },
  '74LS153': {
    code: '74LS153', label: 'Dual 4→1 MUX (ALU)', kind: 'digital', domain: 'sap1', w: 146, h: 162,
    pins: [
      { id: 'S1', label: 'S1(2)', side: 'L', dir: 'in' }, { id: 'S0', label: 'S0(14)', side: 'L', dir: 'in' },
      { id: 'I0', label: 'I0(6)', side: 'L', dir: 'in' }, { id: 'I1', label: 'I1(5)', side: 'L', dir: 'in' },
      { id: 'I2', label: 'I2(4)', side: 'L', dir: 'in' }, { id: 'I3', label: 'I3(3)', side: 'L', dir: 'in' },
      { id: 'Y', label: '1Y(7)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const sel = (phPrBit(i.S1) << 1) | phPrBit(i.S0);
      const y = phPrBit(i[`I${sel}`]);
      return { outputs: { Y: y }, note: `S1S0=${phPrBit(i.S1)}${phPrBit(i.S0)} → I${sel}=${y}` };
    }
  },
  '74LS283': {
    code: '74LS283', label: '4-Bit Fast Adder', kind: 'digital', domain: 'sap1', w: 152, h: 204,
    pins: [
      { id: 'C0', label: 'C0(7)', side: 'L', dir: 'in' },
      { id: 'A0', label: 'A1(5)', side: 'L', dir: 'in' }, { id: 'A1', label: 'A2(3)', side: 'L', dir: 'in' },
      { id: 'A2', label: 'A3(14)', side: 'L', dir: 'in' }, { id: 'A3', label: 'A4(12)', side: 'L', dir: 'in' },
      { id: 'B0', label: 'B1(6)', side: 'L', dir: 'in' }, { id: 'B1', label: 'B2(2)', side: 'L', dir: 'in' },
      { id: 'B2', label: 'B3(15)', side: 'L', dir: 'in' }, { id: 'B3', label: 'B4(11)', side: 'L', dir: 'in' },
      { id: 'S0', label: 'Σ1(4)', side: 'R', dir: 'out' }, { id: 'S1', label: 'Σ2(1)', side: 'R', dir: 'out' },
      { id: 'S2', label: 'Σ3(13)', side: 'R', dir: 'out' }, { id: 'S3', label: 'Σ4(10)', side: 'R', dir: 'out' },
      { id: 'C4', label: 'C4(9)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const a = phPrBit(i.A0) | (phPrBit(i.A1) << 1) | (phPrBit(i.A2) << 2) | (phPrBit(i.A3) << 3);
      const b = phPrBit(i.B0) | (phPrBit(i.B1) << 1) | (phPrBit(i.B2) << 2) | (phPrBit(i.B3) << 3);
      const c0 = phPrBit(i.C0);
      const sum = a + b + c0;
      return {
        outputs: { S0: sum & 1, S1: (sum >> 1) & 1, S2: (sum >> 2) & 1, S3: (sum >> 3) & 1, C4: (sum >> 4) & 1 },
        note: `${a}+${b}+${c0} = ${sum & 15} (C4=${(sum >> 4) & 1})`
      };
    }
  },
  '74LS161': {
    code: '74LS161', label: '4-Bit Sync Counter', kind: 'digital', domain: 'sap1', w: 150, h: 192,
    pins: [
      { id: 'CLK', label: 'CLK(2)', side: 'L', dir: 'in' }, { id: 'CLR', label: '~CLR(1)', side: 'L', dir: 'in' },
      { id: 'LOAD', label: '~LD(9)', side: 'L', dir: 'in' }, { id: 'EN', label: 'EN(7,10)', side: 'L', dir: 'in' },
      { id: 'P0', label: 'P0(3)', side: 'L', dir: 'in' }, { id: 'P1', label: 'P1(4)', side: 'L', dir: 'in' },
      { id: 'P2', label: 'P2(5)', side: 'L', dir: 'in' }, { id: 'P3', label: 'P3(6)', side: 'L', dir: 'in' },
      { id: 'Q0', label: 'Q0(14)', side: 'R', dir: 'out' }, { id: 'Q1', label: 'Q1(13)', side: 'R', dir: 'out' },
      { id: 'Q2', label: 'Q2(12)', side: 'R', dir: 'out' }, { id: 'Q3', label: 'Q3(11)', side: 'R', dir: 'out' },
      { id: 'RCO', label: 'RCO(15)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ q: 0, prevClk: 0 }),
    eval(i, st, clkPulse) {
      const clr = phPrBit(i.CLR, 1), ld = phPrBit(i.LOAD, 1), en = phPrBit(i.EN, 1);
      const hasClkIn = i.CLK !== undefined;
      const clk = clkPulse ? 1 : (hasClkIn ? phPrBit(i.CLK, 0) : (st.prevClk || 0));
      const rising = clkPulse || (hasClkIn && clk === 1 && st.prevClk === 0);
      if (clkPulse) st.prevClk = 0;
      else if (hasClkIn) st.prevClk = clk;
      if (clr === 0) st.q = 0;
      else if (rising) {
        if (ld === 0) st.q = (phPrBit(i.P0) | (phPrBit(i.P1) << 1) | (phPrBit(i.P2) << 2) | (phPrBit(i.P3) << 3)) & 0x0F;
        else if (en === 1) st.q = (st.q + 1) & 0x0F;
      }
      const q = st.q;
      return {
        outputs: { Q0: q & 1, Q1: (q >> 1) & 1, Q2: (q >> 2) & 1, Q3: (q >> 3) & 1, RCO: (q === 15 && en === 1) ? 1 : 0 },
        note: `PC = ${q} (0x${q.toString(16).toUpperCase()})`
      };
    }
  },
  '74LS173': {
    code: '74LS173', label: '4-Bit D Register', kind: 'digital', domain: 'sap1', w: 148, h: 170,
    pins: [
      { id: 'CLK', label: 'CLK(7)', side: 'L', dir: 'in' }, { id: 'CLR', label: 'CLR(15)', side: 'L', dir: 'in' },
      { id: 'EN', label: '~E(9,10)', side: 'L', dir: 'in' }, { id: 'OE', label: '~OE(1,2)', side: 'L', dir: 'in' },
      { id: 'D0', label: 'D0(14)', side: 'L', dir: 'in' }, { id: 'D1', label: 'D1(13)', side: 'L', dir: 'in' },
      { id: 'D2', label: 'D2(12)', side: 'L', dir: 'in' }, { id: 'D3', label: 'D3(11)', side: 'L', dir: 'in' },
      { id: 'Q0', label: 'Q0(3)', side: 'R', dir: 'out' }, { id: 'Q1', label: 'Q1(4)', side: 'R', dir: 'out' },
      { id: 'Q2', label: 'Q2(5)', side: 'R', dir: 'out' }, { id: 'Q3', label: 'Q3(6)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ q: 0, prevClk: 0 }),
    eval(i, st, clkPulse) {
      const clr = phPrBit(i.CLR, 0), en = phPrBit(i.EN, 0), oe = phPrBit(i.OE, 0);
      const hasClkIn = i.CLK !== undefined;
      const clk = clkPulse ? 1 : (hasClkIn ? phPrBit(i.CLK, 0) : (st.prevClk || 0));
      const rising = clkPulse || (hasClkIn && clk === 1 && st.prevClk === 0);
      if (clkPulse) st.prevClk = 0;
      else if (hasClkIn) st.prevClk = clk;
      if (clr === 1) st.q = 0;
      else if (rising && en === 0) {
        st.q = phPrBit(i.D0) | (phPrBit(i.D1) << 1) | (phPrBit(i.D2) << 2) | (phPrBit(i.D3) << 3);
      }
      if (oe === 1) return { outputs: { Q0: 'Z', Q1: 'Z', Q2: 'Z', Q3: 'Z' }, note: `Lưu ${st.q} (Hi-Z)` };
      return {
        outputs: { Q0: st.q & 1, Q1: (st.q >> 1) & 1, Q2: (st.q >> 2) & 1, Q3: (st.q >> 3) & 1 },
        note: `Q = 0x${st.q.toString(16).toUpperCase()} (${st.q})`
      };
    }
  },
  '74LS195': {
    code: '74LS195', label: '4-Bit Shift Reg (J,~K)', kind: 'digital', domain: 'sap1', w: 152, h: 204,
    pins: [
      { id: 'CLK', label: 'CLK(10)', side: 'L', dir: 'in' }, { id: 'CLR', label: '~CLR(1)', side: 'L', dir: 'in' },
      { id: 'SHLD', label: '~SH/LD(9)', side: 'L', dir: 'in' }, { id: 'J', label: 'J(2)', side: 'L', dir: 'in' },
      { id: 'K', label: '~K(3)', side: 'L', dir: 'in' }, { id: 'A', label: 'A(4)', side: 'L', dir: 'in' },
      { id: 'B', label: 'B(5)', side: 'L', dir: 'in' }, { id: 'C', label: 'C(6)', side: 'L', dir: 'in' },
      { id: 'D', label: 'D(7)', side: 'L', dir: 'in' },
      { id: 'QA', label: 'QA(15)', side: 'R', dir: 'out' }, { id: 'QB', label: 'QB(14)', side: 'R', dir: 'out' },
      { id: 'QC', label: 'QC(13)', side: 'R', dir: 'out' }, { id: 'QD', label: 'QD(12)', side: 'R', dir: 'out' },
      { id: 'NQD', label: '~QD(11)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ q: 0x5, prevClk: 0 }),
    eval(i, st, clkPulse) {
      const clr = phPrBit(i.CLR, 1), shld = phPrBit(i.SHLD, 1), j = phPrBit(i.J, 1), k = phPrBit(i.K, 1);
      const hasClkIn = i.CLK !== undefined;
      const clk = clkPulse ? 1 : (hasClkIn ? phPrBit(i.CLK, 0) : (st.prevClk || 0));
      const rising = clkPulse || (hasClkIn && clk === 1 && st.prevClk === 0);
      if (clkPulse) st.prevClk = 0;
      else if (hasClkIn) st.prevClk = clk;
      if (clr === 0) st.q = 0;
      else if (rising) {
        if (shld === 0) {
          st.q = phPrBit(i.A, 0) | (phPrBit(i.B, 0) << 1) | (phPrBit(i.C, 0) << 2) | (phPrBit(i.D, 0) << 3);
        } else {
          let qaNew = st.q & 1;
          if (j === 1 && k === 1) qaNew = 1;
          else if (j === 0 && k === 0) qaNew = 0;
          else if (j === 1 && k === 0) qaNew = qaNew ^ 1;
          st.q = ((st.q << 1) & 0x0E) | qaNew;
        }
      }
      const q = st.q;
      const warn = (shld === 1 && j !== k) ? 'Cảnh báo: J ≠ ~K (chưa chập Pin 2–3)!' : '';
      return {
        outputs: { QA: q & 1, QB: (q >> 1) & 1, QC: (q >> 2) & 1, QD: (q >> 3) & 1, NQD: ((q >> 3) & 1) ^ 1 },
        note: `Q=${phBin4(q)}`, warn
      };
    }
  },
  '74LS245': {
    code: '74LS245', label: 'Bus Transceiver (Hi-Z)', kind: 'digital', domain: 'sap1', w: 150, h: 152,
    pins: [
      { id: 'OE', label: '~OE(19)', side: 'L', dir: 'in' }, { id: 'DIR', label: 'DIR(1)', side: 'L', dir: 'in' },
      { id: 'A0', label: 'A0(2)', side: 'L', dir: 'in' }, { id: 'A1', label: 'A1(3)', side: 'L', dir: 'in' },
      { id: 'A2', label: 'A2(4)', side: 'L', dir: 'in' }, { id: 'A3', label: 'A3(5)', side: 'L', dir: 'in' },
      { id: 'B0', label: 'B0(18)', side: 'R', dir: 'out' }, { id: 'B1', label: 'B1(17)', side: 'R', dir: 'out' },
      { id: 'B2', label: 'B2(16)', side: 'R', dir: 'out' }, { id: 'B3', label: 'B3(15)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const oe = phPrBit(i.OE, 0), dir = phPrBit(i.DIR, 1);
      if (oe === 1) return { outputs: { B0: 'Z', B1: 'Z', B2: 'Z', B3: 'Z' }, note: '~OE=1 → Hi-Z cô lập Bus' };
      if (dir === 0) return { outputs: { B0: 'Z', B1: 'Z', B2: 'Z', B3: 'Z' }, note: 'DIR=0 (B→A: B đang ở ngõ vào)' };
      return {
        outputs: { B0: phPrBit(i.A0), B1: phPrBit(i.A1), B2: phPrBit(i.A2), B3: phPrBit(i.A3) },
        note: 'A → B (Mở van)'
      };
    }
  },
  '6264': {
    code: '6264', label: 'SRAM 8K×8 (16-Byte)', kind: 'digital', domain: 'sap1', w: 160, h: 248,
    pins: [
      { id: 'A0', label: 'A0(10)', side: 'L', dir: 'in' }, { id: 'A1', label: 'A1(9)', side: 'L', dir: 'in' },
      { id: 'A2', label: 'A2(8)', side: 'L', dir: 'in' }, { id: 'A3', label: 'A3(7)', side: 'L', dir: 'in' },
      { id: 'CE1', label: '~CE1(20)', side: 'L', dir: 'in' }, { id: 'CE2', label: 'CE2(26)', side: 'L', dir: 'in' },
      { id: 'OE', label: '~OE(22)', side: 'L', dir: 'in' }, { id: 'WE', label: '~WE(27)', side: 'L', dir: 'in' },
      { id: 'DIN0', label: 'DI0', side: 'L', dir: 'in' }, { id: 'DIN1', label: 'DI1', side: 'L', dir: 'in' },
      { id: 'DIN2', label: 'DI2', side: 'L', dir: 'in' }, { id: 'DIN3', label: 'DI3', side: 'L', dir: 'in' },
      { id: 'D0', label: 'IO0(11)', side: 'R', dir: 'out' }, { id: 'D1', label: 'IO1(12)', side: 'R', dir: 'out' },
      { id: 'D2', label: 'IO2(13)', side: 'R', dir: 'out' }, { id: 'D3', label: 'IO3(15)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ mem: [0xE, 0xF, 0x0, 0x5, 0x9, 0xA, 0x3, 0xC, 0, 0, 0, 0, 0, 0, 0xE, 0xC], writeVal: 0xA }),
    eval(i, st) {
      if (!Array.isArray(st.mem)) st.mem = [0xE, 0xF, 0x0, 0x5, 0x9, 0xA, 0x3, 0xC, 0, 0, 0, 0, 0, 0, 0xE, 0xC];
      const addr = (phPrBit(i.A0) | (phPrBit(i.A1) << 1) | (phPrBit(i.A2) << 2) | (phPrBit(i.A3) << 3)) & 0x0F;
      const ce1 = phPrBit(i.CE1, 0), ce2 = phPrBit(i.CE2, 1), oe = phPrBit(i.OE, 0), we = phPrBit(i.WE, 1);
      if (ce1 === 1 || ce2 === 0) {
        return { outputs: { D0: 'Z', D1: 'Z', D2: 'Z', D3: 'Z' }, note: 'Chip Disable (Hi-Z)', warn: ce2 === 0 ? 'CẠM BẪY: Pin 26 (CE2) đang = 0! Phải nối +5V.' : '' };
      }
      if (we === 0) {
        const hasDin = [i.DIN0, i.DIN1, i.DIN2, i.DIN3].some(v => v !== undefined && v !== 'Z');
        const val = hasDin
          ? ((phPrBit(i.DIN0, 0) | (phPrBit(i.DIN1, 0) << 1) | (phPrBit(i.DIN2, 0) << 2) | (phPrBit(i.DIN3, 0) << 3)) & 0x0F)
          : ((st.writeVal !== undefined ? st.writeVal : st.mem[addr]) & 0x0F);
        st.mem[addr] = val;
        return { outputs: { D0: 'Z', D1: 'Z', D2: 'Z', D3: 'Z' }, note: `GHI M[${addr}]=0x${val.toString(16).toUpperCase()}` };
      }
      if (oe === 1) return { outputs: { D0: 'Z', D1: 'Z', D2: 'Z', D3: 'Z' }, note: '~OE=1 → Hi-Z' };
      const v = st.mem[addr] & 0x0F;
      return { outputs: { D0: v & 1, D1: (v >> 1) & 1, D2: (v >> 2) & 1, D3: (v >> 3) & 1 }, note: `ĐỌC M[${addr}]=0x${v.toString(16).toUpperCase()}` };
    }
  },
  // ---------- EXTRA DIGITAL TTL / CMOS ICs (SANDBOX LIBRARY) ----------
  '74LS02': {
    code: '74LS02', label: 'Quad 2-in NOR Gate', kind: 'digital', domain: 'sap1', w: 130, h: 120,
    pins: [
      { id: '1A', label: '1A(2)', side: 'L', dir: 'in' }, { id: '1B', label: '1B(3)', side: 'L', dir: 'in' },
      { id: '2A', label: '2A(5)', side: 'L', dir: 'in' }, { id: '2B', label: '2B(6)', side: 'L', dir: 'in' },
      { id: '1Y', label: '1Y(1)', side: 'R', dir: 'out' }, { id: '2Y', label: '2Y(4)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const y1 = (phPrBit(i['1A']) | phPrBit(i['1B'])) ? 0 : 1;
      const y2 = (phPrBit(i['2A']) | phPrBit(i['2B'])) ? 0 : 1;
      return { outputs: { '1Y': y1, '2Y': y2 }, note: `1Y=${y1}, 2Y=${y2} (NOR)` };
    }
  },
  '74LS74': {
    code: '74LS74', label: 'Dual D Flip-Flop (~PRE/~CLR)', kind: 'digital', domain: 'sap1', w: 148, h: 126,
    pins: [
      { id: 'CLK', label: 'CLK(3)', side: 'L', dir: 'in' }, { id: 'D', label: 'D(2)', side: 'L', dir: 'in' },
      { id: 'PRE', label: '~PRE(4)', side: 'L', dir: 'in' }, { id: 'CLR', label: '~CLR(1)', side: 'L', dir: 'in' },
      { id: 'Q', label: 'Q(5)', side: 'R', dir: 'out' }, { id: 'NQ', label: '~Q(6)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ q: 0, prevClk: 0 }),
    eval(i, st, clkPulse) {
      const pre = phPrBit(i.PRE, 1), clr = phPrBit(i.CLR, 1);
      const hasClkIn = i.CLK !== undefined;
      const clk = clkPulse ? 1 : (hasClkIn ? phPrBit(i.CLK, 0) : (st.prevClk || 0));
      const rising = clkPulse || (hasClkIn && clk === 1 && st.prevClk === 0);
      if (clkPulse) st.prevClk = 0;
      else if (hasClkIn) st.prevClk = clk;
      if (pre === 0 && clr === 0) {
        return { outputs: { Q: 1, NQ: 1 }, note: 'Q=1, ~Q=1 (Cấm!)', warn: 'Cảnh báo 74LS74: ~PRE=0 và ~CLR=0 đồng thời (trạng thái bất định)!' };
      }
      if (pre === 0) st.q = 1;
      else if (clr === 0) st.q = 0;
      else if (rising) st.q = phPrBit(i.D, 0);
      return { outputs: { Q: st.q, NQ: st.q ^ 1 }, note: `D-FF: Q=${st.q}, ~Q=${st.q ^ 1}` };
    }
  },
  '74LS76': {
    code: '74LS76', label: 'Dual JK Flip-Flop (Toggle)', kind: 'digital', domain: 'sap1', w: 150, h: 146,
    pins: [
      { id: 'CLK', label: 'CLK(1)', side: 'L', dir: 'in' },
      { id: 'J', label: 'J(4)', side: 'L', dir: 'in' }, { id: 'K', label: 'K(16)', side: 'L', dir: 'in' },
      { id: 'PRE', label: '~PRE(2)', side: 'L', dir: 'in' }, { id: 'CLR', label: '~CLR(3)', side: 'L', dir: 'in' },
      { id: 'Q', label: 'Q(15)', side: 'R', dir: 'out' }, { id: 'NQ', label: '~Q(14)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ q: 0, prevClk: 0 }),
    eval(i, st, clkPulse) {
      const pre = phPrBit(i.PRE, 1), clr = phPrBit(i.CLR, 1);
      const j = phPrBit(i.J, 1), k = phPrBit(i.K, 1);
      const hasClkIn = i.CLK !== undefined;
      const clk = clkPulse ? 1 : (hasClkIn ? phPrBit(i.CLK, 0) : (st.prevClk || 0));
      const rising = clkPulse || (hasClkIn && clk === 1 && st.prevClk === 0);
      if (clkPulse) st.prevClk = 0;
      else if (hasClkIn) st.prevClk = clk;
      if (pre === 0 && clr === 0) {
        return { outputs: { Q: 1, NQ: 1 }, note: 'Q=1, ~Q=1 (Cấm!)', warn: 'Cảnh báo 74LS76: ~PRE=0 và ~CLR=0 đồng thời!' };
      }
      if (pre === 0) st.q = 1;
      else if (clr === 0) st.q = 0;
      else if (rising) {
        if (j === 1 && k === 0) st.q = 1;
        else if (j === 0 && k === 1) st.q = 0;
        else if (j === 1 && k === 1) st.q = st.q ^ 1;
      }
      const modeLbl = j && k ? 'Toggle' : j ? 'Set' : k ? 'Reset' : 'Hold';
      return { outputs: { Q: st.q, NQ: st.q ^ 1 }, note: `JK(${modeLbl}): Q=${st.q}` };
    }
  },
  '74LS47': {
    code: '74LS47', label: 'BCD → LED 7 Đoạn (Anode chung)', kind: 'digital', domain: 'sap1', w: 162, h: 176,
    pins: [
      { id: 'A0', label: 'A0(7)', side: 'L', dir: 'in' }, { id: 'A1', label: 'A1(1)', side: 'L', dir: 'in' },
      { id: 'A2', label: 'A2(2)', side: 'L', dir: 'in' }, { id: 'A3', label: 'A3(6)', side: 'L', dir: 'in' },
      { id: 'LT', label: '~LT(3)', side: 'L', dir: 'in' }, { id: 'BI', label: '~BI(4)', side: 'L', dir: 'in' },
      { id: 'a', label: '~a(13)', side: 'R', dir: 'out' }, { id: 'b', label: '~b(12)', side: 'R', dir: 'out' },
      { id: 'c', label: '~c(11)', side: 'R', dir: 'out' }, { id: 'd', label: '~d(10)', side: 'R', dir: 'out' },
      { id: 'e', label: '~e(9)', side: 'R', dir: 'out' }, { id: 'f', label: '~f(15)', side: 'R', dir: 'out' },
      { id: 'g', label: '~g(14)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ segMask: 0x3F, digit: '0' }),
    eval(i, st) {
      // Bit order: a=bit0 .. g=bit6 (1 = LED segment ON)
      const table = [0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F, 0x58, 0x4C, 0x62, 0x69, 0x78, 0x00];
      const bi = phPrBit(i.BI, 1), lt = phPrBit(i.LT, 1);
      const bcd = (phPrBit(i.A0) | (phPrBit(i.A1) << 1) | (phPrBit(i.A2) << 2) | (phPrBit(i.A3) << 3)) & 0x0F;
      let mask = table[bcd] ?? 0;
      let digit = bcd <= 9 ? String(bcd) : (bcd === 15 ? ' ' : '?');
      if (bi === 0) { mask = 0; digit = ' '; }
      else if (lt === 0) { mask = 0x7F; digit = '8'; }
      st.segMask = mask;
      st.digit = digit;
      // 74LS47 outputs are active-LOW (0 = ON)
      return {
        outputs: {
          a: (mask & 1) ? 0 : 1, b: (mask & 2) ? 0 : 1, c: (mask & 4) ? 0 : 1,
          d: (mask & 8) ? 0 : 1, e: (mask & 16) ? 0 : 1, f: (mask & 32) ? 0 : 1, g: (mask & 64) ? 0 : 1
        },
        note: bi === 0 ? 'Blank (~BI=0)' : lt === 0 ? 'Lamp Test (8)' : `BCD = ${bcd}`
      };
    }
  },
  '74LS85': {
    code: '74LS85', label: '4-Bit Magnitude Comparator', kind: 'digital', domain: 'sap1', w: 156, h: 196,
    pins: [
      { id: 'A0', label: 'A0(10)', side: 'L', dir: 'in' }, { id: 'A1', label: 'A1(12)', side: 'L', dir: 'in' },
      { id: 'A2', label: 'A2(13)', side: 'L', dir: 'in' }, { id: 'A3', label: 'A3(15)', side: 'L', dir: 'in' },
      { id: 'B0', label: 'B0(9)', side: 'L', dir: 'in' }, { id: 'B1', label: 'B1(11)', side: 'L', dir: 'in' },
      { id: 'B2', label: 'B2(14)', side: 'L', dir: 'in' }, { id: 'B3', label: 'B3(1)', side: 'L', dir: 'in' },
      { id: 'AGB', label: 'A>B(5)', side: 'R', dir: 'out' }, { id: 'AEB', label: 'A=B(6)', side: 'R', dir: 'out' },
      { id: 'ALB', label: 'A<B(7)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const a = phPrBit(i.A0) | (phPrBit(i.A1) << 1) | (phPrBit(i.A2) << 2) | (phPrBit(i.A3) << 3);
      const b = phPrBit(i.B0) | (phPrBit(i.B1) << 1) | (phPrBit(i.B2) << 2) | (phPrBit(i.B3) << 3);
      const agb = a > b ? 1 : 0, aeb = a === b ? 1 : 0, alb = a < b ? 1 : 0;
      const sym = agb ? '>' : aeb ? '=' : '<';
      return { outputs: { AGB: agb, AEB: aeb, ALB: alb }, note: `A(${a}) ${sym} B(${b})` };
    }
  },
  '74LS90': {
    code: '74LS90', label: 'Decade Counter (BCD 0–9)', kind: 'digital', domain: 'sap1', w: 146, h: 132,
    pins: [
      { id: 'CLK', label: 'CLK(14)', side: 'L', dir: 'in' },
      { id: 'R0', label: 'R0(2,3)', side: 'L', dir: 'in' }, { id: 'R9', label: 'R9(6,7)', side: 'L', dir: 'in' },
      { id: 'QA', label: 'QA(12)', side: 'R', dir: 'out' }, { id: 'QB', label: 'QB(9)', side: 'R', dir: 'out' },
      { id: 'QC', label: 'QC(8)', side: 'R', dir: 'out' }, { id: 'QD', label: 'QD(11)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ q: 0, prevClk: 0 }),
    eval(i, st, clkPulse) {
      const r0 = phPrBit(i.R0, 0), r9 = phPrBit(i.R9, 0);
      const hasClkIn = i.CLK !== undefined;
      const clk = clkPulse ? 1 : (hasClkIn ? phPrBit(i.CLK, 0) : (st.prevClk || 0));
      const rising = clkPulse || (hasClkIn && clk === 1 && st.prevClk === 0);
      if (clkPulse) st.prevClk = 0;
      else if (hasClkIn) st.prevClk = clk;
      if (r9 === 1) st.q = 9;
      else if (r0 === 1) st.q = 0;
      else if (rising) st.q = ((st.q || 0) + 1) % 10;
      const q = st.q;
      return {
        outputs: { QA: q & 1, QB: (q >> 1) & 1, QC: (q >> 2) & 1, QD: (q >> 3) & 1 },
        note: `BCD = ${q} (0–9)`
      };
    }
  },
  '74LS139': {
    code: '74LS139', label: '2-to-4 Decoder (~Y)', kind: 'digital', domain: 'sap1', w: 142, h: 128,
    pins: [
      { id: 'G', label: '~G(1)', side: 'L', dir: 'in' },
      { id: 'A', label: 'A(2)', side: 'L', dir: 'in' }, { id: 'B', label: 'B(3)', side: 'L', dir: 'in' },
      { id: 'Y0', label: '~Y0(4)', side: 'R', dir: 'out' }, { id: 'Y1', label: '~Y1(5)', side: 'R', dir: 'out' },
      { id: 'Y2', label: '~Y2(6)', side: 'R', dir: 'out' }, { id: 'Y3', label: '~Y3(7)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const g = phPrBit(i.G, 0);
      const idx = phPrBit(i.A) | (phPrBit(i.B) << 1);
      const out = { Y0: 1, Y1: 1, Y2: 1, Y3: 1 };
      if (g === 0) out[`Y${idx}`] = 0;
      return { outputs: out, note: g === 0 ? `Active ~Y${idx}=0` : 'Disabled (~G=1)' };
    }
  },
  '74LS148': {
    code: '74LS148', label: '8→3 Priority Encoder (~In)', kind: 'digital', domain: 'sap1', w: 160, h: 196,
    pins: [
      { id: 'I0', label: '~I0(10)', side: 'L', dir: 'in' }, { id: 'I1', label: '~I1(11)', side: 'L', dir: 'in' },
      { id: 'I2', label: '~I2(12)', side: 'L', dir: 'in' }, { id: 'I3', label: '~I3(13)', side: 'L', dir: 'in' },
      { id: 'I4', label: '~I4(1)', side: 'L', dir: 'in' }, { id: 'I5', label: '~I5(2)', side: 'L', dir: 'in' },
      { id: 'I6', label: '~I6(3)', side: 'L', dir: 'in' }, { id: 'I7', label: '~I7(4)', side: 'L', dir: 'in' },
      { id: 'A0', label: '~A0(9)', side: 'R', dir: 'out' }, { id: 'A1', label: '~A1(7)', side: 'R', dir: 'out' },
      { id: 'A2', label: '~A2(6)', side: 'R', dir: 'out' }, { id: 'GS', label: '~GS(14)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      let hi = -1;
      for (let b = 7; b >= 0; b--) {
        if (phPrBit(i[`I${b}`], 1) === 0) { hi = b; break; }
      }
      if (hi < 0) return { outputs: { A0: 1, A1: 1, A2: 1, GS: 1 }, note: 'Idle (kéo ~Ix=0)' };
      const inv = (~hi) & 7;
      return {
        outputs: { A0: inv & 1, A1: (inv >> 1) & 1, A2: (inv >> 2) & 1, GS: 0 },
        note: `Ưu tiên ~I${hi} → mã ${hi}`
      };
    }
  },
  '74LS595': {
    code: '74LS595', label: '8-Bit Shift Reg SIPO (Arduino)', kind: 'digital', domain: 'sap1', w: 158, h: 168,
    pins: [
      { id: 'SER', label: 'SER(14)', side: 'L', dir: 'in' }, { id: 'CLK', label: 'SRCLK(11)', side: 'L', dir: 'in' },
      { id: 'RCLK', label: 'RCLK(12)', side: 'L', dir: 'in' }, { id: 'CLR', label: '~SRCLR(10)', side: 'L', dir: 'in' },
      { id: 'OE', label: '~OE(13)', side: 'L', dir: 'in' },
      { id: 'Q0', label: 'QA(15)', side: 'R', dir: 'out' }, { id: 'Q1', label: 'QB(1)', side: 'R', dir: 'out' },
      { id: 'Q2', label: 'QC(2)', side: 'R', dir: 'out' }, { id: 'Q3', label: 'QD(3)', side: 'R', dir: 'out' },
      { id: 'QH', label: 'QH\'(9)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ shift: 0, latch: 0, prevClk: 0, prevRclk: 0 }),
    eval(i, st, clkPulse) {
      const clr = phPrBit(i.CLR, 1), oe = phPrBit(i.OE, 0), ser = phPrBit(i.SER, 0);
      const hasClkIn = i.CLK !== undefined;
      const clk = clkPulse ? 1 : (hasClkIn ? phPrBit(i.CLK, 0) : (st.prevClk || 0));
      const srRising = clkPulse || (hasClkIn && clk === 1 && st.prevClk === 0);
      if (clkPulse) st.prevClk = 0;
      else if (hasClkIn) st.prevClk = clk;

      const hasRclk = i.RCLK !== undefined && i.RCLK !== 'Z';
      const rclk = hasRclk ? phPrBit(i.RCLK, 0) : 0;
      const rcRising = hasRclk && rclk === 1 && st.prevRclk === 0;
      if (hasRclk) st.prevRclk = rclk;

      if (clr === 0) st.shift = 0;
      else if (srRising) st.shift = (((st.shift || 0) << 1) | ser) & 0xFF;

      if (rcRising || (!hasRclk && (srRising || clr === 0))) st.latch = st.shift;
      const q = st.latch || 0;
      const qh = (st.shift >> 7) & 1;
      if (oe === 1) return { outputs: { Q0: 'Z', Q1: 'Z', Q2: 'Z', Q3: 'Z', QH: qh }, note: `Lưu 0x${(q & 0xF).toString(16).toUpperCase()} (Hi-Z)` };
      return {
        outputs: { Q0: q & 1, Q1: (q >> 1) & 1, Q2: (q >> 2) & 1, Q3: (q >> 3) & 1, QH: qh },
        note: `SIPO = ${phBin4(q & 0xF)} (0x${(q & 0xF).toString(16).toUpperCase()})`
      };
    }
  },
  CD4017: {
    code: 'CD4017', label: 'Johnson Decade Counter (Q0–Q9 Chạy LED)', kind: 'digital', domain: 'sap1', w: 156, h: 234,
    pins: [
      { id: 'CLK', label: 'CLK(14)', side: 'L', dir: 'in' },
      { id: 'EN', label: '~INH(13)', side: 'L', dir: 'in' }, { id: 'RST', label: 'RST(15)', side: 'L', dir: 'in' },
      { id: 'Q0', label: 'Q0(3)', side: 'R', dir: 'out' }, { id: 'Q1', label: 'Q1(2)', side: 'R', dir: 'out' },
      { id: 'Q2', label: 'Q2(4)', side: 'R', dir: 'out' }, { id: 'Q3', label: 'Q3(7)', side: 'R', dir: 'out' },
      { id: 'Q4', label: 'Q4(10)', side: 'R', dir: 'out' }, { id: 'Q5', label: 'Q5(1)', side: 'R', dir: 'out' },
      { id: 'Q6', label: 'Q6(5)', side: 'R', dir: 'out' }, { id: 'Q7', label: 'Q7(6)', side: 'R', dir: 'out' },
      { id: 'Q8', label: 'Q8(9)', side: 'R', dir: 'out' }, { id: 'Q9', label: 'Q9(11)', side: 'R', dir: 'out' },
      { id: 'CO', label: 'CO(12)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ step: 0, prevClk: 0 }),
    eval(i, st, clkPulse) {
      const rst = phPrBit(i.RST, 0), inh = phPrBit(i.EN, 0);
      const hasClkIn = i.CLK !== undefined;
      const clk = clkPulse ? 1 : (hasClkIn ? phPrBit(i.CLK, 0) : (st.prevClk || 0));
      const rising = clkPulse || (hasClkIn && clk === 1 && st.prevClk === 0);
      if (clkPulse) st.prevClk = 0;
      else if (hasClkIn) st.prevClk = clk;
      if (rst === 1) st.step = 0;
      else if (rising && inh === 0) st.step = ((st.step || 0) + 1) % 10;
      const s = st.step || 0;
      const out = { Q0: 0, Q1: 0, Q2: 0, Q3: 0, Q4: 0, Q5: 0, Q6: 0, Q7: 0, Q8: 0, Q9: 0, CO: s < 5 ? 1 : 0 };
      out[`Q${s}`] = 1;
      return { outputs: out, note: `Bước Q${s} (0–9)` };
    }
  },
  '74LS14': {
    code: '74LS14', label: 'Hex Schmitt Trigger NOT (Trễ 0.9V/1.7V)', kind: 'digital', domain: 'both', w: 142, h: 112,
    pins: [
      { id: '1A', label: '1A(1)', side: 'L', dir: 'in' }, { id: '2A', label: '2A(3)', side: 'L', dir: 'in' }, { id: '3A', label: '3A(5)', side: 'L', dir: 'in' },
      { id: '1Y', label: '1Y(2)', side: 'R', dir: 'out' }, { id: '2Y', label: '2Y(4)', side: 'R', dir: 'out' }, { id: '3Y', label: '3Y(6)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ y1: 1, y2: 1, y3: 1 }),
    eval(i, st) {
      const stepGate = (inVal, key) => {
        if (inVal === undefined || inVal === 'Z') { st[key] = 1; return 1; }
        const v = phPrVolt(inVal, 0);
        if (v >= 1.7) st[key] = 0;
        else if (v <= 0.9) st[key] = 1;
        return st[key] ? 1 : 0;
      };
      const y1 = stepGate(i['1A'], 'y1');
      const y2 = stepGate(i['2A'], 'y2');
      const y3 = stepGate(i['3A'], 'y3');
      return { outputs: { '1Y': y1, '2Y': y2, '3Y': y3 }, note: `Schmitt ${y1}${y2}${y3} (VT 0.9/1.7V)` };
    }
  },
  '74LS10': {
    code: '74LS10', label: 'Triple 3-Input NAND Gate', kind: 'digital', domain: 'sap1', w: 140, h: 148,
    pins: [
      { id: '1A', label: '1A(1)', side: 'L', dir: 'in' }, { id: '1B', label: '1B(2)', side: 'L', dir: 'in' }, { id: '1C', label: '1C(13)', side: 'L', dir: 'in' },
      { id: '2A', label: '2A(3)', side: 'L', dir: 'in' }, { id: '2B', label: '2B(4)', side: 'L', dir: 'in' }, { id: '2C', label: '2C(5)', side: 'L', dir: 'in' },
      { id: '1Y', label: '1Y(12)', side: 'R', dir: 'out' }, { id: '2Y', label: '2Y(6)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const y1 = (phPrBit(i['1A'], 1) & phPrBit(i['1B'], 1) & phPrBit(i['1C'], 1)) ? 0 : 1;
      const y2 = (phPrBit(i['2A'], 1) & phPrBit(i['2B'], 1) & phPrBit(i['2C'], 1)) ? 0 : 1;
      return { outputs: { '1Y': y1, '2Y': y2 }, note: `3-in NAND: ${y1},${y2}` };
    }
  },
  '74LS11': {
    code: '74LS11', label: 'Triple 3-Input AND Gate', kind: 'digital', domain: 'sap1', w: 140, h: 148,
    pins: [
      { id: '1A', label: '1A(1)', side: 'L', dir: 'in' }, { id: '1B', label: '1B(2)', side: 'L', dir: 'in' }, { id: '1C', label: '1C(13)', side: 'L', dir: 'in' },
      { id: '2A', label: '2A(3)', side: 'L', dir: 'in' }, { id: '2B', label: '2B(4)', side: 'L', dir: 'in' }, { id: '2C', label: '2C(5)', side: 'L', dir: 'in' },
      { id: '1Y', label: '1Y(12)', side: 'R', dir: 'out' }, { id: '2Y', label: '2Y(6)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const y1 = (phPrBit(i['1A'], 0) & phPrBit(i['1B'], 0) & phPrBit(i['1C'], 0)) ? 1 : 0;
      const y2 = (phPrBit(i['2A'], 0) & phPrBit(i['2B'], 0) & phPrBit(i['2C'], 0)) ? 1 : 0;
      return { outputs: { '1Y': y1, '2Y': y2 }, note: `3-in AND: ${y1},${y2}` };
    }
  },
  '74LS27': {
    code: '74LS27', label: 'Triple 3-Input NOR Gate', kind: 'digital', domain: 'sap1', w: 140, h: 148,
    pins: [
      { id: '1A', label: '1A(1)', side: 'L', dir: 'in' }, { id: '1B', label: '1B(2)', side: 'L', dir: 'in' }, { id: '1C', label: '1C(13)', side: 'L', dir: 'in' },
      { id: '2A', label: '2A(3)', side: 'L', dir: 'in' }, { id: '2B', label: '2B(4)', side: 'L', dir: 'in' }, { id: '2C', label: '2C(5)', side: 'L', dir: 'in' },
      { id: '1Y', label: '1Y(12)', side: 'R', dir: 'out' }, { id: '2Y', label: '2Y(6)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const y1 = (phPrBit(i['1A'], 0) | phPrBit(i['1B'], 0) | phPrBit(i['1C'], 0)) ? 0 : 1;
      const y2 = (phPrBit(i['2A'], 0) | phPrBit(i['2B'], 0) | phPrBit(i['2C'], 0)) ? 0 : 1;
      return { outputs: { '1Y': y1, '2Y': y2 }, note: `3-in NOR: ${y1},${y2}` };
    }
  },
  '74LS20': {
    code: '74LS20', label: 'Dual 4-Input NAND Gate', kind: 'digital', domain: 'sap1', w: 144, h: 178,
    pins: [
      { id: '1A', label: '1A(1)', side: 'L', dir: 'in' }, { id: '1B', label: '1B(2)', side: 'L', dir: 'in' },
      { id: '1C', label: '1C(4)', side: 'L', dir: 'in' }, { id: '1D', label: '1D(5)', side: 'L', dir: 'in' },
      { id: '2A', label: '2A(9)', side: 'L', dir: 'in' }, { id: '2B', label: '2B(10)', side: 'L', dir: 'in' },
      { id: '2C', label: '2C(12)', side: 'L', dir: 'in' }, { id: '2D', label: '2D(13)', side: 'L', dir: 'in' },
      { id: '1Y', label: '1Y(6)', side: 'R', dir: 'out' }, { id: '2Y', label: '2Y(8)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const y1 = (phPrBit(i['1A'], 1) & phPrBit(i['1B'], 1) & phPrBit(i['1C'], 1) & phPrBit(i['1D'], 1)) ? 0 : 1;
      const y2 = (phPrBit(i['2A'], 1) & phPrBit(i['2B'], 1) & phPrBit(i['2C'], 1) & phPrBit(i['2D'], 1)) ? 0 : 1;
      return { outputs: { '1Y': y1, '2Y': y2 }, note: `4-in NAND: ${y1},${y2}` };
    }
  },
  '74LS21': {
    code: '74LS21', label: 'Dual 4-Input AND Gate', kind: 'digital', domain: 'sap1', w: 144, h: 178,
    pins: [
      { id: '1A', label: '1A(1)', side: 'L', dir: 'in' }, { id: '1B', label: '1B(2)', side: 'L', dir: 'in' },
      { id: '1C', label: '1C(4)', side: 'L', dir: 'in' }, { id: '1D', label: '1D(5)', side: 'L', dir: 'in' },
      { id: '2A', label: '2A(9)', side: 'L', dir: 'in' }, { id: '2B', label: '2B(10)', side: 'L', dir: 'in' },
      { id: '2C', label: '2C(12)', side: 'L', dir: 'in' }, { id: '2D', label: '2D(13)', side: 'L', dir: 'in' },
      { id: '1Y', label: '1Y(6)', side: 'R', dir: 'out' }, { id: '2Y', label: '2Y(8)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const y1 = (phPrBit(i['1A'], 0) & phPrBit(i['1B'], 0) & phPrBit(i['1C'], 0) & phPrBit(i['1D'], 0)) ? 1 : 0;
      const y2 = (phPrBit(i['2A'], 0) & phPrBit(i['2B'], 0) & phPrBit(i['2C'], 0) & phPrBit(i['2D'], 0)) ? 1 : 0;
      return { outputs: { '1Y': y1, '2Y': y2 }, note: `4-in AND: ${y1},${y2}` };
    }
  },
  '74LS30': {
    code: '74LS30', label: '8-Input NAND Gate (Giải mã 8 bit)', kind: 'digital', domain: 'sap1', w: 142, h: 178,
    pins: [
      { id: 'A', label: 'A(1)', side: 'L', dir: 'in' }, { id: 'B', label: 'B(2)', side: 'L', dir: 'in' },
      { id: 'C', label: 'C(3)', side: 'L', dir: 'in' }, { id: 'D', label: 'D(4)', side: 'L', dir: 'in' },
      { id: 'E', label: 'E(5)', side: 'L', dir: 'in' }, { id: 'F', label: 'F(6)', side: 'L', dir: 'in' },
      { id: 'G', label: 'G(11)', side: 'L', dir: 'in' }, { id: 'H', label: 'H(12)', side: 'L', dir: 'in' },
      { id: 'Y', label: 'Y(8)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const ks = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
      let highCnt = 0;
      ks.forEach(k => { if (phPrBit(i[k], 1) === 1) highCnt++; });
      const y = highCnt === 8 ? 0 : 1;
      return { outputs: { Y: y }, note: `8-in NAND (${highCnt}/8=1) → Y=${y}` };
    }
  },
  '74LS266': {
    code: '74LS266', label: 'Quad 2-Input XNOR (So bằng)', kind: 'digital', domain: 'sap1', w: 136, h: 112,
    pins: [
      { id: '1A', label: '1A(1)', side: 'L', dir: 'in' }, { id: '1B', label: '1B(2)', side: 'L', dir: 'in' },
      { id: '2A', label: '2A(5)', side: 'L', dir: 'in' }, { id: '2B', label: '2B(6)', side: 'L', dir: 'in' },
      { id: '1Y', label: '1Y(3)', side: 'R', dir: 'out' }, { id: '2Y', label: '2Y(4)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const y1 = phPrBit(i['1A'], 0) === phPrBit(i['1B'], 0) ? 1 : 0;
      const y2 = phPrBit(i['2A'], 0) === phPrBit(i['2B'], 0) ? 1 : 0;
      return { outputs: { '1Y': y1, '2Y': y2 }, note: `XNOR = ${y1},${y2}` };
    }
  },
  '74LS125': {
    code: '74LS125', label: 'Quad Tri-State Buffer (~OE)', kind: 'digital', domain: 'sap1', w: 144, h: 116,
    pins: [
      { id: '1OE', label: '~1OE(1)', side: 'L', dir: 'in' }, { id: '1A', label: '1A(2)', side: 'L', dir: 'in' },
      { id: '2OE', label: '~2OE(4)', side: 'L', dir: 'in' }, { id: '2A', label: '2A(5)', side: 'L', dir: 'in' },
      { id: '1Y', label: '1Y(3)', side: 'R', dir: 'out' }, { id: '2Y', label: '2Y(6)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const oe1 = phPrBit(i['1OE'], 0), oe2 = phPrBit(i['2OE'], 0);
      const y1 = oe1 === 0 ? phPrBit(i['1A'], 0) : 'Z';
      const y2 = oe2 === 0 ? phPrBit(i['2A'], 0) : 'Z';
      return { outputs: { '1Y': y1, '2Y': y2 }, note: `Buf: ${y1},${y2}` };
    }
  },
  '74LS151': {
    code: '74LS151', label: '8-to-1 Multiplexer (Chọn 1/8)', kind: 'digital', domain: 'sap1', w: 156, h: 244,
    pins: [
      { id: 'D0', label: 'D0(4)', side: 'L', dir: 'in' }, { id: 'D1', label: 'D1(3)', side: 'L', dir: 'in' },
      { id: 'D2', label: 'D2(2)', side: 'L', dir: 'in' }, { id: 'D3', label: 'D3(1)', side: 'L', dir: 'in' },
      { id: 'D4', label: 'D4(15)', side: 'L', dir: 'in' }, { id: 'D5', label: 'D5(14)', side: 'L', dir: 'in' },
      { id: 'D6', label: 'D6(13)', side: 'L', dir: 'in' }, { id: 'D7', label: 'D7(12)', side: 'L', dir: 'in' },
      { id: 'S0', label: 'S0(11)', side: 'L', dir: 'in' }, { id: 'S1', label: 'S1(10)', side: 'L', dir: 'in' },
      { id: 'S2', label: 'S2(9)', side: 'L', dir: 'in' }, { id: 'G', label: '~G(7)', side: 'L', dir: 'in' },
      { id: 'Y', label: 'Y(5)', side: 'R', dir: 'out' }, { id: 'W', label: '~W(6)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const g = phPrBit(i.G, 0);
      const sel = (phPrBit(i.S2, 0) << 2) | (phPrBit(i.S1, 0) << 1) | phPrBit(i.S0, 0);
      const y = g === 1 ? 0 : phPrBit(i[`D${sel}`], 0);
      return { outputs: { Y: y, W: y ^ 1 }, note: g === 1 ? 'Tắt (~G=1)' : `D${sel} → Y=${y}` };
    }
  },
  '74LS193': {
    code: '74LS193', label: '4-Bit Sync Up/Down Counter', kind: 'digital', domain: 'sap1', w: 162, h: 184,
    pins: [
      { id: 'UP', label: 'UP(5)', side: 'L', dir: 'in' }, { id: 'DN', label: 'DN(4)', side: 'L', dir: 'in' },
      { id: 'PL', label: '~PL(11)', side: 'L', dir: 'in' }, { id: 'MR', label: 'MR(14)', side: 'L', dir: 'in' },
      { id: 'D0', label: 'D0(15)', side: 'L', dir: 'in' }, { id: 'D1', label: 'D1(1)', side: 'L', dir: 'in' },
      { id: 'D2', label: 'D2(10)', side: 'L', dir: 'in' }, { id: 'D3', label: 'D3(9)', side: 'L', dir: 'in' },
      { id: 'Q0', label: 'Q0(3)', side: 'R', dir: 'out' }, { id: 'Q1', label: 'Q1(2)', side: 'R', dir: 'out' },
      { id: 'Q2', label: 'Q2(6)', side: 'R', dir: 'out' }, { id: 'Q3', label: 'Q3(7)', side: 'R', dir: 'out' },
      { id: 'TCU', label: '~TCU(12)', side: 'R', dir: 'out' }, { id: 'TCD', label: '~TCD(13)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ q: 0, prevUp: 1, prevDn: 1 }),
    eval(i, st, clkPulse) {
      const mr = phPrBit(i.MR, 0), pl = phPrBit(i.PL, 1);
      const hasUp = i.UP !== undefined && i.UP !== 'Z';
      const hasDn = i.DN !== undefined && i.DN !== 'Z';
      const up = clkPulse ? 1 : (hasUp ? phPrBit(i.UP, 1) : (st.prevUp ?? 1));
      const dn = hasDn ? phPrBit(i.DN, 1) : (st.prevDn ?? 1);
      const upRise = clkPulse || (hasUp && up === 1 && st.prevUp === 0);
      const dnRise = !clkPulse && hasDn && dn === 1 && st.prevDn === 0;
      if (clkPulse) st.prevUp = 0;
      else if (hasUp) st.prevUp = up;
      if (hasDn) st.prevDn = dn;

      const dVal = (phPrBit(i.D3, 0) << 3) | (phPrBit(i.D2, 0) << 2) | (phPrBit(i.D1, 0) << 1) | phPrBit(i.D0, 0);
      if (mr === 1) st.q = 0;
      else if (pl === 0) st.q = dVal;
      else if (upRise) st.q = ((st.q || 0) + 1) & 0x0F;
      else if (dnRise) st.q = ((st.q || 0) + 15) & 0x0F;

      const q = st.q || 0;
      const tcu = (q === 15 && up === 0) ? 0 : 1;
      const tcd = (q === 0 && dn === 0) ? 0 : 1;
      return {
        outputs: { Q0: q & 1, Q1: (q >> 1) & 1, Q2: (q >> 2) & 1, Q3: (q >> 3) & 1, TCU: tcu, TCD: tcd },
        note: `Up/Dn = ${q} (${phBin4(q)})`
      };
    }
  },
  '74LS373': {
    code: '74LS373', label: 'Octal Transparent D-Latch (8-Bit)', kind: 'digital', domain: 'sap1', w: 158, h: 214,
    pins: [
      { id: 'LE', label: 'LE(11)', side: 'L', dir: 'in' }, { id: 'OE', label: '~OE(1)', side: 'L', dir: 'in' },
      { id: 'D0', label: 'D0(3)', side: 'L', dir: 'in' }, { id: 'D1', label: 'D1(4)', side: 'L', dir: 'in' },
      { id: 'D2', label: 'D2(7)', side: 'L', dir: 'in' }, { id: 'D3', label: 'D3(8)', side: 'L', dir: 'in' },
      { id: 'D4', label: 'D4(13)', side: 'L', dir: 'in' }, { id: 'D5', label: 'D5(14)', side: 'L', dir: 'in' },
      { id: 'D6', label: 'D6(17)', side: 'L', dir: 'in' }, { id: 'D7', label: 'D7(18)', side: 'L', dir: 'in' },
      { id: 'Q0', label: 'Q0(2)', side: 'R', dir: 'out' }, { id: 'Q1', label: 'Q1(5)', side: 'R', dir: 'out' },
      { id: 'Q2', label: 'Q2(6)', side: 'R', dir: 'out' }, { id: 'Q3', label: 'Q3(9)', side: 'R', dir: 'out' },
      { id: 'Q4', label: 'Q4(12)', side: 'R', dir: 'out' }, { id: 'Q5', label: 'Q5(15)', side: 'R', dir: 'out' },
      { id: 'Q6', label: 'Q6(16)', side: 'R', dir: 'out' }, { id: 'Q7', label: 'Q7(19)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ latch: 0 }),
    eval(i, st) {
      const le = phPrBit(i.LE, 1), oe = phPrBit(i.OE, 0);
      if (le === 1) {
        let d = 0;
        for (let b = 0; b < 8; b++) d |= (phPrBit(i[`D${b}`], 0) << b);
        st.latch = d;
      }
      const q = st.latch || 0;
      const outputs = {};
      for (let b = 0; b < 8; b++) outputs[`Q${b}`] = oe === 1 ? 'Z' : ((q >> b) & 1);
      return { outputs, note: `${oe === 1 ? 'Hi-Z ' : ''}0x${q.toString(16).toUpperCase().padStart(2, '0')} (${le ? 'Trong' : 'Chốt'})` };
    }
  },
  '74LS374': {
    code: '74LS374', label: 'Octal Edge D Flip-Flop (8-Bit Reg)', kind: 'digital', domain: 'sap1', w: 158, h: 214,
    pins: [
      { id: 'CLK', label: 'CLK(11)', side: 'L', dir: 'in' }, { id: 'OE', label: '~OE(1)', side: 'L', dir: 'in' },
      { id: 'D0', label: 'D0(3)', side: 'L', dir: 'in' }, { id: 'D1', label: 'D1(4)', side: 'L', dir: 'in' },
      { id: 'D2', label: 'D2(7)', side: 'L', dir: 'in' }, { id: 'D3', label: 'D3(8)', side: 'L', dir: 'in' },
      { id: 'D4', label: 'D4(13)', side: 'L', dir: 'in' }, { id: 'D5', label: 'D5(14)', side: 'L', dir: 'in' },
      { id: 'D6', label: 'D6(17)', side: 'L', dir: 'in' }, { id: 'D7', label: 'D7(18)', side: 'L', dir: 'in' },
      { id: 'Q0', label: 'Q0(2)', side: 'R', dir: 'out' }, { id: 'Q1', label: 'Q1(5)', side: 'R', dir: 'out' },
      { id: 'Q2', label: 'Q2(6)', side: 'R', dir: 'out' }, { id: 'Q3', label: 'Q3(9)', side: 'R', dir: 'out' },
      { id: 'Q4', label: 'Q4(12)', side: 'R', dir: 'out' }, { id: 'Q5', label: 'Q5(15)', side: 'R', dir: 'out' },
      { id: 'Q6', label: 'Q6(16)', side: 'R', dir: 'out' }, { id: 'Q7', label: 'Q7(19)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ q: 0, prevClk: 0 }),
    eval(i, st, clkPulse) {
      const oe = phPrBit(i.OE, 0);
      const hasClk = i.CLK !== undefined && i.CLK !== 'Z';
      const clk = clkPulse ? 1 : (hasClk ? phPrBit(i.CLK, 0) : (st.prevClk || 0));
      const rising = clkPulse || (hasClk && clk === 1 && st.prevClk === 0);
      if (clkPulse) st.prevClk = 0;
      else if (hasClk) st.prevClk = clk;
      if (rising) {
        let d = 0;
        for (let b = 0; b < 8; b++) d |= (phPrBit(i[`D${b}`], 0) << b);
        st.q = d;
      }
      const q = st.q || 0;
      const outputs = {};
      for (let b = 0; b < 8; b++) outputs[`Q${b}`] = oe === 1 ? 'Z' : ((q >> b) & 1);
      return { outputs, note: `${oe === 1 ? 'Hi-Z ' : ''}Reg 0x${q.toString(16).toUpperCase().padStart(2, '0')}` };
    }
  },
  '74LS181': {
    code: '74LS181', label: '4-Bit ALU (Số học & Logic)', kind: 'digital', domain: 'sap1', w: 164, h: 218,
    pins: [
      { id: 'A0', label: 'A0(2)', side: 'L', dir: 'in' }, { id: 'A1', label: 'A1(23)', side: 'L', dir: 'in' },
      { id: 'A2', label: 'A2(21)', side: 'L', dir: 'in' }, { id: 'A3', label: 'A3(19)', side: 'L', dir: 'in' },
      { id: 'B0', label: 'B0(1)', side: 'L', dir: 'in' }, { id: 'B1', label: 'B1(22)', side: 'L', dir: 'in' },
      { id: 'B2', label: 'B2(20)', side: 'L', dir: 'in' }, { id: 'B3', label: 'B3(18)', side: 'L', dir: 'in' },
      { id: 'M', label: 'M(8)', side: 'L', dir: 'in' }, { id: 'CN', label: 'Cn(7)', side: 'L', dir: 'in' },
      { id: 'F0', label: 'F0(9)', side: 'R', dir: 'out' }, { id: 'F1', label: 'F1(10)', side: 'R', dir: 'out' },
      { id: 'F2', label: 'F2(11)', side: 'R', dir: 'out' }, { id: 'F3', label: 'F3(13)', side: 'R', dir: 'out' },
      { id: 'AEB', label: 'A=B(14)', side: 'R', dir: 'out' }, { id: 'COUT', label: 'Cout(16)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ op: 'ADD' }),
    eval(i, st) {
      const a = (phPrBit(i.A3, 0) << 3) | (phPrBit(i.A2, 0) << 2) | (phPrBit(i.A1, 0) << 1) | phPrBit(i.A0, 0);
      const b = (phPrBit(i.B3, 0) << 3) | (phPrBit(i.B2, 0) << 2) | (phPrBit(i.B1, 0) << 1) | phPrBit(i.B0, 0);
      const cn = phPrBit(i.CN, 0);
      const mPin = phPrBit(i.M, 0);
      const op = st.op || 'ADD';
      let f = 0, cout = 0, lbl = op;
      if (op === 'ADD' && !mPin) { const s = a + b + cn; f = s & 0xF; cout = (s >> 4) & 1; lbl = `${a}+${b}${cn ? '+1' : ''}`; }
      else if (op === 'SUB' && !mPin) { const s = a + ((~b) & 0xF) + (1 - cn); f = s & 0xF; cout = (s >> 4) & 1; lbl = `${a}−${b}`; }
      else if (op === 'INC' && !mPin) { const s = a + 1; f = s & 0xF; cout = (s >> 4) & 1; lbl = `${a}+1`; }
      else if (op === 'DEC' && !mPin) { const s = a + 15; f = s & 0xF; cout = (s >> 4) & 1; lbl = `${a}−1`; }
      else if (op === 'AND' || (mPin && op === 'ADD')) { f = a & b; lbl = `${a}&${b}`; }
      else if (op === 'OR' || (mPin && op === 'SUB')) { f = a | b; lbl = `${a}|${b}`; }
      else if (op === 'XOR') { f = a ^ b; lbl = `${a}^${b}`; }
      else { f = (~a) & 0xF; lbl = `~${a}`; }
      return {
        outputs: { F0: f & 1, F1: (f >> 1) & 1, F2: (f >> 2) & 1, F3: (f >> 3) & 1, AEB: a === b ? 1 : 0, COUT: cout },
        note: `ALU ${lbl}=${f} (0x${f.toString(16).toUpperCase()})`
      };
    }
  },
  CD4511: {
    code: 'CD4511', label: 'CMOS BCD → 7-Seg Latch/Driver', kind: 'digital', domain: 'sap1', w: 158, h: 176,
    pins: [
      { id: 'A0', label: 'A(7)', side: 'L', dir: 'in' }, { id: 'A1', label: 'B(1)', side: 'L', dir: 'in' },
      { id: 'A2', label: 'C(2)', side: 'L', dir: 'in' }, { id: 'A3', label: 'D(6)', side: 'L', dir: 'in' },
      { id: 'LE', label: 'LE(5)', side: 'L', dir: 'in' }, { id: 'BI', label: '~BI(4)', side: 'L', dir: 'in' },
      { id: 'LT', label: '~LT(3)', side: 'L', dir: 'in' },
      { id: 'SA', label: 'a(13)', side: 'R', dir: 'out' }, { id: 'SB', label: 'b(12)', side: 'R', dir: 'out' },
      { id: 'SC', label: 'c(11)', side: 'R', dir: 'out' }, { id: 'SD', label: 'd(10)', side: 'R', dir: 'out' },
      { id: 'SE', label: 'e(9)', side: 'R', dir: 'out' }, { id: 'SF', label: 'f(15)', side: 'R', dir: 'out' },
      { id: 'SG', label: 'g(14)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ bcd: 0, segMask: 0x3F }),
    eval(i, st) {
      const lt = phPrBit(i.LT, 1), bi = phPrBit(i.BI, 1), le = phPrBit(i.LE, 0);
      if (le === 0) {
        st.bcd = (phPrBit(i.A3, 0) << 3) | (phPrBit(i.A2, 0) << 2) | (phPrBit(i.A1, 0) << 1) | phPrBit(i.A0, 0);
      }
      const bcd = st.bcd || 0;
      const tbl = [0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F];
      let seg = bcd <= 9 ? tbl[bcd] : 0x00; // CD4511 blanks on 10..15!
      if (lt === 0) seg = 0x7F;
      else if (bi === 0) seg = 0x00;
      st.segMask = seg;
      return {
        outputs: {
          SA: (seg >> 0) & 1, SB: (seg >> 1) & 1, SC: (seg >> 2) & 1,
          SD: (seg >> 3) & 1, SE: (seg >> 4) & 1, SF: (seg >> 5) & 1, SG: (seg >> 6) & 1
        },
        note: lt === 0 ? 'Lamp Test (8)' : bi === 0 ? 'Blank' : bcd <= 9 ? `BCD=${bcd}${le ? ' (Chốt)' : ''}` : `Blank (${bcd}>9)`
      };
    }
  },
  NE555: {
    code: 'NE555', label: 'Timer / Debounce', kind: 'mixed', domain: 'both', w: 132, h: 108,
    pins: [
      { id: 'TRIG', label: 'TRIG(2)', side: 'L', dir: 'in' }, { id: 'THRES', label: 'THRS(6)', side: 'L', dir: 'in' },
      { id: 'RST', label: '~RST(4)', side: 'L', dir: 'in' },
      { id: 'OUT', label: 'OUT(3)', side: 'R', dir: 'out' }, { id: 'DISCH', label: 'DISC(7)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ out: 0 }),
    eval(i, st, clkPulse) {
      const rst = phPrBit(i.RST, 1);
      const trigV = phPrVolt(i.TRIG, 3.0);
      const thresV = phPrVolt(i.THRES, 2.0);
      if (rst === 0) st.out = 0;
      else if (trigV < 1.67) st.out = 1;
      else if (thresV > 3.33) st.out = 0;
      else if (clkPulse) st.out = st.out ^ 1;
      return { outputs: { OUT: st.out, DISCH: st.out ? 'Z' : 0 }, note: `OUT=${st.out ? '+5V (1)' : '0V (0)'}` };
    }
  },

  // ---------- 7 ANALOG / MIXED ICs ----------
  TL074: {
    code: 'TL074', label: 'Quad JFET Op-Amp', kind: 'analog', domain: 'analog', w: 152, h: 120,
    pins: [
      { id: 'V1', label: 'In1 (10k)', side: 'L', dir: 'in' }, { id: 'V2', label: 'In2 (10k)', side: 'L', dir: 'in' },
      { id: 'VP', label: 'NonInv(+)', side: 'L', dir: 'in' },
      { id: 'OUT', label: 'OUT(1)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ gain: -1, vcc: 12, vee: -12 }),
    eval(i, st) {
      const v1 = phPrVolt(i.V1, 0), v2 = phPrVolt(i.V2, 0), vp = phPrVolt(i.VP, 0);
      const raw = vp * 3 - (v1 + v2);
      const out = phPrClamp(raw, -11.8, 11.8);
      const warn = Math.abs(raw) >= 11.8 ? '⚠️ Bão hòa ±11.8V (TL074 rail)!' : '';
      return { outputs: { OUT: out }, note: `ΣOut = ${out >= 0 ? '+' : ''}${out.toFixed(2)}V`, warn };
    }
  },
  AD633JN: {
    code: 'AD633JN', label: '4-Quad Multiplier', kind: 'analog', domain: 'analog', w: 152, h: 132,
    pins: [
      { id: 'X1', label: 'X1(1)', side: 'L', dir: 'in' }, { id: 'X2', label: 'X2(2)', side: 'L', dir: 'in' },
      { id: 'Y1', label: 'Y1(3)', side: 'L', dir: 'in' }, { id: 'Z', label: 'Z(6)', side: 'L', dir: 'in' },
      { id: 'W', label: 'W(7)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const x = phPrVolt(i.X1, 0) - phPrVolt(i.X2, 0);
      const y = phPrVolt(i.Y1, 0);
      const z = phPrVolt(i.Z, 0);
      const raw = (x * y) / 10.0 + z;
      const w = phPrClamp(raw, -12.5, 12.5);
      return { outputs: { W: w }, note: `W=${w >= 0 ? '+' : ''}${w.toFixed(2)}V`, warn: Math.abs(raw) >= 12 ? '⚠️ Bão hòa AD633 ±12.5V!' : '' };
    }
  },
  DG412DJ: {
    code: 'DG412DJ', label: 'Quad Analog SW (NO)', kind: 'mixed', domain: 'analog', w: 152, h: 120,
    pins: [
      { id: 'IN1', label: 'IN1(1)', side: 'L', dir: 'in' }, { id: 'S1', label: 'S1(3)', side: 'L', dir: 'in' },
      { id: 'IN2', label: 'IN2(16)', side: 'L', dir: 'in' }, { id: 'S2', label: 'S2(14)', side: 'L', dir: 'in' },
      { id: 'D1', label: 'D1(2)', side: 'R', dir: 'out' }, { id: 'D2', label: 'D2(15)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const on1 = phPrBit(i.IN1, 0) === 1, on2 = phPrBit(i.IN2, 0) === 1;
      const d1 = on1 ? (i.S1 !== undefined && i.S1 !== 'Z' ? phPrVolt(i.S1, 0) : 0) : 'Z';
      const d2 = on2 ? (i.S2 !== undefined && i.S2 !== 'Z' ? phPrVolt(i.S2, 0) : 0) : 'Z';
      return { outputs: { D1: d1, D2: d2 }, note: `SW1:${on1 ? 'ĐÓNG' : 'HỞ'} • SW2:${on2 ? 'ĐÓNG' : 'HỞ'}` };
    }
  },
  LM311: {
    code: 'LM311', label: 'Voltage Comparator', kind: 'mixed', domain: 'analog', w: 146, h: 112,
    pins: [
      { id: 'VP', label: 'IN+(2)', side: 'L', dir: 'in' }, { id: 'VN', label: 'IN-(3)', side: 'L', dir: 'in' },
      { id: 'PU', label: 'PullUp(7)', side: 'L', dir: 'in' },
      { id: 'OUT', label: 'OUT(7)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ pullup: 1, pin1Gnd: 1 }),
    eval(i, st) {
      const vp = phPrVolt(i.VP, 0), vn = phPrVolt(i.VN, 0);
      const hasPu = i.PU !== undefined && i.PU !== 'Z' && i.PU !== 'ERR';
      const pu = hasPu ? phPrBit(i.PU, 1) : st.pullup;
      const extPu = !!st._extPullUp;
      if (!pu && !extPu) return { outputs: { OUT: 'Z' }, note: 'FLOATING!', warn: 'CẠM BẪY: LM311 cần điện trở Pull-up 4.7kΩ (R_PU) lên +5V!' };
      const high = vp >= vn;
      if (extPu && !pu) {
        return { outputs: { OUT: high ? 'Z' : 0.0 }, note: high ? '+5V (R_PU kéo lên)' : '0V (Open-Coll kéo xuống)' };
      }
      return { outputs: { OUT: high ? 5.0 : 0.0 }, note: high ? '+5V (HIGH)' : '0V (LOW)' };
    }
  },
  TL431: {
    code: 'TL431', label: 'Ref ±10.00V (TO-92)', kind: 'analog', domain: 'analog', w: 138, h: 86,
    pins: [
      { id: 'R1', label: 'R1(kΩ)', side: 'L', dir: 'in' },
      { id: 'VK', label: 'K Out', side: 'R', dir: 'out' }
    ],
    initState: () => ({ r1: 30.06, r2: 10.0 }),
    eval(i, st) {
      const hasR1 = i.R1 !== undefined && i.R1 !== 'Z' && i.R1 !== 'ERR';
      const r1 = hasR1 ? Math.max(0, phPrVolt(i.R1, st.r1)) : st.r1;
      const vk = phPrClamp(2.495 * (1 + r1 / Math.max(0.1, st.r2)), 2.5, 11.8);
      return { outputs: { VK: vk }, note: `V_K = +${vk.toFixed(3)}V` };
    }
  },
  MCP602: {
    code: 'MCP602', label: 'Dual Op-Amp (CHỈ 5V!)', kind: 'analog', domain: 'analog', w: 152, h: 104,
    pins: [
      { id: 'VIN', label: 'Vin(3)', side: 'L', dir: 'in' },
      { id: 'OUT', label: 'Vout(1)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ vcc: 5.0 }),
    eval(i, st) {
      const vin = phPrVolt(i.VIN, 2.5);
      const burn = vin > 5.5 || vin < -0.5 || st.vcc > 5.5;
      const out = phPrClamp(vin, 0, 5.0);
      return { outputs: { OUT: out }, note: burn ? '⚠️ QUÁ ÁP >5.5V!' : `Rail 5V: ${out.toFixed(2)}V`, warn: burn ? 'NGUY HIỂM CHÁY CHIP! MCP602 tuyệt đối chỉ dùng +5V (0..5V)!' : '' };
    }
  },
  CD4066: {
    code: 'CD4066', label: 'Quad Switch (CHỈ 5V)', kind: 'mixed', domain: 'analog', w: 148, h: 104,
    pins: [
      { id: 'CTRL', label: 'C1(13)', side: 'L', dir: 'in' }, { id: 'IN', label: 'I1(1)', side: 'L', dir: 'in' },
      { id: 'OUT', label: 'O1(2)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const on = phPrBit(i.CTRL, 0) === 1;
      const vin = phPrVolt(i.IN, 0);
      const warn = (vin < -0.3 || vin > 5.3) ? 'CẢNH BÁO: CD4066 không chịu ±12V! Phải dùng DG412DJ.' : '';
      return { outputs: { OUT: on ? phPrClamp(vin, 0, 5) : 'Z' }, note: on ? `ĐÓNG (${phPrClamp(vin, 0, 5).toFixed(1)}V)` : 'HỞ (Hi-Z)', warn };
    }
  },
  // ---------- EXTRA ANALOG & MIXED-SIGNAL ICs (SANDBOX LIBRARY) ----------
  LM358: {
    code: 'LM358', label: 'Dual Op-Amp (Nguồn đơn 0..12V)', kind: 'analog', domain: 'analog', w: 154, h: 112,
    pins: [
      { id: 'VP', label: 'IN+(3)', side: 'L', dir: 'in' }, { id: 'VN', label: 'IN-(2)', side: 'L', dir: 'in' },
      { id: 'OUT', label: 'OUT(1)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ mode: 'noninv', gain: 2.0, vcc: 12.0 }),
    eval(i, st) {
      const vp = phPrVolt(i.VP, 0), vn = phPrVolt(i.VN, 0);
      const gain = phPrClamp(Number(st.gain ?? 2.0), 0.5, 10.0);
      const railHi = Math.max(3.5, Number(st.vcc ?? 12.0) - 1.5);
      let raw = vp * gain;
      let lbl = `×${gain.toFixed(1)}`;
      if (st.mode === 'inv') { raw = -vn * gain; lbl = `−${gain.toFixed(1)}×`; }
      else if (st.mode === 'buf') { raw = vp; lbl = '1× Đệm'; }
      else if (st.mode === 'diff') { raw = (vp - vn) * gain; lbl = `Δ×${gain.toFixed(1)}`; }
      const out = phPrClamp(raw, 0, railHi);
      const warn = raw < -0.1 ? 'LM358 nguồn đơn (0..Vcc) cắt phần âm về 0V!' : (raw > railHi + 0.05 ? `Bão hòa trên LM358 (+${railHi.toFixed(1)}V)!` : '');
      return { outputs: { OUT: out }, note: `${lbl} = +${out.toFixed(2)}V`, warn };
    }
  },
  LM741: {
    code: 'LM741', label: 'Classic Op-Amp (±12V)', kind: 'analog', domain: 'analog', w: 150, h: 112,
    pins: [
      { id: 'VP', label: 'IN+(3)', side: 'L', dir: 'in' }, { id: 'VN', label: 'IN-(2)', side: 'L', dir: 'in' },
      { id: 'OUT', label: 'OUT(6)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ gain: 2.0, openLoop: false }),
    eval(i, st) {
      const vp = phPrVolt(i.VP, 0), vn = phPrVolt(i.VN, 0);
      const gain = st.openLoop ? 1000 : phPrClamp(Number(st.gain ?? 2.0), 0.5, 20.0);
      const raw = (vp - vn) * gain;
      const out = phPrClamp(raw, -11.5, 11.5);
      const warn = (!st.openLoop && Math.abs(raw) > 11.5) ? '⚠️ Bão hòa LM741 ±11.5V!' : '';
      return { outputs: { OUT: out }, note: `${st.openLoop ? 'OL' : `G=${gain.toFixed(1)}`} → ${out >= 0 ? '+' : ''}${out.toFixed(2)}V`, warn };
    }
  },
  LM324: {
    code: 'LM324', label: 'Quad Op-Amp (Chỉnh lưu / TB)', kind: 'analog', domain: 'analog', w: 152, h: 112,
    pins: [
      { id: 'V1', label: 'IN1(3)', side: 'L', dir: 'in' }, { id: 'V2', label: 'IN2(2)', side: 'L', dir: 'in' },
      { id: 'OUT', label: 'OUT(1)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ mode: 'rect' }),
    eval(i, st) {
      const v1 = phPrVolt(i.V1, 0), v2 = phPrVolt(i.V2, 0);
      let out = 0, lbl = 'Rect';
      if (st.mode === 'avg') { out = phPrClamp((v1 + v2) / 2, 0, 10.5); lbl = 'Avg'; }
      else if (st.mode === 'sub') { out = phPrClamp(v1 - v2, 0, 10.5); lbl = 'V1−V2'; }
      else { out = phPrClamp(Math.max(0, v1), 0, 10.5); lbl = 'Rect+'; }
      return { outputs: { OUT: out }, note: `${lbl} = +${out.toFixed(2)}V` };
    }
  },
  LM393: {
    code: 'LM393', label: 'Dual Comparator (Open-Collector)', kind: 'mixed', domain: 'analog', analogOut: true, w: 150, h: 108,
    pins: [
      { id: 'VP', label: 'IN+(3)', side: 'L', dir: 'in' }, { id: 'VN', label: 'IN-(2)', side: 'L', dir: 'in' },
      { id: 'OUT', label: 'OUT(1)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i, st) {
      const vp = phPrVolt(i.VP, 0), vn = phPrVolt(i.VN, 0);
      const high = vp >= vn;
      if (!high) return { outputs: { OUT: 0.0 }, note: '0V (Open-Coll LOW)' };
      if (st._extPullUp) return { outputs: { OUT: 'Z' }, note: '+5V (R_PU kéo lên)' };
      return { outputs: { OUT: 'Z' }, note: 'Hi-Z (Thiếu R_PU!)', warn: 'CẠM BẪY: LM393 cực thu hở (Open-Collector) — hãy nối R_PU vào chân OUT!' };
    }
  },
  LM7805: {
    code: 'LM7805', label: 'Ổn áp tuyến tính +5V (TO-220)', kind: 'analog', domain: 'analog', analogOut: true, w: 144, h: 86,
    pins: [
      { id: 'VIN', label: 'Vin(1)', side: 'L', dir: 'in' },
      { id: 'VOUT', label: '+5V(3)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      if (i.VIN === undefined || i.VIN === 'Z') return { outputs: { VOUT: 0.0 }, note: 'Chưa cấp Vin (≥7V)' };
      const vin = phPrVolt(i.VIN, 0);
      if (vin < -0.2) return { outputs: { VOUT: 0.0 }, note: '⚠️ ĐẢO CỰC!', warn: 'NGUY HIỂM: Cấp điện áp âm vào LM7805 (cháy ổn áp)!' };
      if (vin < 7.0) {
        const drop = Math.max(0, vin - 2.0);
        return { outputs: { VOUT: drop }, note: `Dropout: +${drop.toFixed(2)}V`, warn: `LM7805 thiếu áp đầu vào (${vin.toFixed(1)}V < 7.0V dropout)!` };
      }
      return { outputs: { VOUT: 5.0 }, note: '+5.00V (Ổn áp chuẩn)' };
    }
  },
  LM317: {
    code: 'LM317', label: 'Ổn áp chỉnh áp 1.25–10V', kind: 'analog', domain: 'analog', analogOut: true, w: 146, h: 88,
    pins: [
      { id: 'VIN', label: 'Vin(3)', side: 'L', dir: 'in' },
      { id: 'VOUT', label: 'Vout(2)', side: 'R', dir: 'out' }
    ],
    initState: () => ({ vset: 3.3 }),
    eval(i, st) {
      const vset = phPrClamp(Number(st.vset ?? 3.3), 1.25, 10.0);
      if (i.VIN === undefined || i.VIN === 'Z') return { outputs: { VOUT: 0.0 }, note: `Đặt ${vset.toFixed(2)}V (cần Vin)` };
      const vin = phPrVolt(i.VIN, 0);
      if (vin < -0.2) return { outputs: { VOUT: 0.0 }, note: '⚠️ ĐẢO CỰC!', warn: 'NGUY HIỂM: Điện áp âm vào LM317!' };
      const maxOut = Math.max(0, vin - 2.0);
      const out = Math.min(vset, maxOut);
      const warn = vin < vset + 2.0 ? `LM317 bị Dropout: cần Vin ≥ ${(vset + 2.0).toFixed(1)}V để đạt +${vset.toFixed(2)}V!` : '';
      return { outputs: { VOUT: out }, note: `+${out.toFixed(2)}V (đặt ${vset.toFixed(1)}V)`, warn };
    }
  },
  DAC0808: {
    code: 'DAC0808', label: 'DAC 4-Bit R-2R (Số → Tương tự)', kind: 'mixed', domain: 'both', analogOut: true, w: 154, h: 152,
    pins: [
      { id: 'D0', label: 'D0(5)', side: 'L', dir: 'in' }, { id: 'D1', label: 'D1(6)', side: 'L', dir: 'in' },
      { id: 'D2', label: 'D2(7)', side: 'L', dir: 'in' }, { id: 'D3', label: 'D3(8)', side: 'L', dir: 'in' },
      { id: 'VREF', label: 'Vref(14)', side: 'L', dir: 'in' },
      { id: 'VOUT', label: 'Vout(4)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const code = (phPrBit(i.D0) | (phPrBit(i.D1) << 1) | (phPrBit(i.D2) << 2) | (phPrBit(i.D3) << 3)) & 0x0F;
      const hasRef = i.VREF !== undefined && i.VREF !== 'Z' && i.VREF !== 'ERR';
      const vref = hasRef ? phPrClamp(phPrVolt(i.VREF, 5.0), -12, 12) : 5.0;
      const vout = phPrClamp((code / 15.0) * vref, -12, 12);
      return { outputs: { VOUT: vout }, note: `${code}/15 → ${vout >= 0 ? '+' : ''}${vout.toFixed(2)}V` };
    }
  },
  ADC0804: {
    code: 'ADC0804', label: 'ADC 4-Bit (Tương tự → Số)', kind: 'mixed', domain: 'both', w: 154, h: 146,
    pins: [
      { id: 'VIN', label: 'Vin(6)', side: 'L', dir: 'in' }, { id: 'VREF', label: 'Vref(9)', side: 'L', dir: 'in' },
      { id: 'D0', label: 'D0(18)', side: 'R', dir: 'out' }, { id: 'D1', label: 'D1(17)', side: 'R', dir: 'out' },
      { id: 'D2', label: 'D2(16)', side: 'R', dir: 'out' }, { id: 'D3', label: 'D3(15)', side: 'R', dir: 'out' }
    ],
    initState: () => ({}),
    eval(i) {
      const hasRef = i.VREF !== undefined && i.VREF !== 'Z' && i.VREF !== 'ERR';
      const vref = Math.max(0.5, hasRef ? phPrVolt(i.VREF, 5.0) : 5.0);
      const vin = phPrVolt(i.VIN, 0);
      const ratio = Math.max(0, Math.min(1, vin / vref));
      const code = Math.round(ratio * 15) & 0x0F;
      const warn = vin > vref + 0.3 || vin < -0.3 ? `ADC0804 bão hòa ngoài [0..${vref.toFixed(1)}V]!` : '';
      return {
        outputs: { D0: code & 1, D1: (code >> 1) & 1, D2: (code >> 2) & 1, D3: (code >> 3) & 1 },
        note: `0x${code.toString(16).toUpperCase()} (${code}/15)`, warn
      };
    }
  }
};

const PH_PR_GRID = 20;
const PH_PR_PIN_TOP = 40;
Object.values(PH_PROTEUS_MODELS).forEach(m => {
  if (!m || m.kind === 'junction') return;
  m.w = Math.ceil((m.w || 100) / PH_PR_GRID) * PH_PR_GRID;
  const leftCnt = (m.pins || []).filter(p => p.side === 'L').length;
  const rightCnt = (m.pins || []).filter(p => p.side === 'R').length;
  const maxPins = Math.max(leftCnt, rightCnt, 1);
  const minH = PH_PR_PIN_TOP + Math.max(0, maxPins - 1) * PH_PR_GRID + PH_PR_GRID;
  m.h = Math.max(Math.ceil((m.h || 60) / PH_PR_GRID) * PH_PR_GRID, minH);
});

// =========================================================================
// PART 2: MODE 2 — SINGLE-IC PIN-LEVEL BENCH (TEST TỪNG CON IC)
// =========================================================================
const phIcBenchState = {
  sap1_8bit: { icId: '74LS283', inputs: {}, states: {} },
  analog_comp: { icId: 'AD633JN', inputs: {}, states: {} }
};

function phProteusSelectSingleIc(icId, silent) {
  const projId = typeof phActiveProjectId !== 'undefined' ? phActiveProjectId : 'sap1_8bit';
  if (!phIcBenchState[projId]) phIcBenchState[projId] = { icId, inputs: {}, states: {} };
  phIcBenchState[projId].icId = icId;
  if (!silent) phProteusRefreshIcBench();
}

function phPrSinglePinMeta(model, pin) {
  if (!model || !pin) return { isAnalog: false, min: -10, max: 10, step: 0.5, unit: 'V' };
  const code = model.code;
  if (code === 'TL431' && pin.id === 'R1') return { isAnalog: true, min: 0, max: 40, step: 0.5, unit: 'kΩ' };
  if (code === 'TL431' && pin.id === 'VK') return { isAnalog: true, min: 0, max: 12, step: 0.1, unit: 'V' };
  if (code === 'NE555' && (pin.id === 'TRIG' || pin.id === 'THRES')) return { isAnalog: true, min: 0, max: 5, step: 0.1, unit: 'V' };
  if ((code === 'MCP602' && (pin.id === 'VIN' || pin.id === 'OUT')) || (code === 'CD4066' && (pin.id === 'IN' || pin.id === 'OUT'))) {
    return { isAnalog: true, min: -1, max: 12, step: 0.5, unit: 'V' };
  }
  if (model.kind === 'analog') return { isAnalog: true, min: -10, max: 10, step: 0.5, unit: 'V' };
  if (model.domain === 'analog' && ['VP', 'VN', 'S1', 'S2', 'D1', 'D2', 'VIN', 'IN', 'OUT', 'W', 'VK'].includes(pin.id)) {
    return { isAnalog: true, min: -10, max: 10, step: 0.5, unit: 'V' };
  }
  return { isAnalog: false, min: 0, max: 1, step: 1, unit: '' };
}

function phProteusGetSingleBench(projId) {
  const bp = typeof phGetBlueprint === 'function' ? phGetBlueprint(projId) : null;
  if (!phIcBenchState[projId]) {
    phIcBenchState[projId] = { icId: bp?.icProfiles?.[0]?.id || '74LS283', inputs: {}, states: {} };
  }
  const st = phIcBenchState[projId];
  if (!PH_PROTEUS_MODELS[st.icId]) st.icId = bp?.icProfiles?.[0]?.id || '74LS283';
  const model = PH_PROTEUS_MODELS[st.icId];
  if (!st.inputs[st.icId]) {
    const icOverrides = {
      '74LS161': { CLK: 0, CLR: 1, LOAD: 1, EN: 1, P0: 1, P1: 0, P2: 1, P3: 0 },
      '74LS173': { CLK: 0, CLR: 0, EN: 0, OE: 0, D0: 1, D1: 0, D2: 1, D3: 0 },
      '74LS195': { CLK: 0, CLR: 1, SHLD: 1, J: 1, K: 1, A: 1, B: 0, C: 1, D: 0 },
      '6264': { A0: 0, A1: 0, A2: 0, A3: 0, CE1: 0, CE2: 1, OE: 0, WE: 1, DIN0: 1, DIN1: 0, DIN2: 1, DIN3: 0 },
      TL431: { R1: 30.06 },
      NE555: { TRIG: 3.0, THRES: 2.0, RST: 1 },
      MCP602: { VIN: 2.5 },
      CD4066: { CTRL: 1, IN: 3.3 },
      DG412DJ: { IN1: 1, S1: 4.0, IN2: 0, S2: -2.0 },
      LM311: { VP: 2.0, VN: 0.0, PU: 1 }
    };
    const defIn = {};
    const ov = icOverrides[st.icId] || {};
    model.pins.filter(p => p.dir === 'in').forEach(p => {
      if (Object.prototype.hasOwnProperty.call(ov, p.id)) defIn[p.id] = ov[p.id];
      else if (['CLR', 'G1', 'CE2', 'RST', 'DIR', 'EN', 'SHLD', 'J', 'K', 'PU', 'WE', 'LOAD'].includes(p.id)) defIn[p.id] = 1;
      else if (phPrSinglePinMeta(model, p).isAnalog) defIn[p.id] = p.id === 'X1' ? 6.0 : p.id === 'Y1' ? 5.0 : p.id === 'Z' ? 1.0 : p.id === 'V1' ? 4.0 : p.id === 'V2' ? 2.0 : 0.0;
      else defIn[p.id] = 0;
    });
    st.inputs[st.icId] = defIn;
  }
  if (!st.states[st.icId]) st.states[st.icId] = model.initState();
  return { st, model, inputs: st.inputs[st.icId], icState: st.states[st.icId] };
}

function phProteusIcBenchAction(action, pinId, val) {
  const projId = typeof phActiveProjectId !== 'undefined' ? phActiveProjectId : 'sap1_8bit';
  const { st, model, inputs, icState } = phProteusGetSingleBench(projId);
  if (action === 'toggle') {
    inputs[pinId] = inputs[pinId] ? 0 : 1;
    phProteusRefreshIcBench();
  } else if (action === 'analog') {
    inputs[pinId] = Number(val);
    const pinObj = model.pins.find(p => p.id === pinId);
    const meta = phPrSinglePinMeta(model, pinObj);
    const lbl = document.getElementById(`phPrSingleVal_${pinId}`);
    if (lbl) lbl.textContent = `${inputs[pinId].toFixed(1)}${meta.unit || 'V'}`;
    const svgWrap = document.getElementById('phPrSingleSvgWrap');
    if (svgWrap) {
      svgWrap.innerHTML = phRenderSingleIcSvgAndResult(st.icId, model, inputs, icState, false);
      return;
    }
    phProteusRefreshIcBench();
  } else if (action === 'clk') {
    const svgWrap = document.getElementById('phPrSingleSvgWrap');
    const html = phRenderSingleIcSvgAndResult(st.icId, model, inputs, icState, true);
    if (svgWrap) svgWrap.innerHTML = html;
    else phProteusRefreshIcBench();
  } else if (action === 'reset') {
    st.states[st.icId] = model.initState();
    delete st.inputs[st.icId];
    phProteusRefreshIcBench();
  } else if (action === 'sendToProteus') {
    phProteusAddNode(st.icId, true);
    if (typeof switchWorkspaceApp === 'function') switchWorkspaceApp('proteus');
    else if (typeof phSelectSimSubMode === 'function') phSelectSimSubMode('proteus');
  }
}

function phProteusRefreshIcBench() {
  const bp = typeof phGetBlueprint === 'function' ? phGetBlueprint() : null;
  const mount = document.getElementById('phSimRootMount');
  if (!mount || !bp) return;
  mount.innerHTML = phRenderProteusIcBench(bp);
  if (typeof lucide !== 'undefined') lucide.createIcons();
}

function phRenderSingleIcSvgAndResult(icId, model, inputs, icState, clkPulse) {
  const res = model.eval(inputs, icState, !!clkPulse);
  const leftPins = model.pins.filter(p => p.side === 'L');
  const rightPins = model.pins.filter(p => p.side === 'R');
  const rows = Math.max(leftPins.length, rightPins.length, 3);
  const svgH = Math.max(210, 74 + rows * 32);
  const bodyH = rows * 32 + 20;
  const bodyX = 240, bodyW = 240, bodyY = 32;

  const pinBadgeColor = (val, isAnalog, unit = 'V') => {
    if (val === 'ERR') return { fill: '#7f1d1d', stroke: '#ef4444', txt: '#fecaca', disp: 'ERR' };
    if (val === 'Z' || val === undefined) return { fill: '#451a03', stroke: '#f59e0b', txt: '#fde68a', disp: 'Hi-Z' };
    if (isAnalog) {
      const num = Number(val);
      const isOhm = unit === 'kΩ';
      const sat = !isOhm && Math.abs(num) >= 11.8;
      return {
        fill: sat ? '#7f1d1d' : num >= 0 ? '#0c4a6e' : '#3b0764',
        stroke: sat ? '#ef4444' : num >= 0 ? '#38bdf8' : '#a855f7',
        txt: '#f8fafc',
        disp: isOhm ? `${num.toFixed(1)}kΩ` : `${num >= 0 ? '+' : ''}${num.toFixed(2)}V`
      };
    }
    return phPrBit(val)
      ? { fill: '#064e3b', stroke: '#10b981', txt: '#ecfdf5', disp: '1' }
      : { fill: '#0f172a', stroke: '#475569', txt: '#94a3b8', disp: '0' };
  };

  const leftSvg = leftPins.map((p, idx) => {
    const y = bodyY + 26 + idx * 32;
    const meta = phPrSinglePinMeta(model, p);
    const c = pinBadgeColor(inputs[p.id], meta.isAnalog, meta.unit);
    return `
      <g class="${meta.isAnalog ? '' : 'cursor-pointer'}" ${meta.isAnalog ? '' : `onclick="phProteusIcBenchAction('toggle','${p.id}')"`}>
        <line x1="150" y1="${y}" x2="${bodyX}" y2="${y}" stroke="${c.stroke}" stroke-width="2.5"/>
        <rect x="64" y="${y - 12}" width="86" height="24" rx="6" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.6"/>
        <text x="107" y="${y + 4}" text-anchor="middle" fill="${c.txt}" font-size="12" font-family="monospace" font-weight="bold">${c.disp}</text>
        <text x="${bodyX + 12}" y="${y + 4}" fill="#e2e8f0" font-size="12" font-family="monospace">${phPrEsc(p.label)}</text>
      </g>
    `;
  }).join('');

  const rightSvg = rightPins.map((p, idx) => {
    const y = bodyY + 26 + idx * 32;
    const meta = phPrSinglePinMeta(model, p);
    const val = res.outputs[p.id];
    const c = pinBadgeColor(val, meta.isAnalog, meta.unit);
    return `
      <g>
        <line x1="${bodyX + bodyW}" y1="${y}" x2="570" y2="${y}" stroke="${c.stroke}" stroke-width="2.6" class="${val === 1 || (typeof val === 'number' && Math.abs(val) > 0.2) ? 'ph-wire-flow' : ''}"/>
        <rect x="570" y="${y - 12}" width="92" height="24" rx="6" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.6"/>
        <text x="616" y="${y + 4}" text-anchor="middle" fill="${c.txt}" font-size="12" font-family="monospace" font-weight="bold">${c.disp}</text>
        <text x="${bodyX + bodyW - 12}" y="${y + 4}" text-anchor="end" fill="#cbd5e1" font-size="12" font-family="monospace">${phPrEsc(p.label)}</text>
      </g>
    `;
  }).join('');

  return `
    <div class="p-3 overflow-x-auto">
      <svg viewBox="0 0 720 ${svgH}" class="w-full min-w-[540px] max-w-[720px] h-auto mx-auto select-none">
        <rect x="0" y="0" width="720" height="${svgH}" rx="12" fill="#070b14" stroke="#1e293b"/>
        <rect x="${bodyX}" y="${bodyY}" width="${bodyW}" height="${bodyH}" rx="12" fill="#131b2b" stroke="${res.warn ? '#ef4444' : '#38bdf8'}" stroke-width="2.2"/>
        <path d="M ${bodyX + bodyW / 2 - 14} ${bodyY} A 14 14 0 0 0 ${bodyX + bodyW / 2 + 14} ${bodyY}" fill="#070b14" stroke="#64748b" stroke-width="1.6"/>
        <text x="${bodyX + bodyW / 2}" y="${bodyY + bodyH / 2 - 2}" text-anchor="middle" fill="#f8fafc" font-size="16" font-weight="bold" font-family="monospace">${phPrEsc(model.code)}</text>
        <text x="${bodyX + bodyW / 2}" y="${bodyY + bodyH / 2 + 18}" text-anchor="middle" fill="#94a3b8" font-size="11">${phPrEsc(model.label)}</text>
        ${leftSvg}
        ${rightSvg}
      </svg>
    </div>
    <div class="px-4 py-2.5 border-t border-slate-800 bg-slate-900/90 text-xs flex flex-wrap items-center justify-between gap-2">
      <span class="${res.warn ? 'text-rose-300 font-bold' : 'text-emerald-300 font-mono'}">${phPrEsc(res.warn || res.note)}</span>
      <span class="text-slate-400 text-[11px]">Bấm trực tiếp vào hộp bit bên trái trên chip hoặc kéo thanh trượt để kiểm tra chân ngõ ra.</span>
    </div>
  `;
}

function phRenderProteusIcBench(bp) {
  const { st, model, inputs, icState } = phProteusGetSingleBench(bp.id);
  const ics = bp.icProfiles || [];
  const icProf = ics.find(x => x.id === st.icId) || null;
  const hasClock = model.pins.some(p => p.id === 'CLK') || st.icId === 'NE555';
  const analogInPins = model.pins.filter(p => p.dir === 'in' && phPrSinglePinMeta(model, p).isAnalog);

  return `
    <div class="flex flex-col gap-3">
      <!-- IC Picker -->
      <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex flex-col gap-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="font-bold text-sm text-white">Bàn Test Từng Con IC Độc Lập (${ics.length} IC của ${phPrEsc(bp.shortName)})</h3>
            <p class="text-[11px] text-slate-400">Kiểm tra bảng chân trị, xung clock, Hi-Z & cạm bẫy chân IC trước khi cắm vào breadboard.</p>
          </div>
          <div class="flex flex-wrap gap-1.5">
            ${hasClock ? `<button type="button" onclick="phProteusIcBenchAction('clk')" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold">⚡ Xung CLK ↑</button>` : ''}
            <button type="button" onclick="phProteusIcBenchAction('sendToProteus')" class="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold">+ Nối vào Mini-Proteus</button>
            <button type="button" onclick="phJumpToIc('${phPrEsc(st.icId)}')" class="px-2.5 py-1.5 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 text-violet-300 border border-violet-500/40 text-xs">Soi sơ đồ chân</button>
            <button type="button" onclick="phProteusIcBenchAction('reset')" class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-xs">Reset</button>
          </div>
        </div>
        <div class="flex flex-wrap gap-1.5">
          ${ics.map(ic => `
            <button type="button" onclick="phProteusSelectSingleIc('${phPrEsc(ic.id)}')"
              class="px-2.5 py-1 rounded-lg font-mono text-xs border transition ${st.icId === ic.id ? 'bg-sky-600 text-white border-sky-400 font-bold' : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-600'}">${phPrEsc(ic.code)}</button>
          `).join('')}
        </div>
      </div>

      <!-- Interactive Chip Canvas & Analog Input Sliders -->
      <div class="bg-[#090d16] border border-slate-800 rounded-2xl overflow-hidden">
        ${analogInPins.length ? `
          <div class="px-3.5 py-2.5 bg-slate-950/90 border-b border-slate-800 flex flex-wrap gap-3 items-center text-xs">
            <span class="text-slate-400 font-semibold">Chỉnh thông số vào:</span>
            ${analogInPins.map(p => {
              const meta = phPrSinglePinMeta(model, p);
              const v = Number(inputs[p.id] ?? 0);
              return `
                <label class="flex items-center gap-1.5 text-slate-300">
                  <span>${phPrEsc(p.label)}:</span>
                  <input type="range" min="${meta.min}" max="${meta.max}" step="${meta.step}" value="${v}" oninput="phProteusIcBenchAction('analog','${p.id}',this.value)" class="w-24 accent-sky-500">
                  <span id="phPrSingleVal_${p.id}" class="font-mono text-sky-300 w-14">${v.toFixed(1)}${meta.unit || 'V'}</span>
                </label>
              `;
            }).join('')}
          </div>
        ` : ''}
        <div id="phPrSingleSvgWrap">
          ${phRenderSingleIcSvgAndResult(st.icId, model, inputs, icState, false)}
        </div>
      </div>

      ${icProf ? `
        <div class="bg-slate-900/90 border border-slate-800 rounded-2xl p-3.5 text-xs flex flex-col gap-1.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-bold text-amber-300 font-mono">📌 Nguồn & Vai trò: ${phPrEsc(icProf.powerPins)}</span>
            <span class="text-[11px] text-slate-400">${phPrEsc(icProf.pkg)} • ${phPrEsc(icProf.module)}</span>
          </div>
          <p class="text-slate-300">${phPrEsc(icProf.role)}</p>
          ${(icProf.traps || []).length ? `
            <div class="pt-1.5 border-t border-slate-800 text-rose-200/90 space-y-0.5">
              ${icProf.traps.map(tr => `<div>⚠️ ${phPrEsc(tr)}</div>`).join('')}
            </div>
          ` : ''}
        </div>
      ` : ''}
    </div>
  `;
}

function phProteusMountIcBench() { /* All interactive via SVG clicks & range handlers */ }

// =========================================================================
// PART 3: MODE 3 — MULTI-IC MINI-PROTEUS SCHEMATIC & WIRING SANDBOX
// =========================================================================
const PH_PROTEUS_PRESETS = {
  sap1_addsub: {
    proj: 'sap1_8bit', name: '1. Bộ Cộng/Trừ 4-bit (74LS86 + 74LS283 + Hex)',
    nodes: [
      { id: 'swA', type: 'INPUT_4BIT', x: 30, y: 40, state: { val: 6 } },
      { id: 'swB', type: 'INPUT_4BIT', x: 30, y: 185, state: { val: 3 } },
      { id: 'swSU', type: 'INPUT_BIT', x: 30, y: 335, state: { val: 0 } },
      { id: 'uXor', type: '74LS86', x: 240, y: 195, state: {} },
      { id: 'uAdd', type: '74LS283', x: 470, y: 95, state: {} },
      { id: 'hexOut', type: 'HEX_DISPLAY', x: 720, y: 95, state: {} },
      { id: 'ledC4', type: 'LED_PROBE', x: 720, y: 245, state: {} }
    ],
    wires: [
      { id: 'w1', from: { nodeId: 'swA', pinId: 'D0' }, to: { nodeId: 'uAdd', pinId: 'A0' } },
      { id: 'w2', from: { nodeId: 'swA', pinId: 'D1' }, to: { nodeId: 'uAdd', pinId: 'A1' } },
      { id: 'w3', from: { nodeId: 'swA', pinId: 'D2' }, to: { nodeId: 'uAdd', pinId: 'A2' } },
      { id: 'w4', from: { nodeId: 'swA', pinId: 'D3' }, to: { nodeId: 'uAdd', pinId: 'A3' } },
      { id: 'w5', from: { nodeId: 'swB', pinId: 'D0' }, to: { nodeId: 'uXor', pinId: 'A0' } },
      { id: 'w6', from: { nodeId: 'swB', pinId: 'D1' }, to: { nodeId: 'uXor', pinId: 'A1' } },
      { id: 'w7', from: { nodeId: 'swB', pinId: 'D2' }, to: { nodeId: 'uXor', pinId: 'A2' } },
      { id: 'w8', from: { nodeId: 'swB', pinId: 'D3' }, to: { nodeId: 'uXor', pinId: 'A3' } },
      { id: 'w9', from: { nodeId: 'swSU', pinId: 'OUT' }, to: { nodeId: 'uXor', pinId: 'SU' } },
      { id: 'w10', from: { nodeId: 'swSU', pinId: 'OUT' }, to: { nodeId: 'uAdd', pinId: 'C0' } },
      { id: 'w11', from: { nodeId: 'uXor', pinId: 'Y0' }, to: { nodeId: 'uAdd', pinId: 'B0' } },
      { id: 'w12', from: { nodeId: 'uXor', pinId: 'Y1' }, to: { nodeId: 'uAdd', pinId: 'B1' } },
      { id: 'w13', from: { nodeId: 'uXor', pinId: 'Y2' }, to: { nodeId: 'uAdd', pinId: 'B2' } },
      { id: 'w14', from: { nodeId: 'uXor', pinId: 'Y3' }, to: { nodeId: 'uAdd', pinId: 'B3' } },
      { id: 'w15', from: { nodeId: 'uAdd', pinId: 'S0' }, to: { nodeId: 'hexOut', pinId: 'D0' } },
      { id: 'w16', from: { nodeId: 'uAdd', pinId: 'S1' }, to: { nodeId: 'hexOut', pinId: 'D1' } },
      { id: 'w17', from: { nodeId: 'uAdd', pinId: 'S2' }, to: { nodeId: 'hexOut', pinId: 'D2' } },
      { id: 'w18', from: { nodeId: 'uAdd', pinId: 'S3' }, to: { nodeId: 'hexOut', pinId: 'D3' } },
      { id: 'w19', from: { nodeId: 'uAdd', pinId: 'C4' }, to: { nodeId: 'ledC4', pinId: 'IN' } }
    ]
  },
  sap1_pc_bus: {
    proj: 'sap1_8bit', name: '2. Đếm PC + Van Bus (CLK + 74LS161 + 74LS245)',
    nodes: [
      { id: 'clk', type: 'CLOCK_GEN', x: 30, y: 70, state: { val: 0, pulses: 0 } },
      { id: 'swCO', type: 'INPUT_BIT', x: 250, y: 270, state: { val: 0 } },
      { id: 'uPC', type: '74LS161', x: 230, y: 60, state: { q: 2, prevClk: 0 } },
      { id: 'uBus', type: '74LS245', x: 480, y: 90, state: {} },
      { id: 'hexOut', type: 'HEX_DISPLAY', x: 720, y: 110, state: {} }
    ],
    wires: [
      { id: 'w1', from: { nodeId: 'clk', pinId: 'CLK' }, to: { nodeId: 'uPC', pinId: 'CLK' } },
      { id: 'w2', from: { nodeId: 'uPC', pinId: 'Q0' }, to: { nodeId: 'uBus', pinId: 'A0' } },
      { id: 'w3', from: { nodeId: 'uPC', pinId: 'Q1' }, to: { nodeId: 'uBus', pinId: 'A1' } },
      { id: 'w4', from: { nodeId: 'uPC', pinId: 'Q2' }, to: { nodeId: 'uBus', pinId: 'A2' } },
      { id: 'w5', from: { nodeId: 'uPC', pinId: 'Q3' }, to: { nodeId: 'uBus', pinId: 'A3' } },
      { id: 'w6', from: { nodeId: 'swCO', pinId: 'OUT' }, to: { nodeId: 'uBus', pinId: 'OE' } },
      { id: 'w7', from: { nodeId: 'uBus', pinId: 'B0' }, to: { nodeId: 'hexOut', pinId: 'D0' } },
      { id: 'w8', from: { nodeId: 'uBus', pinId: 'B1' }, to: { nodeId: 'hexOut', pinId: 'D1' } },
      { id: 'w9', from: { nodeId: 'uBus', pinId: 'B2' }, to: { nodeId: 'hexOut', pinId: 'D2' } },
      { id: 'w10', from: { nodeId: 'uBus', pinId: 'B3' }, to: { nodeId: 'hexOut', pinId: 'D3' } }
    ]
  },
  sap1_halt: {
    proj: 'sap1_8bit', name: '3. Mạch Khóa Clock HLT (74LS04 + 74LS08)',
    nodes: [
      { id: 'swClk', type: 'INPUT_BIT', x: 40, y: 70, state: { val: 1 } },
      { id: 'swHlt', type: 'INPUT_BIT', x: 40, y: 190, state: { val: 0 } },
      { id: 'uNot', type: '74LS04', x: 250, y: 175, state: {} },
      { id: 'uAnd', type: '74LS08', x: 470, y: 100, state: {} },
      { id: 'ledSys', type: 'LED_PROBE', x: 700, y: 110, state: {} }
    ],
    wires: [
      { id: 'w1', from: { nodeId: 'swClk', pinId: 'OUT' }, to: { nodeId: 'uAnd', pinId: '1A' } },
      { id: 'w2', from: { nodeId: 'swHlt', pinId: 'OUT' }, to: { nodeId: 'uNot', pinId: '1A' } },
      { id: 'w3', from: { nodeId: 'uNot', pinId: '1Y' }, to: { nodeId: 'uAnd', pinId: '1B' } },
      { id: 'w4', from: { nodeId: 'uAnd', pinId: '1Y' }, to: { nodeId: 'ledSys', pinId: 'IN' } }
    ]
  },
  sap1_alu_arb: {
    proj: 'sap1_8bit', name: '4. Trọng tài ALU (74LS138 + 74LS245)',
    nodes: [
      { id: 'swOP0', type: 'INPUT_BIT', x: 35, y: 65, state: { val: 0 } },
      { id: 'swOP1', type: 'INPUT_BIT', x: 35, y: 145, state: { val: 0 } },
      { id: 'dipVal', type: 'INPUT_4BIT', x: 230, y: 265, state: { val: 10 } },
      { id: 'uDec', type: '74LS138', x: 225, y: 55, state: {} },
      { id: 'u245', type: '74LS245', x: 485, y: 120, state: {} },
      { id: 'hexOut', type: 'HEX_DISPLAY', x: 725, y: 135, state: {} }
    ],
    wires: [
      { id: 'w1', from: { nodeId: 'swOP0', pinId: 'OUT' }, to: { nodeId: 'uDec', pinId: 'A' } },
      { id: 'w2', from: { nodeId: 'swOP1', pinId: 'OUT' }, to: { nodeId: 'uDec', pinId: 'B' } },
      { id: 'w3', from: { nodeId: 'uDec', pinId: 'Y0' }, to: { nodeId: 'u245', pinId: 'OE' } },
      { id: 'w4', from: { nodeId: 'dipVal', pinId: 'D0' }, to: { nodeId: 'u245', pinId: 'A0' } },
      { id: 'w5', from: { nodeId: 'dipVal', pinId: 'D1' }, to: { nodeId: 'u245', pinId: 'A1' } },
      { id: 'w6', from: { nodeId: 'dipVal', pinId: 'D2' }, to: { nodeId: 'u245', pinId: 'A2' } },
      { id: 'w7', from: { nodeId: 'dipVal', pinId: 'D3' }, to: { nodeId: 'u245', pinId: 'A3' } },
      { id: 'w8', from: { nodeId: 'u245', pinId: 'B0' }, to: { nodeId: 'hexOut', pinId: 'D0' } },
      { id: 'w9', from: { nodeId: 'u245', pinId: 'B1' }, to: { nodeId: 'hexOut', pinId: 'D1' } },
      { id: 'w10', from: { nodeId: 'u245', pinId: 'B2' }, to: { nodeId: 'hexOut', pinId: 'D2' } },
      { id: 'w11', from: { nodeId: 'u245', pinId: 'B3' }, to: { nodeId: 'hexOut', pinId: 'D3' } }
    ]
  },
  sap1_bus_clash: {
    proj: 'sap1_8bit', cat: 'digital', name: '5. Demo Xung đột Bus (2× 74LS245 cùng mở → ERR!)',
    nodes: [
      { id: 'dip1', type: 'INPUT_4BIT', x: 30, y: 40, state: { val: 5 } },
      { id: 'dip2', type: 'INPUT_4BIT', x: 30, y: 200, state: { val: 10 } },
      { id: 'oe1', type: 'INPUT_BIT', x: 220, y: 15, state: { val: 0 } },
      { id: 'oe2', type: 'INPUT_BIT', x: 220, y: 345, state: { val: 0 } },
      { id: 'u245a', type: '74LS245', x: 340, y: 40, state: {} },
      { id: 'u245b', type: '74LS245', x: 340, y: 215, state: {} },
      { id: 'hexOut', type: 'HEX_DISPLAY', x: 640, y: 130, state: {} }
    ],
    wires: [
      { id: 'w1', from: { nodeId: 'dip1', pinId: 'D0' }, to: { nodeId: 'u245a', pinId: 'A0' } },
      { id: 'w2', from: { nodeId: 'dip1', pinId: 'D1' }, to: { nodeId: 'u245a', pinId: 'A1' } },
      { id: 'w3', from: { nodeId: 'dip1', pinId: 'D2' }, to: { nodeId: 'u245a', pinId: 'A2' } },
      { id: 'w4', from: { nodeId: 'dip1', pinId: 'D3' }, to: { nodeId: 'u245a', pinId: 'A3' } },
      { id: 'w5', from: { nodeId: 'oe1', pinId: 'OUT' }, to: { nodeId: 'u245a', pinId: 'OE' } },
      { id: 'w6', from: { nodeId: 'dip2', pinId: 'D0' }, to: { nodeId: 'u245b', pinId: 'A0' } },
      { id: 'w7', from: { nodeId: 'dip2', pinId: 'D1' }, to: { nodeId: 'u245b', pinId: 'A1' } },
      { id: 'w8', from: { nodeId: 'dip2', pinId: 'D2' }, to: { nodeId: 'u245b', pinId: 'A2' } },
      { id: 'w9', from: { nodeId: 'dip2', pinId: 'D3' }, to: { nodeId: 'u245b', pinId: 'A3' } },
      { id: 'w10', from: { nodeId: 'oe2', pinId: 'OUT' }, to: { nodeId: 'u245b', pinId: 'OE' } },
      { id: 'w11', from: { nodeId: 'u245a', pinId: 'B0' }, to: { nodeId: 'hexOut', pinId: 'D0' } },
      { id: 'w12', from: { nodeId: 'u245a', pinId: 'B1' }, to: { nodeId: 'hexOut', pinId: 'D1' } },
      { id: 'w13', from: { nodeId: 'u245a', pinId: 'B2' }, to: { nodeId: 'hexOut', pinId: 'D2' } },
      { id: 'w14', from: { nodeId: 'u245a', pinId: 'B3' }, to: { nodeId: 'hexOut', pinId: 'D3' } },
      { id: 'w15', from: { nodeId: 'u245b', pinId: 'B0' }, to: { nodeId: 'hexOut', pinId: 'D0' } },
      { id: 'w16', from: { nodeId: 'u245b', pinId: 'B1' }, to: { nodeId: 'hexOut', pinId: 'D1' } },
      { id: 'w17', from: { nodeId: 'u245b', pinId: 'B2' }, to: { nodeId: 'hexOut', pinId: 'D2' } },
      { id: 'w18', from: { nodeId: 'u245b', pinId: 'B3' }, to: { nodeId: 'hexOut', pinId: 'D3' } }
    ]
  },
  sap1_reg173: {
    proj: 'sap1_8bit', cat: 'digital', name: '6. Chốt Thanh ghi MAR/A (DIP + CLK + 74LS173 + Hex)',
    nodes: [
      { id: 'clk', type: 'CLOCK_GEN', x: 30, y: 40, state: { val: 0, pulses: 0 } },
      { id: 'swEn', type: 'INPUT_BIT', x: 30, y: 110, state: { val: 0 } },
      { id: 'swOe', type: 'INPUT_BIT', x: 30, y: 175, state: { val: 0 } },
      { id: 'dipD', type: 'INPUT_4BIT', x: 30, y: 245, state: { val: 12 } },
      { id: 'uReg', type: '74LS173', x: 310, y: 110, state: { q: 0, prevClk: 0 } },
      { id: 'hexQ', type: 'HEX_DISPLAY', x: 610, y: 130, state: {} }
    ],
    wires: [
      { id: 'w1', from: { nodeId: 'clk', pinId: 'CLK' }, to: { nodeId: 'uReg', pinId: 'CLK' } },
      { id: 'w2', from: { nodeId: 'swEn', pinId: 'OUT' }, to: { nodeId: 'uReg', pinId: 'EN' } },
      { id: 'w3', from: { nodeId: 'swOe', pinId: 'OUT' }, to: { nodeId: 'uReg', pinId: 'OE' } },
      { id: 'w4', from: { nodeId: 'dipD', pinId: 'D0' }, to: { nodeId: 'uReg', pinId: 'D0' } },
      { id: 'w5', from: { nodeId: 'dipD', pinId: 'D1' }, to: { nodeId: 'uReg', pinId: 'D1' } },
      { id: 'w6', from: { nodeId: 'dipD', pinId: 'D2' }, to: { nodeId: 'uReg', pinId: 'D2' } },
      { id: 'w7', from: { nodeId: 'dipD', pinId: 'D3' }, to: { nodeId: 'uReg', pinId: 'D3' } },
      { id: 'w8', from: { nodeId: 'uReg', pinId: 'Q0' }, to: { nodeId: 'hexQ', pinId: 'D0' } },
      { id: 'w9', from: { nodeId: 'uReg', pinId: 'Q1' }, to: { nodeId: 'hexQ', pinId: 'D1' } },
      { id: 'w10', from: { nodeId: 'uReg', pinId: 'Q2' }, to: { nodeId: 'hexQ', pinId: 'D2' } },
      { id: 'w11', from: { nodeId: 'uReg', pinId: 'Q3' }, to: { nodeId: 'hexQ', pinId: 'D3' } }
    ]
  },
  sap1_shift195: {
    proj: 'sap1_8bit', cat: 'digital', name: '7. Dịch Bit 74LS195 & Cạm bẫy J/~K',
    nodes: [
      { id: 'clk', type: 'CLOCK_GEN', x: 30, y: 45, state: { val: 0, pulses: 0 } },
      { id: 'swSh', type: 'INPUT_BIT', x: 30, y: 120, state: { val: 1 } },
      { id: 'swJ', type: 'INPUT_BIT', x: 30, y: 185, state: { val: 1 } },
      { id: 'swK', type: 'INPUT_BIT', x: 30, y: 250, state: { val: 1 } },
      { id: 'uSh', type: '74LS195', x: 290, y: 95, state: { q: 5, prevClk: 0 } },
      { id: 'hexQ', type: 'HEX_DISPLAY', x: 600, y: 110, state: {} },
      { id: 'ledNqd', type: 'LED_PROBE', x: 600, y: 255, state: {} }
    ],
    wires: [
      { id: 'w1', from: { nodeId: 'clk', pinId: 'CLK' }, to: { nodeId: 'uSh', pinId: 'CLK' } },
      { id: 'w2', from: { nodeId: 'swSh', pinId: 'OUT' }, to: { nodeId: 'uSh', pinId: 'SHLD' } },
      { id: 'w3', from: { nodeId: 'swJ', pinId: 'OUT' }, to: { nodeId: 'uSh', pinId: 'J' } },
      { id: 'w4', from: { nodeId: 'swK', pinId: 'OUT' }, to: { nodeId: 'uSh', pinId: 'K' } },
      { id: 'w5', from: { nodeId: 'uSh', pinId: 'QA' }, to: { nodeId: 'hexQ', pinId: 'D0' } },
      { id: 'w6', from: { nodeId: 'uSh', pinId: 'QB' }, to: { nodeId: 'hexQ', pinId: 'D1' } },
      { id: 'w7', from: { nodeId: 'uSh', pinId: 'QC' }, to: { nodeId: 'hexQ', pinId: 'D2' } },
      { id: 'w8', from: { nodeId: 'uSh', pinId: 'QD' }, to: { nodeId: 'hexQ', pinId: 'D3' } },
      { id: 'w9', from: { nodeId: 'uSh', pinId: 'NQD' }, to: { nodeId: 'ledNqd', pinId: 'IN' } }
    ]
  },
  sap1_sram6264: {
    proj: 'sap1_8bit', cat: 'digital', name: '8. Đọc SRAM 6264 (DIP Addr + CE2 + ~OE + Hex)',
    nodes: [
      { id: 'dipA', type: 'INPUT_4BIT', x: 30, y: 55, state: { val: 0 } },
      { id: 'swCe2', type: 'INPUT_BIT', x: 30, y: 205, state: { val: 1 } },
      { id: 'swOe', type: 'INPUT_BIT', x: 30, y: 270, state: { val: 0 } },
      { id: 'uRam', type: '6264', x: 295, y: 80, state: { mem: [0xE, 0xF, 0x0, 0x5, 0x9, 0xA, 0x3, 0xC, 1, 2, 3, 4, 5, 6, 0xE, 0xC] } },
      { id: 'hexD', type: 'HEX_DISPLAY', x: 615, y: 120, state: {} }
    ],
    wires: [
      { id: 'w1', from: { nodeId: 'dipA', pinId: 'D0' }, to: { nodeId: 'uRam', pinId: 'A0' } },
      { id: 'w2', from: { nodeId: 'dipA', pinId: 'D1' }, to: { nodeId: 'uRam', pinId: 'A1' } },
      { id: 'w3', from: { nodeId: 'dipA', pinId: 'D2' }, to: { nodeId: 'uRam', pinId: 'A2' } },
      { id: 'w4', from: { nodeId: 'dipA', pinId: 'D3' }, to: { nodeId: 'uRam', pinId: 'A3' } },
      { id: 'w5', from: { nodeId: 'swCe2', pinId: 'OUT' }, to: { nodeId: 'uRam', pinId: 'CE2' } },
      { id: 'w6', from: { nodeId: 'swOe', pinId: 'OUT' }, to: { nodeId: 'uRam', pinId: 'OE' } },
      { id: 'w7', from: { nodeId: 'uRam', pinId: 'D0' }, to: { nodeId: 'hexD', pinId: 'D0' } },
      { id: 'w8', from: { nodeId: 'uRam', pinId: 'D1' }, to: { nodeId: 'hexD', pinId: 'D1' } },
      { id: 'w9', from: { nodeId: 'uRam', pinId: 'D2' }, to: { nodeId: 'hexD', pinId: 'D2' } },
      { id: 'w10', from: { nodeId: 'uRam', pinId: 'D3' }, to: { nodeId: 'hexD', pinId: 'D3' } }
    ]
  },
  sap1_mux257: {
    proj: 'sap1_8bit', cat: 'digital', name: '9. MUX PROG/RUN 74LS257 (2 Kênh + Hi-Z)',
    nodes: [
      { id: 'swS', type: 'INPUT_BIT', x: 30, y: 35, state: { val: 0 } },
      { id: 'swOe', type: 'INPUT_BIT', x: 30, y: 95, state: { val: 0 } },
      { id: 'swA', type: 'INPUT_BIT', x: 30, y: 170, state: { val: 1 } },
      { id: 'swB', type: 'INPUT_BIT', x: 30, y: 235, state: { val: 0 } },
      { id: 'uMux', type: '74LS257', x: 280, y: 80, state: {} },
      { id: 'ledY0', type: 'LED_PROBE', x: 560, y: 120, state: {} }
    ],
    wires: [
      { id: 'w1', from: { nodeId: 'swS', pinId: 'OUT' }, to: { nodeId: 'uMux', pinId: 'S' } },
      { id: 'w2', from: { nodeId: 'swOe', pinId: 'OUT' }, to: { nodeId: 'uMux', pinId: 'OE' } },
      { id: 'w3', from: { nodeId: 'swA', pinId: 'OUT' }, to: { nodeId: 'uMux', pinId: 'A0' } },
      { id: 'w4', from: { nodeId: 'swB', pinId: 'OUT' }, to: { nodeId: 'uMux', pinId: 'B0' } },
      { id: 'w5', from: { nodeId: 'uMux', pinId: 'Y0' }, to: { nodeId: 'ledY0', pinId: 'IN' } }
    ]
  },
  ana_mul: {
    proj: 'analog_comp', cat: 'analog', name: '1. Bộ Nhân AD633JN + Vôn kế (W = XY/10 + Z)',
    nodes: [
      { id: 'vx', type: 'DC_SOURCE', x: 40, y: 50, state: { v: 6.0 } },
      { id: 'vy', type: 'DC_SOURCE', x: 40, y: 155, state: { v: 5.0 } },
      { id: 'vz', type: 'DC_SOURCE', x: 40, y: 260, state: { v: 1.5 } },
      { id: 'uMul', type: 'AD633JN', x: 340, y: 120, state: {} },
      { id: 'dmm', type: 'VOLTMETER', x: 640, y: 155, state: {} }
    ],
    wires: [
      { id: 'w1', from: { nodeId: 'vx', pinId: 'VOUT' }, to: { nodeId: 'uMul', pinId: 'X1' } },
      { id: 'w2', from: { nodeId: 'vy', pinId: 'VOUT' }, to: { nodeId: 'uMul', pinId: 'Y1' } },
      { id: 'w3', from: { nodeId: 'vz', pinId: 'VOUT' }, to: { nodeId: 'uMul', pinId: 'Z' } },
      { id: 'w4', from: { nodeId: 'uMul', pinId: 'W' }, to: { nodeId: 'dmm', pinId: 'VIN' } }
    ]
  },
  ana_square: {
    proj: 'analog_comp', cat: 'analog', name: '2. Bình phương X²/10 bằng AD633JN (Van der Pol)',
    nodes: [
      { id: 'vx', type: 'DC_SOURCE', x: 50, y: 120, state: { v: -7.0 } },
      { id: 'uSq', type: 'AD633JN', x: 330, y: 95, state: {} },
      { id: 'dmm', type: 'VOLTMETER', x: 630, y: 135, state: {} }
    ],
    wires: [
      { id: 'w1', from: { nodeId: 'vx', pinId: 'VOUT' }, to: { nodeId: 'uSq', pinId: 'X1' } },
      { id: 'w2', from: { nodeId: 'vx', pinId: 'VOUT' }, to: { nodeId: 'uSq', pinId: 'Y1' } },
      { id: 'w3', from: { nodeId: 'uSq', pinId: 'W' }, to: { nodeId: 'dmm', pinId: 'VIN' } }
    ]
  },
  ana_comp_sw: {
    proj: 'analog_comp', cat: 'analog', name: '3. LM311 So sánh → Kích cổng DG412DJ',
    nodes: [
      { id: 'vin', type: 'DC_SOURCE', x: 35, y: 50, state: { v: 3.0 } },
      { id: 'vref', type: 'DC_SOURCE', x: 35, y: 145, state: { v: 0.0 } },
      { id: 'vsig', type: 'DC_SOURCE', x: 245, y: 270, state: { v: 8.0 } },
      { id: 'uCmp', type: 'LM311', x: 245, y: 75, state: { pullup: 1, pin1Gnd: 1 } },
      { id: 'uSw', type: 'DG412DJ', x: 485, y: 120, state: {} },
      { id: 'dmm', type: 'VOLTMETER', x: 720, y: 135, state: {} }
    ],
    wires: [
      { id: 'w1', from: { nodeId: 'vin', pinId: 'VOUT' }, to: { nodeId: 'uCmp', pinId: 'VP' } },
      { id: 'w2', from: { nodeId: 'vref', pinId: 'VOUT' }, to: { nodeId: 'uCmp', pinId: 'VN' } },
      { id: 'w3', from: { nodeId: 'uCmp', pinId: 'OUT' }, to: { nodeId: 'uSw', pinId: 'IN1' } },
      { id: 'w4', from: { nodeId: 'vsig', pinId: 'VOUT' }, to: { nodeId: 'uSw', pinId: 'S1' } },
      { id: 'w5', from: { nodeId: 'uSw', pinId: 'D1' }, to: { nodeId: 'dmm', pinId: 'VIN' } }
    ]
  },
  ana_sum: {
    proj: 'analog_comp', cat: 'analog', name: '4. Mạch Cộng Đảo TL074 + Kiểm tra Bão hòa ±12V',
    nodes: [
      { id: 'v1', type: 'DC_SOURCE', x: 40, y: 70, state: { v: 5.0 } },
      { id: 'v2', type: 'DC_SOURCE', x: 40, y: 185, state: { v: 4.0 } },
      { id: 'uOp', type: 'TL074', x: 320, y: 110, state: {} },
      { id: 'dmm', type: 'VOLTMETER', x: 610, y: 140, state: {} }
    ],
    wires: [
      { id: 'w1', from: { nodeId: 'v1', pinId: 'VOUT' }, to: { nodeId: 'uOp', pinId: 'V1' } },
      { id: 'w2', from: { nodeId: 'v2', pinId: 'VOUT' }, to: { nodeId: 'uOp', pinId: 'V2' } },
      { id: 'w3', from: { nodeId: 'uOp', pinId: 'OUT' }, to: { nodeId: 'dmm', pinId: 'VIN' } }
    ]
  },
  ana_cascade: {
    proj: 'analog_comp', cat: 'analog', name: '5. Chuỗi 2 Tầng: AD633JN → TL074 Đảo dấu → DMM',
    nodes: [
      { id: 'vx', type: 'DC_SOURCE', x: 30, y: 45, state: { v: 8.0 } },
      { id: 'vy', type: 'DC_SOURCE', x: 30, y: 135, state: { v: 5.0 } },
      { id: 'vBias', type: 'DC_SOURCE', x: 250, y: 265, state: { v: 2.0 } },
      { id: 'uMul', type: 'AD633JN', x: 245, y: 65, state: {} },
      { id: 'uOp', type: 'TL074', x: 500, y: 115, state: {} },
      { id: 'dmm', type: 'VOLTMETER', x: 750, y: 145, state: {} }
    ],
    wires: [
      { id: 'w1', from: { nodeId: 'vx', pinId: 'VOUT' }, to: { nodeId: 'uMul', pinId: 'X1' } },
      { id: 'w2', from: { nodeId: 'vy', pinId: 'VOUT' }, to: { nodeId: 'uMul', pinId: 'Y1' } },
      { id: 'w3', from: { nodeId: 'uMul', pinId: 'W' }, to: { nodeId: 'uOp', pinId: 'V1' } },
      { id: 'w4', from: { nodeId: 'vBias', pinId: 'VOUT' }, to: { nodeId: 'uOp', pinId: 'V2' } },
      { id: 'w5', from: { nodeId: 'uOp', pinId: 'OUT' }, to: { nodeId: 'dmm', pinId: 'VIN' } }
    ]
  },
  ana_ref_gate: {
    proj: 'analog_comp', cat: 'analog', name: '6. Nguồn Chuẩn TL431 (+10V) → DG412DJ → DMM',
    nodes: [
      { id: 'uRef', type: 'TL431', x: 45, y: 135, state: { r1: 30.06, r2: 10.0 } },
      { id: 'swEn', type: 'INPUT_BIT', x: 55, y: 45, state: { val: 1 } },
      { id: 'uSw', type: 'DG412DJ', x: 325, y: 95, state: {} },
      { id: 'dmm', type: 'VOLTMETER', x: 615, y: 115, state: {} }
    ],
    wires: [
      { id: 'w1', from: { nodeId: 'swEn', pinId: 'OUT' }, to: { nodeId: 'uSw', pinId: 'IN1' } },
      { id: 'w2', from: { nodeId: 'uRef', pinId: 'VK' }, to: { nodeId: 'uSw', pinId: 'S1' } },
      { id: 'w3', from: { nodeId: 'uSw', pinId: 'D1' }, to: { nodeId: 'dmm', pinId: 'VIN' } }
    ]
  },
  ana_mcp_trap: {
    proj: 'analog_comp', cat: 'analog', name: '7. Cạm bẫy Quá áp 9V vào MCP602 (5V-Only)',
    nodes: [
      { id: 'v9', type: 'DC_SOURCE', x: 60, y: 130, state: { v: 9.0 } },
      { id: 'uMcp', type: 'MCP602', x: 340, y: 110, state: { vcc: 5.0 } },
      { id: 'dmm', type: 'VOLTMETER', x: 620, y: 130, state: {} }
    ],
    wires: [
      { id: 'w1', from: { nodeId: 'v9', pinId: 'VOUT' }, to: { nodeId: 'uMcp', pinId: 'VIN' } },
      { id: 'w2', from: { nodeId: 'uMcp', pinId: 'OUT' }, to: { nodeId: 'dmm', pinId: 'VIN' } }
    ]
  },
  ana_mixed_555: {
    proj: 'analog_comp', cat: 'analog', name: '8. Mixed-Signal: NE555 Kích Cổng DG412DJ (Chopper)',
    nodes: [
      { id: 'swRst', type: 'INPUT_BIT', x: 30, y: 80, state: { val: 1 } },
      { id: 'u555', type: 'NE555', x: 200, y: 45, state: { out: 1 } },
      { id: 'vsig', type: 'DC_SOURCE', x: 200, y: 215, state: { v: 7.5 } },
      { id: 'uSw', type: 'DG412DJ', x: 450, y: 105, state: {} },
      { id: 'dmm', type: 'VOLTMETER', x: 700, y: 120, state: {} }
    ],
    wires: [
      { id: 'w0', from: { nodeId: 'swRst', pinId: 'OUT' }, to: { nodeId: 'u555', pinId: 'RST' } },
      { id: 'w1', from: { nodeId: 'u555', pinId: 'OUT' }, to: { nodeId: 'uSw', pinId: 'IN1' } },
      { id: 'w2', from: { nodeId: 'vsig', pinId: 'VOUT' }, to: { nodeId: 'uSw', pinId: 'S1' } },
      { id: 'w3', from: { nodeId: 'uSw', pinId: 'D1' }, to: { nodeId: 'dmm', pinId: 'VIN' } }
    ]
  },
  ana_wave_sq: {
    proj: 'analog_comp', cat: 'analog', name: '9. Sóng Sin → Bình phương AD633JN → Mini-Scope',
    nodes: [
      { id: 'wg', type: 'WAVE_GEN', x: 35, y: 115, state: { wave: 'sine', amp: 8.0, phase: 0, stepDeg: 30 } },
      { id: 'uSq', type: 'AD633JN', x: 270, y: 85, state: {} },
      { id: 'sc', type: 'SCOPE_MINI', x: 525, y: 55, state: { samples: [], last: 0, hiZ: false } },
      { id: 'dmm', type: 'VOLTMETER', x: 540, y: 195, state: {} }
    ],
    wires: [
      { id: 'w1', from: { nodeId: 'wg', pinId: 'VOUT' }, to: { nodeId: 'uSq', pinId: 'X1' } },
      { id: 'w2', from: { nodeId: 'wg', pinId: 'VOUT' }, to: { nodeId: 'uSq', pinId: 'Y1' } },
      { id: 'w3', from: { nodeId: 'uSq', pinId: 'W' }, to: { nodeId: 'sc', pinId: 'VIN' } },
      { id: 'w4', from: { nodeId: 'uSq', pinId: 'W' }, to: { nodeId: 'dmm', pinId: 'VIN' } }
    ]
  },
  sap1_sram_rails: {
    proj: 'sap1_8bit', cat: 'digital', name: '10. Nguồn +5V/GND chuẩn cho SRAM 6264 + Bus Pull-up',
    nodes: [
      { id: 'dipA', type: 'INPUT_4BIT', x: 30, y: 30, state: { val: 0 } },
      { id: 'vcc5', type: 'VCC_5V', x: 40, y: 165, state: {} },
      { id: 'gnd0', type: 'GND', x: 40, y: 235, state: {} },
      { id: 'uRam', type: '6264', x: 280, y: 40, state: { mem: [0xE, 0xF, 0x0, 0x5, 0x9, 0xA, 0x3, 0xC, 1, 2, 3, 4, 5, 6, 0xE, 0xC] } },
      { id: 'rPu', type: 'PULL_UP', x: 490, y: 20, state: {} },
      { id: 'hexD', type: 'HEX_DISPLAY', x: 650, y: 80, state: {} },
      { id: 'dmmD0', type: 'VOLTMETER', x: 645, y: 225, state: {} }
    ],
    wires: [
      { id: 'w1', from: { nodeId: 'dipA', pinId: 'D0' }, to: { nodeId: 'uRam', pinId: 'A0' } },
      { id: 'w2', from: { nodeId: 'dipA', pinId: 'D1' }, to: { nodeId: 'uRam', pinId: 'A1' } },
      { id: 'w3', from: { nodeId: 'dipA', pinId: 'D2' }, to: { nodeId: 'uRam', pinId: 'A2' } },
      { id: 'w4', from: { nodeId: 'dipA', pinId: 'D3' }, to: { nodeId: 'uRam', pinId: 'A3' } },
      { id: 'w5', from: { nodeId: 'vcc5', pinId: 'OUT' }, to: { nodeId: 'uRam', pinId: 'CE2' } },
      { id: 'w6', from: { nodeId: 'gnd0', pinId: 'OUT' }, to: { nodeId: 'uRam', pinId: 'CE1' } },
      { id: 'w7', from: { nodeId: 'gnd0', pinId: 'OUT' }, to: { nodeId: 'uRam', pinId: 'OE' } },
      { id: 'w8', from: { nodeId: 'uRam', pinId: 'D0' }, to: { nodeId: 'hexD', pinId: 'D0' } },
      { id: 'w9', from: { nodeId: 'uRam', pinId: 'D1' }, to: { nodeId: 'hexD', pinId: 'D1' } },
      { id: 'w10', from: { nodeId: 'uRam', pinId: 'D2' }, to: { nodeId: 'hexD', pinId: 'D2' } },
      { id: 'w11', from: { nodeId: 'uRam', pinId: 'D3' }, to: { nodeId: 'hexD', pinId: 'D3' } },
      { id: 'w12', from: { nodeId: 'rPu', pinId: 'OUT' }, to: { nodeId: 'uRam', pinId: 'D0' } },
      { id: 'w13', from: { nodeId: 'uRam', pinId: 'D0' }, to: { nodeId: 'dmmD0', pinId: 'VIN' } }
    ]
  },
  ana_lm311_pullup: {
    proj: 'analog_comp', cat: 'analog', name: '10. LM311 Open-Collector + Kéo lên R_PU 4.7kΩ + Rail ±12V',
    nodes: [
      { id: 'vin', type: 'DC_SOURCE', x: 30, y: 40, state: { v: 3.0 } },
      { id: 'gndRef', type: 'GND', x: 45, y: 135, state: {} },
      { id: 'uCmp', type: 'LM311', x: 255, y: 65, state: { pullup: 0, pin1Gnd: 1 } },
      { id: 'rPu', type: 'PULL_UP', x: 280, y: 215, state: {} },
      { id: 'dmmOut', type: 'VOLTMETER', x: 525, y: 65, state: {} },
      { id: 'ledOut', type: 'LED_PROBE', x: 540, y: 155, state: {} },
      { id: 'v12p', type: 'VCC_12V', x: 45, y: 245, state: {} },
      { id: 'v12n', type: 'VEE_N12V', x: 45, y: 315, state: {} },
      { id: 'dmm12', type: 'VOLTMETER', x: 525, y: 255, state: {} }
    ],
    wires: [
      { id: 'w1', from: { nodeId: 'vin', pinId: 'VOUT' }, to: { nodeId: 'uCmp', pinId: 'VP' } },
      { id: 'w2', from: { nodeId: 'gndRef', pinId: 'OUT' }, to: { nodeId: 'uCmp', pinId: 'VN' } },
      { id: 'w3', from: { nodeId: 'gndRef', pinId: 'OUT' }, to: { nodeId: 'uCmp', pinId: 'PU' } },
      { id: 'w4', from: { nodeId: 'rPu', pinId: 'OUT' }, to: { nodeId: 'uCmp', pinId: 'OUT' } },
      { id: 'w5', from: { nodeId: 'uCmp', pinId: 'OUT' }, to: { nodeId: 'dmmOut', pinId: 'VIN' } },
      { id: 'w6', from: { nodeId: 'uCmp', pinId: 'OUT' }, to: { nodeId: 'ledOut', pinId: 'IN' } },
      { id: 'w7', from: { nodeId: 'v12p', pinId: 'OUT' }, to: { nodeId: 'dmm12', pinId: 'VIN' } }
    ]
  },
  dig_dac_staircase: {
    proj: 'sap1_8bit', cat: 'digital', name: '11. Đếm 74LS161 → DAC0808 → Sóng Bậc Thang (Scope)',
    nodes: [
      { id: 'clk', type: 'CLOCK_GEN', x: 30, y: 75, state: { val: 0, pulses: 0 } },
      { id: 'vcc12', type: 'VCC_12V', x: 30, y: 175, state: {} },
      { id: 'uCnt', type: '74LS161', x: 200, y: 40, state: { q: 0, prevClk: 0 } },
      { id: 'uDac', type: 'DAC0808', x: 420, y: 65, state: {} },
      { id: 'uSc', type: 'SCOPE_MINI', x: 650, y: 45, state: { samples: [], last: 0, hiZ: false } },
      { id: 'uDmm', type: 'VOLTMETER', x: 665, y: 175, state: {} }
    ],
    wires: [
      { id: 'w1', from: { nodeId: 'clk', pinId: 'CLK' }, to: { nodeId: 'uCnt', pinId: 'CLK' } },
      { id: 'w2', from: { nodeId: 'uCnt', pinId: 'Q0' }, to: { nodeId: 'uDac', pinId: 'D0' } },
      { id: 'w3', from: { nodeId: 'uCnt', pinId: 'Q1' }, to: { nodeId: 'uDac', pinId: 'D1' } },
      { id: 'w4', from: { nodeId: 'uCnt', pinId: 'Q2' }, to: { nodeId: 'uDac', pinId: 'D2' } },
      { id: 'w5', from: { nodeId: 'uCnt', pinId: 'Q3' }, to: { nodeId: 'uDac', pinId: 'D3' } },
      { id: 'w6', from: { nodeId: 'vcc12', pinId: 'OUT' }, to: { nodeId: 'uDac', pinId: 'VREF' } },
      { id: 'w7', from: { nodeId: 'uDac', pinId: 'VOUT' }, to: { nodeId: 'uSc', pinId: 'VIN' } },
      { id: 'w8', from: { nodeId: 'uDac', pinId: 'VOUT' }, to: { nodeId: 'uDmm', pinId: 'VIN' } }
    ]
  },
  ana_adc_hex: {
    proj: 'analog_comp', cat: 'analog', name: '11. Ổn áp LM7805 → ADC0804 → Hex & LED 7 Đoạn 74LS47',
    nodes: [
      { id: 'v12', type: 'VCC_12V', x: 25, y: 200, state: {} },
      { id: 'u7805', type: 'LM7805', x: 170, y: 195, state: {} },
      { id: 'vPot', type: 'DC_SOURCE', x: 25, y: 70, state: { v: 3.0 } },
      { id: 'uAdc', type: 'ADC0804', x: 365, y: 75, state: {} },
      { id: 'uHex', type: 'HEX_DISPLAY', x: 600, y: 40, state: {} },
      { id: 'u47', type: '74LS47', x: 600, y: 185, state: {} }
    ],
    wires: [
      { id: 'w1', from: { nodeId: 'v12', pinId: 'OUT' }, to: { nodeId: 'u7805', pinId: 'VIN' } },
      { id: 'w2', from: { nodeId: 'u7805', pinId: 'VOUT' }, to: { nodeId: 'uAdc', pinId: 'VREF' } },
      { id: 'w3', from: { nodeId: 'vPot', pinId: 'VOUT' }, to: { nodeId: 'uAdc', pinId: 'VIN' } },
      { id: 'w4', from: { nodeId: 'uAdc', pinId: 'D0' }, to: { nodeId: 'uHex', pinId: 'D0' } },
      { id: 'w5', from: { nodeId: 'uAdc', pinId: 'D1' }, to: { nodeId: 'uHex', pinId: 'D1' } },
      { id: 'w6', from: { nodeId: 'uAdc', pinId: 'D2' }, to: { nodeId: 'uHex', pinId: 'D2' } },
      { id: 'w7', from: { nodeId: 'uAdc', pinId: 'D3' }, to: { nodeId: 'uHex', pinId: 'D3' } },
      { id: 'w8', from: { nodeId: 'uAdc', pinId: 'D0' }, to: { nodeId: 'u47', pinId: 'A0' } },
      { id: 'w9', from: { nodeId: 'uAdc', pinId: 'D1' }, to: { nodeId: 'u47', pinId: 'A1' } },
      { id: 'w10', from: { nodeId: 'uAdc', pinId: 'D2' }, to: { nodeId: 'u47', pinId: 'A2' } },
      { id: 'w11', from: { nodeId: 'uAdc', pinId: 'D3' }, to: { nodeId: 'u47', pinId: 'A3' } }
    ]
  },
  dig_schmitt_clean: {
    proj: 'sap1_8bit', cat: 'digital', name: '12. Chỉnh dạng sóng vuông bằng Schmitt Trigger 74LS14',
    nodes: [
      { id: 'wg', type: 'WAVE_GEN', x: 30, y: 80, state: { wave: 'sine', amp: 4.5, phase: 0, stepDeg: 30 } },
      { id: 'u14', type: '74LS14', x: 240, y: 75, state: {} },
      { id: 'uLed', type: 'LED_PROBE', x: 470, y: 40, state: {} },
      { id: 'uSc', type: 'SCOPE_MINI', x: 470, y: 120, state: {} }
    ],
    wires: [
      { id: 'w1', from: { nodeId: 'wg', pinId: 'VOUT' }, to: { nodeId: 'u14', pinId: '1A' } },
      { id: 'w2', from: { nodeId: 'u14', pinId: '1Y' }, to: { nodeId: 'uLed', pinId: 'IN' } },
      { id: 'w3', from: { nodeId: 'u14', pinId: '1Y' }, to: { nodeId: 'uSc', pinId: 'VIN' } }
    ]
  }
};

function phProteusSnapNodePos(n, freeMode) {
  if (!n) return n;
  const isJ = n.type === 'JUNCTION';
  if (freeMode) {
    n.x = Math.round(Number.isFinite(n.x) ? n.x : 40);
    n.y = Math.round(Number.isFinite(n.y) ? n.y : 40);
    return n;
  }
  if (isJ) {
    const cx = Math.round(((Number.isFinite(n.x) ? n.x : 40) + 8) / PH_PR_GRID) * PH_PR_GRID;
    const cy = Math.round(((Number.isFinite(n.y) ? n.y : 40) + 8) / PH_PR_GRID) * PH_PR_GRID;
    n.x = cx - 8;
    n.y = cy - 8;
  } else {
    n.x = Math.round((Number.isFinite(n.x) ? n.x : 40) / PH_PR_GRID) * PH_PR_GRID;
    n.y = Math.round((Number.isFinite(n.y) ? n.y : 40) / PH_PR_GRID) * PH_PR_GRID;
  }
  return n;
}

function phProteusIsFreeMode(shiftKey) {
  return phProteusSnapGrid ? !!shiftKey : !shiftKey;
}

function phProteusCountOffGridNodes(c) {
  if (!c || !Array.isArray(c.nodes)) return 0;
  let cnt = 0;
  c.nodes.forEach(n => {
    if (!n) return;
    const probe = { type: n.type, x: n.x, y: n.y };
    phProteusSnapNodePos(probe, false);
    if (Math.abs(probe.x - n.x) >= 0.5 || Math.abs(probe.y - n.y) >= 0.5) cnt++;
  });
  return cnt;
}

function phProteusSnapAllToGrid() {
  const c = phProteusGetCircuit();
  if (!c || !Array.isArray(c.nodes) || c.nodes.length === 0) {
    phProteusNotify('Chưa có linh kiện nào trên bảng mạch!');
    return 0;
  }
  const offCnt = phProteusCountOffGridNodes(c);
  if (offCnt === 0) {
    phProteusNotify('✓ Toàn bộ linh kiện & điểm bẻ đã khớp lưới 20px!');
    return 0;
  }
  phProteusPushUndo(c);
  c.nodes.forEach(n => phProteusSnapNodePos(n, false));
  c._wireClickPt = null;
  c.presetKey = 'custom';
  phProteusScheduleDraftSave(null, c);
  phProteusRefreshLive(true);
  phProteusNotify(`⊞ Đã căn lưới 20px cho ${offCnt} khối/điểm bẻ!`);
  return offCnt;
}

function phProteusClonePreset(key) {
  const pre = PH_PROTEUS_PRESETS[key] || PH_PROTEUS_PRESETS.sap1_addsub;
  const nodes = JSON.parse(JSON.stringify(pre.nodes)).map(n => phProteusSnapNodePos(n, false));
  return {
    presetKey: key,
    nodes,
    wires: JSON.parse(JSON.stringify(pre.wires)),
    selectedPin: null,
    selectedWireId: null,
    selectedNodeId: null,
    selectedNodeIds: [],
    view: { panX: 0, panY: 0, zoom: 1.0 },
    pinValues: {},
    pinMeta: {},
    pinRoots: {},
    nodeNotes: {},
    warnings: [],
    autoClk: false,
    undoStack: [],
    redoStack: []
  };
}

const phProteusCircuits = {};

const PH_PR_BASE_W = 1020;
const PH_PR_BASE_H = 520;
let phProteusLibCat = 'all'; // 'all' | 'io' | 'digital' | 'analog'
let phProteusLibQuery = '';
let phProteusPresetCat = 'all'; // 'all' | 'digital' | 'analog'
let phProteusToolMode = 'select'; // 'select' | 'pan'
let phProteusWireStyle = 'ortho'; // 'ortho' (straight grid routing) | 'curve'
try {
  if (typeof localStorage !== 'undefined') {
    const savedWs = localStorage.getItem('ee_ph_proteus_wire_style');
    if (savedWs === 'ortho' || savedWs === 'curve') phProteusWireStyle = savedWs;
  }
} catch (_) {}
let phProteusSnapGrid = true; // true = 20px grid + axis lock (Shift unlocks); false = free (Shift locks)
try {
  if (typeof localStorage !== 'undefined') {
    const savedSg = localStorage.getItem('ee_ph_proteus_snap_grid');
    if (savedSg === '0' || savedSg === '1') phProteusSnapGrid = savedSg === '1';
  }
} catch (_) {}
let _phProteusClkTimer = null;
let _phProteusDrag = null;
let _phProteusWireDrag = null;
let _phProteusPan = null;
let _phProteusMarquee = null;
let _phProteusSpaceDown = false;
let _phPrShiftDown = false;
let _phPrLastPointerWorld = null;
let _phProteusClipboard = null;
let _phProteusKeyBound = false;
let _phPrPinch = null;
let _phPrUidSeq = 1;
let _phPrCancelGesture = null;
let _phPrLastWireClick = { id: null, ts: 0 };
let _phPrLastCanvasClick = { x: 0, y: 0, ts: 0 };
let _phPrLastNodeClick = { id: null, ts: 0 };
let _phPrWireTrail = [];
let _phPrWireUndoPushed = false;
let _phPrLastBendTs = 0;
let phProteusUserLibFilter = 'all'; // 'all' | 'fav'
let phProteusUserLibQuery = '';
let _phPrSaveFormOpen = false;
let _phPrRenamingLibId = null;
let _phPrDraftTimer = null;
let _phPrPendingDraftPid = null;
const _phPrPointers = new Map();

function phProteusDraftKey(pid) {
  return `ee_ph_proteus_draft_${pid}`;
}

function phProteusSaveDraftNow(projId, circuit) {
  const pid = phProteusActiveId(projId);
  const c = circuit || phProteusCircuits[pid];
  if (!c) return;
  try {
    if (typeof localStorage === 'undefined') return;
    const payload = {
      version: 1,
      presetKey: c.presetKey || 'custom',
      nodes: c.nodes.map(n => {
        const stCopy = JSON.parse(JSON.stringify(n.state || {}));
        delete stCopy._extPullUp;
        return { id: n.id, type: n.type, x: n.x, y: n.y, state: stCopy };
      }),
      wires: JSON.parse(JSON.stringify(c.wires || [])),
      view: { ...phProteusEnsureView(c) },
      savedAt: Date.now()
    };
    localStorage.setItem(phProteusDraftKey(pid), JSON.stringify(payload));
    c._hasDraft = true;
    c._draftSavedAt = payload.savedAt;
  } catch (_) {}
}

function phProteusScheduleDraftSave(projId, circuit) {
  const pid = phProteusActiveId(projId);
  const c = circuit || phProteusCircuits[pid];
  if (!c) return;
  c._hasDraft = true;
  _phPrPendingDraftPid = pid;
  if (_phPrDraftTimer !== null) clearTimeout(_phPrDraftTimer);
  _phPrDraftTimer = setTimeout(() => {
    _phPrDraftTimer = null;
    const p = _phPrPendingDraftPid;
    _phPrPendingDraftPid = null;
    if (p && phProteusCircuits[p]) phProteusSaveDraftNow(p, phProteusCircuits[p]);
  }, 250);
}

function phProteusFlushDraftSave() {
  if (_phPrDraftTimer !== null) {
    clearTimeout(_phPrDraftTimer);
    _phPrDraftTimer = null;
  }
  if (_phPrPendingDraftPid && phProteusCircuits[_phPrPendingDraftPid]) {
    phProteusSaveDraftNow(_phPrPendingDraftPid, phProteusCircuits[_phPrPendingDraftPid]);
    _phPrPendingDraftPid = null;
  }
}

function phProteusClearDraft(projId) {
  const pid = phProteusActiveId(projId);
  if (_phPrPendingDraftPid === pid) {
    if (_phPrDraftTimer !== null) clearTimeout(_phPrDraftTimer);
    _phPrDraftTimer = null;
    _phPrPendingDraftPid = null;
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const keysToClear = [phProteusDraftKey(pid)];
      if (pid === 'sandbox') {
        keysToClear.push(phProteusDraftKey('sap1_8bit'), phProteusDraftKey('analog_comp'));
      }
      keysToClear.forEach(k => {
        if (typeof localStorage.removeItem === 'function') localStorage.removeItem(k);
        else localStorage.setItem(k, '');
      });
    }
  } catch (_) {}
  if (phProteusCircuits[pid]) {
    phProteusCircuits[pid]._hasDraft = false;
    phProteusCircuits[pid]._draftSavedAt = null;
  }
}

function phProteusLoadDraft(pid) {
  try {
    if (typeof localStorage === 'undefined') return null;
    const parseDraft = (key) => {
      try {
        const raw = localStorage.getItem(key);
        if (!raw || !raw.trim()) return null;
        const p = JSON.parse(raw);
        if (!p || !Array.isArray(p.nodes) || !Array.isArray(p.wires)) return null;
        return p;
      } catch (_) {
        return null;
      }
    };
    let parsed = parseDraft(phProteusDraftKey(pid));
    if (!parsed && pid === 'sandbox') {
      const legacyCandidates = [
        parseDraft(phProteusDraftKey('sap1_8bit')),
        parseDraft(phProteusDraftKey('analog_comp'))
      ].filter(Boolean);
      legacyCandidates.sort((a, b) => (Number(b.savedAt) || 0) - (Number(a.savedAt) || 0));
      parsed = legacyCandidates[0] || null;
    }
    if (!parsed) return null;
    const { nodes, wires } = phProteusSanitizeImportedCircuit(parsed);
    const c = phProteusClonePreset(pid === 'analog_comp' ? 'ana_mul' : 'sap1_addsub');
    c.presetKey = typeof parsed.presetKey === 'string' ? parsed.presetKey : 'custom';
    c.nodes = nodes;
    c.wires = wires;
    if (parsed.view) { c.view = parsed.view; phProteusEnsureView(c); }
    c._hasDraft = true;
    c._draftSavedAt = Number(parsed.savedAt) || null;
    return c;
  } catch (_) {
    return null;
  }
}

function phProteusNextId(prefix) {
  _phPrUidSeq += 1;
  return `${prefix}${Date.now().toString(36).slice(-4)}_${_phPrUidSeq}`;
}

function phProteusBlurActiveInput() {
  if (typeof document === 'undefined' || !document.activeElement) return;
  const tag = (document.activeElement.tagName || '').toUpperCase();
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) && typeof document.activeElement.blur === 'function') {
    document.activeElement.blur();
  }
}

function phProteusCancelActiveGesture() {
  if (typeof _phPrCancelGesture === 'function') {
    const fn = _phPrCancelGesture;
    _phPrCancelGesture = null;
    try { fn(); } catch (_) {}
  }
  _phProteusDrag = null;
  _phProteusWireDrag = null;
  _phProteusPan = null;
  _phProteusMarquee = null;
}

function phProteusNotify(msg) {
  if (typeof phShowToast === 'function') phShowToast(msg);
  else if (typeof showKdbToast === 'function') showKdbToast(msg);
}

function phProteusEnsureView(c) {
  if (!c.view) c.view = { panX: 0, panY: 0, zoom: 1.0 };
  if (!Number.isFinite(c.view.panX)) c.view.panX = 0;
  if (!Number.isFinite(c.view.panY)) c.view.panY = 0;
  if (!Number.isFinite(c.view.zoom)) c.view.zoom = 1.0;
  c.view.zoom = Math.max(0.35, Math.min(2.5, c.view.zoom));
  return c.view;
}

function phProteusGetSelectedIds(c) {
  if (!c) return [];
  if (Array.isArray(c.selectedNodeIds) && c.selectedNodeIds.length) return c.selectedNodeIds;
  return c.selectedNodeId ? [c.selectedNodeId] : [];
}

function phProteusSetSelection(c, ids) {
  const validSet = new Set((c.nodes || []).map(n => n.id));
  const clean = [];
  (ids || []).forEach(id => {
    if (validSet.has(id) && !clean.includes(id)) clean.push(id);
  });
  c.selectedNodeIds = clean;
  c.selectedNodeId = clean[0] || null;
}

function phProteusStopAutoClock() {
  const wasRunning = _phProteusClkTimer !== null || Object.values(phProteusCircuits).some(c => c && c.autoClk);
  if (_phProteusClkTimer !== null) {
    clearInterval(_phProteusClkTimer);
    _phProteusClkTimer = null;
  }
  Object.values(phProteusCircuits).forEach(c => { c.autoClk = false; });
  if (wasRunning && typeof document !== 'undefined') {
    const actMount = document.getElementById('phPrActionBarMount');
    if (actMount) actMount.innerHTML = phProteusRenderActionBarHtml(phProteusGetCircuit());
  }
}

function phProteusResetSessionCache() {
  phProteusStopAutoClock();
  phProteusCancelActiveGesture();
  _phPrWireTrail = [];
  _phPrWireUndoPushed = false;
  if (typeof phProteusClosePropModal === 'function') phProteusClosePropModal();
  if (_phPrDraftTimer !== null) {
    clearTimeout(_phPrDraftTimer);
    _phPrDraftTimer = null;
  }
  _phPrPendingDraftPid = null;
  Object.keys(phProteusCircuits).forEach(k => { delete phProteusCircuits[k]; });
  try {
    if (typeof localStorage !== 'undefined') {
      [
        'ee_ph_proteus_sandbox', 'ee_ph_proteus_sap1_8bit', 'ee_ph_proteus_analog_comp',
        'ee_ph_proteus_draft_sandbox', 'ee_ph_proteus_draft_sap1_8bit', 'ee_ph_proteus_draft_analog_comp',
        'ee_ph_proteus_library_v1'
      ].forEach(k => {
        if (typeof localStorage.removeItem === 'function') localStorage.removeItem(k);
        else localStorage.setItem(k, '');
      });
    }
  } catch (_) {}
}

// ---------- Personal Circuit Library & Favorites (Local + Cloud Vault) ----------
const PH_PR_LIBRARY_KEY = 'ee_ph_proteus_library_v1';

function phProteusGetWorkspaceStateRef(createIfMissing) {
  if (typeof projectWorkspaceState !== 'undefined' && projectWorkspaceState && typeof projectWorkspaceState === 'object') {
    return projectWorkspaceState;
  }
  if (typeof window !== 'undefined') {
    if (window.projectWorkspaceState && typeof window.projectWorkspaceState === 'object') {
      return window.projectWorkspaceState;
    }
    if (createIfMissing) {
      window.projectWorkspaceState = {};
      return window.projectWorkspaceState;
    }
  }
  return null;
}

function phProteusInferCircuitTag(nodes) {
  let hasDig = false, hasAna = false;
  (nodes || []).forEach(n => {
    const m = PH_PROTEUS_MODELS[n.type];
    if (!m) return;
    if (m.kind === 'digital') hasDig = true;
    else if (m.kind === 'analog' || m.kind === 'mixed') hasAna = true;
  });
  if (hasDig && hasAna) return 'Mixed';
  if (hasAna) return 'Analog';
  return 'Digital';
}

function phProteusGetUserLibrary() {
  const ws = phProteusGetWorkspaceStateRef(false);
  let cloudItems = null, cloudTs = 0;
  if (ws && Array.isArray(ws.proteusLibrary)) {
    cloudItems = ws.proteusLibrary;
    cloudTs = Number(ws.proteusLibraryUpdatedAt) || 0;
  }
  let localItems = null, localTs = 0;
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(PH_PR_LIBRARY_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (p && Array.isArray(p.items)) {
          localItems = p.items;
          localTs = Number(p.updatedAt) || 0;
        } else if (Array.isArray(p)) {
          localItems = p;
        }
      }
    }
  } catch (_) {}

  let chosen = [];
  if (cloudItems && localItems) {
    chosen = (cloudTs >= localTs) ? cloudItems : localItems;
  } else if (cloudItems) {
    chosen = cloudItems;
  } else if (localItems) {
    chosen = localItems;
  }
  return chosen
    .filter(it => it && typeof it.id === 'string' && Array.isArray(it.nodes) && Array.isArray(it.wires))
    .map(it => JSON.parse(JSON.stringify(it)))
    .sort((a, b) => {
      const fDiff = (b.fav ? 1 : 0) - (a.fav ? 1 : 0);
      if (fDiff !== 0) return fDiff;
      return (Number(b.updatedAt) || Number(b.createdAt) || 0) - (Number(a.updatedAt) || Number(a.createdAt) || 0);
    });
}

function phProteusSyncLibraryCacheFromWorkspace() {
  const ws = phProteusGetWorkspaceStateRef(false);
  try {
    if (typeof localStorage === 'undefined') return;
    if (ws && Array.isArray(ws.proteusLibrary)) {
      const ts = Number(ws.proteusLibraryUpdatedAt) || Date.now();
      localStorage.setItem(PH_PR_LIBRARY_KEY, JSON.stringify({ items: ws.proteusLibrary, updatedAt: ts }));
    } else if (typeof localStorage.removeItem === 'function') {
      localStorage.removeItem(PH_PR_LIBRARY_KEY);
    } else {
      localStorage.setItem(PH_PR_LIBRARY_KEY, '');
    }
  } catch (_) {}
}

function phProteusPersistUserLibrary(items) {
  const clean = (Array.isArray(items) ? items : []).slice(0, 60);
  const ts = Date.now();
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PH_PR_LIBRARY_KEY, JSON.stringify({ items: clean, updatedAt: ts }));
    }
  } catch (_) {}
  const ws = phProteusGetWorkspaceStateRef(true);
  if (ws) {
    ws.proteusLibrary = JSON.parse(JSON.stringify(clean));
    ws.proteusLibraryUpdatedAt = ts;
    if (typeof phPersistState === 'function') phPersistState(false);
  }
}

function phProteusToggleSaveForm(forceState) {
  _phPrSaveFormOpen = (forceState !== undefined) ? !!forceState : !_phPrSaveFormOpen;
  const el = document.getElementById('phPrSaveLibFormMount');
  if (el) {
    el.innerHTML = phProteusRenderSaveLibFormHtml(phProteusGetCircuit());
    if (_phPrSaveFormOpen) {
      const inp = document.getElementById('phPrLibNameInput');
      if (inp && typeof inp.focus === 'function') { inp.focus(); inp.select?.(); }
    }
  }
}

function phProteusSaveToLibrary(customName, isFav, overwriteId) {
  const c = phProteusGetCircuit();
  if (!c.nodes || c.nodes.length === 0) {
    phProteusNotify('Bảng mạch đang trống — hãy thêm linh kiện trước khi lưu vào Thư viện!');
    return null;
  }
  const list = phProteusGetUserLibrary();
  const now = Date.now();
  const cleanNodes = c.nodes.map(n => {
    const stCopy = JSON.parse(JSON.stringify(n.state || {}));
    delete stCopy._extPullUp;
    return { id: n.id, type: n.type, x: n.x, y: n.y, state: stCopy };
  });
  const cleanWires = JSON.parse(JSON.stringify(c.wires || []));
  const icCount = cleanNodes.filter(n => n.type !== 'JUNCTION').length;
  const tag = phProteusInferCircuitTag(cleanNodes);

  let entry = null;
  if (overwriteId) {
    const idx = list.findIndex(x => x.id === overwriteId);
    if (idx >= 0) {
      entry = {
        ...list[idx],
        name: (customName && String(customName).trim()) ? String(customName).trim().slice(0, 80) : list[idx].name,
        fav: isFav !== undefined ? !!isFav : !!list[idx].fav,
        tag,
        nodes: cleanNodes,
        wires: cleanWires,
        view: { ...phProteusEnsureView(c) },
        nodeCount: icCount,
        wireCount: cleanWires.length,
        updatedAt: now
      };
      list[idx] = entry;
    }
  }
  if (!entry) {
    const rawName = (customName !== undefined && customName !== null) ? String(customName).trim() : '';
    const name = (rawName || `Mạch của tôi #${list.length + 1}`).slice(0, 80);
    entry = {
      id: phProteusNextId('lib_'),
      name,
      fav: isFav !== undefined ? !!isFav : true,
      tag,
      nodes: cleanNodes,
      wires: cleanWires,
      view: { ...phProteusEnsureView(c) },
      nodeCount: icCount,
      wireCount: cleanWires.length,
      createdAt: now,
      updatedAt: now
    };
    list.unshift(entry);
  }
  c.activeLibId = entry.id;
  c.presetKey = `lib:${entry.id}`;
  _phPrSaveFormOpen = false;
  phProteusPersistUserLibrary(list);
  phProteusRefreshUserLibraryMount();
  const formEl = document.getElementById('phPrSaveLibFormMount');
  if (formEl) formEl.innerHTML = '';
  phProteusNotify(`${entry.fav ? '⭐' : '💾'} Đã lưu "${entry.name}" vào Thư viện (Local + Cloud Vault)!`);
  return entry;
}

function phProteusSubmitSaveForm(ev) {
  if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
  const inp = document.getElementById('phPrLibNameInput');
  const favChk = document.getElementById('phPrLibFavCheck');
  const name = inp ? inp.value.trim() : '';
  const isFav = favChk ? !!favChk.checked : true;
  phProteusSaveToLibrary(name, isFav, null);
}

function phProteusLoadFromLibrary(libId) {
  const list = phProteusGetUserLibrary();
  const item = list.find(x => x.id === libId);
  if (!item) return;
  const c = phProteusGetCircuit();
  phProteusStopAutoClock();
  _phPrWireTrail = [];
  _phPrWireUndoPushed = false;
  phProteusPushUndo(c);
  const { nodes: cleanNodes, wires: cleanWires } = phProteusSanitizeImportedCircuit(item);
  c.nodes = cleanNodes;
  c.wires = cleanWires;
  c.selectedPin = null;
  c.selectedWireId = null;
  c.pinMeta = {};
  phProteusSetSelection(c, []);
  c.activeLibId = item.id;
  c.presetKey = `lib:${item.id}`;
  if (item.view) { c.view = { ...item.view }; phProteusEnsureView(c); }
  phProteusApplyViewBox(c);
  phProteusScheduleDraftSave(null, c);
  phProteusRefreshLive(false);
  phProteusRefreshUserLibraryMount();
  phProteusNotify(`📂 Đã mở mạch "${item.name}" (${cleanNodes.filter(n => n.type !== 'JUNCTION').length} khối, ${cleanWires.length} dây)!`);
}

function phProteusAppendFromLibrary(libId) {
  const list = phProteusGetUserLibrary();
  const item = list.find(x => x.id === libId);
  if (!item) return;
  const c = phProteusGetCircuit();
  if (_phPrWireTrail.length > 0 || c.selectedPin) phProteusCancelWireHold();
  const { nodes: cleanNodes, wires: cleanWires } = phProteusSanitizeImportedCircuit(item);
  let maxRight = 40;
  c.nodes.forEach(n => {
    const m = PH_PROTEUS_MODELS[n.type] || { w: 120 };
    maxRight = Math.max(maxRight, n.x + m.w);
  });
  let minX = Infinity, minY = Infinity;
  cleanNodes.forEach(n => { minX = Math.min(minX, n.x); minY = Math.min(minY, n.y); });
  const offX = c.nodes.length ? Math.round((maxRight + 60 - (Number.isFinite(minX) ? minX : 0)) / PH_PR_GRID) * PH_PR_GRID : 0;
  const offY = c.nodes.length ? Math.round((40 - (Number.isFinite(minY) ? minY : 0)) / PH_PR_GRID) * PH_PR_GRID : 0;
  c.selectedWireId = null;
  c.selectedPin = null;
  phProteusInsertBlock(c, { nodes: cleanNodes, wires: cleanWires }, offX, offY);
  phProteusFitView(c);
  phProteusScheduleDraftSave(null, c);
  phProteusRefreshLive(false);
  phProteusNotify(`+ Đã ghép cụm mạch "${item.name}" vào bảng đang mở!`);
}

function phProteusExportLibrarySlot(libId) {
  const list = phProteusGetUserLibrary();
  const item = list.find(x => x.id === libId);
  if (!item) return null;
  const payload = JSON.stringify({
    version: 1,
    name: item.name,
    tag: item.tag || phProteusInferCircuitTag(item.nodes),
    nodes: item.nodes,
    wires: item.wires,
    view: item.view || { panX: 0, panY: 0, zoom: 1.0 }
  }, null, 2);
  const safeSlug = String(item.name || 'circuit')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'circuit';
  const fileName = `mini_proteus_${safeSlug}.json`;
  try {
    if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof document !== 'undefined') {
      const blob = new Blob([payload], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_) {} }, 1000);
      phProteusNotify(`⬇ Đã xuất file ${fileName}!`);
      return payload;
    }
  } catch (_) {}
  if (typeof navigator !== 'undefined' && navigator?.clipboard?.writeText) {
    navigator.clipboard.writeText(payload).then(() => phProteusNotify(`📋 Đã copy JSON "${item.name}" vào Clipboard!`));
  }
  return payload;
}

function phProteusToggleFavLibrary(libId) {
  const list = phProteusGetUserLibrary();
  const idx = list.findIndex(x => x.id === libId);
  if (idx < 0) return;
  list[idx].fav = !list[idx].fav;
  list[idx].updatedAt = Date.now();
  phProteusPersistUserLibrary(list);
  phProteusRefreshUserLibraryMount();
}

function phProteusUpdateLibrarySlot(libId, skipConfirm) {
  const list = phProteusGetUserLibrary();
  const item = list.find(x => x.id === libId);
  if (!item) return;
  if (!skipConfirm && typeof confirm === 'function' && !confirm(`Ghi đè mạch "${item.name}" bằng bảng mạch đang vẽ?`)) return;
  phProteusSaveToLibrary(item.name, item.fav, libId);
}

function phProteusStartRenameLibrary(libId) {
  _phPrRenamingLibId = libId || null;
  phProteusRefreshUserLibraryMount();
  if (libId) {
    const inp = document.getElementById('phPrLibRenameInput');
    if (inp && typeof inp.focus === 'function') { inp.focus(); inp.select?.(); }
  }
}

function phProteusConfirmRenameLibrary(libId) {
  const inp = document.getElementById('phPrLibRenameInput');
  const nextName = inp ? inp.value.trim() : '';
  _phPrRenamingLibId = null;
  if (!nextName) { phProteusRefreshUserLibraryMount(); return; }
  const list = phProteusGetUserLibrary();
  const idx = list.findIndex(x => x.id === libId);
  if (idx >= 0) {
    list[idx].name = nextName.slice(0, 80);
    list[idx].updatedAt = Date.now();
    phProteusPersistUserLibrary(list);
    phProteusNotify(`✏ Đã đổi tên thành "${list[idx].name}"!`);
  }
  phProteusRefreshUserLibraryMount();
}

function phProteusDeleteLibrarySlot(libId, skipConfirm) {
  const list = phProteusGetUserLibrary();
  const item = list.find(x => x.id === libId);
  if (!item) return;
  if (!skipConfirm && typeof confirm === 'function' && !confirm(`Xóa mạch "${item.name}" khỏi Thư viện (Local + Cloud Vault)?`)) return;
  const next = list.filter(x => x.id !== libId);
  const c = phProteusGetCircuit();
  if (c.activeLibId === libId) c.activeLibId = null;
  phProteusPersistUserLibrary(next);
  phProteusRefreshUserLibraryMount();
  phProteusNotify(`🗑 Đã xóa "${item.name}" khỏi Thư viện!`);
}

function phProteusSetUserLibFilter(filter, query) {
  if (filter !== undefined && filter !== null) phProteusUserLibFilter = filter;
  if (query !== undefined && query !== null) phProteusUserLibQuery = query;
  if (query !== undefined && query !== null) {
    const cardsEl = document.getElementById('phPrMyLibraryCardsMount');
    if (cardsEl) {
      cardsEl.innerHTML = phProteusRenderUserLibraryCardsHtml(phProteusGetCircuit());
      return;
    }
  }
  phProteusRefreshUserLibraryMount();
}

function phProteusRefreshUserLibraryMount() {
  const el = document.getElementById('phPrMyLibraryMount');
  if (el) el.innerHTML = phProteusRenderUserLibraryHtml(phProteusGetCircuit());
}

function phProteusRenderSaveLibFormHtml(c) {
  if (!_phPrSaveFormOpen) return '';
  const list = phProteusGetUserLibrary();
  const activeItem = c.activeLibId ? list.find(x => x.id === c.activeLibId) : null;
  const preObj = c.presetKey && PH_PROTEUS_PRESETS[c.presetKey] ? PH_PROTEUS_PRESETS[c.presetKey] : null;
  const defaultName = activeItem ? activeItem.name : preObj ? preObj.name.replace(/^\d+\.\s*/, '') : `Setup mạch #${list.length + 1}`;
  return `
    <form onsubmit="phProteusSubmitSaveForm(event)" class="px-3 py-2.5 rounded-xl bg-amber-950/30 border border-amber-400/50 flex flex-wrap items-center gap-2 text-xs">
      <span class="font-bold text-amber-300 shrink-0">⭐ Lưu setup vào Thư viện:</span>
      <input id="phPrLibNameInput" type="text" value="${phPrEsc(defaultName)}" maxlength="80" placeholder="Đặt tên mạch (vd: Đếm 74LS90 + 74LS47)..."
        class="flex-1 min-w-[180px] bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-white focus:outline-none focus:border-amber-400">
      <label class="inline-flex items-center gap-1.5 text-amber-200 cursor-pointer select-none">
        <input id="phPrLibFavCheck" type="checkbox" checked class="accent-amber-400">
        <span>Ghim ⭐ Fav</span>
      </label>
      <button type="submit" class="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold">Lưu mới</button>
      ${activeItem ? `<button type="button" onclick="phProteusSaveToLibrary(document.getElementById('phPrLibNameInput')?.value, document.getElementById('phPrLibFavCheck')?.checked, '${phPrEsc(activeItem.id)}')" class="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold" title="Cập nhật đè vào mục đang mở">↻ Cập nhật "${phPrEsc(activeItem.name.slice(0, 22))}"</button>` : ''}
      <button type="button" onclick="phProteusToggleSaveForm(false)" class="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300">Hủy</button>
    </form>
  `;
}

function phProteusRenderUserLibraryCardsHtml(c, preloadedAll) {
  const all = Array.isArray(preloadedAll) ? preloadedAll : phProteusGetUserLibrary();
  const q = phProteusUserLibQuery.trim().toLowerCase();
  const filtered = all.filter(it => {
    if (phProteusUserLibFilter === 'fav' && !it.fav) return false;
    if (q && !`${it.name} ${it.tag || ''}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const fmtDate = (ts) => {
    if (!ts) return '';
    try {
      const d = new Date(ts);
      return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    } catch (_) { return ''; }
  };
  if (filtered.length === 0) {
    return `
      <div class="px-3 py-3 rounded-xl bg-slate-950/70 border border-dashed border-slate-800 text-[11px] text-slate-400 text-center">
        ${all.length === 0
          ? 'Chưa có mạch cá nhân nào trong Thư viện. Lắp mạch xong bấm <b class="text-amber-300">+ Lưu mạch hiện tại</b> để cất vào mục Yêu thích (tự đồng bộ giữa máy tính &amp; điện thoại)!'
          : 'Không có mạch nào khớp bộ lọc hiện tại.'}
      </div>
    `;
  }
  return `
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
      ${filtered.map(it => {
        const isActive = c.activeLibId === it.id;
        const isRenaming = _phPrRenamingLibId === it.id;
        const tagCol = it.tag === 'Analog' ? 'text-violet-300 bg-violet-950/60 border-violet-500/30'
          : it.tag === 'Mixed' ? 'text-cyan-300 bg-cyan-950/60 border-cyan-500/30'
            : 'text-sky-300 bg-sky-950/60 border-sky-500/30';
        return `
          <div class="flex flex-col gap-1.5 rounded-xl border p-2.5 transition ${isActive ? 'bg-amber-950/25 border-amber-400/70' : 'bg-slate-950/85 border-slate-800 hover:border-slate-600'}">
            <div class="flex items-start gap-1.5">
              <button type="button" onclick="phProteusToggleFavLibrary('${phPrEsc(it.id)}')" class="text-sm leading-none mt-0.5 transition hover:scale-110 ${it.fav ? 'text-amber-400' : 'text-slate-600 hover:text-amber-300'}" title="${it.fav ? 'Bỏ ghim Yêu thích' : 'Ghim vào Yêu thích (Fav)'}">${it.fav ? '★' : '☆'}</button>
              ${isRenaming ? `
                <div class="flex-1 flex items-center gap-1">
                  <input id="phPrLibRenameInput" type="text" value="${phPrEsc(it.name)}" maxlength="80" onkeydown="if(event.key==='Enter'){event.preventDefault();phProteusConfirmRenameLibrary('${phPrEsc(it.id)}')}else if(event.key==='Escape'){phProteusStartRenameLibrary(null)}"
                    class="flex-1 bg-slate-900 border border-amber-400 rounded px-1.5 py-0.5 text-[11px] text-white focus:outline-none">
                  <button type="button" onclick="phProteusConfirmRenameLibrary('${phPrEsc(it.id)}')" class="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold">✓</button>
                  <button type="button" onclick="phProteusStartRenameLibrary(null)" class="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px]">✕</button>
                </div>
              ` : `
                <button type="button" onclick="phProteusLoadFromLibrary('${phPrEsc(it.id)}')" class="flex-1 text-left min-w-0" title="Bấm để mở mạch này lên bảng">
                  <div class="text-xs font-bold ${isActive ? 'text-amber-200' : 'text-slate-100 hover:text-white'} truncate">${phPrEsc(it.name)}</div>
                  <div class="text-[10px] text-slate-400 font-mono flex items-center gap-1.5 mt-0.5">
                    <span class="px-1 rounded border ${tagCol}">${phPrEsc(it.tag || 'Digital')}</span>
                    <span>${it.nodeCount ?? it.nodes.length} khối • ${it.wireCount ?? it.wires.length} dây</span>
                    ${it.updatedAt ? `<span class="text-slate-500">• ${fmtDate(it.updatedAt)}</span>` : ''}
                  </div>
                </button>
              `}
            </div>
            <div class="flex items-center gap-1 pt-1 border-t border-slate-800/80 text-[10px]">
              <button type="button" onclick="phProteusLoadFromLibrary('${phPrEsc(it.id)}')" class="px-2 py-0.5 rounded bg-sky-600/25 hover:bg-sky-600/40 text-sky-200 border border-sky-500/40 font-bold">Mở</button>
              <button type="button" onclick="phProteusAppendFromLibrary('${phPrEsc(it.id)}')" class="px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 font-bold" title="Ghép thêm cụm mạch này vào bảng hiện tại">+ Ghép</button>
              <button type="button" onclick="phProteusUpdateLibrarySlot('${phPrEsc(it.id)}')" class="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700" title="Ghi đè bằng mạch đang vẽ">↻ Lưu đè</button>
              <button type="button" onclick="phProteusStartRenameLibrary('${phPrEsc(it.id)}')" class="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 ml-auto" title="Đổi tên">✏</button>
              <button type="button" onclick="phProteusExportLibrarySlot('${phPrEsc(it.id)}')" class="px-1.5 py-0.5 rounded bg-emerald-950/60 hover:bg-emerald-700 text-emerald-300 hover:text-white border border-emerald-500/30" title="Xuất / tải riêng mạch này thành file .json">⬇</button>
              <button type="button" onclick="phProteusDeleteLibrarySlot('${phPrEsc(it.id)}')" class="px-1.5 py-0.5 rounded bg-rose-950/70 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30" title="Xóa khỏi thư viện">🗑</button>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function phProteusRenderUserLibraryHtml(c) {
  const all = phProteusGetUserLibrary();
  const favCount = all.filter(x => x.fav).length;

  return `
    <div class="bg-slate-900 border border-amber-500/30 rounded-2xl p-3.5 flex flex-col gap-2.5">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="text-xs font-bold text-amber-200">⭐ Thư Viện Mạch Của Tôi &amp; Fav (Đồng bộ Cloud Vault)</span>
          <span class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-950/60 border border-amber-500/30 text-amber-300">${all.length} đã lưu • ${favCount} Fav</span>
        </div>
        <div class="flex items-center gap-1.5 flex-wrap">
          <div class="inline-flex rounded-lg bg-slate-950 border border-slate-700 p-0.5 text-[11px]">
            <button type="button" onclick="phProteusSetUserLibFilter('all')" class="px-2 py-0.5 rounded font-semibold ${phProteusUserLibFilter === 'all' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-white'}">Tất cả (${all.length})</button>
            <button type="button" onclick="phProteusSetUserLibFilter('fav')" class="px-2 py-0.5 rounded font-semibold ${phProteusUserLibFilter === 'fav' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-white'}">⭐ Yêu thích (${favCount})</button>
          </div>
          ${all.length > 0 ? `<input id="phPrUserLibSearch" type="text" value="${phPrEsc(phProteusUserLibQuery)}" oninput="phProteusSetUserLibFilter(null,this.value)" placeholder="Lọc mạch đã lưu..." class="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-400 w-36">` : ''}
          <button type="button" onclick="phProteusToggleSaveForm(true)" class="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px]">+ Lưu mạch hiện tại</button>
        </div>
      </div>
      <div id="phPrMyLibraryCardsMount">${phProteusRenderUserLibraryCardsHtml(c, all)}</div>
    </div>
  `;
}

function phProteusActiveId(projId) {
  return projId || 'sandbox';
}

function phProteusGetCircuit(projId) {
  const pid = phProteusActiveId(projId);
  if (!phProteusCircuits[pid]) {
    phProteusCircuits[pid] = phProteusLoadDraft(pid) || phProteusClonePreset(pid === 'analog_comp' ? 'ana_mul' : 'sap1_addsub');
  }
  return phProteusCircuits[pid];
}

function phProteusPushUndo(c) {
  if (!c) return;
  if (!Array.isArray(c.undoStack)) c.undoStack = [];
  c.undoStack.push(JSON.stringify({ nodes: c.nodes, wires: c.wires, presetKey: c.presetKey }));
  if (c.undoStack.length > 25) c.undoStack.shift();
  c.redoStack = [];
}

function phProteusGetLiveSvg(svg) {
  if (svg && svg.isConnected !== false) return svg;
  return typeof document !== 'undefined' ? document.getElementById('phProteusSvg') : svg;
}

function phProteusGetSvgMetrics(svg, c) {
  const liveSvg = phProteusGetLiveSvg(svg);
  const rawRect = liveSvg && typeof liveSvg.getBoundingClientRect === 'function'
    ? liveSvg.getBoundingClientRect()
    : null;
  const hasRect = rawRect && Number(rawRect.width) > 0 && Number(rawRect.height) > 0;
  const rect = hasRect
    ? rawRect
    : { left: 0, top: 0, width: PH_PR_BASE_W, height: PH_PR_BASE_H };
  const v = phProteusEnsureView(c);
  const vw = PH_PR_BASE_W / v.zoom;
  const vh = PH_PR_BASE_H / v.zoom;
  const rw = Math.max(1, Number(rect.width) || PH_PR_BASE_W);
  const rh = Math.max(1, Number(rect.height) || PH_PR_BASE_H);
  const scale = Math.min(rw / vw, rh / vh);
  const offX = (rw - vw * scale) / 2;
  const offY = (rh - vh * scale) / 2;
  return { rect, v, vw, vh, scale, offX, offY, svg: liveSvg };
}

function phProteusClientToWorld(svg, c, clientX, clientY) {
  const { rect, v, vw, vh, scale, offX, offY } = phProteusGetSvgMetrics(svg, c);
  const x = v.panX + (clientX - rect.left - offX) / Math.max(0.0001, scale);
  const y = v.panY + (clientY - rect.top - offY) / Math.max(0.0001, scale);
  return { x, y, vw, vh, rect, scale };
}

function phProteusApplyViewBox(c) {
  const v = phProteusEnsureView(c);
  const vw = PH_PR_BASE_W / v.zoom;
  const vh = PH_PR_BASE_H / v.zoom;
  const svg = document.getElementById('phProteusSvg');
  if (svg && typeof svg.setAttribute === 'function') {
    svg.setAttribute('viewBox', `${v.panX.toFixed(1)} ${v.panY.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}`);
  }
  const bg = document.getElementById('phPrInfiniteBg');
  const grid = document.getElementById('phPrInfiniteGrid');
  const bx = Math.floor((v.panX - vw) / 20) * 20;
  const by = Math.floor((v.panY - vh) / 20) * 20;
  const bw = Math.ceil(vw * 3);
  const bh = Math.ceil(vh * 3);
  [bg, grid].forEach(el => {
    if (el && typeof el.setAttribute === 'function') {
      el.setAttribute('x', bx);
      el.setAttribute('y', by);
      el.setAttribute('width', bw);
      el.setAttribute('height', bh);
    }
  });
  const badge = document.getElementById('phPrZoomBadge');
  if (badge) badge.textContent = `${Math.round(v.zoom * 100)}%`;
}

function phProteusZoomAt(factor, clientX, clientY) {
  const c = phProteusGetCircuit();
  const v = phProteusEnsureView(c);
  const svg = document.getElementById('phProteusSvg');
  const oldZoom = v.zoom;
  const newZoom = Math.max(0.35, Math.min(2.5, Math.round(oldZoom * factor * 100) / 100));
  if (Math.abs(newZoom - oldZoom) < 0.001) return;

  const hasCursor = typeof clientX === 'number' && typeof clientY === 'number' && svg && typeof svg.getBoundingClientRect === 'function';
  if (hasCursor) {
    const before = phProteusClientToWorld(svg, c, clientX, clientY);
    v.zoom = newZoom;
    const after = phProteusClientToWorld(svg, c, clientX, clientY);
    v.panX += (before.x - after.x);
    v.panY += (before.y - after.y);
  } else {
    const oldW = PH_PR_BASE_W / oldZoom;
    const oldH = PH_PR_BASE_H / oldZoom;
    const newW = PH_PR_BASE_W / newZoom;
    const newH = PH_PR_BASE_H / newZoom;
    v.panX += (oldW - newW) / 2;
    v.panY += (oldH - newH) / 2;
    v.zoom = newZoom;
  }
  phProteusApplyViewBox(c);
}

function phProteusResetZoom100() {
  const c = phProteusGetCircuit();
  const v = phProteusEnsureView(c);
  if (Math.abs(v.zoom - 1.0) > 0.001) {
    phProteusZoomAt(1.0 / v.zoom);
  } else {
    phProteusApplyViewBox(c);
  }
}

function phProteusFitView(circuit) {
  const c = circuit || phProteusGetCircuit();
  const v = phProteusEnsureView(c);
  if (!c.nodes || c.nodes.length === 0) {
    v.panX = 0; v.panY = 0; v.zoom = 1.0;
    phProteusApplyViewBox(c);
    return;
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  c.nodes.forEach(n => {
    const m = PH_PROTEUS_MODELS[n.type] || { w: 120, h: 80 };
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.x + m.w > maxX) maxX = n.x + m.w;
    if (n.y + m.h + 18 > maxY) maxY = n.y + m.h + 18;
  });
  const pad = 55;
  const contentW = Math.max(200, (maxX - minX) + pad * 2);
  const contentH = Math.max(150, (maxY - minY) + pad * 2);
  v.zoom = Math.max(0.4, Math.min(1.25, Math.min(PH_PR_BASE_W / contentW, PH_PR_BASE_H / contentH)));
  const vw = PH_PR_BASE_W / v.zoom;
  const vh = PH_PR_BASE_H / v.zoom;
  v.panX = (minX + maxX) / 2 - vw / 2;
  v.panY = (minY + maxY) / 2 - vh / 2;
  phProteusApplyViewBox(c);
}

function phProteusSetToolMode(mode) {
  phProteusToolMode = mode === 'pan' ? 'pan' : 'select';
  phProteusRefreshLive(true, true);
}

function phProteusToggleWireStyle(style) {
  phProteusWireStyle = style ? (style === 'ortho' ? 'ortho' : 'curve') : (phProteusWireStyle === 'ortho' ? 'curve' : 'ortho');
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem('ee_ph_proteus_wire_style', phProteusWireStyle);
  } catch (_) {}
  phProteusRefreshLive(true, true);
}

function phProteusToggleGridSnap(enabled) {
  phProteusSnapGrid = (typeof enabled === 'boolean') ? enabled : !phProteusSnapGrid;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem('ee_ph_proteus_snap_grid', phProteusSnapGrid ? '1' : '0');
  } catch (_) {}
  const c = phProteusGetCircuit();
  phProteusRefreshLive(true, true);
  if (c && c.selectedPin && _phPrLastPointerWorld) {
    phProteusUpdatePreviewWireAt(c, _phPrLastPointerWorld, phProteusIsFreeMode(_phPrShiftDown));
  }
}

function phProteusSelectInRect(c, x1, y1, x2, y2, additive) {
  const rx1 = Math.min(x1, x2), ry1 = Math.min(y1, y2);
  const rx2 = Math.max(x1, x2), ry2 = Math.max(y1, y2);
  const hit = [];
  c.nodes.forEach(n => {
    const m = PH_PROTEUS_MODELS[n.type] || { w: 120, h: 80 };
    const nx1 = n.x, ny1 = n.y, nx2 = n.x + m.w, ny2 = n.y + m.h;
    if (nx1 <= rx2 && nx2 >= rx1 && ny1 <= ry2 && ny2 >= ry1) hit.push(n.id);
  });
  if (additive) {
    const merged = [...phProteusGetSelectedIds(c), ...hit];
    phProteusSetSelection(c, merged);
  } else {
    phProteusSetSelection(c, hit);
  }
  return phProteusGetSelectedIds(c);
}

function phProteusBindKeyboardOnce() {
  if (_phProteusKeyBound || typeof document === 'undefined') return;
  _phProteusKeyBound = true;
  document.addEventListener('keydown', (e) => {
    const protView = document.getElementById('proteusAppView');
    const inStandalone = (typeof blCurrentApp !== 'undefined' && blCurrentApp === 'proteus')
      && (!protView || !protView.classList || !protView.classList.contains('hidden'));
    const projView = document.getElementById('projectsAppView');
    const inLegacySim = (typeof blCurrentApp !== 'undefined' && blCurrentApp === 'projects')
      && typeof phSubTab !== 'undefined' && phSubTab === 'sim'
      && typeof phSimSubMode !== 'undefined' && phSimSubMode === 'proteus'
      && (!projView || !projView.classList || !projView.classList.contains('hidden'));
    if (typeof blCurrentApp !== 'undefined' && !inStandalone && !inLegacySim) return;
    if (!document.getElementById('phProteusSvg')) return;
    const propModal = document.getElementById('phPrPropModal');
    if (propModal && !propModal.classList.contains('hidden')) {
      if (e.key === 'Escape' && typeof phProteusClosePropModal === 'function') {
        e.preventDefault();
        phProteusClosePropModal();
      }
      return;
    }
    if (typeof document.querySelector === 'function' && document.querySelector('.fixed.inset-0:not(.hidden)')) return;
    const activeTag = (document.activeElement && document.activeElement.tagName || '').toUpperCase();
    const targetTag = (e.target && e.target.tagName || '').toUpperCase();
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(activeTag) || ['INPUT', 'TEXTAREA', 'SELECT'].includes(targetTag)) return;
    const c = phProteusGetCircuit();
    const sel = phProteusGetSelectedIds(c);
    const key = e.key;
    const low = key.toLowerCase();

    if (e.key === 'Shift') {
      _phPrShiftDown = true;
      if (c.selectedPin && _phPrLastPointerWorld) {
        phProteusUpdatePreviewWireAt(c, _phPrLastPointerWorld, phProteusIsFreeMode(true));
      }
      if (_phProteusDrag && _phProteusDrag.moved && _phProteusDrag.applyAt && _phProteusDrag.lastCurPt) {
        _phProteusDrag.applyAt(_phProteusDrag.lastCurPt, true);
      }
      return;
    }

    if (e.code === 'Space' || key === ' ') {
      if (activeTag === 'BUTTON' && document.activeElement && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
      if (!_phProteusSpaceDown) {
        _phProteusSpaceDown = true;
        const svg = document.getElementById('phProteusSvg');
        if (svg) svg.style.cursor = 'grab';
      }
      e.preventDefault();
      return;
    }
    if ((key === 'Delete' || key === 'Backspace') && (sel.length > 0 || c.selectedWireId)) {
      e.preventDefault();
      if (sel.length > 0) phProteusDeleteSelectedNodes();
      else if (c.selectedWireId) phProteusDeleteWire(null, c.selectedWireId);
    } else if (key === 'Escape') {
      if (_phProteusDrag || _phProteusWireDrag || _phProteusPan || _phProteusMarquee) {
        phProteusCancelActiveGesture();
        phProteusRefreshLive(true);
      } else if (c.selectedPin || c.selectedWireId || sel.length > 0) {
        if (c.selectedPin) {
          c.selectedWireId = null;
          phProteusSetSelection(c, []);
          phProteusCancelWireHold();
        } else {
          c.selectedWireId = null;
          phProteusSetSelection(c, []);
          phProteusRefreshLive(true);
        }
      }
    } else if ((e.ctrlKey || e.metaKey) && low === 'z' && !e.shiftKey) {
      if (c.undoStack && c.undoStack.length > 0) { e.preventDefault(); phProteusToolbarAction('undo'); }
    } else if ((e.ctrlKey || e.metaKey) && (low === 'y' || (low === 'z' && e.shiftKey))) {
      if (c.redoStack && c.redoStack.length > 0) { e.preventDefault(); phProteusToolbarAction('redo'); }
    } else if ((e.ctrlKey || e.metaKey) && low === 'a') {
      e.preventDefault();
      c.selectedWireId = null;
      phProteusSetSelection(c, c.nodes.map(n => n.id));
      phProteusRefreshLive(true);
    } else if ((e.ctrlKey || e.metaKey) && low === 'd' && sel.length > 0) {
      e.preventDefault();
      phProteusDuplicateSelected();
    } else if ((e.ctrlKey || e.metaKey) && low === 'c' && sel.length > 0) {
      e.preventDefault();
      phProteusCopySelected();
    } else if ((e.ctrlKey || e.metaKey) && low === 'v' && _phProteusClipboard) {
      e.preventDefault();
      phProteusPasteClipboard();
    } else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(key) && sel.length > 0) {
      e.preventDefault();
      const freeNudge = phProteusIsFreeMode(e.shiftKey);
      const step = freeNudge ? 5 : PH_PR_GRID;
      const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0;
      const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0;
      phProteusPushUndo(c);
      sel.forEach(id => {
        const nd = c.nodes.find(n => n.id === id);
        if (nd) {
          nd.x += dx; nd.y += dy;
          if (!freeNudge) phProteusSnapNodePos(nd, false);
        }
      });
      phProteusScheduleDraftSave(null, c);
      phProteusRefreshLive(true, true);
    } else if (key === '+' || key === '=') {
      e.preventDefault();
      phProteusZoomAt(1.15);
    } else if (key === '-') {
      e.preventDefault();
      phProteusZoomAt(1 / 1.15);
    } else if (key === '0') {
      e.preventDefault();
      phProteusFitView(c);
    } else if (!e.ctrlKey && !e.metaKey && low === 'v') {
      phProteusSetToolMode('select');
    } else if (!e.ctrlKey && !e.metaKey && low === 'h') {
      phProteusSetToolMode('pan');
    } else if (!e.ctrlKey && !e.metaKey && low === 'r') {
      phProteusToggleWireStyle();
    } else if (!e.ctrlKey && !e.metaKey && low === 'g') {
      phProteusToggleGridSnap();
    }
  });
  document.addEventListener('keyup', (e) => {
    if (e.key === 'Shift') {
      _phPrShiftDown = false;
      if (document.getElementById('phProteusSvg')) {
        const c = phProteusGetCircuit();
        if (c.selectedPin && _phPrLastPointerWorld) {
          phProteusUpdatePreviewWireAt(c, _phPrLastPointerWorld, phProteusIsFreeMode(false));
        }
        if (_phProteusDrag && _phProteusDrag.moved && _phProteusDrag.applyAt && _phProteusDrag.lastCurPt) {
          _phProteusDrag.applyAt(_phProteusDrag.lastCurPt, false);
        }
      }
      return;
    }
    if (e.code === 'Space' || e.key === ' ') {
      _phProteusSpaceDown = false;
      const svg = document.getElementById('phProteusSvg');
      if (svg) svg.style.cursor = phProteusToolMode === 'pan' ? 'grab' : 'crosshair';
    }
  });
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    const clearWindowTouchPtr = (e) => {
      if (e && e.pointerType === 'touch') {
        _phPrPointers.delete(e.pointerId);
        if (_phPrPointers.size < 2) _phPrPinch = null;
      }
    };
    window.addEventListener('pointerup', clearWindowTouchPtr);
    window.addEventListener('pointercancel', clearWindowTouchPtr);
    window.addEventListener('beforeunload', phProteusFlushDraftSave);
    window.addEventListener('pagehide', phProteusFlushDraftSave);
    window.addEventListener('blur', () => {
      _phProteusSpaceDown = false;
      _phPrShiftDown = false;
      phProteusCancelActiveGesture();
      _phPrPointers.clear();
      _phPrPinch = null;
      const svg = document.getElementById('phProteusSvg');
      if (svg) svg.style.cursor = phProteusToolMode === 'pan' ? 'grab' : 'crosshair';
    });
  }
}

// ---------- Iterative Netlist Propagation Solver ----------
function phProteusSolveCircuit(circuit, clockPulse = false) {
  const keyOf = (nodeId, pinId) => `${nodeId}:${pinId}`;
  const parent = {};
  const find = (x) => {
    if (!parent[x]) parent[x] = x;
    return parent[x] === x ? x : (parent[x] = find(parent[x]));
  };
  const union = (a, b) => {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  circuit.nodes.forEach(n => {
    const m = PH_PROTEUS_MODELS[n.type];
    if (!m) return;
    if (!n.state || typeof n.state !== 'object') n.state = m.initState();
    m.pins.forEach(p => find(keyOf(n.id, p.id)));
  });
  circuit.wires.forEach(w => {
    if (!w || !w.from || !w.to) return;
    union(keyOf(w.from.nodeId, w.from.pinId), keyOf(w.to.nodeId, w.to.pinId));
  });

  // Group pins by net root
  const nets = {};
  circuit.nodes.forEach(n => {
    const m = PH_PROTEUS_MODELS[n.type];
    if (!m) return;
    m.pins.forEach(p => {
      const k = keyOf(n.id, p.id);
      const r = find(k);
      if (!nets[r]) nets[r] = [];
      const nodeRk = n.type === 'PULL_UP'
        ? phPrClamp(Number(n.state?.rk ?? 4.7), 0.1, 1000)
        : n.type === 'PULL_DOWN'
          ? phPrClamp(Number(n.state?.rk ?? 10.0), 0.1, 1000)
          : 1;
      nets[r].push({
        nodeId: n.id,
        pinId: p.id,
        dir: p.dir,
        kind: m.kind,
        isAnalogOut: phPrPinIsAnalogOut(m),
        rail: m.rail || null,
        strength: m.strength || 'strong',
        conductance: m.strength === 'weak' ? (1 / Math.max(0.1, nodeRk)) : (m.conductance || 1)
      });
    });
  });

  // Detect external weak pull-up resistors attached to open-collector comparator OUT pins (LM311 / LM393)
  circuit.nodes.forEach(n => {
    if (n.type === 'LM311' || n.type === 'LM393') {
      const outNet = nets[find(keyOf(n.id, 'OUT'))] || [];
      n.state._extPullUp = outNet.some(mem => mem.dir === 'out' && mem.rail === 'pullup');
    }
  });

  // Seed netState from previously settled circuit.pinMeta so combinational gates never glitch on Pass 0
  const netState = {};
  const prevMeta = (circuit && circuit.pinMeta && typeof circuit.pinMeta === 'object') ? circuit.pinMeta : null;
  if (prevMeta) {
    Object.entries(nets).forEach(([root, members]) => {
      let seeded = null;
      for (const mem of members) {
        if (mem.dir === 'out') {
          const pm = prevMeta[keyOf(mem.nodeId, mem.pinId)];
          if (pm && pm.state) { seeded = { ...pm }; break; }
        }
      }
      if (!seeded) {
        for (const mem of members) {
          const pm = prevMeta[keyOf(mem.nodeId, mem.pinId)];
          if (pm && pm.state) { seeded = { ...pm }; break; }
        }
      }
      if (seeded) netState[root] = seeded;
    });
  }

  const STATEFUL_RECEIVER_TYPES = new Set(['74LS14', '74LS161', '74LS173', '74LS193', '74LS195', '74LS74', '74LS76', '74LS90', '74LS373', '74LS374', '74LS595', 'CD4017', 'CD4511', '6264', 'NE555', 'SCOPE_MINI']);
  const nodeNotes = {};
  const nodeWarns = {};
  const driverVals = {};

  const runPasses = (maxPasses, isHighPulse, settleOnly = false) => {
    for (let pass = 0; pass < maxPasses; pass++) {
      const prevSnapshot = JSON.stringify(netState);

      // 1. Evaluate every node from current net values
      circuit.nodes.forEach(n => {
        const m = PH_PROTEUS_MODELS[n.type];
        if (!m) return;
        const inMap = {};
        m.pins.forEach(p => {
          if (p.dir === 'in') {
            const r = find(keyOf(n.id, p.id));
            const ns = netState[r];
            if (ns !== undefined) {
              if (ns.state === 'Z' || ns.state === 'ERR') {
                inMap[p.id] = ns.state;
              } else {
                inMap[p.id] = phPrPinExpectsAnalog(m, p) ? ns.volts : ns.logic;
              }
            }
          }
        });
        // Only pulse CLOCK_GEN / WAVE_GEN on pass 0, NE555 if TRIG & THRES unwired (astable), OR sequential ICs whose CLK pin is unwired
        const hasClkPin = m.pins.some(p => p.id === 'CLK');
        const clkPinWired = hasClkPin && (nets[find(keyOf(n.id, 'CLK'))]?.length || 0) > 1;
        const c193Unwired = n.type === '74LS193'
          && (nets[find(keyOf(n.id, 'UP'))]?.length || 0) <= 1
          && (nets[find(keyOf(n.id, 'DN'))]?.length || 0) <= 1;
        const ne555Astable = n.type === 'NE555'
          && (nets[find(keyOf(n.id, 'TRIG'))]?.length || 0) <= 1
          && (nets[find(keyOf(n.id, 'THRES'))]?.length || 0) <= 1;
        const nodeDoClk = !settleOnly && isHighPulse && pass === 0 && (n.type === 'CLOCK_GEN' || n.type === 'WAVE_GEN' || ne555Astable || c193Unwired || (hasClkPin && !clkPinWired));
        // During combinational settleOnly passes, evaluate stateful receivers on a cloned state so Pass-0 defaults never wipe registers/SRAM or trigger phantom edges
        const evalState = (settleOnly && STATEFUL_RECEIVER_TYPES.has(n.type))
          ? JSON.parse(JSON.stringify(n.state))
          : n.state;
        const res = m.eval(inMap, evalState, nodeDoClk);
        nodeNotes[n.id] = res.note || '';
        nodeWarns[n.id] = res.warn || '';
        Object.entries(res.outputs || {}).forEach(([pid, val]) => {
          driverVals[keyOf(n.id, pid)] = val;
        });
      });

      // 2. Resolve each net from its driving pins (unified voltage + strength + digital semantics)
      Object.entries(nets).forEach(([root, members]) => {
        const strongDrivers = [];
        const weakDrivers = [];
        members.forEach(mem => {
          if (mem.dir === 'out') {
            const v = driverVals[keyOf(mem.nodeId, mem.pinId)];
            if (v !== undefined && v !== 'Z') {
              const volts = mem.isAnalogOut ? phPrVolt(v, 0) : (phPrBit(v, 0) ? 5.0 : 0.0);
              const drv = {
                v,
                volts,
                isAnalogOut: mem.isAnalogOut,
                rail: mem.rail,
                strength: mem.strength || 'strong',
                conductance: mem.conductance || 1
              };
              if (drv.strength === 'weak') weakDrivers.push(drv);
              else strongDrivers.push(drv);
            }
          }
        });

        if (strongDrivers.length === 0 && weakDrivers.length === 0) {
          netState[root] = { state: 'Z', raw: 'Z', mode: 'z' };
        } else if (strongDrivers.length > 0) {
          // Strong drivers dominate weak pull-up/pull-down resistors without contention
          const allVolts = strongDrivers.map(d => d.volts);
          const spread = strongDrivers.length > 1 ? (Math.max(...allVolts) - Math.min(...allVolts)) : 0;
          if (spread > 0.5) {
            const railShort = strongDrivers.some(d => !!d.rail);
            netState[root] = { state: 'ERR', raw: 'ERR', mode: 'err', railShort };
          } else {
            const avgV = allVolts.reduce((a, b) => a + b, 0) / allVolts.length;
            const logic = avgV >= 2.4 ? 1 : 0;
            const hasVcc12 = strongDrivers.some(d => d.rail === 'vcc12');
            const hasVee12 = strongDrivers.some(d => d.rail === 'vee12');
            const hasVcc = strongDrivers.some(d => d.rail === 'vcc');
            const hasGnd = strongDrivers.some(d => d.rail === 'gnd');
            const hasNonRailAnalog = strongDrivers.some(d => d.isAnalogOut && !d.rail);
            const mode = hasVcc12 ? 'vcc12' : hasVee12 ? 'vee12' : hasVcc ? 'vcc' : hasGnd ? 'gnd' : hasNonRailAnalog ? 'analog' : 'digital';
            const raw = mode === 'digital' ? logic : avgV;
            netState[root] = { state: 'OK', volts: avgV, logic, mode, raw };
          }
        } else {
          // Only weak pull-up / pull-down drivers active: resolve via conductance-weighted divider
          const totalG = weakDrivers.reduce((acc, d) => acc + d.conductance, 0);
          const weightedV = weakDrivers.reduce((acc, d) => acc + d.volts * d.conductance, 0) / Math.max(0.0001, totalG);
          const logic = weightedV >= 2.4 ? 1 : 0;
          const allPu = weakDrivers.every(d => d.rail === 'pullup');
          const allPd = weakDrivers.every(d => d.rail === 'pulldown');
          const mode = allPu ? 'pullup' : allPd ? 'pulldown' : 'analog';
          const eqR = 1 / Math.max(0.0001, totalG);
          netState[root] = { state: 'OK', volts: weightedV, logic, mode, raw: weightedV, eqR };
        }
      });

      if (!(isHighPulse && pass === 0) && JSON.stringify(netState) === prevSnapshot) break;
    }
  };

  // Always settle combinational logic first without mutating flip-flop/SRAM state
  runPasses(6, false, true);

  if (clockPulse) {
    // Commit idle state before rising edge, then propagate clock pulse, then falling edge
    runPasses(4, false, false);
    runPasses(8, true, false);
    // Return CLOCK_GEN back to 0 (falling edge) so prevClk resets cleanly for next rising edge
    circuit.nodes.forEach(n => { if (n.type === 'CLOCK_GEN') n.state.val = 0; });
    runPasses(4, false, false);
    // Record settled Mini-Scope samples after propagation completes
    circuit.nodes.forEach(n => {
      if (n.type === 'SCOPE_MINI') {
        const ns = netState[find(keyOf(n.id, 'VIN'))];
        if (ns && ns.state === 'OK') {
          if (!Array.isArray(n.state.samples)) n.state.samples = [];
          const num = ns.volts;
          n.state.samples.push(num);
          if (n.state.samples.length > 40) n.state.samples.shift();
          n.state.last = num;
          n.state.hiZ = false;
          n.state.err = false;
          nodeNotes[n.id] = `${num >= 0 ? '+' : ''}${num.toFixed(2)}V (${n.state.samples.length}/40)`;
        }
      }
    });
  } else {
    runPasses(8, false, false);
  }

  const warnings = [];
  circuit.nodes.forEach(n => {
    if (nodeWarns[n.id]) warnings.push(`${n.type} (${n.id}): ${nodeWarns[n.id]}`);
  });

  // Map root net values, metadata & net roots back to every pin key & collect contention warnings
  const flatPins = {};
  const flatMeta = {};
  const flatRoots = {};
  let hasContention = false;
  let hasRailShort = false;
  Object.entries(nets).forEach(([root, members]) => {
    const ns = netState[root] || { state: 'Z', raw: 'Z', mode: 'z' };
    if (ns.state === 'ERR') {
      hasContention = true;
      if (ns.railShort) hasRailShort = true;
    }
    members.forEach(mem => {
      const k = keyOf(mem.nodeId, mem.pinId);
      flatPins[k] = ns.raw;
      flatMeta[k] = ns;
      flatRoots[k] = root;
    });
  });
  if (hasRailShort) {
    warnings.unshift('NGUY HIỂM NGẮN MẠCH NGUỒN (+5V / ±12V ↔ GND / SHORT CIRCUIT): Đường nguồn mạnh đang chập trực tiếp với mức áp ngược trên cùng một dây!');
  } else if (hasContention) {
    warnings.unshift('NGUY HIỂM XUNG ĐỘT BUS (SHORT CIRCUIT): Có ≥ 2 ngõ ra đang lái mức ngược nhau trên cùng một dây!');
  }

  circuit.pinValues = flatPins;
  circuit.pinMeta = flatMeta;
  circuit.pinRoots = flatRoots;
  circuit.nodeNotes = nodeNotes;
  circuit.warnings = warnings;
  return circuit;
}

function phProteusPinCoords(node, pinId) {
  if (node && node.type === 'JUNCTION') return { x: node.x + 8, y: node.y + 8 };
  const m = PH_PROTEUS_MODELS[node.type];
  if (!m) return { x: node.x, y: node.y };
  const targetPin = m.pins.find(x => x.id === pinId);
  const side = targetPin ? targetPin.side : 'L';
  const sidePins = m.pins.filter(p => p.side === side);
  const idx = sidePins.findIndex(p => p.id === pinId);
  const x = side === 'R' ? (node.x + m.w) : node.x;
  const y = idx < 0 ? (node.y + PH_PR_PIN_TOP) : (node.y + PH_PR_PIN_TOP + idx * PH_PR_GRID);
  return { x, y };
}

function phProteusWireColor(val, meta) {
  if (val === 'ERR' || meta?.state === 'ERR') return '#ef4444';
  if (val === 'Z' || val === undefined || meta?.state === 'Z') return '#f59e0b';
  if (meta?.mode === 'vcc12') return '#fb923c';
  if (meta?.mode === 'vee12') return '#c084fc';
  if (meta?.mode === 'vcc') return '#fb7185';
  if (meta?.mode === 'gnd') return '#64748b';
  if (meta?.mode === 'pullup') return '#34d399';
  if (meta?.mode === 'pulldown') return '#94a3b8';
  if (meta?.mode === 'analog') {
    const num = typeof meta.volts === 'number' ? meta.volts : phPrVolt(val, 0);
    if (Math.abs(num) >= 11.8) return '#ef4444';
    return num >= 0 ? '#38bdf8' : '#a855f7';
  }
  if (val === 1) return '#10b981';
  if (val === 0) return '#64748b';
  if (typeof val === 'number') {
    if (Math.abs(val) >= 11.8) return '#ef4444';
    return val >= 0 ? '#38bdf8' : '#a855f7';
  }
  return '#64748b';
}

function phProteusFormatVal(val, meta) {
  if (val === 'ERR' || meta?.state === 'ERR') return 'ERR! (Ngắn mạch)';
  if (val === 'Z' || val === undefined || meta?.state === 'Z') return 'Hi-Z';
  if (meta?.mode === 'vcc12') return '+12.0V (Rail+)';
  if (meta?.mode === 'vee12') return '-12.0V (Rail-)';
  if (meta?.mode === 'vcc') return '+5.0V (VCC)';
  if (meta?.mode === 'gnd') return '0.0V (GND)';
  if (meta?.mode === 'pullup') {
    const r = Number.isFinite(meta.eqR) ? meta.eqR : 4.7;
    return `+5.0V (Pull-up ${phPrFmtRk(r)}kΩ)`;
  }
  if (meta?.mode === 'pulldown') {
    const r = Number.isFinite(meta.eqR) ? meta.eqR : 10.0;
    return `0.0V (Pull-down ${phPrFmtRk(r)}kΩ)`;
  }
  if (meta?.mode === 'analog') {
    const num = typeof meta.volts === 'number' ? meta.volts : phPrVolt(val, 0);
    return `${num >= 0 ? '+' : ''}${num.toFixed(2)}V`;
  }
  if (val === 1) return '1 (+5V)';
  if (val === 0) return '0 (0V)';
  if (typeof val === 'number') return `${val >= 0 ? '+' : ''}${val.toFixed(1)}V`;
  return String(val);
}

// ---------- Proteus UI Actions ----------
function phProteusLoadPreset(key) {
  phProteusStopAutoClock();
  _phPrWireTrail = [];
  _phPrWireUndoPushed = false;
  const pid = phProteusActiveId();
  const prev = phProteusGetCircuit(pid);
  const next = phProteusClonePreset(key);
  next.undoStack = Array.isArray(prev.undoStack) ? prev.undoStack.slice(-19) : [];
  next.undoStack.push(JSON.stringify({ nodes: prev.nodes, wires: prev.wires, presetKey: prev.presetKey }));
  phProteusCircuits[pid] = next;
  phProteusClearDraft(pid);
  phProteusRefreshSandbox();
}

function phProteusAppendPreset(key) {
  const pre = PH_PROTEUS_PRESETS[key];
  if (!pre) return;
  const c = phProteusGetCircuit();
  if (_phPrWireTrail.length > 0 || c.selectedPin) phProteusCancelWireHold();
  phProteusPushUndo(c);
  const stamp = Date.now().toString(36).slice(-4) + c.nodes.length;
  let existMaxX = 0;
  let existMinY = 40;
  if (c.nodes.length > 0) {
    existMaxX = -Infinity;
    existMinY = Infinity;
    c.nodes.forEach(n => {
      const m = PH_PROTEUS_MODELS[n.type] || { w: 120, h: 80 };
      if (n.x + m.w > existMaxX) existMaxX = n.x + m.w;
      if (n.y < existMinY) existMinY = n.y;
    });
  }
  let preMinX = Infinity;
  let preMinY = Infinity;
  pre.nodes.forEach(n => {
    if (n.x < preMinX) preMinX = n.x;
    if (n.y < preMinY) preMinY = n.y;
  });
  const baseX = c.nodes.length ? Math.round((existMaxX + 80) / PH_PR_GRID) * PH_PR_GRID : Math.round(preMinX / PH_PR_GRID) * PH_PR_GRID;
  const baseY = c.nodes.length ? Math.round(existMinY / PH_PR_GRID) * PH_PR_GRID : Math.round(preMinY / PH_PR_GRID) * PH_PR_GRID;
  const idMap = {};
  const newIds = [];
  pre.nodes.forEach((n) => {
    const newId = phProteusNextId(`${n.id}_`);
    idMap[n.id] = newId;
    newIds.push(newId);
    const cloned = {
      id: newId,
      type: n.type,
      x: baseX + (n.x - preMinX),
      y: baseY + (n.y - preMinY),
      state: JSON.parse(JSON.stringify(n.state || {}))
    };
    c.nodes.push(phProteusSnapNodePos(cloned, false));
  });
  pre.wires.forEach((w) => {
    c.wires.push({
      id: phProteusNextId('w_'),
      from: { nodeId: idMap[w.from.nodeId] || w.from.nodeId, pinId: w.from.pinId },
      to: { nodeId: idMap[w.to.nodeId] || w.to.nodeId, pinId: w.to.pinId }
    });
  });
  phProteusSetSelection(c, newIds);
  c.selectedWireId = null;
  c.selectedPin = null;
  c.presetKey = 'custom';
  phProteusFitView(c);
  phProteusScheduleDraftSave(null, c);
  phProteusRefreshSandbox();
}

function phProteusAddNode(type, silent) {
  const pid = phProteusActiveId();
  const c = phProteusGetCircuit(pid);
  const m = PH_PROTEUS_MODELS[type];
  if (!m) return;
  if (_phPrWireTrail.length > 0 || c.selectedPin) phProteusCancelWireHold();
  phProteusPushUndo(c);
  const id = phProteusNextId('u');
  const v = phProteusEnsureView(c);
  const vw = PH_PR_BASE_W / v.zoom;
  const vh = PH_PR_BASE_H / v.zoom;
  const pad = 40;
  const spanX = Math.max(20, Math.min(240, vw - m.w - pad * 2));
  const spanY = Math.max(20, Math.min(160, vh - m.h - pad * 2));
  const minX = v.panX + pad;
  const maxX = v.panX + Math.max(pad, vw - m.w - pad);
  const minY = v.panY + pad;
  const maxY = v.panY + Math.max(pad, vh - m.h - pad);
  const baseX = v.panX + Math.max(pad, vw * 0.22);
  const baseY = v.panY + Math.max(pad, vh * 0.22);
  let x = Math.round(Math.max(minX, Math.min(maxX, baseX + ((c.nodes.length * 40) % spanX))) / PH_PR_GRID) * PH_PR_GRID;
  let y = Math.round(Math.max(minY, Math.min(maxY, baseY + ((c.nodes.length * 40) % spanY))) / PH_PR_GRID) * PH_PR_GRID;
  for (let tries = 0; tries < 12; tries++) {
    const collides = c.nodes.some(nd => Math.abs(nd.x - x) < 20 && Math.abs(nd.y - y) < 20);
    if (!collides) break;
    x = Math.round((minX + ((x - minX + 40) % Math.max(40, maxX - minX + 20))) / PH_PR_GRID) * PH_PR_GRID;
    y = Math.round((minY + ((y - minY + 40) % Math.max(40, maxY - minY + 20))) / PH_PR_GRID) * PH_PR_GRID;
  }
  const newNode = phProteusSnapNodePos({ id, type, x, y, state: m.initState() }, false);
  c.nodes.push(newNode);
  c.selectedWireId = null;
  phProteusSetSelection(c, [id]);
  c.presetKey = 'custom';
  phProteusScheduleDraftSave(pid, c);
  if (!silent) phProteusRefreshLive(false);
}

function phProteusDeleteNodeById(ev, nodeId) {
  if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
  const c = phProteusGetCircuit();
  if (!nodeId || !c.nodes.some(n => n.id === nodeId)) return;
  if (_phPrWireTrail.length > 0 || c.selectedPin) phProteusCancelWireHold();
  phProteusPushUndo(c);
  const candIds = new Set();
  c.nodes = c.nodes.filter(n => n.id !== nodeId);
  c.wires = c.wires.filter(w => {
    const rm = w.from.nodeId === nodeId || w.to.nodeId === nodeId;
    if (rm) { candIds.add(w.from.nodeId); candIds.add(w.to.nodeId); }
    return !rm;
  });
  phProteusPruneOrphanJunctions(c, candIds);
  if (c.selectedWireId && !c.wires.some(w => w.id === c.selectedWireId)) c.selectedWireId = null;
  phProteusSetSelection(c, phProteusGetSelectedIds(c).filter(id => id !== nodeId));
  if (c.selectedPin && c.selectedPin.nodeId === nodeId) c.selectedPin = null;
  c.presetKey = 'custom';
  phProteusScheduleDraftSave(null, c);
  phProteusRefreshLive(false);
}

function phProteusDeleteSelectedNodes() {
  const c = phProteusGetCircuit();
  const sel = phProteusGetSelectedIds(c);
  if (!sel.length) return;
  if (_phPrWireTrail.length > 0 || c.selectedPin) phProteusCancelWireHold();
  const delSet = new Set(sel);
  phProteusPushUndo(c);
  const candIds = new Set();
  c.nodes = c.nodes.filter(n => !delSet.has(n.id));
  c.wires = c.wires.filter(w => {
    const rm = delSet.has(w.from.nodeId) || delSet.has(w.to.nodeId);
    if (rm) { candIds.add(w.from.nodeId); candIds.add(w.to.nodeId); }
    return !rm;
  });
  phProteusPruneOrphanJunctions(c, candIds);
  if (c.selectedWireId && !c.wires.some(w => w.id === c.selectedWireId)) c.selectedWireId = null;
  if (c.selectedPin && delSet.has(c.selectedPin.nodeId)) c.selectedPin = null;
  phProteusSetSelection(c, []);
  c.presetKey = 'custom';
  phProteusScheduleDraftSave(null, c);
  phProteusRefreshLive(false);
}

function phProteusCloneGroupData(c, ids) {
  const idSet = new Set(ids);
  const nodes = c.nodes.filter(n => idSet.has(n.id)).map(n => JSON.parse(JSON.stringify(n)));
  const wires = c.wires.filter(w => idSet.has(w.from.nodeId) && idSet.has(w.to.nodeId)).map(w => JSON.parse(JSON.stringify(w)));
  return { nodes, wires };
}

function phProteusInsertBlock(c, block, offsetX = 40, offsetY = 40) {
  if (!block || !block.nodes || !block.nodes.length) return [];
  phProteusPushUndo(c);
  const idMap = {};
  const newIds = [];
  block.nodes.forEach((n) => {
    const m = PH_PROTEUS_MODELS[n.type];
    if (!m) return;
    const newId = phProteusNextId('u_');
    idMap[n.id] = newId;
    newIds.push(newId);
    const cloned = {
      id: newId,
      type: n.type,
      x: (Number.isFinite(n.x) ? n.x : 40) + offsetX,
      y: (Number.isFinite(n.y) ? n.y : 40) + offsetY,
      state: JSON.parse(JSON.stringify(n.state || m.initState()))
    };
    c.nodes.push(phProteusSnapNodePos(cloned, false));
  });
  (block.wires || []).forEach((w) => {
    if (w && w.from && w.to && idMap[w.from.nodeId] && idMap[w.to.nodeId]) {
      c.wires.push({
        id: phProteusNextId('w_'),
        from: { nodeId: idMap[w.from.nodeId], pinId: w.from.pinId },
        to: { nodeId: idMap[w.to.nodeId], pinId: w.to.pinId }
      });
    }
  });
  phProteusSetSelection(c, newIds);
  c.presetKey = 'custom';
  return newIds;
}

function phProteusCopySelected() {
  const c = phProteusGetCircuit();
  const sel = phProteusGetSelectedIds(c);
  if (!sel.length) return;
  _phProteusClipboard = phProteusCloneGroupData(c, sel);
}

function phProteusPasteClipboard() {
  if (!_phProteusClipboard || !_phProteusClipboard.nodes.length) return;
  const c = phProteusGetCircuit();
  c.selectedWireId = null;
  phProteusInsertBlock(c, _phProteusClipboard, 30, 30);
  phProteusScheduleDraftSave(null, c);
  phProteusRefreshLive(false);
}

function phProteusDuplicateSelected() {
  const c = phProteusGetCircuit();
  const sel = phProteusGetSelectedIds(c);
  if (!sel.length) return;
  const block = phProteusCloneGroupData(c, sel);
  c.selectedWireId = null;
  phProteusInsertBlock(c, block, 30, 30);
  phProteusScheduleDraftSave(null, c);
  phProteusRefreshLive(false);
}

function phProteusPruneOrphanJunctions(c, candidateIds) {
  if (!c || !candidateIds || candidateIds.size === 0) return false;
  const liveIds = new Set();
  (c.wires || []).forEach(w => {
    if (w && w.from && w.to) {
      liveIds.add(w.from.nodeId);
      liveIds.add(w.to.nodeId);
    }
  });
  const pruned = new Set();
  c.nodes = (c.nodes || []).filter(n => {
    if (n.type === 'JUNCTION' && candidateIds.has(n.id) && !liveIds.has(n.id)) {
      pruned.add(n.id);
      return false;
    }
    return true;
  });
  if (pruned.size > 0) {
    const curSel = phProteusGetSelectedIds(c).filter(id => !pruned.has(id));
    phProteusSetSelection(c, curSel);
    if (c.selectedPin && pruned.has(c.selectedPin.nodeId)) {
      c.selectedPin = null;
      _phPrWireTrail = [];
      _phPrWireUndoPushed = false;
    }
    return true;
  }
  return false;
}

function phProteusSnapWireTarget(c, rawPt, freeMode) {
  const srcNode = (c && c.selectedPin) ? c.nodes.find(n => n.id === c.selectedPin.nodeId) : null;
  if (!srcNode || !rawPt) return { x: Math.round(rawPt?.x || 0), y: Math.round(rawPt?.y || 0), free: !!freeMode };
  const p1 = phProteusPinCoords(srcNode, c.selectedPin.pinId);
  if (freeMode) return { x: Math.round(rawPt.x), y: Math.round(rawPt.y), free: true };
  const gx = Math.round(rawPt.x / PH_PR_GRID) * PH_PR_GRID;
  const gy = Math.round(rawPt.y / PH_PR_GRID) * PH_PR_GRID;
  if (Math.abs(rawPt.x - p1.x) >= Math.abs(rawPt.y - p1.y)) {
    return { x: gx, y: p1.y, free: false };
  }
  return { x: p1.x, y: gy, free: false };
}

function phProteusUpdatePreviewWireAt(c, pt, freeMode) {
  if (typeof document === 'undefined' || !c) return;
  const prevWire = document.getElementById('phPrPreviewWire');
  if (!prevWire) return;
  if (!c.selectedPin || !pt) {
    prevWire.setAttribute('visibility', 'hidden');
    return;
  }
  const srcNode = c.nodes.find(n => n.id === c.selectedPin.nodeId);
  if (!srcNode) {
    prevWire.setAttribute('visibility', 'hidden');
    return;
  }
  const isFree = (typeof freeMode === 'boolean') ? freeMode : phProteusIsFreeMode(_phPrShiftDown);
  const p1 = phProteusPinCoords(srcNode, c.selectedPin.pinId);
  const target = phProteusSnapWireTarget(c, pt, isFree);
  if (phProteusWireStyle === 'ortho') {
    if (!target.free || Math.abs(target.x - p1.x) < 0.5 || Math.abs(target.y - p1.y) < 0.5) {
      prevWire.setAttribute('d', `M ${p1.x} ${p1.y} L ${target.x} ${target.y}`);
    } else {
      prevWire.setAttribute('d', phProteusRoundedOrthoPath([[p1.x, p1.y], [target.x, p1.y], [target.x, target.y]], 5));
    }
  } else {
    const mx = Math.round((p1.x + target.x) / 2);
    prevWire.setAttribute('d', `M ${p1.x} ${p1.y} C ${mx} ${p1.y}, ${mx} ${target.y}, ${target.x.toFixed(1)} ${target.y.toFixed(1)}`);
  }
  prevWire.setAttribute('visibility', 'visible');
}

function phProteusCancelWireHold() {
  const c = phProteusGetCircuit();
  if (!c.selectedPin && _phPrWireTrail.length === 0) return;
  let removedAny = false;
  if (_phPrWireTrail.length > 0) {
    const candJunctions = new Set();
    const trailWires = new Set();
    _phPrWireTrail.forEach(step => {
      if (step.wireId) trailWires.add(step.wireId);
      if (step.junctionId) candJunctions.add(step.junctionId);
    });
    const beforeW = c.wires.length;
    c.wires = c.wires.filter(w => !trailWires.has(w.id));
    if (c.wires.length !== beforeW) removedAny = true;
    if (phProteusPruneOrphanJunctions(c, candJunctions)) removedAny = true;
    if (_phPrWireUndoPushed && Array.isArray(c.undoStack) && c.undoStack.length > 0) {
      c.undoStack.pop();
    }
  }
  _phPrWireTrail = [];
  _phPrWireUndoPushed = false;
  c.selectedPin = null;
  if (removedAny) phProteusScheduleDraftSave(null, c);
  phProteusRefreshLive(!removedAny);
}

function phProteusStepBackWireHold(ev) {
  const c = phProteusGetCircuit();
  if (!c.selectedPin) return false;
  if (_phPrWireTrail.length > 0) {
    const last = _phPrWireTrail.pop();
    c.wires = c.wires.filter(w => w.id !== last.wireId);
    c.selectedPin = last.prevPin ? { ...last.prevPin } : null;
    if (last.junctionId) phProteusPruneOrphanJunctions(c, new Set([last.junctionId]));
    if (_phPrWireTrail.length === 0 && _phPrWireUndoPushed) {
      if (Array.isArray(c.undoStack) && c.undoStack.length > 0) c.undoStack.pop();
      _phPrWireUndoPushed = false;
    }
    phProteusScheduleDraftSave(null, c);
    phProteusRefreshLive(false);
    if (c.selectedPin && ev && typeof ev.clientX === 'number' && typeof ev.clientY === 'number') {
      const svg = phProteusGetLiveSvg(null);
      if (svg) phProteusUpdatePreviewWireAt(c, phProteusClientToWorld(svg, c, ev.clientX, ev.clientY), phProteusIsFreeMode(ev.shiftKey));
    }
    return true;
  }
  phProteusCancelWireHold();
  return true;
}

function phProteusAddBendPoint(wx, wy, freeMode) {
  const c = phProteusGetCircuit();
  if (!c.selectedPin) return null;
  const srcNode = c.nodes.find(n => n.id === c.selectedPin.nodeId);
  if (!srcNode) {
    _phPrWireTrail = [];
    _phPrWireUndoPushed = false;
    c.selectedPin = null;
    phProteusRefreshLive(true);
    return null;
  }
  const isFree = (typeof freeMode === 'boolean') ? freeMode : phProteusIsFreeMode(false);
  const p1 = phProteusPinCoords(srcNode, c.selectedPin.pinId);
  const target = phProteusSnapWireTarget(c, { x: wx, y: wy }, isFree);
  const cx = target.x;
  const cy = target.y;
  if (Math.hypot(cx - p1.x, cy - p1.y) < 4) return null;
  // If user clicks right on top of an existing JUNCTION dot, plug into it and finish wire!
  const existingJ = c.nodes.find(n => n.type === 'JUNCTION' && Math.hypot((n.x + 8) - cx, (n.y + 8) - cy) <= 12);
  if (existingJ && existingJ.id !== c.selectedPin.nodeId) {
    phProteusPinClick(null, existingJ.id, 'J');
    return existingJ;
  }
  if (!_phPrWireUndoPushed) {
    phProteusPushUndo(c);
    _phPrWireUndoPushed = true;
  }
  const prevPin = { nodeId: c.selectedPin.nodeId, pinId: c.selectedPin.pinId };
  const jNode = { id: phProteusNextId('j_'), type: 'JUNCTION', x: cx - 8, y: cy - 8, state: {} };
  const wireId = phProteusNextId('w_');
  c.nodes.push(jNode);
  c.wires.push({
    id: wireId,
    from: { ...prevPin },
    to: { nodeId: jNode.id, pinId: 'J' }
  });
  _phPrWireTrail.push({ prevPin, junctionId: jNode.id, wireId });
  c.selectedPin = { nodeId: jNode.id, pinId: 'J' };
  c.selectedWireId = null;
  _phPrLastBendTs = Date.now();
  c.presetKey = 'custom';
  phProteusScheduleDraftSave(null, c);
  phProteusRefreshLive(false);
  phProteusUpdatePreviewWireAt(c, { x: cx, y: cy }, isFree);
  return jNode;
}

function phProteusProjectPointOnWire(c, w, wIdx, rawPt, freeMode) {
  if (!c || !w || !rawPt) return null;
  const n1 = c.nodes.find(n => n.id === w.from.nodeId);
  const n2 = c.nodes.find(n => n.id === w.to.nodeId);
  if (!n1 || !n2) return null;
  const p1 = phProteusPinCoords(n1, w.from.pinId);
  const p2 = phProteusPinCoords(n2, w.to.pinId);
  let rawPts;
  if (phProteusWireStyle === 'ortho') {
    rawPts = phProteusWirePoints(n1, w.from.pinId, n2, w.to.pinId, wIdx) || [[p1.x, p1.y], [p2.x, p2.y]];
  } else if (n1.type === 'JUNCTION' && n2.type === 'JUNCTION') {
    rawPts = [[p1.x, p1.y], [p2.x, p2.y]];
  } else {
    const mx = Math.round((p1.x + p2.x) / 2);
    rawPts = [];
    const steps = 16;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const mt = 1 - t;
      const bx = mt * mt * mt * p1.x + 3 * mt * mt * t * mx + 3 * mt * t * t * mx + t * t * t * p2.x;
      const by = mt * mt * mt * p1.y + 3 * mt * mt * t * p1.y + 3 * mt * t * t * p2.y + t * t * t * p2.y;
      rawPts.push([bx, by]);
    }
  }
  const pts = [];
  rawPts.forEach(pt => {
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 0.5) pts.push([pt[0], pt[1]]);
  });
  if (pts.length < 2) return null;

  let bestDist = Infinity, bestX = pts[0][0], bestY = pts[0][1], bestSegIdx = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0], ay = pts[i][1], bx = pts[i + 1][0], by = pts[i + 1][1];
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0.01 ? Math.max(0, Math.min(1, ((rawPt.x - ax) * dx + (rawPt.y - ay) * dy) / len2)) : 0;
    const px = ax + dx * t, py = ay + dy * t;
    const d = Math.hypot(rawPt.x - px, rawPt.y - py);
    if (d < bestDist) {
      bestDist = d;
      bestX = px;
      bestY = py;
      bestSegIdx = i;
    }
  }
  const segA = pts[bestSegIdx];
  const segB = pts[bestSegIdx + 1];
  const isHorizontal = phProteusWireStyle === 'ortho' && Math.abs(segA[1] - segB[1]) < 1 && Math.abs(segA[0] - segB[0]) >= 1;
  const isVertical = phProteusWireStyle === 'ortho' && Math.abs(segA[0] - segB[0]) < 1 && Math.abs(segA[1] - segB[1]) >= 1;
  let sx, sy;
  if (freeMode) {
    sx = Math.round(bestX);
    sy = Math.round(bestY);
  } else if (isHorizontal) {
    const lo = Math.min(segA[0], segB[0]), hi = Math.max(segA[0], segB[0]);
    sx = Math.round(bestX / PH_PR_GRID) * PH_PR_GRID;
    if (hi - lo >= PH_PR_GRID) sx = Math.max(Math.ceil(lo / PH_PR_GRID) * PH_PR_GRID, Math.min(Math.floor(hi / PH_PR_GRID) * PH_PR_GRID, sx));
    sy = Math.round(segA[1]);
  } else if (isVertical) {
    const lo = Math.min(segA[1], segB[1]), hi = Math.max(segA[1], segB[1]);
    sx = Math.round(segA[0]);
    sy = Math.round(bestY / PH_PR_GRID) * PH_PR_GRID;
    if (hi - lo >= PH_PR_GRID) sy = Math.max(Math.ceil(lo / PH_PR_GRID) * PH_PR_GRID, Math.min(Math.floor(hi / PH_PR_GRID) * PH_PR_GRID, sy));
  } else {
    sx = Math.round(bestX / PH_PR_GRID) * PH_PR_GRID;
    sy = Math.round(bestY / PH_PR_GRID) * PH_PR_GRID;
  }
  return { x: sx, y: sy, rawX: bestX, rawY: bestY, dist: bestDist, segIndex: bestSegIdx, segA, segB, isHorizontal, isVertical, pts };
}

function phProteusTapWireAtEvent(ev, wireId) {
  const c = phProteusGetCircuit();
  if (!c.selectedPin) return null;
  const wIdx = c.wires.findIndex(w => w.id === wireId);
  if (wIdx < 0) return null;
  const w = c.wires[wIdx];
  // Ignore clicking a wire currently trailing from the held junction, or already directly incident on c.selectedPin (avoids hidden parallel duplicate)
  const topTrail = _phPrWireTrail[_phPrWireTrail.length - 1];
  if (topTrail && topTrail.wireId === w.id) return null;
  const sp = c.selectedPin;
  if ((w.from.nodeId === sp.nodeId && w.from.pinId === sp.pinId) || (w.to.nodeId === sp.nodeId && w.to.pinId === sp.pinId)) {
    return null;
  }
  const n1 = c.nodes.find(n => n.id === w.from.nodeId);
  const n2 = c.nodes.find(n => n.id === w.to.nodeId);
  if (!n1 || !n2) return null;

  const isFree = phProteusIsFreeMode(ev && ev.shiftKey);
  let cx, cy;
  const svg = phProteusGetLiveSvg(null);
  if (svg && ev && typeof ev.clientX === 'number' && typeof ev.clientY === 'number') {
    const pt = phProteusClientToWorld(svg, c, ev.clientX, ev.clientY);
    const hit = phProteusProjectPointOnWire(c, w, wIdx, pt, isFree);
    cx = hit ? hit.x : Math.round(pt.x);
    cy = hit ? hit.y : Math.round(pt.y);
  } else {
    const mid = phProteusWireMidpoint(n1, w.from.pinId, n2, w.to.pinId, wIdx);
    const snapGrid = isFree ? 1 : PH_PR_GRID;
    cx = Math.round(mid.x / snapGrid) * snapGrid;
    cy = Math.round(mid.y / snapGrid) * snapGrid;
  }

  // Snap to endpoint junction if click is right next to it
  for (const endNode of [n1, n2]) {
    if (endNode.type === 'JUNCTION' && endNode.id !== c.selectedPin.nodeId && Math.hypot((endNode.x + 8) - cx, (endNode.y + 8) - cy) <= 12) {
      phProteusPinClick(null, endNode.id, 'J');
      return endNode;
    }
  }

  if (!_phPrWireUndoPushed) {
    phProteusPushUndo(c);
    _phPrWireUndoPushed = true;
  }
  const jNode = { id: phProteusNextId('j_'), type: 'JUNCTION', x: cx - 8, y: cy - 8, state: {} };
  c.nodes.push(jNode);
  c.wires.splice(wIdx, 1,
    { id: phProteusNextId('w_'), from: { ...w.from }, to: { nodeId: jNode.id, pinId: 'J' } },
    { id: phProteusNextId('w_'), from: { nodeId: jNode.id, pinId: 'J' }, to: { ...w.to } }
  );
  c.wires.push({
    id: phProteusNextId('w_'),
    from: { nodeId: c.selectedPin.nodeId, pinId: c.selectedPin.pinId },
    to: { nodeId: jNode.id, pinId: 'J' }
  });
  c.selectedPin = null;
  _phPrWireTrail = [];
  _phPrWireUndoPushed = false;
  c.selectedWireId = null;
  c._wireClickPt = null;
  c.presetKey = 'custom';
  phProteusScheduleDraftSave(null, c);
  phProteusRefreshLive(false);
  return jNode;
}

function phProteusSplitWireWithBend(ev, wireId, wx, wy, startDragNow, freeMode) {
  if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
  if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
  phProteusBlurActiveInput();
  const c = phProteusGetCircuit();
  const wIdx = c.wires.findIndex(w => w.id === (wireId || c.selectedWireId));
  if (wIdx < 0) return null;
  const w = c.wires[wIdx];
  const n1 = c.nodes.find(n => n.id === w.from.nodeId);
  const n2 = c.nodes.find(n => n.id === w.to.nodeId);
  if (!n1 || !n2) return null;
  const isFree = (typeof freeMode === 'boolean') ? freeMode : phProteusIsFreeMode(ev && ev.shiftKey);
  let bx = wx, by = wy;
  let alreadyProjected = false;
  if (!Number.isFinite(bx) || !Number.isFinite(by)) {
    if (c._wireClickPt && c._wireClickPt.wireId === w.id && Number.isFinite(c._wireClickPt.x) && Number.isFinite(c._wireClickPt.y)) {
      bx = c._wireClickPt.x;
      by = c._wireClickPt.y;
      alreadyProjected = true;
    } else {
      const svg = phProteusGetLiveSvg(null);
      if (svg && ev && typeof ev.clientX === 'number' && typeof ev.clientY === 'number') {
        const hit = phProteusProjectPointOnWire(c, w, wIdx, phProteusClientToWorld(svg, c, ev.clientX, ev.clientY), isFree);
        if (hit) { bx = hit.x; by = hit.y; alreadyProjected = true; }
      }
      if (!Number.isFinite(bx) || !Number.isFinite(by)) {
        const mid = phProteusWireMidpoint(n1, w.from.pinId, n2, w.to.pinId, wIdx);
        bx = mid.x; by = mid.y;
      }
    }
  }
  if (!alreadyProjected) {
    const projected = phProteusProjectPointOnWire(c, w, wIdx, { x: bx, y: by }, isFree);
    if (projected) { bx = projected.x; by = projected.y; }
  }
  const cx = Math.round(bx);
  const cy = Math.round(by);
  phProteusPushUndo(c);
  const jNode = { id: phProteusNextId('j_'), type: 'JUNCTION', x: cx - 8, y: cy - 8, state: {} };
  c.nodes.push(jNode);
  c.wires.splice(wIdx, 1,
    { id: phProteusNextId('w_'), from: { ...w.from }, to: { nodeId: jNode.id, pinId: 'J' } },
    { id: phProteusNextId('w_'), from: { nodeId: jNode.id, pinId: 'J' }, to: { ...w.to } }
  );
  c.selectedWireId = null;
  c._wireClickPt = null;
  c.selectedPin = null;
  phProteusSetSelection(c, [jNode.id]);
  c.presetKey = 'custom';
  phProteusScheduleDraftSave(null, c);
  phProteusRefreshLive(false);
  if (startDragNow && ev) {
    phProteusStartDrag(ev, jNode.id);
  }
  return jNode;
}

function phProteusBypassJunction(ev, nodeId) {
  if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
  const c = phProteusGetCircuit();
  const jNode = c.nodes.find(n => n.id === nodeId && n.type === 'JUNCTION');
  if (!jNode) return;
  const inc = c.wires.filter(w => w.from.nodeId === nodeId || w.to.nodeId === nodeId);
  if (inc.length !== 2) return;
  if (c.selectedPin && c.selectedPin.nodeId === nodeId) {
    _phPrWireTrail = [];
    _phPrWireUndoPushed = false;
    c.selectedPin = null;
  }
  const endOf = (w) => (w.from.nodeId === nodeId ? { ...w.to } : { ...w.from });
  const a = endOf(inc[0]), b = endOf(inc[1]);
  phProteusPushUndo(c);
  c.wires = c.wires.filter(w => w.from.nodeId !== nodeId && w.to.nodeId !== nodeId);
  c.nodes = c.nodes.filter(n => n.id !== nodeId);
  if (!(a.nodeId === b.nodeId && a.pinId === b.pinId)) {
    const dup = c.wires.some(w =>
      (w.from.nodeId === a.nodeId && w.from.pinId === a.pinId && w.to.nodeId === b.nodeId && w.to.pinId === b.pinId) ||
      (w.to.nodeId === a.nodeId && w.to.pinId === a.pinId && w.from.nodeId === b.nodeId && w.from.pinId === b.pinId)
    );
    if (!dup) c.wires.push({ id: phProteusNextId('w_'), from: a, to: b });
  }
  phProteusSetSelection(c, []);
  c.presetKey = 'custom';
  phProteusScheduleDraftSave(null, c);
  phProteusRefreshLive(false);
}

function phProteusMergeCollinearJunctions(c, candidateIds) {
  if (!c || !Array.isArray(c.nodes) || !Array.isArray(c.wires)) return 0;
  const candSet = candidateIds ? new Set(candidateIds) : null;
  let mergedTotal = 0;
  for (let pass = 0; pass < 64; pass++) {
    let mergedThisPass = false;
    for (let i = 0; i < c.nodes.length; i++) {
      const j = c.nodes[i];
      if (!j || j.type !== 'JUNCTION') continue;
      if (candSet && !candSet.has(j.id)) continue;
      if (c.selectedPin && c.selectedPin.nodeId === j.id) continue;
      const inc = c.wires.filter(w => w.from.nodeId === j.id || w.to.nodeId === j.id);
      if (inc.length !== 2) continue;
      const endOf = (w) => (w.from.nodeId === j.id ? { ...w.to } : { ...w.from });
      const a = endOf(inc[0]), b = endOf(inc[1]);
      if (a.nodeId === j.id || b.nodeId === j.id) continue;
      if (a.nodeId === b.nodeId && a.pinId === b.pinId) continue;
      const nA = c.nodes.find(n => n.id === a.nodeId);
      const nB = c.nodes.find(n => n.id === b.nodeId);
      if (!nA || !nB) continue;

      const pA = phProteusPinCoords(nA, a.pinId);
      const pJ = { x: j.x + 8, y: j.y + 8 };
      const pB = phProteusPinCoords(nB, b.pinId);
      const onH = Math.abs(pA.y - pJ.y) < 1 && Math.abs(pJ.y - pB.y) < 1 && pJ.x >= Math.min(pA.x, pB.x) - 1 && pJ.x <= Math.max(pA.x, pB.x) + 1;
      const onV = Math.abs(pA.x - pJ.x) < 1 && Math.abs(pJ.x - pB.x) < 1 && pJ.y >= Math.min(pA.y, pB.y) - 1 && pJ.y <= Math.max(pA.y, pB.y) + 1;
      const nearEnd = Math.hypot(pJ.x - pA.x, pJ.y - pA.y) < 2 || Math.hypot(pJ.x - pB.x, pJ.y - pB.y) < 2;
      if (!onH && !onV && !nearEnd) continue;

      if (phProteusWireStyle === 'ortho' && !nearEnd) {
        const directPts = phProteusWirePoints(nA, a.pinId, nB, b.pinId, 0);
        if (!directPts || directPts.length < 2) continue;
        const straightH = onH && directPts.every(p => Math.abs(p[1] - pA.y) < 1);
        const straightV = onV && directPts.every(p => Math.abs(p[0] - pA.x) < 1);
        if (!straightH && !straightV) continue;
      }

      c.wires = c.wires.filter(w => w.from.nodeId !== j.id && w.to.nodeId !== j.id);
      c.nodes = c.nodes.filter(n => n.id !== j.id);
      const dup = c.wires.some(w =>
        (w.from.nodeId === a.nodeId && w.from.pinId === a.pinId && w.to.nodeId === b.nodeId && w.to.pinId === b.pinId) ||
        (w.to.nodeId === a.nodeId && w.to.pinId === a.pinId && w.from.nodeId === b.nodeId && w.from.pinId === b.pinId)
      );
      if (!dup) c.wires.push({ id: phProteusNextId('w_'), from: a, to: b });
      if (candSet) {
        if (nA.type === 'JUNCTION') candSet.add(nA.id);
        if (nB.type === 'JUNCTION') candSet.add(nB.id);
      }
      phProteusSetSelection(c, phProteusGetSelectedIds(c).filter(id => id !== j.id));
      mergedTotal++;
      mergedThisPass = true;
      break;
    }
    if (!mergedThisPass) break;
  }
  return mergedTotal;
}

function phProteusFindNearestPin(c, pt, maxDist = 16, excludeNodeId = null) {
  if (!c || !pt) return null;
  let best = null;
  c.nodes.forEach(n => {
    if (!n || n.id === excludeNodeId) return;
    const m = PH_PROTEUS_MODELS[n.type];
    if (!m || !Array.isArray(m.pins)) return;
    m.pins.forEach(p => {
      const coords = phProteusPinCoords(n, p.id);
      const dist = Math.hypot(coords.x - pt.x, coords.y - pt.y);
      if (dist <= maxDist && (!best || dist < best.dist)) {
        best = { nodeId: n.id, pinId: p.id, dist };
      }
    });
  });
  return best;
}

function phProteusFindNearestWire(c, pt, maxDist = 10, excludeNodeId = null) {
  if (!c || !pt) return null;
  let best = null;
  c.wires.forEach((w, wIdx) => {
    if (!w) return;
    if (excludeNodeId && (w.from.nodeId === excludeNodeId || w.to.nodeId === excludeNodeId)) return;
    const hit = phProteusProjectPointOnWire(c, w, wIdx, pt, false);
    if (hit && hit.dist <= maxDist && (!best || hit.dist < best.hit.dist)) {
      best = { wire: w, wIdx, hit };
    }
  });
  return best;
}

function phProteusStartWireFromJunction(ev, nodeId) {
  if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
  const c = phProteusGetCircuit();
  if (!c.nodes.some(n => n.id === nodeId && n.type === 'JUNCTION')) return;
  _phPrWireTrail = [];
  _phPrWireUndoPushed = false;
  c.selectedWireId = null;
  c._wireClickPt = null;
  c.selectedPin = { nodeId, pinId: 'J' };
  _phPrLastBendTs = Date.now();
  phProteusRefreshLive(true);
}

function phProteusPullWireFromJunction(ev, nodeId) {
  if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
  if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
  phProteusBlurActiveInput();
  const c = phProteusGetCircuit();
  const jNode = c.nodes.find(n => n.id === nodeId && n.type === 'JUNCTION');
  if (!jNode) return;
  phProteusCancelActiveGesture();
  phProteusStartWireFromJunction(null, nodeId);

  const svg = phProteusGetLiveSvg(null);
  if (!svg || !ev || typeof ev.clientX !== 'number' || typeof ev.clientY !== 'number') return;

  const startPt = phProteusClientToWorld(svg, c, ev.clientX, ev.clientY);
  _phPrLastPointerWorld = startPt;
  phProteusUpdatePreviewWireAt(c, startPt, phProteusIsFreeMode(ev.shiftKey));
  const jCenter = { x: jNode.x + 8, y: jNode.y + 8 };
  const ptrId = ev.pointerId;
  let pulled = false;

  const onMove = (me) => {
    if (ptrId !== undefined && me && me.pointerId !== undefined && me.pointerId !== ptrId) return;
    const liveSvg = phProteusGetLiveSvg(null);
    if (!liveSvg || !c.selectedPin || c.selectedPin.nodeId !== nodeId) return;
    const curPt = phProteusClientToWorld(liveSvg, c, me.clientX, me.clientY);
    _phPrLastPointerWorld = curPt;
    if (Math.hypot(curPt.x - jCenter.x, curPt.y - jCenter.y) > 16) pulled = true;
    phProteusUpdatePreviewWireAt(c, curPt, phProteusIsFreeMode(me.shiftKey));
  };

  const cleanup = () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', cleanup);
    }
    if (_phPrCancelGesture === cleanup) _phPrCancelGesture = null;
  };

  const onUp = (ue) => {
    if (ptrId !== undefined && ue && ue.pointerId !== undefined && ue.pointerId !== ptrId) return;
    cleanup();
    if (!pulled || !c.selectedPin || c.selectedPin.nodeId !== nodeId) return;
    const liveSvg = phProteusGetLiveSvg(null);
    const curPt = (liveSvg && ue && typeof ue.clientX === 'number' && typeof ue.clientY === 'number')
      ? phProteusClientToWorld(liveSvg, c, ue.clientX, ue.clientY)
      : _phPrLastPointerWorld;
    if (!curPt) return;
    const nearPin = phProteusFindNearestPin(c, curPt, 16, nodeId);
    if (nearPin) {
      phProteusPinClick(null, nearPin.nodeId, nearPin.pinId);
      return;
    }
    const nearWire = phProteusFindNearestWire(c, curPt, 10, nodeId);
    if (nearWire) {
      phProteusTapWireAtEvent(ue, nearWire.wire.id);
      return;
    }
    phProteusAddBendPoint(curPt.x, curPt.y, phProteusIsFreeMode(ue && ue.shiftKey));
  };

  _phPrCancelGesture = cleanup;
  if (typeof window !== 'undefined') {
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', cleanup);
  }
}

function phProteusPinClick(ev, nodeId, pinId) {
  if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
  phProteusBlurActiveInput();
  const c = phProteusGetCircuit();
  c.selectedWireId = null;
  c._wireClickPt = null;
  if (c.selectedPin && !c.nodes.some(n => n.id === c.selectedPin.nodeId)) {
    _phPrWireTrail = [];
    _phPrWireUndoPushed = false;
    c.selectedPin = null;
  }
  let circuitChanged = false;
  if (!c.selectedPin) {
    _phPrWireTrail = [];
    _phPrWireUndoPushed = false;
    c.selectedPin = { nodeId, pinId };
  } else if (c.selectedPin.nodeId === nodeId && c.selectedPin.pinId === pinId) {
    const sameNode = c.nodes.find(n => n.id === nodeId);
    if ((_phPrWireTrail.length > 0 || (sameNode && sameNode.type === 'JUNCTION')) && (Date.now() - _phPrLastBendTs) < 350) return;
    phProteusCancelWireHold();
    return;
  } else {
    const src = { nodeId: c.selectedPin.nodeId, pinId: c.selectedPin.pinId };
    const dst = { nodeId, pinId };
    const exists = c.wires.some(w =>
      (w.from.nodeId === src.nodeId && w.from.pinId === src.pinId && w.to.nodeId === dst.nodeId && w.to.pinId === dst.pinId) ||
      (w.to.nodeId === src.nodeId && w.to.pinId === src.pinId && w.from.nodeId === dst.nodeId && w.from.pinId === dst.pinId)
    );
    if (!exists) {
      if (!_phPrWireUndoPushed) phProteusPushUndo(c);
      c.wires.push({ id: phProteusNextId('w_'), from: src, to: dst });
      c.presetKey = 'custom';
      circuitChanged = true;
      phProteusScheduleDraftSave(null, c);
    }
    _phPrWireTrail = [];
    _phPrWireUndoPushed = false;
    c.selectedPin = null;
  }
  phProteusRefreshLive(!circuitChanged);
}

function phProteusWireClick(ev, wireId, hitOpt) {
  if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
  phProteusBlurActiveInput();
  const c = phProteusGetCircuit();
  if (!wireId || !c.wires.some(w => w.id === wireId)) return;
  if (c.selectedPin) {
    phProteusTapWireAtEvent(ev, wireId);
    return;
  }
  const now = Date.now();
  const isDouble = (ev && Number(ev.detail) >= 2) || (_phPrLastWireClick.id === wireId && (now - _phPrLastWireClick.ts) < 380);
  if (isDouble) {
    _phPrLastWireClick = { id: null, ts: 0 };
    c._wireClickPt = null;
    phProteusDeleteWire(ev, wireId);
    return;
  }
  _phPrLastWireClick = { id: wireId, ts: now };
  c.selectedPin = null;
  phProteusSetSelection(c, []);
  let clickPt = hitOpt || null;
  if (!clickPt && ev && typeof ev.clientX === 'number' && typeof ev.clientY === 'number') {
    const svg = phProteusGetLiveSvg(null);
    const wIdx = c.wires.findIndex(w => w.id === wireId);
    if (svg && wIdx >= 0) {
      clickPt = phProteusProjectPointOnWire(c, c.wires[wIdx], wIdx, phProteusClientToWorld(svg, c, ev.clientX, ev.clientY), phProteusIsFreeMode(ev.shiftKey));
    }
  }
  if (c.selectedWireId === wireId) {
    if (clickPt && c._wireClickPt && c._wireClickPt.wireId === wireId && Math.hypot(clickPt.x - c._wireClickPt.x, clickPt.y - c._wireClickPt.y) > 14) {
      c.selectedWireId = wireId;
      c._wireClickPt = { wireId, x: clickPt.x, y: clickPt.y };
    } else {
      c.selectedWireId = null;
      c._wireClickPt = null;
    }
  } else {
    c.selectedWireId = wireId;
    c._wireClickPt = clickPt ? { wireId, x: clickPt.x, y: clickPt.y } : null;
  }
  phProteusRefreshLive(true);
}

function phProteusDeleteWire(ev, wireId) {
  if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
  const c = phProteusGetCircuit();
  const targetId = wireId || c.selectedWireId;
  const targetW = c.wires.find(w => w.id === targetId);
  if (!targetW) return;
  phProteusPushUndo(c);
  const candIds = new Set([targetW.from.nodeId, targetW.to.nodeId]);
  c.wires = c.wires.filter(w => w.id !== targetId);
  phProteusPruneOrphanJunctions(c, candIds);
  if (c.selectedWireId === targetId) c.selectedWireId = null;
  c.presetKey = 'custom';
  phProteusScheduleDraftSave(null, c);
  phProteusRefreshLive(false);
}

function phProteusDeleteNetWires(ev, wireId) {
  if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
  const c = phProteusGetCircuit();
  const wObj = c.wires.find(w => w.id === (wireId || c.selectedWireId));
  if (!wObj) return;
  const root = c.pinRoots?.[`${wObj.from.nodeId}:${wObj.from.pinId}`];
  if (!root) { phProteusDeleteWire(ev, wObj.id); return; }
  phProteusPushUndo(c);
  const candIds = new Set();
  c.wires = c.wires.filter(w => {
    const inNet = c.pinRoots?.[`${w.from.nodeId}:${w.from.pinId}`] === root;
    if (inNet) {
      candIds.add(w.from.nodeId);
      candIds.add(w.to.nodeId);
    }
    return !inNet;
  });
  phProteusPruneOrphanJunctions(c, candIds);
  c.selectedWireId = null;
  c.presetKey = 'custom';
  phProteusScheduleDraftSave(null, c);
  phProteusRefreshLive(false);
}

function phProteusNodeAction(ev, nodeId, action, delta) {
  if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
  const c = phProteusGetCircuit();
  const node = c.nodes.find(n => n.id === nodeId);
  if (!node) return;
  if (action === 'select') {
    c.selectedWireId = null;
    if (ev && ev.shiftKey) {
      const cur = phProteusGetSelectedIds(c);
      phProteusSetSelection(c, cur.includes(nodeId) ? cur.filter(x => x !== nodeId) : [...cur, nodeId]);
    } else if (!phProteusGetSelectedIds(c).includes(nodeId)) {
      phProteusSetSelection(c, [nodeId]);
    }
    phProteusRefreshLive(true);
    return;
  } else if (action === 'toggleBit') {
    node.state.val = node.state.val ? 0 : 1;
  } else if (action === 'step4') {
    node.state.val = ((node.state.val || 0) + Number(delta) + 16) & 0x0F;
  } else if (action === 'stepV') {
    const step = (ev && ev.shiftKey) ? (Number(delta) * 0.1) : Number(delta);
    node.state.v = Math.max(-12, Math.min(12, Math.round(((node.state.v || 0) + step) * 10) / 10));
  } else if (action === 'pulse') {
    phProteusSolveCircuit(c, true);
    phProteusRefreshLive(true);
    return;
  } else if (action === 'cycleWave') {
    const order = ['sine', 'tri', 'sq'];
    node.state.wave = order[(order.indexOf(node.state.wave || 'sine') + 1) % order.length];
  }
  phProteusScheduleDraftSave(null, c);
  phProteusRefreshLive(false);
}

function phProteusInspectorAction(nodeId, key, val) {
  const c = phProteusGetCircuit();
  const node = c.nodes.find(n => n.id === nodeId);
  if (!node) return;
  if (key === 'dcV') {
    node.state.v = phPrClamp(Number(val), -12, 12);
    const lbl = document.getElementById('phPrInspDcVal');
    if (lbl) lbl.textContent = `${node.state.v >= 0 ? '+' : ''}${node.state.v.toFixed(1)}V`;
    phProteusScheduleDraftSave(null, c);
    phProteusRefreshLive(false, true);
    return;
  }
  if (key === 'dcPreset') {
    node.state.v = phPrClamp(Number(val), -12, 12);
    phProteusScheduleDraftSave(null, c);
    phProteusRefreshLive(false, false);
    return;
  }
  if (key === 'pullRk') {
    const rk = phPrClamp(Math.round(Number(val) * 10) / 10, 0.5, 100);
    node.state.rk = rk;
    const lbl = document.getElementById('phPrInspRkVal');
    if (lbl) lbl.textContent = `${phPrFmtRk(rk)}kΩ`;
    phProteusScheduleDraftSave(null, c);
    phProteusRefreshLive(false, true);
    return;
  }
  if (key === 'pullRkPreset') {
    node.state.rk = phPrClamp(Number(val), 0.5, 100);
    phProteusScheduleDraftSave(null, c);
    phProteusRefreshLive(false, false);
    return;
  }
  if (key === 'tl431R1') {
    node.state.r1 = Math.max(0, Math.min(40, Number(val)));
    const lbl = document.getElementById('phPrInspR1Val');
    if (lbl) lbl.textContent = `${node.state.r1.toFixed(2)}kΩ`;
    phProteusScheduleDraftSave(null, c);
    phProteusRefreshLive(false, true);
    return;
  }
  if (key === 'tl431Preset') {
    node.state.r1 = Number(val);
    phProteusScheduleDraftSave(null, c);
    phProteusRefreshLive(false, false);
    return;
  }
  if (key === 'waveType') {
    node.state.wave = val;
    phProteusScheduleDraftSave(null, c);
    phProteusRefreshLive(false, false);
    return;
  }
  if (key === 'waveAmp') {
    node.state.amp = Math.max(0.5, Math.min(10, Number(val)));
    const lbl = document.getElementById('phPrInspAmpVal');
    if (lbl) lbl.textContent = `${node.state.amp.toFixed(1)}V`;
    phProteusScheduleDraftSave(null, c);
    phProteusRefreshLive(false, true);
    return;
  }
  if (key === 'waveStep') {
    node.state.stepDeg = Math.max(10, Math.min(90, Number(val)));
    const lbl = document.getElementById('phPrInspStepVal');
    if (lbl) lbl.textContent = `${node.state.stepDeg}°`;
    phProteusScheduleDraftSave(null, c);
    phProteusRefreshLive(false, true);
    return;
  }
  if (key === 'sramCell') {
    const idx = Number(val) & 0x0F;
    if (!Array.isArray(node.state.mem)) node.state.mem = new Array(16).fill(0);
    const curHex = (node.state.mem[idx] & 0x0F).toString(16).toUpperCase();
    const entered = typeof prompt === 'function' ? prompt(`Nhập giá trị Hex 4-bit (0–F) cho ô SRAM[${idx}]:`, curHex) : null;
    if (entered !== null) {
      const parsed = parseInt(String(entered).trim(), 16);
      if (!Number.isNaN(parsed)) {
        node.state.mem[idx] = parsed & 0x0F;
        phProteusScheduleDraftSave(null, c);
        phProteusRefreshLive(false, false);
      }
    }
    return;
  }
  if (key === 'sramWriteVal') {
    node.state.writeVal = Number(val) & 0x0F;
    phProteusScheduleDraftSave(null, c);
    phProteusRefreshLive(false, false);
    return;
  }
  if (key === 'lm358Mode') {
    node.state.mode = val;
    phProteusScheduleDraftSave(null, c);
    phProteusRefreshLive(false, false);
    return;
  }
  if (key === 'lm358Gain') {
    node.state.gain = phPrClamp(Number(val), 0.5, 10.0);
    const lbl = document.getElementById('phPrInspGainVal');
    if (lbl) lbl.textContent = `${node.state.gain.toFixed(1)}×`;
    phProteusScheduleDraftSave(null, c);
    phProteusRefreshLive(false, true);
    return;
  }
  if (key === 'lm358Vcc') {
    node.state.vcc = Number(val) === 5 ? 5.0 : 12.0;
    phProteusScheduleDraftSave(null, c);
    phProteusRefreshLive(false, false);
    return;
  }
  if (key === 'lm741Gain') {
    node.state.gain = phPrClamp(Number(val), 0.5, 20.0);
    const lbl = document.getElementById('phPrInsp741GainVal');
    if (lbl) lbl.textContent = `${node.state.gain.toFixed(1)}×`;
    phProteusScheduleDraftSave(null, c);
    phProteusRefreshLive(false, true);
    return;
  }
  if (key === 'lm741OpenLoop') {
    node.state.openLoop = !node.state.openLoop;
    phProteusScheduleDraftSave(null, c);
    phProteusRefreshLive(false, false);
    return;
  }
  if (key === 'lm324Mode') {
    node.state.mode = val;
    phProteusScheduleDraftSave(null, c);
    phProteusRefreshLive(false, false);
    return;
  }
  if (key === 'lm317Vset') {
    node.state.vset = phPrClamp(Math.round(Number(val) * 20) / 20, 1.25, 10.0);
    const lbl = document.getElementById('phPrInsp317Val');
    if (lbl) lbl.textContent = `+${node.state.vset.toFixed(2)}V`;
    phProteusScheduleDraftSave(null, c);
    phProteusRefreshLive(false, true);
    return;
  }
  if (key === 'lm317Preset') {
    node.state.vset = phPrClamp(Number(val), 1.25, 10.0);
    phProteusScheduleDraftSave(null, c);
    phProteusRefreshLive(false, false);
    return;
  }
  if (key === 'alu181Op') {
    node.state.op = String(val || 'ADD');
    phProteusScheduleDraftSave(null, c);
    phProteusRefreshLive(false, false);
    return;
  }
  if (key === 'resetReg') {
    if ('q' in node.state) node.state.q = 0;
    if ('step' in node.state) node.state.step = 0;
    if ('shift' in node.state) node.state.shift = 0;
    if ('latch' in node.state) node.state.latch = 0;
    if ('bcd' in node.state) node.state.bcd = 0;
    phProteusScheduleDraftSave(null, c);
    phProteusRefreshLive(false, false);
    return;
  }
  if (key === 'clearScope') {
    node.state.samples = [];
    phProteusScheduleDraftSave(null, c);
    phProteusRefreshLive(false, false);
    return;
  }
}

function phProteusFilterLib(cat, query) {
  if (cat !== undefined && cat !== null) phProteusLibCat = cat;
  if (query !== undefined && query !== null) phProteusLibQuery = query;
  const wrap = document.getElementById('phPrLibChipsWrap');
  if (wrap && query !== undefined) {
    wrap.innerHTML = phProteusRenderLibChipsHtml();
    return;
  }
  phProteusRefreshSandbox();
}

function phProteusSetPresetCat(cat) {
  phProteusPresetCat = cat;
  phProteusRefreshSandbox();
}

function phProteusSanitizeId(rawId, usedSet, prefix) {
  let clean = String(rawId ?? '').replace(/[^A-Za-z0-9_-]/g, '_');
  if (!clean || !/^[A-Za-z0-9]/.test(clean)) clean = phProteusNextId(prefix);
  if (clean.length > 48) clean = clean.slice(0, 48);
  while (usedSet.has(clean)) clean = phProteusNextId(prefix);
  usedSet.add(clean);
  return clean;
}

function phProteusSanitizeImportedCircuit(parsed) {
  const usedNodeIds = new Set();
  const idMap = new Map();
  const cleanNodes = [];
  (parsed.nodes || []).forEach(n => {
    if (!n || !n.id || !PH_PROTEUS_MODELS[n.type]) return;
    const origId = String(n.id);
    if (idMap.has(origId)) return;
    const safeId = phProteusSanitizeId(origId, usedNodeIds, 'u_');
    idMap.set(origId, safeId);
    cleanNodes.push({
      id: safeId,
      type: n.type,
      x: Number.isFinite(Number(n.x)) ? Number(n.x) : 40,
      y: Number.isFinite(Number(n.y)) ? Number(n.y) : 40,
      state: (n.state && typeof n.state === 'object') ? JSON.parse(JSON.stringify(n.state)) : PH_PROTEUS_MODELS[n.type].initState()
    });
  });
  const nodeModelMap = new Map(cleanNodes.map(n => [n.id, PH_PROTEUS_MODELS[n.type]]));
  const usedWireIds = new Set();
  const cleanWires = [];
  (parsed.wires || []).forEach(w => {
    if (!w || !w.from || !w.to) return;
    const fromNodeId = idMap.get(String(w.from.nodeId));
    const toNodeId = idMap.get(String(w.to.nodeId));
    if (!fromNodeId || !toNodeId) return;
    const m1 = nodeModelMap.get(fromNodeId);
    const m2 = nodeModelMap.get(toNodeId);
    const fromPinId = String(w.from.pinId || '');
    const toPinId = String(w.to.pinId || '');
    if (!m1 || !m2 || !m1.pins.some(p => p.id === fromPinId) || !m2.pins.some(p => p.id === toPinId)) return;
    cleanWires.push({
      id: phProteusSanitizeId(w.id, usedWireIds, 'w_'),
      from: { nodeId: fromNodeId, pinId: fromPinId },
      to: { nodeId: toNodeId, pinId: toPinId }
    });
  });
  return { nodes: cleanNodes, wires: cleanWires };
}

function phProteusToolbarAction(action) {
  const pid = phProteusActiveId();
  const c = phProteusGetCircuit(pid);
  if (action === 'pulseAll') {
    phProteusSolveCircuit(c, true);
    phProteusRefreshLive(true);
    return;
  }
  if (action === 'toggleAutoClk') {
    if (c.autoClk) {
      phProteusStopAutoClock();
    } else {
      c.autoClk = true;
      _phProteusClkTimer = setInterval(() => {
        const cur = phProteusGetCircuit();
        if (!cur.autoClk) { phProteusStopAutoClock(); return; }
        if (_phProteusDrag || _phProteusWireDrag || _phProteusPan || _phProteusMarquee) return;
        phProteusSolveCircuit(cur, true);
        phProteusRefreshLive(true, true);
      }, 650);
    }
    phProteusRefreshLive(true, true);
    return;
  } else if (action === 'deleteNode') {
    phProteusDeleteSelectedNodes();
    return;
  } else if (action === 'deleteWire') {
    phProteusDeleteWire(null, c.selectedWireId);
    return;
  } else if (action === 'dupNode') {
    phProteusDuplicateSelected();
    return;
  } else if (action === 'selectAll') {
    c.selectedWireId = null;
    c._wireClickPt = null;
    phProteusSetSelection(c, c.nodes.map(n => n.id));
    phProteusRefreshLive(true);
    return;
  } else if (action === 'snapGrid') {
    phProteusSnapAllToGrid();
    return;
  } else if (action === 'undo' && c.undoStack && c.undoStack.length > 0) {
    try {
      if (!Array.isArray(c.redoStack)) c.redoStack = [];
      c.redoStack.push(JSON.stringify({ nodes: c.nodes, wires: c.wires, presetKey: c.presetKey }));
      const snap = JSON.parse(c.undoStack.pop());
      c.nodes = snap.nodes || [];
      c.wires = snap.wires || [];
      c.presetKey = snap.presetKey || 'custom';
      _phPrWireTrail = [];
      _phPrWireUndoPushed = false;
      c.selectedPin = null;
      c.selectedWireId = null;
      c.pinMeta = {};
      phProteusSetSelection(c, []);
      phProteusScheduleDraftSave(pid, c);
      phProteusRefreshLive(false);
      return;
    } catch (_) {}
  } else if (action === 'redo' && c.redoStack && c.redoStack.length > 0) {
    try {
      if (!Array.isArray(c.undoStack)) c.undoStack = [];
      c.undoStack.push(JSON.stringify({ nodes: c.nodes, wires: c.wires, presetKey: c.presetKey }));
      const snap = JSON.parse(c.redoStack.pop());
      c.nodes = snap.nodes || [];
      c.wires = snap.wires || [];
      c.presetKey = snap.presetKey || 'custom';
      _phPrWireTrail = [];
      _phPrWireUndoPushed = false;
      c.selectedPin = null;
      c.selectedWireId = null;
      c.pinMeta = {};
      phProteusSetSelection(c, []);
      phProteusScheduleDraftSave(pid, c);
      phProteusRefreshLive(false);
      return;
    } catch (_) {}
  } else if (action === 'clear') {
    phProteusStopAutoClock();
    phProteusPushUndo(c);
    _phPrWireTrail = []; _phPrWireUndoPushed = false;
    c.nodes = []; c.wires = []; c.selectedPin = null; c.selectedWireId = null; c.pinMeta = {}; phProteusSetSelection(c, []); c.presetKey = 'blank';
    c.view = { panX: 0, panY: 0, zoom: 1.0 };
    phProteusApplyViewBox(c);
    phProteusScheduleDraftSave(pid, c);
    phProteusRefreshLive(false);
    return;
  } else if (action === 'save') {
    const payload = {
      nodes: JSON.parse(JSON.stringify(c.nodes)),
      wires: JSON.parse(JSON.stringify(c.wires)),
      view: { ...phProteusEnsureView(c) },
      savedAt: Date.now()
    };
    try { localStorage.setItem(`ee_ph_proteus_${pid}`, JSON.stringify(payload)); } catch (_) {}
    if (pid === 'sandbox') {
      if (typeof projectWorkspaceState !== 'undefined' && projectWorkspaceState && typeof projectWorkspaceState === 'object') {
        projectWorkspaceState.proteusSandbox = JSON.parse(JSON.stringify(payload));
        if (typeof phPersistState === 'function') phPersistState(false);
      } else if (typeof window !== 'undefined') {
        window.projectWorkspaceState = window.projectWorkspaceState || {};
        window.projectWorkspaceState.proteusSandbox = JSON.parse(JSON.stringify(payload));
        if (typeof phPersistState === 'function') phPersistState(false);
      }
    } else if (typeof phGetProjectState === 'function') {
      const pSt = phGetProjectState(pid);
      if (pSt) {
        pSt.savedProteus = JSON.parse(JSON.stringify(payload));
        if (typeof phPersistState === 'function') phPersistState(false);
      }
    }
    phProteusNotify('Đã lưu mạch Mini-Proteus (Local + Cloud Vault)!');
    return;
  } else if (action === 'loadSaved') {
    try {
      const wsState = (typeof projectWorkspaceState !== 'undefined' && projectWorkspaceState && typeof projectWorkspaceState === 'object')
        ? projectWorkspaceState
        : (typeof window !== 'undefined' && window.projectWorkspaceState && typeof window.projectWorkspaceState === 'object' ? window.projectWorkspaceState : null);
      const isValidSaved = (obj) => !!(obj && Array.isArray(obj.nodes) && Array.isArray(obj.wires));
      const parseLocalKey = (k) => {
        try {
          const raw = localStorage.getItem(k);
          if (!raw) return null;
          const p = JSON.parse(raw);
          return isValidSaved(p) ? p : null;
        } catch (_) { return null; }
      };
      const pickBest = (candidates) => {
        const valid = candidates.filter(x => x && isValidSaved(x.data));
        if (!valid.length) return null;
        valid.sort((a, b) => {
          const dt = (Number(b.data.savedAt) || 0) - (Number(a.data.savedAt) || 0);
          if (dt !== 0) return dt;
          return (b.preferCloud ? 1 : 0) - (a.preferCloud ? 1 : 0);
        });
        return JSON.parse(JSON.stringify(valid[0].data));
      };

      const cloudPrimary = pid === 'sandbox'
        ? (wsState && isValidSaved(wsState.proteusSandbox) ? wsState.proteusSandbox : null)
        : (typeof phGetProjectState === 'function' ? (phGetProjectState(pid)?.savedProteus || null) : null);
      const localPrimary = parseLocalKey(`ee_ph_proteus_${pid}`);
      let parsed = pickBest([
        { data: cloudPrimary, preferCloud: true },
        { data: localPrimary, preferCloud: false }
      ]);

      if (!parsed && pid === 'sandbox') {
        parsed = pickBest([
          { data: wsState?.sap1_8bit?.savedProteus, preferCloud: true },
          { data: wsState?.analog_comp?.savedProteus, preferCloud: true },
          { data: parseLocalKey('ee_ph_proteus_sap1_8bit'), preferCloud: false },
          { data: parseLocalKey('ee_ph_proteus_analog_comp'), preferCloud: false }
        ]);
      }

      if (parsed && Array.isArray(parsed.nodes) && Array.isArray(parsed.wires)) {
        const { nodes: cleanNodes, wires: cleanWires } = phProteusSanitizeImportedCircuit(parsed);
        phProteusPushUndo(c);
        _phPrWireTrail = []; _phPrWireUndoPushed = false;
        c.nodes = cleanNodes; c.wires = cleanWires; c.selectedPin = null; c.selectedWireId = null; c.pinMeta = {}; phProteusSetSelection(c, []); c.presetKey = 'saved';
        if (parsed.view) { c.view = parsed.view; phProteusEnsureView(c); }
        phProteusScheduleDraftSave(pid, c);
        phProteusNotify(`Đã mở lại mạch đã lưu (${c.nodes.length} khối, ${c.wires.length} dây)!`);
      } else {
        phProteusNotify('Chưa có mạch Mini-Proteus nào được lưu!');
        return;
      }
    } catch (_) {
      phProteusNotify('Lỗi khi đọc dữ liệu mạch đã lưu!');
      return;
    }
  } else if (action === 'exportJson') {
    const payload = JSON.stringify({ version: 1, projectId: pid, nodes: c.nodes, wires: c.wires, view: phProteusEnsureView(c) }, null, 2);
    try {
      if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof document !== 'undefined') {
        const blob = new Blob([payload], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `mini_proteus_${pid}.json`;
        a.click();
        setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_) {} }, 1000);
        phProteusNotify(`Đã xuất file mini_proteus_${pid}.json!`);
        return;
      }
    } catch (_) {}
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(payload).then(() => phProteusNotify('Đã copy JSON mạch vào Clipboard!'));
    }
    return;
  } else if (action === 'importJson') {
    const raw = typeof prompt === 'function' ? prompt('Dán nội dung JSON mạch Mini-Proteus để nạp:', '') : '';
    if (!raw || !raw.trim()) return;
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed.nodes) || !Array.isArray(parsed.wires)) throw new Error('Invalid');
      const { nodes: validNodes, wires: validWires } = phProteusSanitizeImportedCircuit(parsed);
      phProteusPushUndo(c);
      _phPrWireTrail = [];
      _phPrWireUndoPushed = false;
      c.nodes = validNodes;
      c.wires = validWires;
      c.selectedPin = null;
      c.selectedWireId = null;
      c.pinMeta = {};
      phProteusSetSelection(c, []);
      c.presetKey = 'imported';
      if (parsed.view) { c.view = parsed.view; phProteusEnsureView(c); }
      else phProteusFitView(c);
      phProteusScheduleDraftSave(pid, c);
      phProteusNotify(`Đã nhập mạch JSON (${validNodes.length} khối, ${validWires.length} dây)!`);
    } catch (_) {
      phProteusNotify('JSON mạch không hợp lệ!');
      return;
    }
  }
  phProteusRefreshSandbox();
}

// ---------- Canvas Pan, Marquee Box Select, Rubber-Band Wire & Group Drag ----------
function phProteusCanvasPointerMove(ev) {
  const c = phProteusGetCircuit();
  const prevWire = document.getElementById('phPrPreviewWire');
  const svg = phProteusGetLiveSvg(null);
  if (!svg || !ev || typeof ev.clientX !== 'number' || typeof ev.clientY !== 'number') return;
  const pt = phProteusClientToWorld(svg, c, ev.clientX, ev.clientY);
  _phPrLastPointerWorld = pt;
  if (!c.selectedPin) {
    if (prevWire && prevWire.getAttribute('visibility') !== 'hidden') {
      prevWire.setAttribute('visibility', 'hidden');
    }
    return;
  }
  if (!prevWire) return;
  phProteusUpdatePreviewWireAt(c, pt, phProteusIsFreeMode(ev.shiftKey));
}

function phProteusStartPan(ev) {
  phProteusBlurActiveInput();
  const svg = phProteusGetLiveSvg(null);
  if (!svg || typeof svg.getBoundingClientRect !== 'function') return;
  phProteusCancelActiveGesture();
  const c = phProteusGetCircuit();
  const { v, scale } = phProteusGetSvgMetrics(svg, c);
  const invScale = 1 / Math.max(0.0001, scale);
  const ptrId = ev.pointerId;
  _phProteusPan = {
    startX: ev.clientX,
    startY: ev.clientY,
    origPanX: v.panX,
    origPanY: v.panY,
    invScale,
    pointerId: ptrId,
    button: ev.button,
    moved: false
  };
  svg.style.cursor = 'grabbing';
  try { if (typeof svg.setPointerCapture === 'function' && ptrId !== undefined) svg.setPointerCapture(ptrId); } catch (_) {}

  const onMove = (me) => {
    if (!_phProteusPan) return;
    if (_phProteusPan.pointerId !== undefined && me.pointerId !== undefined && me.pointerId !== _phProteusPan.pointerId) return;
    if (Math.hypot(me.clientX - _phProteusPan.startX, me.clientY - _phProteusPan.startY) > 4) _phProteusPan.moved = true;
    v.panX = _phProteusPan.origPanX - (me.clientX - _phProteusPan.startX) * _phProteusPan.invScale;
    v.panY = _phProteusPan.origPanY - (me.clientY - _phProteusPan.startY) * _phProteusPan.invScale;
    phProteusApplyViewBox(c);
  };
  const cleanup = () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    }
    const sEl = phProteusGetLiveSvg(null);
    if (sEl) {
      try { if (typeof sEl.releasePointerCapture === 'function' && ptrId !== undefined) sEl.releasePointerCapture(ptrId); } catch (_) {}
      sEl.style.cursor = (phProteusToolMode === 'pan' || _phProteusSpaceDown) ? 'grab' : 'crosshair';
    }
    _phProteusPan = null;
    if (_phPrCancelGesture === cleanup) _phPrCancelGesture = null;
  };
  const onUp = (ue) => {
    if (_phProteusPan && _phProteusPan.pointerId !== undefined && ue && ue.pointerId !== undefined && ue.pointerId !== _phProteusPan.pointerId) return;
    const wasQuickRightClick = !!(_phProteusPan && _phProteusPan.button === 2 && !_phProteusPan.moved);
    cleanup();
    if (wasQuickRightClick && c.selectedPin) {
      phProteusStepBackWireHold(ue);
    }
  };
  _phPrCancelGesture = cleanup;
  if (typeof window !== 'undefined') {
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }
}

function phProteusCanvasPointerDown(ev) {
  if (!ev) return;
  if (_phPrPointers.size >= 2) return;
  const isPanGesture = ev.button === 1 || ev.button === 2 || _phProteusSpaceDown || phProteusToolMode === 'pan';
  if (isPanGesture) {
    if (typeof ev.preventDefault === 'function') ev.preventDefault();
    phProteusStartPan(ev);
    return;
  }
  if (ev.button !== 0) return;

  // Left-click drag on empty canvas -> Single-click bend if wiring (Proteus/LTspice style), else Marquee Box Selection!
  const svg = phProteusGetLiveSvg(null);
  if (!svg || typeof svg.getBoundingClientRect !== 'function') return;
  phProteusCancelActiveGesture();
  const c = phProteusGetCircuit();
  const startPt = phProteusClientToWorld(svg, c, ev.clientX, ev.clientY);
  _phPrLastPointerWorld = startPt;
  if (c.selectedPin) {
    phProteusAddBendPoint(startPt.x, startPt.y, phProteusIsFreeMode(ev.shiftKey));
    return;
  }
  const additive = !!ev.shiftKey;
  const ptrId = ev.pointerId;
  _phProteusMarquee = { x1: startPt.x, y1: startPt.y, x2: startPt.x, y2: startPt.y, moved: false, pointerId: ptrId };

  const onMove = (me) => {
    if (!_phProteusMarquee) return;
    if (_phProteusMarquee.pointerId !== undefined && me.pointerId !== undefined && me.pointerId !== _phProteusMarquee.pointerId) return;
    const liveSvg = phProteusGetLiveSvg(null);
    if (!liveSvg) return;
    const curPt = phProteusClientToWorld(liveSvg, c, me.clientX, me.clientY);
    _phProteusMarquee.x2 = curPt.x;
    _phProteusMarquee.y2 = curPt.y;
    const dx = Math.abs(curPt.x - _phProteusMarquee.x1);
    const dy = Math.abs(curPt.y - _phProteusMarquee.y1);
    if (dx > 4 || dy > 4) _phProteusMarquee.moved = true;
    const rectEl = document.getElementById('phPrMarqueeRect');
    if (rectEl && _phProteusMarquee.moved) {
      rectEl.setAttribute('x', Math.min(_phProteusMarquee.x1, curPt.x).toFixed(1));
      rectEl.setAttribute('y', Math.min(_phProteusMarquee.y1, curPt.y).toFixed(1));
      rectEl.setAttribute('width', dx.toFixed(1));
      rectEl.setAttribute('height', dy.toFixed(1));
      rectEl.setAttribute('visibility', 'visible');
    }
  };

  const cleanup = () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    }
    const rectEl = document.getElementById('phPrMarqueeRect');
    if (rectEl) rectEl.setAttribute('visibility', 'hidden');
    _phProteusMarquee = null;
    if (_phPrCancelGesture === cleanup) _phPrCancelGesture = null;
  };

  const onCancel = () => {
    cleanup();
  };

  const onUp = (ue) => {
    if (_phProteusMarquee && _phProteusMarquee.pointerId !== undefined && ue && ue.pointerId !== undefined && ue.pointerId !== _phProteusMarquee.pointerId) return;
    const mq = _phProteusMarquee;
    cleanup();
    if (!mq) return;
    if (mq.moved) {
      c.selectedWireId = null;
      phProteusSelectInRect(c, mq.x1, mq.y1, mq.x2, mq.y2, additive);
      phProteusRefreshLive(true);
    } else if (c.selectedPin) {
      // Holding a wire: double-click on empty canvas inserts a snapped bending point (JUNCTION) & keeps wiring!
      const now = Date.now();
      const isDbl = (ev && Number(ev.detail) >= 2)
        || (now - _phPrLastCanvasClick.ts < 420 && Math.hypot(mq.x1 - _phPrLastCanvasClick.x, mq.y1 - _phPrLastCanvasClick.y) <= 24);
      if (isDbl) {
        _phPrLastCanvasClick = { x: 0, y: 0, ts: 0 };
        phProteusAddBendPoint(mq.x1, mq.y1);
      } else {
        _phPrLastCanvasClick = { x: mq.x1, y: mq.y1, ts: now };
      }
    } else if (!additive) {
      const hadSel = phProteusGetSelectedIds(c).length > 0 || !!c.selectedPin || !!c.selectedWireId;
      c.selectedPin = null;
      c.selectedWireId = null;
      phProteusSetSelection(c, []);
      if (hadSel) phProteusRefreshLive(true);
    }
  };

  _phPrCancelGesture = cleanup;
  if (typeof window !== 'undefined') {
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }
}

// Direct Wire-Segment Dragging, Alt+Click Arbitrary Bend Insertion & Click Handling
function phProteusWirePointerDown(ev, wireId) {
  if (!ev) return;
  if (ev.button === 1 || ev.button === 2 || _phProteusSpaceDown || phProteusToolMode === 'pan') {
    if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (typeof ev.preventDefault === 'function') ev.preventDefault();
    phProteusStartPan(ev);
    return;
  }
  if (ev.button !== 0) return;
  phProteusBlurActiveInput();
  if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
  if (typeof ev.preventDefault === 'function') ev.preventDefault();

  const c = phProteusGetCircuit();
  const wIdx = c.wires.findIndex(w => w.id === wireId);
  if (wIdx < 0) return;
  const w = c.wires[wIdx];

  if (c.selectedPin) {
    phProteusTapWireAtEvent(ev, wireId);
    return;
  }

  const svg = phProteusGetLiveSvg(null);
  if (!svg || typeof svg.getBoundingClientRect !== 'function') {
    phProteusWireClick(ev, wireId);
    return;
  }
  phProteusCancelActiveGesture();

  const startPt = (typeof ev.clientX === 'number' && typeof ev.clientY === 'number')
    ? phProteusClientToWorld(svg, c, ev.clientX, ev.clientY)
    : phProteusWireMidpoint(
        c.nodes.find(n => n.id === w.from.nodeId),
        w.from.pinId,
        c.nodes.find(n => n.id === w.to.nodeId),
        w.to.pinId,
        wIdx
      );
  _phPrLastPointerWorld = startPt;
  const isFreeStart = phProteusIsFreeMode(ev.shiftKey);
  const hit = phProteusProjectPointOnWire(c, w, wIdx, startPt, isFreeStart);
  if (!hit) {
    phProteusWireClick(ev, wireId);
    return;
  }

  if (ev.altKey) {
    phProteusSplitWireWithBend(ev, wireId, hit.x, hit.y, true, isFreeStart);
    return;
  }

  const ptrId = ev.pointerId;
  try { if (typeof svg.setPointerCapture === 'function' && ptrId !== undefined) svg.setPointerCapture(ptrId); } catch (_) {}

  const canSlideJunction = (node, axis) => {
    if (!node || node.type !== 'JUNCTION') return false;
    const inc = c.wires.filter(x => x.from.nodeId === node.id || x.to.nodeId === node.id);
    if (inc.length !== 2) return false;
    const otherW = inc.find(x => x.id !== wireId);
    if (!otherW) return false;
    const on1 = c.nodes.find(n => n.id === otherW.from.nodeId);
    const on2 = c.nodes.find(n => n.id === otherW.to.nodeId);
    if (!on1 || !on2) return false;
    const pJ = { x: node.x + 8, y: node.y + 8 };
    const otherIdx = c.wires.indexOf(otherW);
    const pts = phProteusWirePoints(on1, otherW.from.pinId, on2, otherW.to.pinId, otherIdx);
    let adj = null;
    if (pts && pts.length >= 2) {
      adj = otherW.to.nodeId === node.id ? pts[pts.length - 2] : pts[1];
    } else {
      const otherEnd = otherW.from.nodeId === node.id ? otherW.to : otherW.from;
      const otherNode = c.nodes.find(n => n.id === otherEnd.nodeId);
      if (otherNode) {
        const pO = phProteusPinCoords(otherNode, otherEnd.pinId);
        adj = [pO.x, pO.y];
      }
    }
    if (!adj) return false;
    return axis === 'x' ? Math.abs(adj[1] - pJ.y) < 1.5 : Math.abs(adj[0] - pJ.x) < 1.5;
  };

  const dragAxis = (phProteusWireStyle === 'ortho')
    ? (hit.isHorizontal ? 'y' : (hit.isVertical ? 'x' : null))
    : null;

  _phProteusWireDrag = {
    wireId,
    startWx: startPt.x,
    startWy: startPt.y,
    dragAxis,
    moved: false,
    materialized: false,
    moveIds: [],
    origPos: {},
    touchedJunctionIds: new Set(),
    pointerId: ptrId
  };

  const materialize = (shiftKey) => {
    const wd = _phProteusWireDrag;
    if (!wd || wd.materialized) return;
    wd.materialized = true;
    phProteusPushUndo(c);
    const curWIdx = c.wires.findIndex(x => x.id === wireId);
    if (curWIdx < 0) return;
    const curW = c.wires[curWIdx];
    const n1 = c.nodes.find(n => n.id === curW.from.nodeId);
    const n2 = c.nodes.find(n => n.id === curW.to.nodeId);
    if (!n1 || !n2) return;

    const freeNow = phProteusIsFreeMode(shiftKey);
    const pts = hit.pts;
    const si = hit.segIndex;
    const A = pts[si];
    const B = pts[si + 1];
    const segLen = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const dirX = segLen > 0.01 ? (B[0] - A[0]) / segLen : 0;
    const dirY = segLen > 0.01 ? (B[1] - A[1]) / segLen : 0;

    if (phProteusWireStyle === 'ortho' && wd.dragAxis) {
      let startJ = null, endJ = null;
      const newJs = [];

      if (si === 0 && canSlideJunction(n1, wd.dragAxis)) {
        startJ = n1;
      } else if (si > 0) {
        const jx = wd.dragAxis === 'y' && !freeNow ? Math.round(A[0] / PH_PR_GRID) * PH_PR_GRID : Math.round(A[0]);
        const jy = wd.dragAxis === 'x' && !freeNow ? Math.round(A[1] / PH_PR_GRID) * PH_PR_GRID : Math.round(A[1]);
        startJ = { id: phProteusNextId('j_'), type: 'JUNCTION', x: jx - 8, y: jy - 8, state: {} };
        newJs.push(startJ);
      } else if (segLen >= PH_PR_GRID * 2) {
        const rawX = A[0] + dirX * PH_PR_GRID;
        const rawY = A[1] + dirY * PH_PR_GRID;
        const jx = wd.dragAxis === 'y' && !freeNow ? Math.round(rawX / PH_PR_GRID) * PH_PR_GRID : Math.round(rawX);
        const jy = wd.dragAxis === 'x' && !freeNow ? Math.round(rawY / PH_PR_GRID) * PH_PR_GRID : Math.round(rawY);
        startJ = { id: phProteusNextId('j_'), type: 'JUNCTION', x: jx - 8, y: jy - 8, state: {} };
        newJs.push(startJ);
      }

      if (si + 1 === pts.length - 1 && canSlideJunction(n2, wd.dragAxis)) {
        endJ = n2;
      } else if (si + 1 < pts.length - 1) {
        const jx = wd.dragAxis === 'y' && !freeNow ? Math.round(B[0] / PH_PR_GRID) * PH_PR_GRID : Math.round(B[0]);
        const jy = wd.dragAxis === 'x' && !freeNow ? Math.round(B[1] / PH_PR_GRID) * PH_PR_GRID : Math.round(B[1]);
        endJ = { id: phProteusNextId('j_'), type: 'JUNCTION', x: jx - 8, y: jy - 8, state: {} };
        newJs.push(endJ);
      } else if (segLen >= PH_PR_GRID * 2) {
        const rawX = B[0] - dirX * PH_PR_GRID;
        const rawY = B[1] - dirY * PH_PR_GRID;
        const jx = wd.dragAxis === 'y' && !freeNow ? Math.round(rawX / PH_PR_GRID) * PH_PR_GRID : Math.round(rawX);
        const jy = wd.dragAxis === 'x' && !freeNow ? Math.round(rawY / PH_PR_GRID) * PH_PR_GRID : Math.round(rawY);
        endJ = { id: phProteusNextId('j_'), type: 'JUNCTION', x: jx - 8, y: jy - 8, state: {} };
        newJs.push(endJ);
      }

      if (!startJ && !endJ) {
        const mx = freeNow ? Math.round((A[0] + B[0]) / 2) : Math.round(((A[0] + B[0]) / 2) / PH_PR_GRID) * PH_PR_GRID;
        const my = freeNow ? Math.round((A[1] + B[1]) / 2) : Math.round(((A[1] + B[1]) / 2) / PH_PR_GRID) * PH_PR_GRID;
        startJ = { id: phProteusNextId('j_'), type: 'JUNCTION', x: mx - 8, y: my - 8, state: {} };
        newJs.push(startJ);
      } else if (startJ && endJ && startJ.id !== endJ.id && Math.hypot(startJ.x - endJ.x, startJ.y - endJ.y) < 4) {
        const idxDrop = newJs.indexOf(endJ);
        if (idxDrop >= 0) newJs.splice(idxDrop, 1);
        endJ = null;
      }

      if (newJs.length > 0) {
        newJs.forEach(j => c.nodes.push(j));
        const chain = [];
        let prevEnd = { ...curW.from };
        newJs.forEach(j => {
          const jEnd = { nodeId: j.id, pinId: 'J' };
          chain.push({ id: phProteusNextId('w_'), from: prevEnd, to: jEnd });
          prevEnd = { ...jEnd };
        });
        chain.push({ id: phProteusNextId('w_'), from: prevEnd, to: { ...curW.to } });
        c.wires.splice(curWIdx, 1, ...chain);
      }

      [startJ, endJ].forEach(j => {
        if (j && !wd.moveIds.includes(j.id)) {
          wd.moveIds.push(j.id);
          wd.origPos[j.id] = { x: j.x, y: j.y };
          wd.touchedJunctionIds.add(j.id);
        }
      });
    } else {
      const jNew = { id: phProteusNextId('j_'), type: 'JUNCTION', x: hit.x - 8, y: hit.y - 8, state: {} };
      c.nodes.push(jNew);
      c.wires.splice(curWIdx, 1,
        { id: phProteusNextId('w_'), from: { ...curW.from }, to: { nodeId: jNew.id, pinId: 'J' } },
        { id: phProteusNextId('w_'), from: { nodeId: jNew.id, pinId: 'J' }, to: { ...curW.to } }
      );
      wd.dragAxis = null;
      wd.moveIds = [jNew.id];
      wd.origPos[jNew.id] = { x: jNew.x, y: jNew.y };
      wd.touchedJunctionIds.add(jNew.id);
    }
    c.selectedWireId = null;
    c._wireClickPt = null;
    phProteusSetSelection(c, wd.moveIds.slice());
  };

  const onMove = (me) => {
    const wd = _phProteusWireDrag;
    if (!wd) return;
    if (wd.pointerId !== undefined && me.pointerId !== undefined && me.pointerId !== wd.pointerId) return;
    const liveSvg = phProteusGetLiveSvg(null);
    if (!liveSvg) return;
    const curPt = phProteusClientToWorld(liveSvg, c, me.clientX, me.clientY);
    _phPrLastPointerWorld = curPt;
    const dx = curPt.x - wd.startWx;
    const dy = curPt.y - wd.startWy;
    const crossed = wd.dragAxis === 'y'
      ? Math.abs(dy) > 5
      : wd.dragAxis === 'x'
        ? Math.abs(dx) > 5
        : Math.hypot(dx, dy) > 5;
    if (crossed) wd.moved = true;
    if (!wd.moved) return;
    if (!wd.materialized) materialize(me.shiftKey);

    const freeDrag = phProteusIsFreeMode(me.shiftKey);
    let anyChanged = false;
    wd.moveIds.forEach(id => {
      const nd = c.nodes.find(x => x.id === id);
      const op = wd.origPos[id];
      if (!nd || !op) return;
      let cx = op.x + 8;
      let cy = op.y + 8;
      if (wd.dragAxis === 'y') {
        cy = freeDrag ? Math.round(op.y + 8 + dy) : Math.round((op.y + 8 + dy) / PH_PR_GRID) * PH_PR_GRID;
      } else if (wd.dragAxis === 'x') {
        cx = freeDrag ? Math.round(op.x + 8 + dx) : Math.round((op.x + 8 + dx) / PH_PR_GRID) * PH_PR_GRID;
      } else {
        cx = freeDrag ? Math.round(op.x + 8 + dx) : Math.round((op.x + 8 + dx) / PH_PR_GRID) * PH_PR_GRID;
        cy = freeDrag ? Math.round(op.y + 8 + dy) : Math.round((op.y + 8 + dy) / PH_PR_GRID) * PH_PR_GRID;
      }
      const nx = cx - 8, ny = cy - 8;
      if (nx !== nd.x || ny !== nd.y) {
        nd.x = nx;
        nd.y = ny;
        anyChanged = true;
      }
    });
    if (anyChanged || wd.moveIds.length) phProteusRefreshSvgOnly(true);
  };

  const cleanup = () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    }
    const sEl = phProteusGetLiveSvg(null);
    if (sEl) {
      try { if (typeof sEl.releasePointerCapture === 'function' && ptrId !== undefined) sEl.releasePointerCapture(ptrId); } catch (_) {}
    }
    _phProteusWireDrag = null;
    if (_phPrCancelGesture === cleanup) _phPrCancelGesture = null;
  };

  const onCancel = () => {
    cleanup();
    phProteusRefreshLive(true);
  };

  const onUp = (ue) => {
    const wd = _phProteusWireDrag;
    if (wd && wd.pointerId !== undefined && ue && ue.pointerId !== undefined && ue.pointerId !== wd.pointerId) return;
    const wasMoved = !!(wd && wd.moved);
    const touchedIds = wd ? new Set(wd.touchedJunctionIds) : new Set();
    cleanup();
    if (wasMoved) {
      c.wires.forEach(xw => {
        if (touchedIds.has(xw.from.nodeId) || touchedIds.has(xw.to.nodeId)) {
          const nA = c.nodes.find(n => n.id === xw.from.nodeId);
          const nB = c.nodes.find(n => n.id === xw.to.nodeId);
          if (nA && nA.type === 'JUNCTION') touchedIds.add(nA.id);
          if (nB && nB.type === 'JUNCTION') touchedIds.add(nB.id);
        }
      });
      phProteusMergeCollinearJunctions(c, touchedIds);
      c.selectedWireId = null;
      c._wireClickPt = null;
      c.presetKey = 'custom';
      phProteusScheduleDraftSave(null, c);
      phProteusRefreshLive(false);
      return;
    }
    phProteusWireClick(ev, wireId, hit);
  };

  _phPrCancelGesture = cleanup;
  if (typeof window !== 'undefined') {
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }
}

// Smooth Single or Multi-Node SVG Dragging (in world coordinates, persistent SVG!)
function phProteusStartDrag(ev, nodeId) {
  if (!ev) return;
  if (ev.button === 1 || ev.button === 2 || _phProteusSpaceDown || phProteusToolMode === 'pan') {
    if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (typeof ev.preventDefault === 'function') ev.preventDefault();
    phProteusStartPan(ev);
    return;
  }
  if (ev.button !== 0) return;
  phProteusBlurActiveInput();
  if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
  if (typeof ev.preventDefault === 'function') ev.preventDefault();

  const svg = phProteusGetLiveSvg(null);
  if (!svg || typeof svg.getBoundingClientRect !== 'function') return;
  phProteusCancelActiveGesture();
  const c = phProteusGetCircuit();
  const node = c.nodes.find(n => n.id === nodeId);
  if (!node) return;
  // If user is currently holding a wire and clicks a JUNCTION dot, plug the wire straight into it!
  if (node.type === 'JUNCTION' && c.selectedPin) {
    phProteusPinClick(ev, nodeId, 'J');
    return;
  }
  // Alt+Drag on a JUNCTION directly pulls a branch wire out of it!
  if (node.type === 'JUNCTION' && !c.selectedPin && ev.altKey) {
    phProteusPullWireFromJunction(ev, nodeId);
    return;
  }

  c.selectedWireId = null;
  c._wireClickPt = null;
  let curSel = phProteusGetSelectedIds(c);
  let shiftToggleId = null;
  if (ev.shiftKey) {
    if (curSel.includes(nodeId)) {
      // Delay deselect to onUp (if !moved) so Shift+drag on an already-selected IC works smoothly in free mode!
      shiftToggleId = nodeId;
    } else {
      curSel = [...curSel, nodeId];
      phProteusSetSelection(c, curSel);
    }
  } else if (!curSel.includes(nodeId)) {
    curSel = [nodeId];
    phProteusSetSelection(c, curSel);
  }

  const startPt = phProteusClientToWorld(svg, c, ev.clientX, ev.clientY);
  _phPrLastPointerWorld = startPt;
  const origPos = {};
  curSel.forEach(id => {
    const nd = c.nodes.find(x => x.id === id);
    if (nd) origPos[id] = { x: nd.x, y: nd.y };
  });

  const ptrId = ev.pointerId;
  try { if (typeof svg.setPointerCapture === 'function' && ptrId !== undefined) svg.setPointerCapture(ptrId); } catch (_) {}

  const applyAt = (curPt, shiftHeld) => {
    if (!_phProteusDrag || !curPt) return;
    _phProteusDrag.lastCurPt = curPt;
    const dx = curPt.x - _phProteusDrag.startWx;
    const dy = curPt.y - _phProteusDrag.startWy;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) _phProteusDrag.moved = true;
    if (!_phProteusDrag.moved) return;
    if (!_phProteusDrag.undoSaved) {
      if (_phPrWireTrail.length > 0 || c.selectedPin) phProteusCancelWireHold();
      phProteusPushUndo(c);
      _phProteusDrag.undoSaved = true;
    }
    const freeDrag = phProteusIsFreeMode(shiftHeld);
    let anyPosChanged = false;
    _phProteusDrag.ids.forEach(id => {
      const nd = c.nodes.find(x => x.id === id);
      const op = _phProteusDrag.origPos[id];
      if (!nd || !op) return;
      let nx, ny;
      if (freeDrag) {
        nx = Math.round(op.x + dx);
        ny = Math.round(op.y + dy);
      } else if (nd.type === 'JUNCTION') {
        const cx = Math.round((op.x + 8 + dx) / PH_PR_GRID) * PH_PR_GRID;
        const cy = Math.round((op.y + 8 + dy) / PH_PR_GRID) * PH_PR_GRID;
        nx = cx - 8;
        ny = cy - 8;
      } else {
        nx = Math.round((op.x + dx) / PH_PR_GRID) * PH_PR_GRID;
        ny = Math.round((op.y + dy) / PH_PR_GRID) * PH_PR_GRID;
      }
      if (nx !== nd.x || ny !== nd.y) {
        nd.x = nx;
        nd.y = ny;
        anyPosChanged = true;
      }
    });
    if (anyPosChanged) phProteusRefreshSvgOnly(true);
  };

  _phProteusDrag = {
    startWx: startPt.x,
    startWy: startPt.y,
    lastCurPt: startPt,
    origPos,
    ids: curSel.slice(),
    moved: false,
    undoSaved: false,
    shiftToggleId,
    applyAt,
    pointerId: ptrId
  };

  const onMove = (me) => {
    if (!_phProteusDrag) return;
    if (_phProteusDrag.pointerId !== undefined && me.pointerId !== undefined && me.pointerId !== _phProteusDrag.pointerId) return;
    const liveSvg = phProteusGetLiveSvg(null);
    if (!liveSvg) return;
    const curPt = phProteusClientToWorld(liveSvg, c, me.clientX, me.clientY);
    _phPrLastPointerWorld = curPt;
    applyAt(curPt, me.shiftKey);
  };

  const cleanup = () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    }
    const sEl = phProteusGetLiveSvg(null);
    if (sEl) {
      try { if (typeof sEl.releasePointerCapture === 'function' && ptrId !== undefined) sEl.releasePointerCapture(ptrId); } catch (_) {}
    }
    _phProteusDrag = null;
    if (_phPrCancelGesture === cleanup) _phPrCancelGesture = null;
  };

  const onCancel = () => {
    cleanup();
    phProteusRefreshLive(true);
  };

  const onUp = (ue) => {
    if (_phProteusDrag && _phProteusDrag.pointerId !== undefined && ue && ue.pointerId !== undefined && ue.pointerId !== _phProteusDrag.pointerId) return;
    const wasMoved = !!(_phProteusDrag && _phProteusDrag.moved);
    const shiftToggleId = _phProteusDrag ? _phProteusDrag.shiftToggleId : null;
    const draggedIds = _phProteusDrag ? _phProteusDrag.ids.slice() : [nodeId];
    cleanup();
    if (wasMoved) {
      _phPrLastNodeClick = { id: null, ts: 0 };
      const candIds = new Set();
      draggedIds.forEach(id => candIds.add(id));
      c.wires.forEach(xw => {
        if (candIds.has(xw.from.nodeId) || candIds.has(xw.to.nodeId)) {
          const nA = c.nodes.find(x => x.id === xw.from.nodeId);
          const nB = c.nodes.find(x => x.id === xw.to.nodeId);
          if (nA && nA.type === 'JUNCTION') candIds.add(nA.id);
          if (nB && nB.type === 'JUNCTION') candIds.add(nB.id);
        }
      });
      const merged = phProteusMergeCollinearJunctions(c, candIds);
      phProteusScheduleDraftSave(null, c);
      phProteusRefreshLive(merged === 0);
      return;
    }
    if (shiftToggleId) {
      const nextSel = phProteusGetSelectedIds(c).filter(id => id !== shiftToggleId);
      phProteusSetSelection(c, nextSel);
      phProteusRefreshLive(true);
      return;
    }
    if (node.type === 'JUNCTION' && !(ue && ue.shiftKey) && phProteusGetSelectedIds(c).length === 1) {
      _phPrLastNodeClick = { id: null, ts: 0 };
      _phPrWireTrail = [];
      _phPrWireUndoPushed = false;
      c.selectedPin = { nodeId, pinId: 'J' };
      c.selectedWireId = null;
      _phPrLastBendTs = Date.now();
      phProteusRefreshLive(true);
      const liveSvg = phProteusGetLiveSvg(null);
      const cx = ue && typeof ue.clientX === 'number' ? ue.clientX : ev.clientX;
      const cy = ue && typeof ue.clientY === 'number' ? ue.clientY : ev.clientY;
      if (liveSvg && typeof cx === 'number' && typeof cy === 'number') {
        const pt = phProteusClientToWorld(liveSvg, c, cx, cy);
        _phPrLastPointerWorld = pt;
        phProteusUpdatePreviewWireAt(c, pt, phProteusIsFreeMode(ue && ue.shiftKey));
      }
      return;
    }
    const now = Date.now();
    const isDbl = (ev && Number(ev.detail) >= 2) || (_phPrLastNodeClick.id === nodeId && (now - _phPrLastNodeClick.ts) < 400);
    if (isDbl) {
      _phPrLastNodeClick = { id: null, ts: 0 };
      if (node.type === 'JUNCTION') {
        c.selectedPin = { nodeId, pinId: 'J' };
        c.selectedWireId = null;
        phProteusRefreshLive(true);
      } else if (typeof phProteusOpenPropModal === 'function') {
        phProteusRefreshLive(true);
        phProteusOpenPropModal(nodeId);
      }
      return;
    }
    _phPrLastNodeClick = { id: nodeId, ts: now };
    phProteusRefreshLive(true);
  };

  _phPrCancelGesture = cleanup;
  if (typeof window !== 'undefined') {
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }
}

function phProteusAttachSvgEvents() {
  const svg = document.getElementById('phProteusSvg');
  if (!svg || svg.dataset?.phWheelBound === '1') return;
  if (svg.dataset) svg.dataset.phWheelBound = '1';
  _phPrPointers.clear();
  _phPrPinch = null;
  if (typeof svg.addEventListener === 'function') {
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : (1 / 1.12);
      phProteusZoomAt(factor, e.clientX, e.clientY);
    }, { passive: false });

    svg.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      _phPrPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (_phPrPointers.size === 2) {
        phProteusCancelActiveGesture();
        const pts = Array.from(_phPrPointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        _phPrPinch = { dist: Math.max(10, dist) };
      }
    }, { capture: true });
    svg.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'touch' || !_phPrPointers.has(e.pointerId)) return;
      _phPrPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (_phPrPointers.size === 2 && _phPrPinch) {
        const pts = Array.from(_phPrPointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        const ratio = dist / Math.max(10, _phPrPinch.dist);
        if (Math.abs(ratio - 1) > 0.025) {
          phProteusZoomAt(ratio, midX, midY);
          _phPrPinch.dist = Math.max(10, dist);
        }
      }
    });
    const clearTouchPtr = (e) => {
      if (e.pointerType !== 'touch') return;
      _phPrPointers.delete(e.pointerId);
      if (_phPrPointers.size < 2) _phPrPinch = null;
    };
    svg.addEventListener('pointerup', clearTouchPtr);
    svg.addEventListener('pointercancel', clearTouchPtr);
  }
}

function phProteusRoundedOrthoPath(pts, radius = 5) {
  if (!Array.isArray(pts) || pts.length < 2) return '';
  // Remove consecutive duplicate points & collinear intermediate points
  const dedup = [];
  pts.forEach(p => {
    const x = Math.round(p[0] * 10) / 10;
    const y = Math.round(p[1] * 10) / 10;
    const prev = dedup[dedup.length - 1];
    if (!prev || Math.hypot(x - prev[0], y - prev[1]) > 0.5) dedup.push([x, y]);
  });
  if (dedup.length < 2) return '';
  const clean = [dedup[0]];
  for (let i = 1; i < dedup.length - 1; i++) {
    const a = clean[clean.length - 1], b = dedup[i], c = dedup[i + 1];
    const sameX = Math.abs(a[0] - b[0]) < 0.5 && Math.abs(b[0] - c[0]) < 0.5;
    const sameY = Math.abs(a[1] - b[1]) < 0.5 && Math.abs(b[1] - c[1]) < 0.5;
    if (!sameX && !sameY) clean.push(b);
  }
  clean.push(dedup[dedup.length - 1]);
  if (clean.length === 2) return `M ${clean[0][0]} ${clean[0][1]} L ${clean[1][0]} ${clean[1][1]}`;
  let d = `M ${clean[0][0]} ${clean[0][1]}`;
  for (let i = 1; i < clean.length - 1; i++) {
    const a = clean[i - 1], b = clean[i], c = clean[i + 1];
    const d1 = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const d2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const r = Math.min(radius, d1 / 2, d2 / 2);
    if (r < 0.8) {
      d += ` L ${b[0]} ${b[1]}`;
      continue;
    }
    const p1x = (b[0] - ((b[0] - a[0]) / d1) * r).toFixed(1);
    const p1y = (b[1] - ((b[1] - a[1]) / d1) * r).toFixed(1);
    const p2x = (b[0] + ((c[0] - b[0]) / d2) * r).toFixed(1);
    const p2y = (b[1] + ((c[1] - b[1]) / d2) * r).toFixed(1);
    d += ` L ${p1x} ${p1y} Q ${b[0]} ${b[1]} ${p2x} ${p2y}`;
  }
  const last = clean[clean.length - 1];
  d += ` L ${last[0]} ${last[1]}`;
  return d;
}

function phProteusWirePoints(n1, p1Id, n2, p2Id, wireIdx = 0) {
  const p1 = phProteusPinCoords(n1, p1Id);
  const p2 = phProteusPinCoords(n2, p2Id);
  if (phProteusWireStyle !== 'ortho') return null;

  const isJ1 = n1.type === 'JUNCTION';
  const isJ2 = n2.type === 'JUNCTION';
  const m1 = PH_PROTEUS_MODELS[n1.type] || { w: 120, h: 80, pins: [] };
  const m2 = PH_PROTEUS_MODELS[n2.type] || { w: 120, h: 80, pins: [] };
  const pin1 = m1.pins.find(p => p.id === p1Id);
  const pin2 = m2.pins.find(p => p.id === p2Id);
  const s1 = pin1 ? pin1.side : 'R';
  const s2 = pin2 ? pin2.side : 'L';

  // Junction-aware clean Manhattan routing (allows user to freely position corners & T-taps!)
  if (isJ1 && isJ2) {
    if (Math.abs(p1.x - p2.x) < 1 || Math.abs(p1.y - p2.y) < 1) return [[p1.x, p1.y], [p2.x, p2.y]];
    return [[p1.x, p1.y], [p2.x, p1.y], [p2.x, p2.y]];
  }
  if (!isJ1 && isJ2) {
    const exitOk = (s1 === 'R' && p2.x >= p1.x + 6) || (s1 === 'L' && p2.x <= p1.x - 6);
    if (exitOk) return [[p1.x, p1.y], [p2.x, p1.y], [p2.x, p2.y]];
    const sx1 = p1.x + (s1 === 'R' ? 18 : -18);
    return [[p1.x, p1.y], [sx1, p1.y], [sx1, p2.y], [p2.x, p2.y]];
  }
  if (isJ1 && !isJ2) {
    const entryOk = (s2 === 'L' && p1.x <= p2.x - 6) || (s2 === 'R' && p1.x >= p2.x + 6);
    if (entryOk) return [[p1.x, p1.y], [p1.x, p2.y], [p2.x, p2.y]];
    const sx2 = p2.x + (s2 === 'R' ? 18 : -18);
    return [[p1.x, p1.y], [sx2, p1.y], [sx2, p2.y], [p2.x, p2.y]];
  }

  const stub = 20;
  const sx1 = p1.x + (s1 === 'R' ? stub : -stub);
  const sx2 = p2.x + (s2 === 'R' ? stub : -stub);
  const stagger = ((wireIdx % 5) - 2) * 6;

  // Case 1: Same-side pins — route outside unless a horizontal leg would cross the opposite body
  if (s1 === s2) {
    const busX = s1 === 'R'
      ? Math.max(sx1, sx2) + (wireIdx % 4) * 7
      : Math.min(sx1, sx2) - (wireIdx % 4) * 7;
    const hSegHitsBox = (xa, xb, y, n, m) => {
      const lo = Math.min(xa, xb), hi = Math.max(xa, xb);
      return hi > n.x + 2 && lo < n.x + m.w - 2 && y >= n.y - 4 && y <= n.y + m.h + 16;
    };
    const crossesBody = hSegHitsBox(p1.x, busX, p1.y, n2, m2) || hSegHitsBox(p2.x, busX, p2.y, n1, m1);
    if (!crossesBody) return [[p1.x, p1.y], [busX, p1.y], [busX, p2.y], [p2.x, p2.y]];
  }

  // Case 2: Forward clean path
  const isForward = (s1 === 'R' && sx1 <= sx2) || (s1 === 'L' && sx1 >= sx2);
  if (isForward) {
    if (Math.abs(p1.y - p2.y) < 1) return [[p1.x, p1.y], [p2.x, p2.y]];
    const lo = Math.min(sx1, sx2), hi = Math.max(sx1, sx2);
    const midX = Math.max(lo, Math.min(hi, Math.round((sx1 + sx2) / 2) + stagger));
    return [[p1.x, p1.y], [midX, p1.y], [midX, p2.y], [p2.x, p2.y]];
  }

  // Case 3: Back-loop / feedback wire — route through open vertical gap or around top/bottom of IC bodies
  const top1 = n1.y, bot1 = n1.y + m1.h + 16;
  const top2 = n2.y, bot2 = n2.y + m2.h + 16;
  const lane = (wireIdx % 4) * 8;
  let routeY;
  if (bot1 + 16 <= top2) {
    routeY = Math.round((bot1 + top2) / 2) + (lane - 12) * 0.5;
  } else if (bot2 + 16 <= top1) {
    routeY = Math.round((bot2 + top1) / 2) + (lane - 12) * 0.5;
  } else {
    const aboveY = Math.min(top1, top2) - 18 - lane;
    const belowY = Math.max(bot1, bot2) + 12 + lane;
    const midPinY = (p1.y + p2.y) / 2;
    routeY = Math.abs(midPinY - aboveY) <= Math.abs(belowY - midPinY) ? aboveY : belowY;
  }
  return [
    [p1.x, p1.y],
    [sx1, p1.y],
    [sx1, routeY],
    [sx2, routeY],
    [sx2, p2.y],
    [p2.x, p2.y]
  ];
}

function phProteusWireMidpoint(n1, p1Id, n2, p2Id, wireIdx = 0) {
  const pts = phProteusWirePoints(n1, p1Id, n2, p2Id, wireIdx);
  if (pts && pts.length >= 2) {
    let total = 0;
    const segs = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      segs.push({ a: pts[i], b: pts[i + 1], len });
      total += len;
    }
    let half = total / 2;
    for (const s of segs) {
      if (half <= s.len && s.len > 0.1) {
        const t = half / s.len;
        return { x: s.a[0] + (s.b[0] - s.a[0]) * t, y: s.a[1] + (s.b[1] - s.a[1]) * t };
      }
      half -= s.len;
    }
  }
  const p1 = phProteusPinCoords(n1, p1Id);
  const p2 = phProteusPinCoords(n2, p2Id);
  return { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
}

function phProteusWirePath(n1, p1Id, n2, p2Id, wireIdx = 0) {
  const p1 = phProteusPinCoords(n1, p1Id);
  const p2 = phProteusPinCoords(n2, p2Id);
  if (phProteusWireStyle !== 'ortho') {
    if (n1.type === 'JUNCTION' && n2.type === 'JUNCTION') {
      return `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`;
    }
    const mx = Math.round((p1.x + p2.x) / 2);
    return `M ${p1.x} ${p1.y} C ${mx} ${p1.y}, ${mx} ${p2.y}, ${p2.x} ${p2.y}`;
  }
  const pts = phProteusWirePoints(n1, p1Id, n2, p2Id, wireIdx);
  return phProteusRoundedOrthoPath(pts);
}

function phProteusRenderSceneInnerHtml(c) {
  const v = phProteusEnsureView(c);
  const vw = PH_PR_BASE_W / v.zoom;
  const vh = PH_PR_BASE_H / v.zoom;
  const selSet = new Set(phProteusGetSelectedIds(c));

  // Count incident wires per pin (for solder junction dots) & find highlighted net root
  const wireCountByPin = {};
  c.wires.forEach(w => {
    if (!w || !w.from || !w.to) return;
    const k1 = `${w.from.nodeId}:${w.from.pinId}`;
    const k2 = `${w.to.nodeId}:${w.to.pinId}`;
    wireCountByPin[k1] = (wireCountByPin[k1] || 0) + 1;
    wireCountByPin[k2] = (wireCountByPin[k2] || 0) + 1;
  });
  let hlRoot = null;
  if (c.selectedWireId) {
    const sw = c.wires.find(w => w.id === c.selectedWireId);
    if (sw) hlRoot = c.pinRoots ? c.pinRoots[`${sw.from.nodeId}:${sw.from.pinId}`] : null;
  } else if (c.selectedPin) {
    hlRoot = c.pinRoots ? c.pinRoots[`${c.selectedPin.nodeId}:${c.selectedPin.pinId}`] : null;
  }

  const wiresSvg = c.wires.map((w, wIdx) => {
    const n1 = c.nodes.find(n => n.id === w.from.nodeId);
    const n2 = c.nodes.find(n => n.id === w.to.nodeId);
    if (!n1 || !n2) return '';
    const k = `${w.from.nodeId}:${w.from.pinId}`;
    const val = c.pinValues[k];
    const meta = c.pinMeta ? c.pinMeta[k] : null;
    const col = phProteusWireColor(val, meta);
    const d = phProteusWirePath(n1, w.from.pinId, n2, w.to.pinId, wIdx);
    const isSelWire = c.selectedWireId === w.id;
    const isNetHl = !!(hlRoot && c.pinRoots && c.pinRoots[k] === hlRoot);
    const active = val === 1 || val === 'ERR' || meta?.mode === 'vcc' || meta?.mode === 'vcc12' || meta?.mode === 'vee12' || meta?.mode === 'pullup' || (meta?.mode === 'analog' && Math.abs(meta.volts) > 0.2) || (typeof val === 'number' && !meta && Math.abs(val) > 0.2);
    const swW = isSelWire ? 3.8 : val === 'ERR' ? 3.5 : active ? 2.8 : 1.8;
    const halo = isNetHl
      ? `<path d="${d}" fill="none" stroke="${isSelWire ? '#ffffff' : '#38bdf8'}" stroke-opacity="${isSelWire ? '0.52' : '0.34'}" stroke-width="${isSelWire ? 9 : 7}" stroke-linecap="round" pointer-events="none"/>`
      : '';
    const bendHandle = isSelWire ? (() => {
      const handlePt = (c._wireClickPt && c._wireClickPt.wireId === w.id && Number.isFinite(c._wireClickPt.x) && Number.isFinite(c._wireClickPt.y))
        ? c._wireClickPt
        : phProteusWireMidpoint(n1, w.from.pinId, n2, w.to.pinId, wIdx);
      const mx = handlePt.x.toFixed(1), my = handlePt.y.toFixed(1);
      return `
        <g class="cursor-grab" onpointerdown="phProteusSplitWireWithBend(event,'${phPrEsc(w.id)}',${mx},${my},true)" onclick="event.stopPropagation()">
          <title>Kéo hoặc bấm để đặt điểm bẻ góc / ngã rẽ chữ T ngay tại vị trí vừa bấm</title>
          <circle cx="${mx}" cy="${my}" r="11" fill="transparent"/>
          <circle cx="${mx}" cy="${my}" r="7" fill="#0c4a6e" stroke="#38bdf8" stroke-width="1.6"/>
          <text x="${mx}" y="${(handlePt.y + 3.5).toFixed(1)}" text-anchor="middle" fill="#e0f2fe" font-size="11" font-weight="bold" pointer-events="none">+</text>
        </g>
      `;
    })() : '';
    return `
      <g class="cursor-pointer" onpointerdown="phProteusWirePointerDown(event,'${phPrEsc(w.id)}')" onclick="event.stopPropagation()">
        <title>Kéo trực tiếp đoạn dây để dời vị trí • Bấm bất kỳ đâu rồi bấm (+) hoặc Alt+Click để đặt điểm bẻ góc ngay tại đó • Đang cầm dây: bấm để cắm nhánh chữ T • Del hoặc nháy đúp để xóa (${phPrEsc(w.from.nodeId)}.${phPrEsc(w.from.pinId)} ↔ ${phPrEsc(w.to.nodeId)}.${phPrEsc(w.to.pinId)} = ${phProteusFormatVal(val, meta)})</title>
        <path d="${d}" fill="none" stroke="transparent" stroke-width="12"/>
        ${halo}
        <path d="${d}" fill="none" stroke="${col}" stroke-width="${swW}" ${val === 'Z' ? 'stroke-dasharray="5 4"' : ''} class="${active ? 'ph-wire-flow' : ''}"/>
      </g>
      ${bendHandle}
    `;
  }).join('');

  const nodesSvg = c.nodes.map(n => {
    const m = PH_PROTEUS_MODELS[n.type];
    if (!m) return '';
    const isSel = selSet.has(n.id);
    if (n.type === 'JUNCTION') {
      const cx = n.x + 8, cy = n.y + 8;
      const pk = `${n.id}:J`;
      const val = c.pinValues[pk];
      const meta = c.pinMeta ? c.pinMeta[pk] : null;
      const pCol = phProteusWireColor(val, meta);
      const incCount = wireCountByPin[pk] || 0;
      const isWiringFrom = c.selectedPin && c.selectedPin.nodeId === n.id;
      const isPinNetHl = !!(hlRoot && c.pinRoots && c.pinRoots[pk] === hlRoot);
      const canTapNow = !!(c.selectedPin && c.selectedPin.nodeId !== n.id);
      const rCore = isWiringFrom ? 6.5 : incCount >= 3 ? 5.5 : 4.5;
      return `
        <g class="${canTapNow ? 'cursor-crosshair' : 'cursor-grab'}" onpointerdown="phProteusStartDrag(event,'${n.id}')">
          <title>Điểm bẻ góc / Nối nhánh (${incCount} dây • ${phProteusFormatVal(val, meta)}) — Bấm 1 lần để kéo dây nhánh mới • Kéo chấm tròn để dời góc • Alt+Kéo (hoặc kéo nút ↗) để rút dây trực tiếp</title>
          <circle cx="${cx}" cy="${cy}" r="13" fill="transparent"/>
          ${canTapNow ? `<circle cx="${cx}" cy="${cy}" r="9.5" fill="rgba(56,189,248,0.12)" stroke="#38bdf8" stroke-width="1.3" stroke-dasharray="3 2" pointer-events="none"/>` : ''}
          ${(isSel || isPinNetHl) ? `<circle cx="${cx}" cy="${cy}" r="8.5" fill="none" stroke="${isSel ? '#38bdf8' : '#7dd3fc'}" stroke-width="1.8" pointer-events="none"/>` : ''}
          <circle cx="${cx}" cy="${cy}" r="${rCore}" fill="${isWiringFrom ? '#38bdf8' : pCol}" stroke="${isSel || isWiringFrom ? '#ffffff' : '#0f172a'}" stroke-width="1.6"/>
        </g>
        ${isSel && !c.selectedPin ? `
          <g class="cursor-crosshair" onpointerdown="phProteusPullWireFromJunction(event,'${n.id}')" onclick="event.stopPropagation()">
            <title>Kéo dây trực tiếp ra từ điểm bẻ góc này</title>
            <circle cx="${cx + 15}" cy="${cy - 15}" r="10" fill="transparent"/>
            <circle cx="${cx + 15}" cy="${cy - 15}" r="6.5" fill="#0284c7" stroke="#e0f2fe" stroke-width="1.3"/>
            <text x="${cx + 15}" y="${cy - 11.5}" text-anchor="middle" fill="#ffffff" font-size="9" font-weight="bold" pointer-events="none">↗</text>
          </g>
        ` : ''}
      `;
    }
    const note = c.nodeNotes[n.id] || '';
    const isErr = m.pins.some(p => c.pinValues[`${n.id}:${p.id}`] === 'ERR');
    const bodyFill = n.type === 'VCC_5V' ? '#241019'
      : n.type === 'VCC_12V' ? '#23180c'
        : n.type === 'VEE_N12V' ? '#1c1028'
          : n.type === 'PULL_UP' ? '#0c201b'
            : (n.type === 'GND' || n.type === 'PULL_DOWN') ? '#0f172a'
              : '#131b2b';
    const borderCol = isErr ? '#ef4444'
      : isSel ? '#38bdf8'
        : n.type === 'VCC_5V' ? '#fb7185'
          : n.type === 'VCC_12V' ? '#fb923c'
            : n.type === 'VEE_N12V' ? '#c084fc'
              : n.type === 'PULL_UP' ? '#34d399'
                : n.type === 'PULL_DOWN' ? '#64748b'
                  : n.type === 'GND' ? '#94a3b8'
                    : (m.kind === 'source' ? '#f59e0b' : m.kind === 'probe' ? '#10b981' : '#475569');

    let extraUi = '';
    if (n.type === 'VCC_5V') {
      const cx = n.x + 24, topY = n.y + 24;
      extraUi = `
        <line x1="${cx - 11}" y1="${topY}" x2="${cx + 11}" y2="${topY}" stroke="#fb7185" stroke-width="2.6" stroke-linecap="round" pointer-events="none"/>
        <polygon points="${cx},${topY - 6} ${cx - 6},${topY} ${cx + 6},${topY}" fill="#fb7185" pointer-events="none"/>
        <line x1="${cx}" y1="${topY}" x2="${cx}" y2="${topY + 13}" stroke="#fb7185" stroke-width="2.2" stroke-linecap="round" pointer-events="none"/>
        <circle cx="${cx}" cy="${topY + 15}" r="2.5" fill="#fda4af" pointer-events="none"/>
      `;
    } else if (n.type === 'VCC_12V') {
      const cx = n.x + 24, topY = n.y + 24;
      extraUi = `
        <line x1="${cx - 11}" y1="${topY}" x2="${cx + 11}" y2="${topY}" stroke="#fb923c" stroke-width="2.6" stroke-linecap="round" pointer-events="none"/>
        <polygon points="${cx},${topY - 6} ${cx - 6},${topY} ${cx + 6},${topY}" fill="#fb923c" pointer-events="none"/>
        <line x1="${cx}" y1="${topY}" x2="${cx}" y2="${topY + 13}" stroke="#fb923c" stroke-width="2.2" stroke-linecap="round" pointer-events="none"/>
        <circle cx="${cx}" cy="${topY + 15}" r="2.5" fill="#fed7aa" pointer-events="none"/>
      `;
    } else if (n.type === 'VEE_N12V') {
      const cx = n.x + 24, topY = n.y + 19;
      extraUi = `
        <circle cx="${cx}" cy="${topY + 1}" r="2.5" fill="#e9d5ff" pointer-events="none"/>
        <line x1="${cx}" y1="${topY + 3}" x2="${cx}" y2="${topY + 15}" stroke="#c084fc" stroke-width="2.2" stroke-linecap="round" pointer-events="none"/>
        <line x1="${cx - 11}" y1="${topY + 15}" x2="${cx + 11}" y2="${topY + 15}" stroke="#c084fc" stroke-width="2.6" stroke-linecap="round" pointer-events="none"/>
        <polygon points="${cx},${topY + 21} ${cx - 6},${topY + 15} ${cx + 6},${topY + 15}" fill="#c084fc" pointer-events="none"/>
      `;
    } else if (n.type === 'GND') {
      const cx = n.x + 24, topY = n.y + 19;
      extraUi = `
        <line x1="${cx}" y1="${topY}" x2="${cx}" y2="${topY + 9}" stroke="#cbd5e1" stroke-width="2.2" stroke-linecap="round" pointer-events="none"/>
        <line x1="${cx - 12}" y1="${topY + 9}" x2="${cx + 12}" y2="${topY + 9}" stroke="#cbd5e1" stroke-width="2.3" stroke-linecap="round" pointer-events="none"/>
        <line x1="${cx - 8}" y1="${topY + 14}" x2="${cx + 8}" y2="${topY + 14}" stroke="#94a3b8" stroke-width="2" stroke-linecap="round" pointer-events="none"/>
        <line x1="${cx - 4}" y1="${topY + 19}" x2="${cx + 4}" y2="${topY + 19}" stroke="#64748b" stroke-width="1.8" stroke-linecap="round" pointer-events="none"/>
      `;
    } else if (n.type === 'PULL_UP') {
      const cx = n.x + 24, topY = n.y + 18;
      extraUi = `
        <line x1="${cx - 9}" y1="${topY}" x2="${cx + 9}" y2="${topY}" stroke="#fb7185" stroke-width="2.2" stroke-linecap="round" pointer-events="none"/>
        <polyline points="${cx},${topY} ${cx},${topY + 4} ${cx - 5},${topY + 7} ${cx + 5},${topY + 11} ${cx - 5},${topY + 15} ${cx + 5},${topY + 19} ${cx},${topY + 22} ${cx},${topY + 26}" fill="none" stroke="#34d399" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" pointer-events="none"/>
        <circle cx="${cx}" cy="${topY + 26}" r="2.2" fill="#6ee7b7" pointer-events="none"/>
      `;
    } else if (n.type === 'PULL_DOWN') {
      const cx = n.x + 24, topY = n.y + 18;
      extraUi = `
        <circle cx="${cx}" cy="${topY + 1}" r="2.2" fill="#cbd5e1" pointer-events="none"/>
        <polyline points="${cx},${topY + 2} ${cx},${topY + 5} ${cx - 5},${topY + 8} ${cx + 5},${topY + 12} ${cx - 5},${topY + 16} ${cx},${topY + 19} ${cx},${topY + 22}" fill="none" stroke="#94a3b8" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" pointer-events="none"/>
        <line x1="${cx - 9}" y1="${topY + 22}" x2="${cx + 9}" y2="${topY + 22}" stroke="#cbd5e1" stroke-width="2" stroke-linecap="round" pointer-events="none"/>
        <line x1="${cx - 5}" y1="${topY + 26}" x2="${cx + 5}" y2="${topY + 26}" stroke="#64748b" stroke-width="1.7" stroke-linecap="round" pointer-events="none"/>
      `;
    } else if (n.type === 'INPUT_BIT') {
      const on = !!n.state.val;
      extraUi = `<rect x="${n.x + 10}" y="${n.y + 19}" width="44" height="20" rx="5" fill="${on ? '#059669' : '#1e293b'}" class="cursor-pointer" onpointerdown="event.stopPropagation()" onclick="phProteusNodeAction(event,'${n.id}','toggleBit')"/><text x="${n.x + 32}" y="${n.y + 33}" text-anchor="middle" fill="#fff" font-size="11" font-family="monospace" font-weight="bold" pointer-events="none">${on ? '1' : '0'}</text>`;
    } else if (n.type === 'INPUT_4BIT') {
      extraUi = `
        <rect x="${n.x + 10}" y="${n.y + 52}" width="26" height="20" rx="4" fill="#1e293b" stroke="#475569" class="cursor-pointer" onpointerdown="event.stopPropagation()" onclick="phProteusNodeAction(event,'${n.id}','step4',-1)"/><text x="${n.x + 23}" y="${n.y + 66}" text-anchor="middle" fill="#fff" font-size="11" font-family="monospace" pointer-events="none">-1</text>
        <rect x="${n.x + 42}" y="${n.y + 52}" width="26" height="20" rx="4" fill="#1e293b" stroke="#475569" class="cursor-pointer" onpointerdown="event.stopPropagation()" onclick="phProteusNodeAction(event,'${n.id}','step4',1)"/><text x="${n.x + 55}" y="${n.y + 66}" text-anchor="middle" fill="#fff" font-size="11" font-family="monospace" pointer-events="none">+1</text>
      `;
    } else if (n.type === 'DC_SOURCE') {
      extraUi = `
        <rect x="${n.x + 8}" y="${n.y + 30}" width="28" height="18" rx="4" fill="#1e293b" stroke="#475569" class="cursor-pointer" onpointerdown="event.stopPropagation()" onclick="phProteusNodeAction(event,'${n.id}','stepV',-1)"/><text x="${n.x + 22}" y="${n.y + 43}" text-anchor="middle" fill="#fff" font-size="10" font-family="monospace" pointer-events="none">-1V</text>
        <rect x="${n.x + 40}" y="${n.y + 30}" width="28" height="18" rx="4" fill="#1e293b" stroke="#475569" class="cursor-pointer" onpointerdown="event.stopPropagation()" onclick="phProteusNodeAction(event,'${n.id}','stepV',1)"/><text x="${n.x + 54}" y="${n.y + 43}" text-anchor="middle" fill="#fff" font-size="10" font-family="monospace" pointer-events="none">+1V</text>
      `;
    } else if (n.type === 'VOLTMETER') {
      const disp = n.state.err ? 'ERR!' : n.state.hiZ ? 'Hi-Z' : `${n.state.v >= 0 ? '+' : ''}${Number(n.state.v || 0).toFixed(2)}V`;
      const dispCol = n.state.err || n.state.sat ? '#f87171' : n.state.hiZ ? '#fbbf24' : '#38bdf8';
      extraUi = `
        <rect x="${n.x + 34}" y="${n.y + 21}" width="${m.w - 42}" height="24" rx="5" fill="#040812" stroke="#1e293b" stroke-width="1" pointer-events="none"/>
        <text x="${n.x + 34 + (m.w - 42) / 2}" y="${n.y + 37}" text-anchor="middle" fill="${dispCol}" font-size="12" font-family="monospace" font-weight="bold" pointer-events="none">${phPrEsc(disp)}</text>
      `;
    } else if (n.type === 'CLOCK_GEN') {
      extraUi = `<rect x="${n.x + 8}" y="${n.y + 24}" width="54" height="20" rx="5" fill="#059669" class="cursor-pointer" onpointerdown="event.stopPropagation()" onclick="phProteusNodeAction(event,'${n.id}','pulse')"/><text x="${n.x + 35}" y="${n.y + 38}" text-anchor="middle" fill="#fff" font-size="10" font-weight="bold" pointer-events="none">⚡ CLK↑</text>`;
    } else if (n.type === 'HEX_DISPLAY') {
      extraUi = `<text x="${n.x + m.w - 30}" y="${n.y + 68}" text-anchor="middle" fill="${n.state.err ? '#f87171' : n.state.hiZ ? '#fbbf24' : '#34d399'}" font-size="30" font-family="monospace" font-weight="bold" pointer-events="none">${phPrEsc(n.state.hex || '0')}</text>`;
    } else if (n.type === '74LS47' || n.type === 'CD4511') {
      const sm = Number(n.state.segMask ?? 0x3F);
      const bx = n.x + 64, by = n.y + 62;
      const onCol = n.type === 'CD4511' ? '#34d399' : '#f43f5e';
      const segCol = (bit) => (sm & bit) ? onCol : '#1e293b';
      extraUi = `
        <rect x="${bx - 5}" y="${by - 6}" width="36" height="54" rx="5" fill="#040812" stroke="#1e293b" stroke-width="1" pointer-events="none"/>
        <line x1="${bx + 4}" y1="${by}" x2="${bx + 22}" y2="${by}" stroke="${segCol(1)}" stroke-width="3.2" stroke-linecap="round" pointer-events="none"/>
        <line x1="${bx + 24}" y1="${by + 2}" x2="${bx + 24}" y2="${by + 19}" stroke="${segCol(2)}" stroke-width="3.2" stroke-linecap="round" pointer-events="none"/>
        <line x1="${bx + 24}" y1="${by + 23}" x2="${bx + 24}" y2="${by + 40}" stroke="${segCol(4)}" stroke-width="3.2" stroke-linecap="round" pointer-events="none"/>
        <line x1="${bx + 4}" y1="${by + 42}" x2="${bx + 22}" y2="${by + 42}" stroke="${segCol(8)}" stroke-width="3.2" stroke-linecap="round" pointer-events="none"/>
        <line x1="${bx + 2}" y1="${by + 23}" x2="${bx + 2}" y2="${by + 40}" stroke="${segCol(16)}" stroke-width="3.2" stroke-linecap="round" pointer-events="none"/>
        <line x1="${bx + 2}" y1="${by + 2}" x2="${bx + 2}" y2="${by + 19}" stroke="${segCol(32)}" stroke-width="3.2" stroke-linecap="round" pointer-events="none"/>
        <line x1="${bx + 4}" y1="${by + 21}" x2="${bx + 22}" y2="${by + 21}" stroke="${segCol(64)}" stroke-width="3.2" stroke-linecap="round" pointer-events="none"/>
      `;
    } else if (n.type === 'LED_PROBE') {
      const lv = n.state.last;
      const fill = lv === 'ERR' ? '#ef4444' : lv === 'Z' ? '#f59e0b' : (phPrBit(lv) ? '#10b981' : '#1e293b');
      extraUi = `<circle cx="${n.x + m.w - 22}" cy="${n.y + 28}" r="10" fill="${fill}" stroke="#cbd5e1" stroke-width="1.5" pointer-events="none"/>`;
    } else if (n.type === 'WAVE_GEN') {
      const wType = n.state.wave || 'sine';
      const wTxt = wType === 'sq' ? '⊓⊔' : wType === 'tri' ? '∧∨' : '∿';
      extraUi = `
        <rect x="${n.x + 8}" y="${n.y + 28}" width="32" height="22" rx="4" fill="#1e293b" stroke="#38bdf8" class="cursor-pointer" onpointerdown="event.stopPropagation()" onclick="phProteusNodeAction(event,'${n.id}','cycleWave')"/><text x="${n.x + 24}" y="${n.y + 43}" text-anchor="middle" fill="#7dd3fc" font-size="12" font-weight="bold" pointer-events="none">${wTxt}</text>
        <rect x="${n.x + 44}" y="${n.y + 28}" width="42" height="22" rx="4" fill="#059669" class="cursor-pointer" onpointerdown="event.stopPropagation()" onclick="phProteusNodeAction(event,'${n.id}','pulse')"/><text x="${n.x + 65}" y="${n.y + 42}" text-anchor="middle" fill="#fff" font-size="9.5" font-weight="bold" pointer-events="none">⚡ Bước</text>
      `;
    } else if (n.type === 'SCOPE_MINI') {
      const sx = n.x + 38, sy = n.y + 20, sw = m.w - 48, sh = m.h - 28;
      const midY = sy + sh / 2;
      const samples = Array.isArray(n.state.samples) ? n.state.samples : [];
      const polyPts = samples.length >= 2
        ? samples.map((val, idx) => {
          const px = sx + (idx / Math.max(1, samples.length - 1)) * sw;
          const py = midY - (phPrClamp(val, -12, 12) / 12.5) * (sh * 0.44);
          return `${px.toFixed(1)},${py.toFixed(1)}`;
        }).join(' ')
        : samples.length === 1
          ? `${sx.toFixed(1)},${(midY - (phPrClamp(samples[0], -12, 12) / 12.5) * (sh * 0.44)).toFixed(1)} ${(sx + sw).toFixed(1)},${(midY - (phPrClamp(samples[0], -12, 12) / 12.5) * (sh * 0.44)).toFixed(1)}`
          : '';
      extraUi = `
        <rect x="${sx}" y="${sy}" width="${sw}" height="${sh}" rx="5" fill="#040812" stroke="${n.state.err ? '#ef4444' : '#1e293b'}" stroke-width="1" pointer-events="none"/>
        <line x1="${sx}" y1="${midY}" x2="${sx + sw}" y2="${midY}" stroke="#1e293b" stroke-dasharray="3 2" stroke-width="1" pointer-events="none"/>
        ${n.state.err
          ? `<text x="${sx + sw / 2}" y="${midY + 3}" text-anchor="middle" fill="#f87171" font-size="9" font-family="monospace" font-weight="bold" pointer-events="none">ERR! SHORT</text>`
          : (polyPts ? `<polyline points="${polyPts}" fill="none" stroke="#34d399" stroke-width="1.8" stroke-linejoin="round" pointer-events="none"/>` : `<text x="${sx + sw / 2}" y="${midY + 3}" text-anchor="middle" fill="#475569" font-size="8.5" font-family="monospace" pointer-events="none">Bấm CLK↑</text>`)}
      `;
    }

    const pinsSvg = m.pins.map(p => {
      const pt = phProteusPinCoords(n, p.id);
      const pk = `${n.id}:${p.id}`;
      const val = c.pinValues[pk];
      const meta = c.pinMeta ? c.pinMeta[pk] : null;
      const pCol = phProteusWireColor(val, meta);
      const isWiringFrom = c.selectedPin && c.selectedPin.nodeId === n.id && c.selectedPin.pinId === p.id;
      const isPinNetHl = !!(hlRoot && c.pinRoots && c.pinRoots[pk] === hlRoot);
      const isJunction = (wireCountByPin[pk] || 0) >= 2;
      const lblX = p.side === 'L' ? (pt.x + 9) : (pt.x - 9);
      const anchor = p.side === 'L' ? 'start' : 'end';
      let pinLabel = p.label;
      if (n.type === 'PULL_UP' && p.id === 'OUT') {
        const rk = phPrClamp(Number(n.state?.rk ?? 4.7), 0.1, 1000);
        pinLabel = `${phPrFmtRk(rk)}k↑`;
      } else if (n.type === 'PULL_DOWN' && p.id === 'OUT') {
        const rk = phPrClamp(Number(n.state?.rk ?? 10.0), 0.1, 1000);
        pinLabel = `${phPrFmtRk(rk)}k↓`;
      }
      return `
        <g class="cursor-pointer" onpointerdown="if(event.button===0) event.stopPropagation()" onclick="phProteusPinClick(event,'${n.id}','${p.id}')">
          <title>${phPrEsc(m.code)}.${phPrEsc(pinLabel)} = ${phProteusFormatVal(val, meta)} (Bấm để nối dây)</title>
          <circle cx="${pt.x}" cy="${pt.y}" r="11" fill="transparent"/>
          ${isPinNetHl ? `<circle cx="${pt.x}" cy="${pt.y}" r="9" fill="none" stroke="#38bdf8" stroke-width="1.7" pointer-events="none"/>` : ''}
          ${isJunction ? `<circle cx="${pt.x}" cy="${pt.y}" r="7" fill="none" stroke="${pCol}" stroke-opacity="0.7" stroke-width="1.4" pointer-events="none"/>` : ''}
          <circle cx="${pt.x}" cy="${pt.y}" r="${isWiringFrom ? 7 : 5}" fill="${isWiringFrom ? '#38bdf8' : pCol}" stroke="${isWiringFrom || isPinNetHl ? '#ffffff' : '#0f172a'}" stroke-width="1.8"/>
          <text x="${lblX}" y="${pt.y + 3.5}" text-anchor="${anchor}" fill="#cbd5e1" font-size="9.5" font-family="monospace" pointer-events="none">${phPrEsc(pinLabel)}</text>
        </g>
      `;
    }).join('');

    const delBadge = `
      <g class="cursor-pointer" onpointerdown="event.stopPropagation()" onclick="phProteusDeleteNodeById(event,'${n.id}')">
        <title>Xóa nhanh ${phPrEsc(m.code)} (hoặc chọn rồi bấm phím Del)</title>
        <circle cx="${n.x + m.w - 4}" cy="${n.y + 4}" r="8" fill="#7f1d1d" stroke="#f87171" stroke-width="1.3"/>
        <text x="${n.x + m.w - 4}" y="${n.y + 7.5}" text-anchor="middle" fill="#fecaca" font-size="11" font-weight="bold" pointer-events="none">×</text>
      </g>
    `;

    const titleCol = n.type === 'VCC_5V' ? '#fda4af'
      : n.type === 'VCC_12V' ? '#fdba74'
        : n.type === 'VEE_N12V' ? '#e9d5ff'
          : n.type === 'PULL_UP' ? '#6ee7b7'
            : (n.type === 'GND' || n.type === 'PULL_DOWN') ? '#cbd5e1'
              : '#f8fafc';
    const noteCol = isErr ? '#fca5a5'
      : n.type === 'VCC_5V' ? '#fda4af'
        : n.type === 'VCC_12V' ? '#fdba74'
          : n.type === 'VEE_N12V' ? '#d8b4fe'
            : n.type === 'PULL_UP' ? '#6ee7b7'
              : (n.type === 'GND' || n.type === 'PULL_DOWN') ? '#94a3b8'
                : '#7dd3fc';

    return `
      <g>
        ${isSel ? `<rect x="${n.x - 4}" y="${n.y - 4}" width="${m.w + 8}" height="${m.h + 8}" rx="11" fill="rgba(56,189,248,0.08)" stroke="#38bdf8" stroke-width="1.4" stroke-dasharray="4 3" pointer-events="none"/>` : ''}
        <rect x="${n.x}" y="${n.y}" width="${m.w}" height="${m.h}" rx="8" fill="${bodyFill}" stroke="${borderCol}" stroke-width="${isSel || isErr ? 2.2 : 1.4}"
          class="cursor-grab" onpointerdown="phProteusStartDrag(event,'${n.id}')"><title>${phPrEsc(m.code)} — ${phPrEsc(m.label)} • Kéo để di chuyển • Nháy đúp để xem thuộc tính &amp; Pinout</title></rect>
        <text x="${n.x + m.w / 2 - 4}" y="${n.y + 13}" text-anchor="middle" fill="${titleCol}" font-size="11" font-weight="bold" font-family="monospace" pointer-events="none">${phPrEsc(m.code)}</text>
        ${note ? `<text x="${n.x + m.w / 2}" y="${n.y + m.h + 12}" text-anchor="middle" fill="${noteCol}" font-size="10" font-family="monospace" pointer-events="none">${phPrEsc(note)}</text>` : ''}
        ${extraUi}
        ${pinsSvg}
        ${delBadge}
      </g>
    `;
  }).join('');

  return `
    ${c.nodes.length === 0 ? `<text x="${v.panX + vw / 2}" y="${v.panY + vh / 2}" text-anchor="middle" fill="#475569" font-size="15" font-family="sans-serif" pointer-events="none">Sandbox trống — Bấm IC ở kho bên trên để thả vào mạch, hoặc gọi 1 mẫu sẵn!</text>` : ''}
    ${wiresSvg}
    ${nodesSvg}
  `;
}

function phProteusRenderSvgHtml(c) {
  const v = phProteusEnsureView(c);
  const vw = PH_PR_BASE_W / v.zoom;
  const vh = PH_PR_BASE_H / v.zoom;
  const bx = Math.floor((v.panX - vw) / 20) * 20;
  const by = Math.floor((v.panY - vh) / 20) * 20;
  const bw = Math.ceil(vw * 3);
  const bh = Math.ceil(vh * 3);
  const cursorStyle = (phProteusToolMode === 'pan' || _phProteusSpaceDown) ? 'grab' : 'crosshair';
  return `
    <svg id="phProteusSvg" viewBox="${v.panX.toFixed(1)} ${v.panY.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}"
      onpointerdown="phProteusCanvasPointerDown(event)"
      onpointermove="phProteusCanvasPointerMove(event)"
      oncontextmenu="return false;"
      class="w-full h-[520px] select-none block rounded-xl" style="-webkit-user-select:none; user-select:none; touch-action:none; cursor:${cursorStyle};">
      <defs>
        <pattern id="phPrGrid" width="20" height="20" patternUnits="userSpaceOnUse">
          <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#121c2e" stroke-width="0.65"/>
          <circle cx="0" cy="0" r="1.25" fill="#2a3a54"/>
          <circle cx="20" cy="0" r="1.25" fill="#2a3a54"/>
          <circle cx="0" cy="20" r="1.25" fill="#2a3a54"/>
          <circle cx="20" cy="20" r="1.25" fill="#2a3a54"/>
        </pattern>
      </defs>
      <rect id="phPrInfiniteBg" x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="#070b14"/>
      <rect id="phPrInfiniteGrid" x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="url(#phPrGrid)"/>
      <g id="phPrScene">${phProteusRenderSceneInnerHtml(c)}</g>
      <path id="phPrPreviewWire" d="" fill="none" stroke="#38bdf8" stroke-width="2.2" stroke-dasharray="6 4" visibility="hidden" pointer-events="none"/>
      <rect id="phPrMarqueeRect" x="0" y="0" width="0" height="0" fill="rgba(56,189,248,0.14)" stroke="#38bdf8" stroke-width="1.5" stroke-dasharray="5 3" visibility="hidden" pointer-events="none"/>
    </svg>
  `;
}

function phProteusLibSortRank(id, m) {
  const fixedOrder = [
    'VCC_5V', 'GND', 'VCC_12V', 'VEE_N12V', 'PULL_UP', 'PULL_DOWN', 'JUNCTION',
    'INPUT_BIT', 'INPUT_4BIT', 'CLOCK_GEN', 'DC_SOURCE', 'WAVE_GEN',
    'LED_PROBE', 'HEX_DISPLAY', 'VOLTMETER', 'SCOPE_MINI'
  ];
  const fi = fixedOrder.indexOf(id);
  if (fi >= 0) return [0, fi, id];
  if (m.kind === 'digital') {
    const numMatch = id.match(/^74LS(\d+)$/i);
    if (numMatch) return [1, Number(numMatch[1]), id];
    if (id.startsWith('CD')) return [2, 0, id];
    return [3, 0, id]; // 6264 SRAM after 74LS & CD40
  }
  return [4, m.kind === 'mixed' ? 1 : 0, id];
}

function phProteusRenderLibChipsHtml() {
  const q = phProteusLibQuery.trim().toLowerCase();
  const entries = Object.entries(PH_PROTEUS_MODELS).filter(([id, m]) => {
    const catOk = phProteusLibCat === 'all'
      || (phProteusLibCat === 'io' && (m.kind === 'source' || m.kind === 'probe' || m.kind === 'junction'))
      || (phProteusLibCat === 'digital' && m.kind === 'digital')
      || (phProteusLibCat === 'analog' && (m.kind === 'analog' || m.kind === 'mixed'));
    if (!catOk) return false;
    if (!q) return true;
    return `${id} ${m.code} ${m.label}`.toLowerCase().includes(q);
  }).sort(([idA, mA], [idB, mB]) => {
    const rA = phProteusLibSortRank(idA, mA);
    const rB = phProteusLibSortRank(idB, mB);
    if (rA[0] !== rB[0]) return rA[0] - rB[0];
    if (rA[1] !== rB[1]) return rA[1] - rB[1];
    return String(rA[2]).localeCompare(String(rB[2]));
  });
  if (!entries.length) return `<span class="text-[11px] text-slate-500">Không tìm thấy linh kiện khớp "${phPrEsc(phProteusLibQuery)}".</span>`;
  return entries.map(([id, m]) => {
    const tone = id === 'VCC_5V' ? 'border-rose-500/60 text-rose-200 bg-rose-950/40 hover:bg-rose-500/20 font-bold'
      : id === 'GND' ? 'border-slate-500/70 text-slate-200 bg-slate-900 hover:bg-slate-700/60 font-bold'
        : id === 'VCC_12V' ? 'border-orange-500/60 text-orange-200 bg-orange-950/35 hover:bg-orange-500/20 font-bold'
          : id === 'VEE_N12V' ? 'border-purple-500/60 text-purple-200 bg-purple-950/35 hover:bg-purple-500/20 font-bold'
            : id === 'PULL_UP' ? 'border-emerald-500/60 text-emerald-200 bg-emerald-950/35 hover:bg-emerald-500/20 font-bold'
              : id === 'PULL_DOWN' ? 'border-slate-500/60 text-slate-300 bg-slate-900/90 hover:bg-slate-700/60 font-bold'
                : id === 'JUNCTION' ? 'border-cyan-500/60 text-cyan-200 bg-cyan-950/35 hover:bg-cyan-500/20 font-bold'
                  : m.kind === 'source' ? 'border-amber-500/40 text-amber-200 hover:bg-amber-500/15'
                    : m.kind === 'probe' ? 'border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/15'
                      : m.kind === 'digital' ? 'border-sky-500/40 text-sky-200 hover:bg-sky-500/15'
                        : 'border-violet-500/40 text-violet-200 hover:bg-violet-500/15';
    const prefix = (id === 'VCC_5V' || id === 'VCC_12V' || id === 'VEE_N12V') ? '⚡ ' : id === 'GND' ? '⏚ ' : (id === 'PULL_UP' || id === 'PULL_DOWN') ? '⏧ ' : id === 'JUNCTION' ? '● ' : '+ ';
    return `<button type="button" onclick="phProteusAddNode('${phPrEsc(id)}')" title="${phPrEsc(m.label)}" class="px-2 py-1 rounded-lg bg-slate-950 border ${tone} text-[11px] font-mono transition">${prefix}${phPrEsc(m.code)}</button>`;
  }).join('');
}

function phProteusRenderInspectorHtml(c) {
  if (c.selectedWireId) {
    const w = c.wires.find(x => x.id === c.selectedWireId);
    if (w) {
      const n1 = c.nodes.find(x => x.id === w.from.nodeId);
      const n2 = c.nodes.find(x => x.id === w.to.nodeId);
      const k = `${w.from.nodeId}:${w.from.pinId}`;
      const val = c.pinValues[k];
      const meta = c.pinMeta ? c.pinMeta[k] : null;
      const root = c.pinRoots ? c.pinRoots[k] : null;
      const netWires = root ? c.wires.filter(x => c.pinRoots && c.pinRoots[`${x.from.nodeId}:${x.from.pinId}`] === root) : [w];
      const netPins = root ? Object.entries(c.pinRoots).filter(([, r]) => r === root).length : 2;
      const n1Lbl = `${PH_PROTEUS_MODELS[n1?.type]?.code || w.from.nodeId}.${w.from.pinId}`;
      const n2Lbl = `${PH_PROTEUS_MODELS[n2?.type]?.code || w.to.nodeId}.${w.to.pinId}`;
      return `
        <div class="px-3 py-2 rounded-xl bg-slate-950/90 border border-sky-400/50 text-xs flex flex-wrap items-center gap-2.5">
          <span class="font-mono font-bold text-sky-300">🧵 Dây đang chọn: ${phPrEsc(n1Lbl)} ↔ ${phPrEsc(n2Lbl)}</span>
          <span class="font-mono text-emerald-300 text-[11px] px-1.5 py-0.5 rounded bg-emerald-950/50 border border-emerald-500/30">${phPrEsc(phProteusFormatVal(val, meta))}</span>
          <span class="text-slate-400 text-[11px]">Cùng mạng (Net): <b class="text-sky-200">${netWires.length}</b> dây • <b class="text-sky-200">${netPins}</b> chân đang sáng</span>
          <div class="flex items-center gap-1.5 ml-auto flex-wrap">
            <button type="button" onclick="phProteusSplitWireWithBend(event,'${phPrEsc(w.id)}')" class="px-2.5 py-1 rounded-lg bg-sky-600/25 hover:bg-sky-600/40 text-sky-200 border border-sky-400/50 font-bold text-[11px]" title="Chèn điểm bẻ góc / ngã rẽ chữ T ngay tại vị trí vừa bấm trên dây (hoặc Alt+Click)">📐 + Điểm bẻ tại đây</button>
            <button type="button" onclick="phProteusDeleteWire(event,'${phPrEsc(w.id)}')" class="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-[11px]">🗑 Xóa dây này (Del)</button>
            ${netWires.length > 1 ? `<button type="button" onclick="phProteusDeleteNetWires(event,'${phPrEsc(w.id)}')" class="px-2 py-1 rounded-lg bg-rose-950/80 hover:bg-rose-900 text-rose-200 border border-rose-500/40 text-[11px]">Xóa cả mạng (${netWires.length})</button>` : ''}
          </div>
        </div>
      `;
    }
  }
  const selIds = phProteusGetSelectedIds(c);
  if (selIds.length !== 1) return '';
  const n = c.nodes.find(x => x.id === selIds[0]);
  if (!n) return '';
  const m = PH_PROTEUS_MODELS[n.type];
  if (!m) return '';
  if (n.type === 'JUNCTION') {
    const pk = `${n.id}:J`;
    const val = c.pinValues[pk];
    const meta = c.pinMeta ? c.pinMeta[pk] : null;
    const incCount = c.wires.filter(w => w.from.nodeId === n.id || w.to.nodeId === n.id).length;
    return `
      <div class="px-3 py-2 rounded-xl bg-slate-950/90 border border-cyan-400/50 text-xs flex flex-wrap items-center gap-2.5">
        <span class="font-mono font-bold text-cyan-300">● Điểm bẻ dây / Ngã rẽ chữ T</span>
        <span class="font-mono text-emerald-300 text-[11px] px-1.5 py-0.5 rounded bg-emerald-950/50 border border-emerald-500/30">${phPrEsc(phProteusFormatVal(val, meta))}</span>
        <span class="text-slate-400 text-[11px]">Đang nối <b class="text-cyan-200">${incCount}</b> nhánh • Bấm 1 lần hoặc kéo nút ↗ để rút dây nhánh mới • Kéo chấm tròn để dời góc</span>
        <div class="flex items-center gap-1.5 ml-auto flex-wrap">
          <button type="button" onclick="phProteusStartWireFromJunction(event,'${phPrEsc(n.id)}')" class="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-[11px]">🔌 Nối nhánh dây từ đây</button>
          ${incCount === 2 ? `<button type="button" onclick="phProteusBypassJunction(event,'${phPrEsc(n.id)}')" class="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 text-[11px]">〰 Tháo góc (nối thẳng)</button>` : ''}
          <button type="button" onclick="phProteusDeleteNodeById(event,'${phPrEsc(n.id)}')" class="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-[11px]">🗑 Xóa</button>
        </div>
      </div>
    `;
  }
  const note = c.nodeNotes[n.id] || '';
  const allBps = typeof phGetBlueprints === 'function' ? phGetBlueprints() : (typeof phGetBlueprint === 'function' && phGetBlueprint() ? [phGetBlueprint()] : []);
  const hasPinout = allBps.some(bp => (bp.icProfiles || []).some(ic => ic.id === n.type || ic.code === m.code));

  let controls = '';
  if (n.type === 'DC_SOURCE') {
    const v = Number(n.state.v ?? 0);
    controls = `
      <label class="flex items-center gap-1.5 text-slate-300">
        <span>Áp DC:</span>
        <input type="range" min="-12" max="12" step="0.1" value="${v}" oninput="phProteusInspectorAction('${n.id}','dcV',this.value)" class="w-28 accent-amber-500">
        <span id="phPrInspDcVal" class="font-mono text-amber-300 w-12 font-bold">${v >= 0 ? '+' : ''}${v.toFixed(1)}V</span>
      </label>
      <div class="flex flex-wrap gap-1">
        ${[-10, -5, 0, 2.5, 5, 10].map(pv => `<button type="button" onclick="phProteusInspectorAction('${n.id}','dcPreset',${pv})" class="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-mono text-[10px]">${pv >= 0 ? '+' : ''}${pv}V</button>`).join('')}
      </div>
    `;
  } else if (n.type === 'TL431') {
    const r1 = Number(n.state.r1 ?? 30.06);
    controls = `
      <label class="flex items-center gap-1.5 text-slate-300">
        <span>R1:</span>
        <input type="range" min="0" max="40" step="0.1" value="${r1}" oninput="phProteusInspectorAction('${n.id}','tl431R1',this.value)" class="w-28 accent-sky-500">
        <span id="phPrInspR1Val" class="font-mono text-sky-300 w-16 font-bold">${r1.toFixed(2)}kΩ</span>
      </label>
      <button type="button" onclick="phProteusInspectorAction('${n.id}','tl431Preset',30.06)" class="px-2 py-0.5 rounded bg-emerald-600/20 text-emerald-300 border border-emerald-500/40 font-mono text-[10px]">Chuẩn 30.06kΩ (+10.00V)</button>
    `;
  } else if (n.type === 'WAVE_GEN') {
    const w = n.state.wave || 'sine';
    const amp = Number(n.state.amp ?? 8.0);
    const stepDeg = Number(n.state.stepDeg ?? 30);
    controls = `
      <div class="inline-flex rounded bg-slate-900 border border-slate-700 p-0.5">
        ${[['sine', 'Sin'], ['tri', 'Tam giác'], ['sq', 'Vuông']].map(([id, lb]) => `<button type="button" onclick="phProteusInspectorAction('${n.id}','waveType','${id}')" class="px-2 py-0.5 rounded text-[10px] font-bold ${w === id ? 'bg-sky-600 text-white' : 'text-slate-400'}">${lb}</button>`).join('')}
      </div>
      <label class="flex items-center gap-1 text-slate-300">Biên độ: <input type="range" min="1" max="10" step="0.5" value="${amp}" oninput="phProteusInspectorAction('${n.id}','waveAmp',this.value)" class="w-20 accent-sky-500"><span id="phPrInspAmpVal" class="font-mono text-sky-300 w-10">${amp.toFixed(1)}V</span></label>
      <label class="flex items-center gap-1 text-slate-300">Bước pha: <input type="range" min="10" max="90" step="5" value="${stepDeg}" oninput="phProteusInspectorAction('${n.id}','waveStep',this.value)" class="w-16 accent-emerald-500"><span id="phPrInspStepVal" class="font-mono text-emerald-300 w-8">${stepDeg}°</span></label>
    `;
  } else if (n.type === '6264') {
    const mem = Array.isArray(n.state.mem) ? n.state.mem : new Array(16).fill(0);
    const wv = (n.state.writeVal ?? 0xA) & 0x0F;
    controls = `
      <label class="flex items-center gap-1 text-slate-300">Ghi mặc định (~WE=0):
        <select onchange="phProteusInspectorAction('${n.id}','sramWriteVal',this.value)" class="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 font-mono text-amber-300 text-[11px]">
          ${Array.from({ length: 16 }, (_, idx) => `<option value="${idx}" ${wv === idx ? 'selected' : ''}>0x${idx.toString(16).toUpperCase()}</option>`).join('')}
        </select>
      </label>
      <div class="flex flex-wrap gap-1 items-center">
        <span class="text-[10px] text-slate-400">16 ô SRAM (bấm sửa):</span>
        ${mem.slice(0, 16).map((v, idx) => `<button type="button" onclick="phProteusInspectorAction('${n.id}','sramCell',${idx})" class="px-1.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 font-mono text-[10px] text-sky-300" title="Sửa ô ${idx}">${idx.toString(16).toUpperCase()}:${(v & 0xF).toString(16).toUpperCase()}</button>`).join('')}
      </div>
    `;
  } else if (['74LS161', '74LS173', '74LS193', '74LS195', '74LS74', '74LS76', '74LS90', '74LS373', '74LS374', '74LS595', 'CD4017', 'CD4511'].includes(n.type)) {
    controls = `<button type="button" onclick="phProteusInspectorAction('${n.id}','resetReg')" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 text-[11px] font-mono">Reset Q = 0</button>`;
  } else if (n.type === '74LS181') {
    const op = n.state.op || 'ADD';
    controls = `
      <div class="inline-flex flex-wrap rounded bg-slate-900 border border-slate-700 p-0.5 gap-0.5">
        ${['ADD', 'SUB', 'INC', 'DEC', 'AND', 'OR', 'XOR', 'NOT'].map(code => `<button type="button" onclick="phProteusInspectorAction('${n.id}','alu181Op','${code}')" class="px-1.5 py-0.5 rounded font-mono text-[10px] font-bold ${op === code ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'}">${code}</button>`).join('')}
      </div>
    `;
  } else if (n.type === 'LM358') {
    const md = n.state.mode || 'noninv';
    const g = Number(n.state.gain ?? 2.0);
    const vcc = Number(n.state.vcc ?? 12.0);
    controls = `
      <div class="inline-flex rounded bg-slate-900 border border-slate-700 p-0.5">
        ${[['noninv', 'KĐ +'], ['inv', 'KĐ −'], ['buf', 'Đệm 1×'], ['diff', 'Trừ Δ']].map(([id, lb]) => `<button type="button" onclick="phProteusInspectorAction('${n.id}','lm358Mode','${id}')" class="px-1.5 py-0.5 rounded text-[10px] font-bold ${md === id ? 'bg-violet-600 text-white' : 'text-slate-400'}">${lb}</button>`).join('')}
      </div>
      ${md !== 'buf' ? `<label class="flex items-center gap-1 text-slate-300">Gain: <input type="range" min="0.5" max="10" step="0.5" value="${g}" oninput="phProteusInspectorAction('${n.id}','lm358Gain',this.value)" class="w-20 accent-violet-500"><span id="phPrInspGainVal" class="font-mono text-violet-300 w-9">${g.toFixed(1)}×</span></label>` : ''}
      <div class="inline-flex rounded bg-slate-900 border border-slate-700 p-0.5">
        ${[5, 12].map(rv => `<button type="button" onclick="phProteusInspectorAction('${n.id}','lm358Vcc',${rv})" class="px-1.5 py-0.5 rounded font-mono text-[10px] ${Math.abs(vcc - rv) < 1 ? 'bg-amber-600 text-white font-bold' : 'text-slate-400'}">Vcc ${rv}V</button>`).join('')}
      </div>
    `;
  } else if (n.type === 'LM741') {
    const g = Number(n.state.gain ?? 2.0);
    const ol = !!n.state.openLoop;
    controls = `
      <button type="button" onclick="phProteusInspectorAction('${n.id}','lm741OpenLoop')" class="px-2 py-0.5 rounded text-[10px] font-bold border ${ol ? 'bg-amber-600 text-white border-amber-400' : 'bg-slate-800 text-slate-300 border-slate-700'}">${ol ? 'Chế độ: Vòng hở (So sánh)' : 'Chế độ: Khuếch đại kín'}</button>
      ${!ol ? `<label class="flex items-center gap-1 text-slate-300">Gain: <input type="range" min="0.5" max="20" step="0.5" value="${g}" oninput="phProteusInspectorAction('${n.id}','lm741Gain',this.value)" class="w-20 accent-violet-500"><span id="phPrInsp741GainVal" class="font-mono text-violet-300 w-9">${g.toFixed(1)}×</span></label>` : ''}
    `;
  } else if (n.type === 'LM324') {
    const md = n.state.mode || 'rect';
    controls = `
      <div class="inline-flex rounded bg-slate-900 border border-slate-700 p-0.5">
        ${[['rect', 'Chỉnh lưu +'], ['avg', 'Trung bình'], ['sub', 'Hiệu V1−V2']].map(([id, lb]) => `<button type="button" onclick="phProteusInspectorAction('${n.id}','lm324Mode','${id}')" class="px-2 py-0.5 rounded text-[10px] font-bold ${md === id ? 'bg-violet-600 text-white' : 'text-slate-400'}">${lb}</button>`).join('')}
      </div>
    `;
  } else if (n.type === 'LM317') {
    const vs = Number(n.state.vset ?? 3.3);
    controls = `
      <label class="flex items-center gap-1.5 text-slate-300">
        <span>Vout đặt:</span>
        <input type="range" min="1.25" max="10" step="0.05" value="${vs}" oninput="phProteusInspectorAction('${n.id}','lm317Vset',this.value)" class="w-24 accent-amber-500">
        <span id="phPrInsp317Val" class="font-mono text-amber-300 w-14 font-bold">+${vs.toFixed(2)}V</span>
      </label>
      <div class="flex flex-wrap gap-1">
        ${[1.25, 3.3, 5.0, 9.0].map(pv => `<button type="button" onclick="phProteusInspectorAction('${n.id}','lm317Preset',${pv})" class="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-mono text-[10px]">${pv}V</button>`).join('')}
      </div>
    `;
  } else if (n.type === 'LM393') {
    controls = `<span class="text-[11px] text-amber-300">Cực thu hở (Open-Collector): kéo 0V khi IN+ &lt; IN−, nhả Hi-Z khi IN+ ≥ IN− → nhớ nối thêm <b>R_PU</b> vào chân OUT!</span>`;
  } else if (n.type === 'LM7805') {
    controls = `<span class="text-[11px] text-emerald-300">Ổn áp tuyến tính +5.00V: cấp <b>+12V</b> (hoặc ≥7V) vào Vin để ổn áp đủ 5V.</span>`;
  } else if (n.type === 'DAC0808') {
    controls = `<span class="text-[11px] text-sky-300">Vout = (D3..D0 / 15) × Vref (mặc định Vref = +5V nếu bỏ trống; nối +12V để dải 0..12V).</span>`;
  } else if (n.type === 'ADC0804') {
    controls = `<span class="text-[11px] text-sky-300">Chuyển Vin (0..Vref) thành 4-bit nhị phân D0..D3 (mặc định Vref = +5V).</span>`;
  } else if (n.type === 'VCC_5V') {
    controls = `<span class="text-[11px] text-rose-300">Đường nguồn cố định <b>+5.00V / Logic 1</b> — dùng kéo chân CE2, ~CLR, ~LD, G1 (chập trực tiếp vào GND sẽ báo ngắn mạch).</span>`;
  } else if (n.type === 'GND') {
    controls = `<span class="text-[11px] text-slate-300">Đường Mass chuẩn <b>0.00V / Logic 0</b> — dùng nối ~CE1, ~OE, ~G2, C0, tham chiếu 0V cho mạch Digital &amp; Analog.</span>`;
  } else if (n.type === 'VCC_12V') {
    controls = `<span class="text-[11px] text-orange-300">Đường nguồn Analog dương <b>+12.0V</b> cho TL074/AD633/DG412 (cắm nhầm vào MCP602/CD4066 sẽ cảnh báo cháy chip!).</span>`;
  } else if (n.type === 'VEE_N12V') {
    controls = `<span class="text-[11px] text-purple-300">Đường nguồn Analog âm <b>-12.0V</b> cho mạch ±12V (Op-Amp, Multiplier, Analog Switch).</span>`;
  } else if (n.type === 'PULL_UP' || n.type === 'PULL_DOWN') {
    const isPu = n.type === 'PULL_UP';
    const rk = phPrClamp(Number(n.state?.rk ?? (isPu ? 4.7 : 10.0)), 0.5, 100);
    const rkTxt = `${phPrFmtRk(rk)}kΩ`;
    controls = `
      <label class="flex items-center gap-1.5 text-slate-300">
        <span>Điện trở R:</span>
        <input type="range" min="0.5" max="100" step="0.1" value="${rk}" oninput="phProteusInspectorAction('${n.id}','pullRk',this.value)" class="w-28 ${isPu ? 'accent-emerald-500' : 'accent-slate-400'}">
        <span id="phPrInspRkVal" class="font-mono ${isPu ? 'text-emerald-300' : 'text-slate-200'} w-14 font-bold">${rkTxt}</span>
      </label>
      <div class="flex flex-wrap gap-1">
        ${[1, 4.7, 10, 47, 100].map(rv => `<button type="button" onclick="phProteusInspectorAction('${n.id}','pullRkPreset',${rv})" class="px-1.5 py-0.5 rounded font-mono text-[10px] ${Math.abs(rk - rv) < 0.05 ? (isPu ? 'bg-emerald-600 text-white font-bold' : 'bg-slate-600 text-white font-bold') : 'bg-slate-800 hover:bg-slate-700 text-slate-200'}">${rv}kΩ</button>`).join('')}
      </div>
    `;
  } else if (n.type === 'SCOPE_MINI') {
    controls = `<button type="button" onclick="phProteusInspectorAction('${n.id}','clearScope')" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-700 text-[11px]">Xóa sóng</button>`;
  }

  return `
    <div class="px-3 py-2 rounded-xl bg-slate-950/90 border border-sky-500/35 text-xs flex flex-wrap items-center gap-2.5">
      <span class="font-mono font-bold text-sky-300">🔧 ${phPrEsc(m.code)}</span>
      <span class="text-slate-400 text-[11px]">${phPrEsc(m.label)}</span>
      ${note ? `<span class="font-mono text-emerald-300 text-[11px] px-1.5 py-0.5 rounded bg-emerald-950/50 border border-emerald-500/30">${phPrEsc(note)}</span>` : ''}
      ${controls}
      <div class="flex items-center gap-1.5 ml-auto flex-wrap">
        <button type="button" onclick="if(typeof phProteusOpenPropModal==='function') phProteusOpenPropModal('${phPrEsc(n.id)}')" class="px-2.5 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/35 text-sky-200 border border-sky-400/50 text-[11px] font-semibold" title="Hoặc nháy đúp trực tiếp vào IC trên bảng mạch">📋 Thuộc tính &amp; Pinout</button>
        ${hasPinout ? `<button type="button" onclick="phJumpToIc('${phPrEsc(n.type)}')" class="px-2 py-0.5 rounded bg-violet-500/20 hover:bg-violet-500/30 text-violet-300 border border-violet-500/40 text-[11px] font-semibold">Soi chân Dự Án</button>` : ''}
      </div>
    </div>
  `;
}

function phProteusRenderUndoRedoHtml(c) {
  return `
    <button type="button" onclick="phProteusToolbarAction('clear')" class="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 text-xs font-bold">📄 Mạch trống</button>
    <button type="button" onclick="phProteusToolbarAction('undo')" ${!(c.undoStack && c.undoStack.length) ? 'disabled' : ''} class="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 border border-slate-700 text-xs" title="Hoàn tác (Ctrl+Z)">↩ (${c.undoStack ? c.undoStack.length : 0})</button>
    <button type="button" onclick="phProteusToolbarAction('redo')" ${!(c.redoStack && c.redoStack.length) ? 'disabled' : ''} class="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 border border-slate-700 text-xs" title="Làm lại (Ctrl+Y)">↪ (${c.redoStack ? c.redoStack.length : 0})</button>
  `;
}

function phProteusRenderActionBarHtml(c) {
  const selIds = phProteusGetSelectedIds(c);
  const selFirst = selIds.length === 1 ? c.nodes.find(n => n.id === selIds[0]) : null;
  const selLabel = selIds.length > 1
    ? `Đang chọn ${selIds.length} khối (kéo 1 khối để di chuyển cả nhóm)`
    : selFirst ? `Đang chọn: ${PH_PROTEUS_MODELS[selFirst.type]?.code || selFirst.type}` : '';
  const offGridCnt = phProteusCountOffGridNodes(c);
  return `
    <button type="button" onclick="phProteusToolbarAction('pulseAll')" class="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold">⚡ Xung CLK ↑</button>
    <button type="button" onclick="phProteusToolbarAction('toggleAutoClk')" class="px-2.5 py-1.5 rounded-lg ${c.autoClk ? 'bg-rose-600 text-white' : 'bg-slate-800 text-slate-200 border border-slate-700'} font-semibold">${c.autoClk ? '⏸ Dừng CLK' : '▶ Auto CLK'}</button>
    <button type="button" onclick="phProteusToolbarAction('selectAll')" class="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700" title="Chọn tất cả (Ctrl+A)">Chọn hết</button>
    <button type="button" onclick="phProteusToolbarAction('snapGrid')" class="px-2.5 py-1.5 rounded-lg ${offGridCnt > 0 ? 'bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 border border-amber-400/50 font-bold' : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700'}" title="Căn toàn bộ IC &amp; điểm bẻ (kể cả mạch lưu cũ) khớp đúng ô lưới 20px">⊞ Căn lưới${offGridCnt > 0 ? ` (${offGridCnt})` : ''}</button>
    ${selIds.length > 0 ? `
      <span class="text-[11px] font-mono text-sky-300 px-2 py-1 rounded bg-sky-950/60 border border-sky-500/30">${phPrEsc(selLabel)}</span>
      <button type="button" onclick="phProteusToolbarAction('dupNode')" class="px-2.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40 font-semibold" title="Nhân bản cả cụm (Ctrl+D)">📋 Nhân bản</button>
      <button type="button" onclick="phProteusToolbarAction('deleteNode')" class="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold">🗑 Xóa (${selIds.length})</button>
    ` : c.selectedWireId ? `
      <button type="button" onclick="phProteusToolbarAction('deleteWire')" class="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold">🗑 Xóa dây (Del)</button>
    ` : ''}
    <div class="flex items-center gap-1.5 ml-auto flex-wrap">
      <button type="button" onclick="phProteusToggleSaveForm()" class="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 border border-amber-400/50 font-bold" title="Lưu setup mạch với tên vào Thư viện Fav (Cloud Vault)">⭐ Lưu Thư viện</button>
      <button type="button" onclick="phProteusToolbarAction('save')" class="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700" title="Lưu nhanh 1-click (Local + Cloud Vault)">💾 Lưu nhanh</button>
      <button type="button" onclick="phProteusToolbarAction('loadSaved')" class="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-700" title="Mở mạch đã lưu nhanh">📂 Mở lưu</button>
      <button type="button" onclick="phProteusToolbarAction('exportJson')" class="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700" title="Xuất file JSON mạch">⬇ JSON</button>
      <button type="button" onclick="phProteusToolbarAction('importJson')" class="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-violet-300 border border-violet-700" title="Nhập mạch từ JSON">⬆ Nhập</button>
    </div>
  `;
}

function phProteusRenderWireHintHtml(c) {
  if (!c.selectedPin) return '';
  const srcNode = c.nodes.find(n => n.id === c.selectedPin.nodeId);
  const srcLbl = srcNode?.type === 'JUNCTION'
    ? 'Điểm bẻ góc (DOT)'
    : `${PH_PROTEUS_MODELS[srcNode?.type]?.code || c.selectedPin.nodeId}.${c.selectedPin.pinId}`;
  const bends = _phPrWireTrail.length;
  const modeText = phProteusSnapGrid
    ? `<b>Đi thẳng theo lưới 20px</b> (bấm nền 1 lần để bẻ góc, giữ <kbd class="px-1 rounded bg-slate-800 text-slate-200">Shift</kbd> đi tự do)`
    : `<b>Chế độ đi tự do</b> (giữ <kbd class="px-1 rounded bg-slate-800 text-slate-200">Shift</kbd> để bám lưới 20px &amp; khóa trục thẳng)`;
  return `
    <div class="px-3 py-1.5 rounded-lg bg-sky-950/60 border border-sky-400/60 text-xs text-sky-200 font-mono flex flex-wrap items-center justify-between gap-2">
      <span>🔌 Đang kéo dây từ <b>${phPrEsc(srcLbl)}</b>${bends ? ` (${bends} góc bẻ)` : ''} → ${modeText} • <b>Chuột phải</b> lùi góc • <b>Esc</b> hủy.</span>
      <div class="flex items-center gap-1.5 shrink-0">
        ${bends ? `<button type="button" onclick="phProteusStepBackWireHold()" class="px-2 py-0.5 rounded bg-amber-600/80 hover:bg-amber-500 text-white text-[11px] font-sans font-bold">↶ Lùi 1 góc</button>` : ''}
        <button type="button" onclick="phProteusCancelWireHold()" class="px-2 py-0.5 rounded bg-rose-600/80 hover:bg-rose-500 text-white text-[11px] font-sans font-bold">✕ Hủy dây</button>
      </div>
    </div>
  `;
}

function phProteusRenderToolModeHtml() {
  const isOrtho = phProteusWireStyle === 'ortho';
  return `
    <button type="button" onclick="phProteusSetToolMode('select')" title="Chọn & kéo khoanh vùng nhiều IC (Phím V)"
      class="px-2.5 py-1 rounded-lg font-bold transition ${phProteusToolMode === 'select' ? 'bg-sky-600 text-white' : 'text-slate-300 hover:text-white'}">↖ Chọn vùng (V)</button>
    <button type="button" onclick="phProteusSetToolMode('pan')" title="Kéo di chuyển toàn bộ bảng mạch (Phím H hoặc giữ Space / Chuột phải)"
      class="px-2.5 py-1 rounded-lg font-bold transition ${phProteusToolMode === 'pan' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'}">✋ Kéo bảng (H)</button>
    <span class="w-px my-1 bg-slate-700/80"></span>
    <button type="button" onclick="phProteusToggleWireStyle()" title="Đổi kiểu đi dây Cong / Vuông góc né thân IC (Phím R)"
      class="px-2.5 py-1 rounded-lg font-bold transition ${isOrtho ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:text-white'}">${isOrtho ? '⎾ Dây vuông (R)' : '〰 Dây cong (R)'}</button>
    <span class="w-px my-1 bg-slate-700/80"></span>
    <button type="button" onclick="phProteusToggleGridSnap()" title="Bật/tắt bám lưới 20px &amp; khóa trục thẳng (Phím G • Giữ Shift để đảo nhanh)"
      class="px-2.5 py-1 rounded-lg font-bold transition ${phProteusSnapGrid ? 'bg-cyan-600 text-white' : 'text-slate-300 hover:text-white'}">${phProteusSnapGrid ? '⊞ Lưới 20px (G)' : '⊹ Tự do (G)'}</button>
  `;
}

function phProteusRenderPresetsGridHtml(c, bp) {
  const isSap = !bp || bp.id === 'sap1_8bit';
  const activePresetCat = phProteusPresetCat === 'auto' ? (isSap ? 'digital' : 'analog') : phProteusPresetCat;
  const filteredPresets = Object.entries(PH_PROTEUS_PRESETS).filter(([, p]) => {
    const pCat = p.cat || (p.proj === 'analog_comp' ? 'analog' : 'digital');
    return activePresetCat === 'all' || pCat === activePresetCat;
  });
  return filteredPresets.map(([k, p]) => {
    const active = c.presetKey === k;
    return `
      <div class="flex items-center gap-1 rounded-xl border p-1.5 transition ${active ? 'bg-sky-950/50 border-sky-400/70' : 'bg-slate-950/80 border-slate-800 hover:border-slate-600'}">
        <button type="button" onclick="phProteusLoadPreset('${k}')" class="flex-1 text-left px-1.5 py-0.5 text-[11px] font-medium ${active ? 'text-white font-bold' : 'text-slate-300 hover:text-white'} truncate" title="Thay toàn bộ mạch bằng mẫu này">${phPrEsc(p.name)}</button>
        <button type="button" onclick="phProteusAppendPreset('${k}')" class="px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold shrink-0" title="Ghép thêm khối mạch này vào sandbox đang mở">+ Ghép</button>
      </div>
    `;
  }).join('');
}

function phProteusRefreshSvgOnly(skipSolve) {
  const c = phProteusGetCircuit();
  if (!skipSolve) phProteusSolveCircuit(c, false);
  const scene = document.getElementById('phPrScene');
  if (scene) {
    scene.innerHTML = phProteusRenderSceneInnerHtml(c);
    return;
  }
  const wrap = document.getElementById('phProteusCanvasWrap');
  if (wrap) {
    wrap.innerHTML = phProteusRenderSvgHtml(c);
    phProteusAttachSvgEvents();
  }
}

function phProteusRefreshLive(skipSolve, keepInspector) {
  const c = phProteusGetCircuit();
  if (!skipSolve) phProteusSolveCircuit(c, false);
  if (c.selectedWireId && !c.wires.some(w => w.id === c.selectedWireId)) c.selectedWireId = null;
  const scene = document.getElementById('phPrScene');
  if (scene) {
    scene.innerHTML = phProteusRenderSceneInnerHtml(c);
  } else {
    const wrap = document.getElementById('phProteusCanvasWrap');
    if (wrap) {
      wrap.innerHTML = phProteusRenderSvgHtml(c);
      phProteusAttachSvgEvents();
    } else {
      phProteusRefreshSandbox(true);
      return;
    }
  }
  const prevWire = document.getElementById('phPrPreviewWire');
  if (prevWire && !c.selectedPin) prevWire.setAttribute('visibility', 'hidden');
  const svg = document.getElementById('phProteusSvg');
  if (svg) svg.style.cursor = (phProteusToolMode === 'pan' || _phProteusSpaceDown) ? 'grab' : 'crosshair';
  const undoEl = document.getElementById('phPrUndoRedoMount');
  if (undoEl) undoEl.innerHTML = phProteusRenderUndoRedoHtml(c);
  const actEl = document.getElementById('phPrActionBarMount');
  if (actEl) actEl.innerHTML = phProteusRenderActionBarHtml(c);
  const hintEl = document.getElementById('phPrWireHintMount');
  if (hintEl) hintEl.innerHTML = phProteusRenderWireHintHtml(c);
  const toolEl = document.getElementById('phPrToolModeMount');
  if (toolEl) toolEl.innerHTML = phProteusRenderToolModeHtml();
  const warnEl = document.getElementById('phPrWarningsMount');
  if (warnEl) {
    warnEl.innerHTML = c.warnings.length
      ? `<div class="px-3 py-2 rounded-lg bg-rose-950/60 border border-rose-500 text-xs text-rose-200 font-semibold space-y-0.5">${c.warnings.map(w => `<div>⚠️ ${phPrEsc(w)}</div>`).join('')}</div>`
      : '';
  }
  const statEl = document.getElementById('phPrStatusCount');
  if (statEl) {
    const jCnt = c.nodes.filter(n => n.type === 'JUNCTION').length;
    const icCnt = c.nodes.length - jCnt;
    statEl.textContent = `IC/Khối: ${icCnt}${jCnt ? ` • Điểm bẻ: ${jCnt}` : ''} • Dây nối: ${c.wires.length}${c._hasDraft ? ' • Tự lưu nháp ✓' : ''}`;
  }
  const preEl = document.getElementById('phPrPresetsGridMount');
  if (preEl) {
    const bp = typeof phGetBlueprint === 'function' ? phGetBlueprint() : null;
    preEl.innerHTML = phProteusRenderPresetsGridHtml(c, bp);
  }
  if (!keepInspector) {
    const inspEl = document.getElementById('phPrInspectorMount');
    if (inspEl) inspEl.innerHTML = phProteusRenderInspectorHtml(c);
  }
  if (typeof phProteusRefreshOpenPropModal === 'function') phProteusRefreshOpenPropModal();
}

function phProteusRefreshSandbox(skipSolve) {
  const mount = document.getElementById('phProteusRootMount') || document.getElementById('phSimRootMount');
  if (!mount) return;
  const c = phProteusGetCircuit();
  if (!skipSolve) phProteusSolveCircuit(c, false);
  const bp = typeof phGetBlueprint === 'function' ? phGetBlueprint() : null;
  mount.innerHTML = phRenderProteusSandbox(bp, true);
  if (typeof lucide !== 'undefined') lucide.createIcons();
  phProteusAttachSvgEvents();
}

function renderProteusWorkspace() {
  const view = document.getElementById('proteusAppView');
  if (!view) return;
  const badge = document.getElementById('prHeaderBadge');
  if (badge) badge.textContent = String(Object.keys(PH_PROTEUS_MODELS).length);
  const c = phProteusGetCircuit();
  phProteusSolveCircuit(c, false);
  const bp = typeof phGetBlueprint === 'function' ? phGetBlueprint() : null;
  view.innerHTML = `<div id="phProteusRootMount">${phRenderProteusSandbox(bp, true)}</div>`;
  if (typeof lucide !== 'undefined') lucide.createIcons();
  phProteusMountSandbox();
}

function phRenderProteusSandbox(bp, alreadySolved) {
  phProteusBindKeyboardOnce();
  const c = phProteusGetCircuit();
  const v = phProteusEnsureView(c);
  if (!alreadySolved) phProteusSolveCircuit(c, false);
  const isSap = !bp || bp.id === 'sap1_8bit';
  const activePresetCat = phProteusPresetCat === 'auto' ? (isSap ? 'digital' : 'analog') : phProteusPresetCat;
  const allPresets = Object.entries(PH_PROTEUS_PRESETS);
  const digPresetCount = allPresets.filter(([, p]) => (p.cat || (p.proj === 'analog_comp' ? 'analog' : 'digital')) === 'digital').length;
  const anaPresetCount = allPresets.filter(([, p]) => (p.cat || (p.proj === 'analog_comp' ? 'analog' : 'digital')) === 'analog').length;

  return `
    <div class="flex flex-col gap-3">
      <!-- 1. Free Component Library (1-click spawn ANY Digital + Analog + Mixed + Source/Probe) -->
      <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex flex-col gap-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="font-bold text-sm text-white">Mini-Proteus Sandbox Tự Do (Pan • Zoom • Chọn vùng • Digital + Analog)</h3>
            <p class="text-[11px] text-slate-400">IC &amp; dây mặc định <b class="text-emerald-300">bắt đúng từng ô lưới 20px</b> và đi đường thẳng vuông góc (giữ <kbd class="px-1 rounded bg-slate-800 text-slate-200">Shift</kbd> để kéo/đi tự do) • Bấm 1 lần trên nền để bẻ góc • Chuột phải lùi góc • Nháy đúp IC xem thuộc tính.</p>
          </div>
          <div id="phPrUndoRedoMount" class="flex items-center gap-1.5 flex-wrap">
            ${phProteusRenderUndoRedoHtml(c)}
          </div>
        </div>

        <!-- Category tabs + Search + 1-click chips -->
        <div class="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-800">
          ${(() => {
            const allModels = Object.values(PH_PROTEUS_MODELS);
            const ioCount = allModels.filter(m => m.kind === 'source' || m.kind === 'probe' || m.kind === 'junction').length;
            const digCount = allModels.filter(m => m.kind === 'digital').length;
            const anaCount = allModels.filter(m => m.kind === 'analog' || m.kind === 'mixed').length;
            return [
              ['all', `Tất cả (${allModels.length})`],
              ['io', `Nguồn & Đo (${ioCount})`],
              ['digital', `Digital TTL (${digCount})`],
              ['analog', `Analog & Mixed (${anaCount})`]
            ];
          })().map(([cat, lbl]) => `
            <button type="button" onclick="phProteusFilterLib('${cat}')" class="px-2 py-1 rounded-lg text-[11px] font-semibold border transition ${phProteusLibCat === cat ? 'bg-sky-600 text-white border-sky-400' : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'}">${lbl}</button>
          `).join('')}
          <input id="phPrLibSearch" type="text" value="${phPrEsc(phProteusLibQuery)}" oninput="phProteusFilterLib(null,this.value)" placeholder="Tìm (+5V, GND, ±12V, R_PU, 74LS...)"
            class="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-500 ml-auto w-52">
        </div>
        <div id="phPrLibChipsWrap" class="flex flex-wrap gap-1.5">
          ${phProteusRenderLibChipsHtml()}
        </div>

        <!-- Action Toolbar -->
        <div id="phPrActionBarMount" class="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-800 text-xs">
          ${phProteusRenderActionBarHtml(c)}
        </div>

        <div id="phPrSaveLibFormMount">${phProteusRenderSaveLibFormHtml(c)}</div>

        <div id="phPrInspectorMount">${phProteusRenderInspectorHtml(c)}</div>

        <div id="phPrWireHintMount">${phProteusRenderWireHintHtml(c)}</div>
        <div id="phPrWarningsMount">
          ${c.warnings.length ? `
            <div class="px-3 py-2 rounded-lg bg-rose-950/60 border border-rose-500 text-xs text-rose-200 font-semibold space-y-0.5">
              ${c.warnings.map(w => `<div>⚠️ ${phPrEsc(w)}</div>`).join('')}
            </div>
          ` : ''}
        </div>
      </div>

      <!-- 2. Infinite Pan/Zoom/Marquee Schematic Canvas with Floating HUD -->
      <div class="relative bg-[#070b14] border border-slate-800 rounded-2xl overflow-hidden">
        <!-- Top-Left Tool Mode Switcher (Select Marquee vs Hand Pan) -->
        <div id="phPrToolModeMount" class="absolute top-2.5 left-2.5 z-10 inline-flex rounded-xl bg-slate-900/90 backdrop-blur border border-slate-700 p-0.5 text-[11px] shadow-lg">
          ${phProteusRenderToolModeHtml()}
        </div>

        <!-- Bottom-Right Zoom & Fit HUD -->
        <div class="absolute bottom-2.5 right-2.5 z-10 inline-flex items-center gap-1 rounded-xl bg-slate-900/90 backdrop-blur border border-slate-700 px-1.5 py-1 text-xs shadow-lg font-mono">
          <button type="button" onclick="phProteusZoomAt(1/1.2)" class="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-bold" title="Thu nhỏ (-)">−</button>
          <button id="phPrZoomBadge" type="button" onclick="phProteusResetZoom100()" class="px-2 h-7 rounded-lg hover:bg-slate-800 text-sky-300 font-bold" title="Đặt lại 100%">${Math.round(v.zoom * 100)}%</button>
          <button type="button" onclick="phProteusZoomAt(1.2)" class="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-bold" title="Phóng to (+)">+</button>
          <button type="button" onclick="phProteusFitView()" class="px-2 h-7 rounded-lg bg-sky-600/20 hover:bg-sky-600/35 text-sky-300 border border-sky-500/40 font-sans text-[11px] font-bold" title="Căn vừa toàn bộ mạch (Phím 0)">⊡ Vừa khung</button>
        </div>

        <div id="phProteusCanvasWrap">${phProteusRenderSvgHtml(c)}</div>
      </div>

      <!-- 3. Personal Saved Circuits & Favorites Library -->
      <div id="phPrMyLibraryMount">
        ${phProteusRenderUserLibraryHtml(c)}
      </div>

      <!-- 4. Rich Ready-Made Presets Library (Load OR Append onto sandbox!) -->
      <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex flex-col gap-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-xs font-bold text-white">Kho Mạch Mẫu Sẵn (Gọi thay mạch hoặc bấm "+ Ghép" để chèn thêm vào mạch hiện tại)</span>
          <div class="inline-flex rounded-lg bg-slate-950 border border-slate-700 p-0.5 text-[11px]">
            ${[
              ['digital', `Mẫu Digital / SAP-1 (${digPresetCount})`],
              ['analog', `Mẫu Analog & Mixed (${anaPresetCount})`],
              ['all', `Tất cả (${allPresets.length})`]
            ].map(([cat, lbl]) => `
              <button type="button" onclick="phProteusSetPresetCat('${cat}')" class="px-2.5 py-1 rounded font-semibold ${activePresetCat === cat ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-white'}">${lbl}</button>
            `).join('')}
          </div>
        </div>
        <div id="phPrPresetsGridMount" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
          ${phProteusRenderPresetsGridHtml(c, bp)}
        </div>
      </div>

      <div class="px-3 py-2 bg-slate-900/70 border border-slate-800 rounded-xl text-[11px] text-slate-400 flex flex-wrap gap-3 justify-between">
        <span>Phím tắt: <b class="text-slate-200">V</b> Chọn vùng • <b class="text-slate-200">H / Space</b> Kéo bảng • <b class="text-slate-200">R</b> Dây cong/vuông • <b class="text-slate-200">G</b> Lưới 20px • <b class="text-slate-200">Alt+Click</b> Đặt điểm bẻ • <b class="text-slate-200">+ / − / 0</b> Zoom &amp; Vừa khung • <b class="text-slate-200">Ctrl+A/C/V/D/Z/Y</b> • <b class="text-slate-200">←↑→↓</b> Dịch 20px (Shift: 5px) • <b class="text-slate-200">Del</b> Xóa</span>
        <span id="phPrStatusCount" class="font-mono text-slate-300">IC/Khối: ${c.nodes.length} • Dây nối: ${c.wires.length}${c._hasDraft ? ' • Tự lưu nháp ✓' : ''}</span>
      </div>
    </div>
  `;
}

function phProteusMountSandbox() {
  phProteusBindKeyboardOnce();
  phProteusAttachSvgEvents();
}
