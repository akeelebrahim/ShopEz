import { describe, expect, it } from 'vitest';
import {
  MAX_FILS,
  filsToBhd,
  filsToDecimalString,
  formatFils,
  multiplyFils,
  normalizeNumerals,
  parseBhd,
  sumFils,
  type MoneyFailureReason,
} from './money';

/** Asserts a successful parse and returns the fils. */
function fils(input: string | number | null | undefined): number {
  const result = parseBhd(input);
  if (!result.ok) {
    throw new Error(`Expected ${JSON.stringify(input)} to parse, got ${result.reason}`);
  }
  return result.value.fils;
}

/** Asserts a rejected parse and returns the reason. */
function reason(input: string | number | null | undefined): MoneyFailureReason {
  const result = parseBhd(input);
  if (result.ok) {
    throw new Error(`Expected ${JSON.stringify(input)} to be rejected, got ${result.value.fils} fils`);
  }
  return result.reason;
}

describe('parseBhd: the three decimal places of the dinar', () => {
  // These are the exact cases the old BaseAdapter.cleanPrice got wrong: its
  // character class included the dot, so it stripped the decimal point and
  // multiplied every price by 1000.
  it('reads 0.650 as 650 fils, not 650 dinars', () => {
    expect(fils('0.650')).toBe(650);
    expect(filsToDecimalString(fils('0.650'))).toBe('0.650');
  });

  it('reads 1.850 as 1850 fils', () => {
    expect(fils('1.850')).toBe(1850);
    expect(filsToDecimalString(fils('1.850'))).toBe('1.850');
  });

  it('reads 12.345 as 12345 fils', () => {
    expect(fils('12.345')).toBe(12345);
    expect(filsToDecimalString(fils('12.345'))).toBe('12.345');
  });

  it('pads fewer than three decimals', () => {
    expect(fils('0.65')).toBe(650);
    expect(fils('0.6')).toBe(600);
    expect(fils('2')).toBe(2000);
    expect(reason('2.')).toBe('malformed'); // a trailing separator is not a value
  });

  it('keeps trailing zeros beyond three places', () => {
    expect(fils('1.5000')).toBe(1500);
    expect(fils('1.500000')).toBe(1500);
  });

  it('rejects real precision below one fil', () => {
    expect(reason('1.2345')).toBe('too-many-decimals');
    expect(reason('0.0001')).toBe('too-many-decimals');
  });
});

describe('parseBhd: currency tokens', () => {
  it('accepts BHD written in Latin script', () => {
    expect(fils('BHD 0.650')).toBe(650);
    expect(fils('BHD0.650')).toBe(650);
    expect(fils('0.650 BHD')).toBe(650);
    expect(fils('bhd 1.850')).toBe(1850);
    expect(fils('BD 1.850')).toBe(1850);
  });

  it('accepts BHD written in Arabic script', () => {
    expect(fils('د.ب 0.650')).toBe(650);
    expect(fils('0.650 د.ب')).toBe(650);
    expect(fils('0.650 دينار بحريني')).toBe(650);
    expect(fils('ب.د 1.850')).toBe(1850);
  });

  it('reads an amount denominated in fils', () => {
    expect(fils('650 fils')).toBe(650);
    expect(fils('650 فلس')).toBe(650);
    expect(fils('1500 fils')).toBe(1500);
  });

  it('rejects a fraction of a fil', () => {
    expect(reason('650.5 fils')).toBe('too-many-decimals');
  });

  it('refuses another currency rather than treating it as BHD', () => {
    // KWD and OMR also have three decimals, so the decimal count cannot tell
    // them apart from BHD. Guessing here would persist a wrong price.
    for (const input of [
      'SAR 5.000',
      'AED 5.00',
      'KWD 1.500',
      'OMR 1.500',
      'USD 5.00',
      '$5.00',
      '€5,00',
      '₹500',
      '5.000 ر.س',
      '5.000 د.ك',
      '5.00 درهم',
    ]) {
      expect(reason(input), input).toBe('unsupported-currency');
    }
  });
});

describe('parseBhd: Arabic digits and separators', () => {
  it('maps Arabic-Indic digits', () => {
    expect(fils('٠.٦٥٠')).toBe(650);
    expect(fils('١.٨٥٠')).toBe(1850);
    expect(fils('١٢.٣٤٥')).toBe(12345);
  });

  it('maps extended Arabic-Indic (Persian) digits', () => {
    expect(fils('۰.۶۵۰')).toBe(650);
    expect(fils('۱۲.۳۴۵')).toBe(12345);
  });

  it('maps the Arabic decimal separator U+066B', () => {
    expect(fils('0٫650')).toBe(650);
    expect(fils('١٢٫٣٤٥')).toBe(12345);
  });

  it('maps the Arabic thousands separator U+066C', () => {
    expect(fils('1٬234٫567')).toBe(1234567);
  });

  it('ignores RTL and zero-width marks around the price', () => {
    expect(fils('‏0.650‎')).toBe(650);
    expect(fils('⁨BHD‏ 1.850⁩'.replace(/[⁨⁩]/g, ''))).toBe(1850);
  });

  it('ignores non-breaking and narrow spaces', () => {
    expect(fils('BHD 0.650')).toBe(650);
    expect(fils('1 234.567')).toBe(1234567);
  });

  it('normalizeNumerals leaves ASCII untouched', () => {
    expect(normalizeNumerals('BHD 0.650')).toBe('BHD 0.650');
  });
});

describe('parseBhd: grouping separators', () => {
  it('reads a dot decimal with comma grouping', () => {
    expect(fils('1,234.567')).toBe(1234567);
    expect(fils('12,345.678')).toBe(12345678);
  });

  it('reads a comma decimal with dot grouping', () => {
    expect(fils('1.234,567')).toBe(1234567);
    expect(fils('1.234,56')).toBe(1234560);
  });

  it('reads repeated separators as grouping, then refuses the amount as absurd', () => {
    // Two group separators means at least seven integer digits, which is over
    // a million dinars and past MAX_FILS. The point of these cases is that
    // they are parsed as grouping and rejected on size: a 'malformed' result
    // would mean the grouping itself was misread.
    expect(reason('1,234,567')).toBe('out-of-range');
    expect(reason('1.234.567')).toBe('out-of-range');
  });

  it('rejects a lone comma before exactly three digits as ambiguous', () => {
    // "1,500" is either one thousand five hundred or one and a half dinars.
    expect(reason('1,500')).toBe('ambiguous-separators');
    expect(reason('12,500')).toBe('ambiguous-separators');
  });

  it('reads a lone comma as a decimal when grouping would be meaningless', () => {
    // No one writes 650 as "0,650", so the comma must be a decimal point.
    expect(fils('0,650')).toBe(650);
    expect(fils('0,65')).toBe(650);
  });

  it('reads a lone comma as a decimal when not followed by three digits', () => {
    expect(fils('1,5')).toBe(1500);
    expect(fils('1,85')).toBe(1850);
  });

  it('rejects malformed grouping', () => {
    expect(reason('1,23,456')).toBe('malformed');
    // A lone comma with four digits after it is read as a decimal separator,
    // so it fails on precision rather than on grouping.
    expect(reason('1,2345')).toBe('too-many-decimals');
  });

  it('rejects misplaced and doubled separators', () => {
    expect(reason('.650')).toBe('malformed');
    expect(reason('650.')).toBe('malformed');
    expect(reason('1..650')).toBe('malformed');
    expect(reason('1.,650')).toBe('malformed');
  });
});

describe('parseBhd: rejecting what it cannot read', () => {
  it('rejects empty input', () => {
    expect(reason(null)).toBe('empty');
    expect(reason(undefined)).toBe('empty');
    expect(reason('')).toBe('empty');
    expect(reason('   ')).toBe('empty');
  });

  it('rejects text with no digits', () => {
    expect(reason('BHD')).toBe('no-digits');
    expect(reason('Price on request')).toBe('no-digits');
    expect(reason('--')).toBe('no-digits');
  });

  it('rejects a price range instead of picking one end', () => {
    expect(reason('1.500 - 2.000')).toBe('multiple-amounts');
    expect(reason('BHD 1.500 to BHD 2.000')).toBe('multiple-amounts');
    expect(reason('0.650 0.750')).toBe('multiple-amounts');
  });

  it('rejects leftover letters and symbols', () => {
    expect(reason('1.500/kg')).toBe('malformed');
    expect(reason('approx 1.500*')).toBe('malformed');
  });

  it('rejects negative prices', () => {
    expect(reason('-1.500')).toBe('negative');
    expect(reason(-1.5)).toBe('negative');
  });

  it('accepts a signed zero', () => {
    expect(fils('-0.000')).toBe(0);
    expect(fils('+1.500')).toBe(1500);
  });

  it('rejects non-finite numbers', () => {
    expect(reason(Number.NaN)).toBe('not-finite');
    expect(reason(Number.POSITIVE_INFINITY)).toBe('not-finite');
  });

  it('rejects absurd amounts', () => {
    expect(reason('9,999,999,999.000')).toBe('out-of-range');
    expect(reason(2_000_000)).toBe('out-of-range');
  });

  it('accepts zero, leaving it to product validation to refuse a free price', () => {
    expect(fils('0.000')).toBe(0);
    expect(fils(0)).toBe(0);
  });
});

describe('parseBhd: numeric input already in dinars', () => {
  it('scales a number by one thousand', () => {
    expect(fils(0.65)).toBe(650);
    expect(fils(1.85)).toBe(1850);
    expect(fils(12.345)).toBe(12345);
  });

  it('tolerates float representation error', () => {
    // 0.65 * 1000 is 650.0000000000001 in IEEE 754.
    expect(fils(0.65)).toBe(650);
    expect(fils(1.15)).toBe(1150);
    expect(fils(8.17)).toBe(8170);
  });

  it('rejects genuine sub-fil precision', () => {
    expect(reason(1.2345)).toBe('too-many-decimals');
  });
});

describe('fixed-precision arithmetic', () => {
  it('sums fils exactly where dinars as floats would drift', () => {
    const prices = ['0.650', '0.650', '0.650', '1.850', '12.345'].map(fils);
    expect(sumFils(prices)).toBe(16145);
    expect(filsToDecimalString(sumFils(prices))).toBe('16.145');
    expect(filsToBhd(sumFils(prices))).toBeCloseTo(16.145, 10);
  });

  it('adds a tenth three times without drift', () => {
    expect(sumFils([fils('0.100'), fils('0.100'), fils('0.100')])).toBe(300);
    expect(0.1 + 0.1 + 0.1).not.toBe(0.3);
  });

  it('refuses non-integer fils', () => {
    expect(() => sumFils([650.5])).toThrow(TypeError);
    expect(() => multiplyFils(650.5, 2)).toThrow(TypeError);
  });

  it('multiplies by a whole quantity exactly', () => {
    expect(multiplyFils(650, 3)).toBe(1950);
    expect(multiplyFils(12345, 2)).toBe(24690);
  });

  it('rounds a fractional quantity to the nearest fil, half away from zero', () => {
    expect(multiplyFils(650, 1.5)).toBe(975);
    expect(multiplyFils(1000, 0.3333)).toBe(333);
    expect(multiplyFils(1, 0.5)).toBe(1);
    expect(multiplyFils(3, 0.5)).toBe(2);
  });

  it('refuses a negative quantity', () => {
    expect(() => multiplyFils(650, -1)).toThrow(TypeError);
  });
});

describe('formatting', () => {
  it('always shows three decimals', () => {
    expect(filsToDecimalString(650)).toBe('0.650');
    expect(filsToDecimalString(0)).toBe('0.000');
    expect(filsToDecimalString(1850)).toBe('1.850');
    expect(filsToDecimalString(1000)).toBe('1.000');
    expect(filsToDecimalString(1234567)).toBe('1234.567');
  });

  it('labels the currency per locale', () => {
    expect(formatFils(650)).toBe('BHD 0.650');
    expect(formatFils(650, 'ar')).toBe('0.650 د.ب');
  });

  it('round-trips through parse and format', () => {
    for (const text of ['0.650', '1.850', '12.345', '1234.567', '0.001']) {
      expect(filsToDecimalString(fils(text))).toBe(text);
    }
  });

  it('refuses to format non-integer fils', () => {
    expect(() => filsToDecimalString(650.5)).toThrow(TypeError);
  });

  it('caps at a sane maximum', () => {
    expect(fils(filsToDecimalString(MAX_FILS))).toBe(MAX_FILS);
  });
});
