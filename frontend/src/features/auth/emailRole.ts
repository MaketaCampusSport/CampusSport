import type { Role } from '@/api/generated';

/** Aceleași domenii ca pe server (backend/src/modules/auth/email-role.ts), care decide rolul. */
const ROLE_BY_DOMAIN = { 'student.usv.ro': 'student', 'usm.ro': 'teacher' } as const;

/**
 * Tipul de cont pentru o adresă completă; `null` cât timp emailul nu este valid sau pare un domeniu
 * universitar scris pe jumătate (`ion@student.usv`), ca formularul să nu arate o clipă „extern”.
 */
export function accountTypeFor(email: string): Exclude<Role, 'admin'> | null {
  const address = email.trim().toLowerCase();
  if (!/^\S+@[^\s@]+\.[^\s@.]+$/.test(address)) return null;
  const domain = address.slice(address.lastIndexOf('@') + 1);
  const known = Object.entries(ROLE_BY_DOMAIN);
  const match = known.find(([d]) => d === domain);
  if (match) return match[1];
  return known.some(([d]) => d.startsWith(domain)) ? null : 'external';
}

/** Numărul în format internațional (E.164): fără spații, iar `07…` românesc devine `+407…`. `null` dacă nu este valid. */
export function toE164(phone: string): string | null {
  const compact = phone.replace(/[\s().-]/g, '').replace(/^00/, '+');
  const number = /^0[1-9]\d{8}$/.test(compact) ? `+4${compact}` : compact;
  return /^\+[1-9]\d{7,14}$/.test(number) ? number : null;
}
