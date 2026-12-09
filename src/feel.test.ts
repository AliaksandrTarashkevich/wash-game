import { describe, expect, it } from 'vitest';
import { FEEL_DEFAULT, feelFrom } from './feel';

describe('the feel from the address', () => {
  it('is a 25 cm strip, grime in one pass and moss in two, by default', () => {
    expect(feelFrom('')).toEqual(FEEL_DEFAULT);
    expect(FEEL_DEFAULT).toEqual({ strip: 0.25, mud: 0.8, grime: 1, moss: 2, swipe: 4 });
  });

  it('takes what the address asks for', () => {
    expect(feelFrom('?strip=0.2&moss=3&grime=1.5&swipe=2.5&mud=1')).toEqual({ strip: 0.2, mud: 1, grime: 1.5, moss: 3, swipe: 2.5 });
    expect(feelFrom('?moss=1&shot')).toEqual({ ...FEEL_DEFAULT, moss: 1 });
  });

  it('clamps values out of range and ignores ones that are not numbers', () => {
    expect(feelFrom('?strip=5&moss=0&swipe=-1')).toEqual({ ...FEEL_DEFAULT, strip: 0.6, moss: 0.25, swipe: 0.5 });
    expect(feelFrom('?strip=abc&moss=&grime=NaN&swipe=Infinity')).toEqual(FEEL_DEFAULT);
  });
});
