import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEFAULT_THRESHOLDS } from '../../src/core/config';
import { hysteresis } from '../../src/core/hysteresis';

const PINCH_BAND = DEFAULT_THRESHOLDS.pinchBand;

describe('hysteresis', () => {
  it('engages below 0.25 and releases above 0.35', () => {
    expect(hysteresis(false, 0.2499, PINCH_BAND)).toBe(true);
    expect(hysteresis(true, 0.3501, PINCH_BAND)).toBe(false);
    expect(hysteresis(false, 0.25, PINCH_BAND)).toBe(false);
    expect(hysteresis(true, 0.35, PINCH_BAND)).toBe(true);
  });

  it('property: pinch state never changes for distances inside [0.25, 0.35]', () => {
    fc.assert(
      fc.property(fc.boolean(), fc.double({ min: 0.25, max: 0.35, noNaN: true }), (prev, d) => {
        expect(hysteresis(prev, d, PINCH_BAND)).toBe(prev);
      }),
      { numRuns: 2000 },
    );
  });

  it('property: any sequence of in-band values keeps the starting state', () => {
    fc.assert(
      fc.property(fc.boolean(), fc.array(fc.double({ min: 0.25, max: 0.35, noNaN: true }), { maxLength: 50 }), (start, ds) => {
        const end = ds.reduce((s, d) => hysteresis(s, d, PINCH_BAND), start);
        expect(end).toBe(start);
      }),
    );
  });

  it('property: outside the band the state follows the value', () => {
    fc.assert(
      fc.property(fc.boolean(), fc.double({ noNaN: true, noDefaultInfinity: true }), (prev, d) => {
        const r = hysteresis(prev, d, PINCH_BAND);
        if (d < 0.25) expect(r).toBe(true);
        else if (d > 0.35) expect(r).toBe(false);
        else expect(r).toBe(prev);
      }),
    );
  });

  it('releases on non-finite input', () => {
    expect(hysteresis(true, Number.NaN, PINCH_BAND)).toBe(false);
    expect(hysteresis(true, Number.POSITIVE_INFINITY, PINCH_BAND)).toBe(false);
  });
});
