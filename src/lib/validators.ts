export function isValidFirestoreId(id: string): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

export function slugifyId(prefix: string, code: string): string {
  const cleaned = code
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${cleaned || 'rec'}-${rand}`;
}

export function validateGstin(gstin: string): string | null {
  const trimmed = gstin.trim().toUpperCase();
  if (!trimmed) return null; // Optional until configured
  if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(trimmed)) {
    return 'GSTIN must be a valid 15-character Indian GSTIN (e.g., 19AAACN1234A1Z5).';
  }
  return null;
}

export function validatePan(pan: string): string | null {
  const trimmed = pan.trim().toUpperCase();
  if (!trimmed) return null;
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(trimmed)) {
    return 'PAN must be 10 characters (e.g., AAACN1234A).';
  }
  return null;
}

export function validateIfsc(ifsc: string): string | null {
  const trimmed = ifsc.trim().toUpperCase();
  if (!trimmed) return null;
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(trimmed)) {
    return 'IFSC must be 11 characters (e.g., SBIN0001234).';
  }
  return null;
}

export function validateEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function validatePincode(pincode: string): string | null {
  const trimmed = pincode.trim();
  if (!trimmed) return null;
  if (!/^[1-9][0-9]{5}$/.test(trimmed)) {
    return 'PIN code must be a valid 6-digit Indian postal code.';
  }
  return null;
}

export function formatInr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);
}

export function formatTimestamp(ts: unknown): string {
  if (!ts) return '—';
  let date: Date | null = null;
  if (ts instanceof Date) {
    date = ts;
  } else if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    date = (ts as { toDate: () => Date }).toDate();
  } else if (typeof ts === 'string' || typeof ts === 'number') {
    date = new Date(ts);
  }
  if (!date || Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}
