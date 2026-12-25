import { describe, expect, it } from 'vitest';
import {
  formatInr,
  isValidFirestoreId,
  validateEmail,
  validateGstin,
  validateIfsc,
  validatePan,
  validatePincode,
} from '../src/lib/validators.ts';

describe('Indian Business & ERP Validators', () => {
  it('validates Indian GSTIN format', () => {
    expect(validateGstin('')).toBeNull();
    expect(validateGstin('19AAACN1234A1Z5')).toBeNull();
    expect(validateGstin('INVALID_GSTIN')).not.toBeNull();
  });

  it('validates PAN, IFSC, PIN code, and Email', () => {
    expect(validatePan('AAACN1234A')).toBeNull();
    expect(validatePan('12345')).not.toBeNull();

    expect(validateIfsc('SBIN0001234')).toBeNull();
    expect(validateIfsc('SBIN1001234')).not.toBeNull();

    expect(validatePincode('700001')).toBeNull();
    expect(validatePincode('000001')).not.toBeNull();

    expect(validateEmail('novanmotors@gmail.com')).toBe(true);
    expect(validateEmail('invalid-email')).toBe(false);
  });

  it('prevents Firestore ID poisoning', () => {
    expect(isValidFirestoreId('prd-ev101-abc12')).toBe(true);
    expect(isValidFirestoreId('')).toBe(false);
    expect(isValidFirestoreId('bad/path')).toBe(false);
    expect(isValidFirestoreId('a'.repeat(129))).toBe(false);
  });

  it('formats INR currency cleanly', () => {
    const formatted = formatInr(125000);
    expect(formatted).toContain('1,25,000.00');
  });
});
