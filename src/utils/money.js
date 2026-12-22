const SCALE = 10_000n; // Exact DECIMAL(18, 4) arithmetic using BigInt (zero float drift)
const DECIMAL_RE = /^\d{1,14}(\.\d{1,4})?$/;

export function parseMoneyInput(raw, { allowZero = false } = {}) {
  const str = String(raw ?? '').trim();
  if (!DECIMAL_RE.test(str)) {
    return null;
  }
  const scaled = decimalToScaled(str);
  if (!allowZero && scaled <= 0n) return null;
  if (allowZero && scaled < 0n) return null;
  return scaledToDecimal(scaled);
}

export function decimalToScaled(str) {
  const s = String(str ?? '0').trim();
  const neg = s.startsWith('-');
  const clean = neg ? s.slice(1) : s;
  const [intPart = '0', fracPart = ''] = clean.split('.');
  const fracPadded = (fracPart + '0000').slice(0, 4);
  const val = BigInt(intPart || '0') * SCALE + BigInt(fracPadded);
  return neg ? -val : val;
}

export function scaledToDecimal(scaled) {
  const neg = scaled < 0n;
  const abs = neg ? -scaled : scaled;
  const intPart = abs / SCALE;
  const fracPart = String(abs % SCALE).padStart(4, '0');
  return `${neg ? '-' : ''}${intPart}.${fracPart}`;
}

export function sumDecimals(values) {
  let total = 0n;
  for (const v of values) {
    total += decimalToScaled(v);
  }
  return scaledToDecimal(total);
}

export function subtractDecimals(a, b) {
  return scaledToDecimal(decimalToScaled(a) - decimalToScaled(b));
}

export function calcPercentage(part, whole) {
  const w = decimalToScaled(whole);
  if (w <= 0n) return '0.0';
  const p = decimalToScaled(part);
  // 1 decimal place percentage using integer math
  const tenths = (p * 1000n) / w;
  const sign = tenths < 0n ? '-' : '';
  const abs = tenths < 0n ? -tenths : tenths;
  return `${sign}${abs / 10n}.${abs % 10n}`;
}

export function isValidIsoDate(val) {
  if (typeof val !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const d = new Date(`${val}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === val;
}

export function normalizeCurrency(raw) {
  const c = String(raw || 'INR').trim().toUpperCase();
  return c === 'INR' || c === 'USD' ? c : null;
}
