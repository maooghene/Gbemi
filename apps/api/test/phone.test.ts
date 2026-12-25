import { normalizePhone } from '@gbemi/validation';
import { describe, expect, it } from 'vitest';

describe('normalizePhone', () => {
  it('accepts the common Nigerian formats', () => {
    for (const input of ['08031234567', '8031234567', '2348031234567', '+234 803 123 4567']) {
      expect(normalizePhone(input)).toBe('+2348031234567');
    }
  });
  it('rejects other numbers', () => {
    for (const input of ['12345', '0603123456', '+447911123456']) expect(normalizePhone(input)).toBeNull();
  });
});
