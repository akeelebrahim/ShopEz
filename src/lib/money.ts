// ===========================================
// BHD money: parsing, fixed-precision storage, arithmetic
// ===========================================
//
// The Bahraini Dinar has THREE decimal places. 1 BHD = 1000 fils.
//
// Money is stored and calculated as an integer number of fils, never as a
// floating-point number of dinars. Floats cannot represent 0.650 exactly, so
// summing a list of prices in dinars drifts; summing fils does not.
//
// Parsing is deliberately strict. An amount that cannot be read unambiguously
// is REJECTED rather than guessed, because a wrong price is worse than a
// missing one: callers are expected to keep the last known-good value and mark
// the record stale. See `docs/scraping.md`.
//
// This module is pure TypeScript with no browser or Node APIs, so the frontend
// and a server-side worker can both use it.

export const BHD_DECIMALS = 3;
export const FILS_PER_BHD = 1000;

/** 1,000,000.000 BHD. Anything larger is treated as a parse failure. */
export const MAX_FILS = 1_000_000_000;

export type MoneyFailureReason =
  /** null, undefined, or only whitespace. */
  | 'empty'
  /** No digit anywhere in the input. */
  | 'no-digits'
  /** NaN or Infinity. */
  | 'not-finite'
  /** Negative amount. Prices are never negative. */
  | 'negative'
  /** A currency other than BHD was named, e.g. SAR, KWD, USD. */
  | 'unsupported-currency'
  /** More than one amount, e.g. a price range "1.500 - 2.000". */
  | 'multiple-amounts'
  /** Separators could mean either grouping or decimals, e.g. "1,500". */
  | 'ambiguous-separators'
  /** More precision than the currency has, e.g. "1.2345" BHD. */
  | 'too-many-decimals'
  /** Leftover characters, misplaced separators, bad grouping. */
  | 'malformed'
  /** Above MAX_FILS. */
  | 'out-of-range';

export interface BhdAmount {
  /** Exact integer fils. This is the value to store and calculate with. */
  readonly fils: number;
  readonly currency: 'BHD';
}

export type MoneyParse =
  | { readonly ok: true; readonly value: BhdAmount; readonly raw: string }
  | { readonly ok: false; readonly reason: MoneyFailureReason; readonly raw: string };

// ===========================================
// Character normalization
// ===========================================

/** Arabic-Indic (U+0660..0669) and extended/Persian (U+06F0..06F9) digits. */
const ARABIC_INDIC_ZERO = 0x0660;
const EXTENDED_ARABIC_INDIC_ZERO = 0x06f0;

/** U+066B ARABIC DECIMAL SEPARATOR, U+066C ARABIC THOUSANDS SEPARATOR. */
const ARABIC_DECIMAL_SEPARATOR = '٫';
const ARABIC_THOUSANDS_SEPARATOR = '٬';

/** Bidi and zero-width controls that appear around prices on RTL pages. */
const INVISIBLE_RE = /[​-‏؜⁠﻿]/g;

/** Spaces that are not matched by \s in every engine, plus ordinary spaces. */
const SPACE_RE = /[\s    ]/g;

/** ASCII, Arabic-Indic and extended Arabic-Indic digits. */
const ANY_DIGIT = '0-9\\u0660-\\u0669\\u06f0-\\u06f9';

/**
 * A narrow or non-breaking space BETWEEN two digits is a grouping separator,
 * not a gap between two amounts: "1 234.567" is one price. An ordinary space
 * is not included, because "1 234" there is as likely to be two values.
 *
 * This must be applied BEFORE NFKC normalization, which folds all of these
 * spaces into an ordinary space and so erases the distinction.
 */
const DIGIT_GROUP_SPACE_RE = new RegExp(`(?<=[${ANY_DIGIT}])[\\u00a0\\u202f\\u2009\\u2007](?=[${ANY_DIGIT}])`, 'g');

/**
 * Maps Arabic-Indic digits to ASCII and Arabic separators to ASCII, and strips
 * invisible bidi controls. Leaves everything else alone.
 */
export function normalizeNumerals(input: string): string {
  const prepared = input
    .replace(INVISIBLE_RE, '')
    .replace(DIGIT_GROUP_SPACE_RE, '')
    .normalize('NFKC');

  let out = '';
  for (const ch of prepared) {
    const code = ch.codePointAt(0)!;
    if (code >= ARABIC_INDIC_ZERO && code <= ARABIC_INDIC_ZERO + 9) {
      out += String(code - ARABIC_INDIC_ZERO);
    } else if (code >= EXTENDED_ARABIC_INDIC_ZERO && code <= EXTENDED_ARABIC_INDIC_ZERO + 9) {
      out += String(code - EXTENDED_ARABIC_INDIC_ZERO);
    } else if (ch === ARABIC_DECIMAL_SEPARATOR) {
      out += '.';
    } else if (ch === ARABIC_THOUSANDS_SEPARATOR) {
      out += ',';
    } else {
      out += ch;
    }
  }
  return out;
}

// ===========================================
// Currency and unit detection
// ===========================================

/**
 * Currencies that are NOT BHD. Matching one is a hard failure: silently
 * treating "SAR 5.000" as BHD would persist a wrong price. KWD and OMR also
 * use three decimals, so the decimal count cannot distinguish them.
 */
const FOREIGN_CURRENCY_PATTERNS: readonly RegExp[] = [
  /\b(usd|eur|gbp|jpy|cny|inr|pkr|php|lkr|npr|bdt)\b/i,
  /\b(sar|aed|kwd|omr|qar|jod|egp|lbp|iqd|syp|yer|try|ils)\b/i,
  /[$€£¥₹₩₪₨]/,
  // Arabic currency names for neighbouring states.
  /ر\s*\.?\s*س/, // SAR
  /ر\s*\.?\s*ق/, // QAR
  /ر\s*\.?\s*ع/, // OMR
  /د\s*\.?\s*ك/, // KWD
  /د\s*\.?\s*إ/, // AED
  /د\s*\.?\s*ا/, // JOD
  /درهم|ريال|دولار|يورو/,
];

/** BHD written as a dinar amount. */
// The trailing lookahead rather than \b, because "BHD0.650" has no word
// boundary between the D and the 0, so \b would leave the token in place.
const BHD_TOKEN_PATTERNS: readonly RegExp[] = [
  /\bbhd(?![a-z])/gi,
  /\bbd(?![a-z])/gi,
  /دينار\s*بحريني/g,
  /دينار/g,
  /بحريني/g,
  /د\s*\.?\s*ب\s*\.?/g, // د.ب
  /ب\s*\.?\s*د\s*\.?/g, // ب.د
];

/** The amount is denominated in fils, not dinars. */
const FILS_TOKEN_PATTERNS: readonly RegExp[] = [/\bfils?\b/gi, /فلوس/g, /فلس/g];

type Unit = 'dinar' | 'fils';

// ===========================================
// Parsing
// ===========================================

function fail(reason: MoneyFailureReason, raw: string): MoneyParse {
  return { ok: false, reason, raw };
}

function ok(fils: number, raw: string): MoneyParse {
  return { ok: true, value: { fils, currency: 'BHD' }, raw };
}

/**
 * Parses a price into exact fils.
 *
 * Accepts a number (already in dinars) or text scraped from a page. Text may
 * carry a BHD currency token, Arabic-Indic digits, Arabic separators and RTL
 * marks. Anything ambiguous is rejected; see `MoneyFailureReason`.
 *
 * Dot is the decimal separator for BHD, so "0.650" is 650 fils, never 650 BHD.
 */
export function parseBhd(input: string | number | null | undefined): MoneyParse {
  const raw = input == null ? '' : String(input);

  if (typeof input === 'number') {
    return parseDinarNumber(input, raw);
  }
  if (input == null || raw.trim() === '') {
    return fail('empty', raw);
  }

  let s = normalizeNumerals(raw);

  for (const pattern of FOREIGN_CURRENCY_PATTERNS) {
    if (pattern.test(s)) return fail('unsupported-currency', raw);
  }

  let unit: Unit = 'dinar';
  for (const pattern of FILS_TOKEN_PATTERNS) {
    if (new RegExp(pattern.source, pattern.flags.replace('g', '')).test(s)) {
      unit = 'fils';
      break;
    }
  }
  for (const pattern of [...FILS_TOKEN_PATTERNS, ...BHD_TOKEN_PATTERNS]) {
    s = s.replace(new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g'), ' ');
  }

  // A price range or two amounts side by side must not collapse into one value.
  const digitTokens = s.split(SPACE_RE).filter((t) => /\d/.test(t));
  if (digitTokens.length === 0) return fail('no-digits', raw);
  if (digitTokens.length > 1) return fail('multiple-amounts', raw);

  let body = digitTokens[0];

  let negative = false;
  if (body.startsWith('-') || body.startsWith('−')) {
    negative = true;
    body = body.slice(1);
  } else if (body.startsWith('+')) {
    body = body.slice(1);
  }

  if (!/^[\d.,]+$/.test(body)) return fail('malformed', raw);

  const digits = splitDigits(body);
  if (!digits.ok) return fail(digits.reason, raw);

  const { intDigits, fracDigits } = digits;
  if (negative && /[1-9]/.test(intDigits + fracDigits)) return fail('negative', raw);

  return toFils(intDigits, fracDigits, unit, raw);
}

type SplitResult =
  | { ok: true; intDigits: string; fracDigits: string }
  | { ok: false; reason: MoneyFailureReason };

/**
 * Splits a digits-and-separators string into integer and fractional digits,
 * deciding which separator is the decimal point.
 *
 * Rules, in order:
 *  - Both `.` and `,` present: the LAST one is the decimal separator and the
 *    other is grouping, which must form groups of three.
 *  - Only `,`: a single comma followed by exactly three digits is ambiguous
 *    ("1,500" is either 1500 or 1.500) and is rejected, UNLESS the integer part
 *    is exactly "0", where grouping would be meaningless. Several commas are
 *    grouping.
 *  - Only `.`: a single dot is the decimal separator, which is what BHD prices
 *    use. Several dots are grouping.
 */
function splitDigits(body: string): SplitResult {
  const dotCount = (body.match(/\./g) ?? []).length;
  const commaCount = (body.match(/,/g) ?? []).length;

  if (/^[.,]|[.,]$/.test(body)) return { ok: false, reason: 'malformed' };
  if (/[.,]{2}/.test(body)) return { ok: false, reason: 'malformed' };

  let decimalSep: '.' | ',' | null = null;
  let groupSep: '.' | ',' | null = null;

  if (dotCount > 0 && commaCount > 0) {
    const lastDot = body.lastIndexOf('.');
    const lastComma = body.lastIndexOf(',');
    decimalSep = lastDot > lastComma ? '.' : ',';
    groupSep = decimalSep === '.' ? ',' : '.';
    // The decimal separator must occur exactly once.
    const decimalOccurrences = decimalSep === '.' ? dotCount : commaCount;
    if (decimalOccurrences !== 1) return { ok: false, reason: 'malformed' };
  } else if (commaCount > 0) {
    if (commaCount === 1) {
      const [before, after] = body.split(',');
      if (after.length === 3 && before !== '0') {
        return { ok: false, reason: 'ambiguous-separators' };
      }
      decimalSep = ',';
    } else {
      groupSep = ',';
    }
  } else if (dotCount > 0) {
    if (dotCount === 1) {
      decimalSep = '.';
    } else {
      groupSep = '.';
    }
  }

  let intPart: string;
  let fracDigits = '';

  if (decimalSep) {
    const idx = body.lastIndexOf(decimalSep);
    intPart = body.slice(0, idx);
    fracDigits = body.slice(idx + 1);
    if (!/^\d+$/.test(fracDigits)) return { ok: false, reason: 'malformed' };
  } else {
    intPart = body;
  }

  if (groupSep) {
    const groups = intPart.split(groupSep);
    if (groups.length < 2) return { ok: false, reason: 'malformed' };
    if (!/^\d{1,3}$/.test(groups[0])) return { ok: false, reason: 'malformed' };
    for (const g of groups.slice(1)) {
      if (!/^\d{3}$/.test(g)) return { ok: false, reason: 'malformed' };
    }
    intPart = groups.join('');
  }

  if (!/^\d+$/.test(intPart)) return { ok: false, reason: 'malformed' };

  return { ok: true, intDigits: intPart, fracDigits };
}

function toFils(intDigits: string, fracDigits: string, unit: Unit, raw: string): MoneyParse {
  if (unit === 'fils') {
    // Fils are the smallest denomination; a fraction of a fil is not storable.
    if (/[1-9]/.test(fracDigits)) return fail('too-many-decimals', raw);
    const fils = Number(intDigits);
    if (!Number.isSafeInteger(fils)) return fail('out-of-range', raw);
    if (fils > MAX_FILS) return fail('out-of-range', raw);
    return ok(fils, raw);
  }

  if (fracDigits.length > BHD_DECIMALS) {
    // Trailing zeros beyond three places carry no value, so allow them.
    const excess = fracDigits.slice(BHD_DECIMALS);
    if (/[1-9]/.test(excess)) return fail('too-many-decimals', raw);
    fracDigits = fracDigits.slice(0, BHD_DECIMALS);
  }

  // String concatenation, so no float ever touches the value.
  const combined = intDigits + fracDigits.padEnd(BHD_DECIMALS, '0');
  const fils = Number(combined);
  if (!Number.isSafeInteger(fils)) return fail('out-of-range', raw);
  if (fils > MAX_FILS) return fail('out-of-range', raw);
  return ok(fils, raw);
}

/** Validates a number that is already expressed in dinars. */
function parseDinarNumber(value: number, raw: string): MoneyParse {
  if (!Number.isFinite(value)) return fail('not-finite', raw);
  if (value < 0) return fail('negative', raw);

  const scaled = value * FILS_PER_BHD;
  const rounded = Math.round(scaled);
  // Reject real sub-fil precision, but tolerate float representation error:
  // 0.65 * 1000 is 650.0000000000001 in IEEE 754.
  if (Math.abs(scaled - rounded) > 1e-6) return fail('too-many-decimals', raw);
  if (!Number.isSafeInteger(rounded)) return fail('out-of-range', raw);
  if (rounded > MAX_FILS) return fail('out-of-range', raw);
  return ok(rounded, raw);
}

// ===========================================
// Arithmetic and formatting
// ===========================================

/** Adds fils amounts exactly. Throws on a non-integer input. */
export function sumFils(amounts: readonly number[]): number {
  let total = 0;
  for (const a of amounts) {
    if (!Number.isSafeInteger(a)) {
      throw new TypeError(`sumFils expects integer fils, received ${a}`);
    }
    total += a;
  }
  return total;
}

/**
 * Multiplies a fils amount by a quantity, which may be fractional for
 * weight-priced goods. Rounds half away from zero to the nearest fil, so the
 * result is always a whole fil and the rounding rule is explicit.
 */
export function multiplyFils(fils: number, quantity: number): number {
  if (!Number.isSafeInteger(fils)) {
    throw new TypeError(`multiplyFils expects integer fils, received ${fils}`);
  }
  if (!Number.isFinite(quantity) || quantity < 0) {
    throw new TypeError(`multiplyFils expects a non-negative quantity, received ${quantity}`);
  }
  const exact = fils * quantity;
  return Math.sign(exact) * Math.round(Math.abs(exact));
}

/** Fils to a dinar number. For display and for sending to APIs only. */
export function filsToBhd(fils: number): number {
  return fils / FILS_PER_BHD;
}

/** Fils as a fixed 3-decimal string, e.g. 650 becomes "0.650". */
export function filsToDecimalString(fils: number): string {
  if (!Number.isSafeInteger(fils)) {
    throw new TypeError(`filsToDecimalString expects integer fils, received ${fils}`);
  }
  const negative = fils < 0;
  const abs = Math.abs(fils);
  const whole = Math.floor(abs / FILS_PER_BHD);
  const frac = String(abs % FILS_PER_BHD).padStart(BHD_DECIMALS, '0');
  return `${negative ? '-' : ''}${whole}.${frac}`;
}

/** Fils formatted for display, e.g. "BHD 0.650". */
export function formatFils(fils: number, locale: 'en' | 'ar' = 'en'): string {
  const decimal = filsToDecimalString(fils);
  return locale === 'ar' ? `${decimal} د.ب` : `BHD ${decimal}`;
}
