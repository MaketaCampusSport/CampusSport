import type { Booking, BookingTerms, Sport } from '@/api/generated';

/** Ora bazei sportive (backend: FACILITY_TIMEZONE). Toate orele afișate sunt în acest fus, nu în cel al telefonului. */
export const FACILITY_TZ = 'Europe/Bucharest';

/** Valorile implicite din SRS 9.2, folosite doar până răspunde serverul cu cele din Reguli (`GET /me/quota`). */
export const DEFAULT_TERMS: BookingTerms = {
  booking_window_hours: 24,
  cancel_free_hours: 2,
  checkin_minutes_before: 10,
  checkin_minutes_after: 15,
  waitlist_offer_minutes: 10,
};

export type Lang = 'ro' | 'en';
export const langOf = (language: string | undefined): Lang => (language?.startsWith('en') ? 'en' : 'ro');
const locale = (lang: Lang) => (lang === 'en' ? 'en-GB' : 'ro-RO');

function parts(iso: string | Date, opts: Intl.DateTimeFormatOptions, lang: Lang): string {
  return new Intl.DateTimeFormat(locale(lang), { timeZone: FACILITY_TZ, ...opts }).format(new Date(iso));
}

export const capitalFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** `HH:mm` în fusul bazei. */
export const fmtTime = (iso: string) => parts(iso, { hour: '2-digit', minute: '2-digit', hour12: false }, 'ro');
export const fmtTimeRange = (start: string, end: string) => `${fmtTime(start)} – ${fmtTime(end)}`;
/** Durata în minute, scurt: „1 h”, „1 h 30”, „45 min”. */
export function fmtDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m}` : `${h} h`;
}
/** „joi, 24 oct.” */
export const fmtDayLong = (iso: string, lang: Lang) => parts(iso, { weekday: 'long', day: 'numeric', month: 'short' }, lang);
/** La început de rând: „Joi, 24 oct.” (doar prima literă mare; luna rămâne cu literă mică). */
export const fmtDayTitle = (iso: string, lang: Lang) => capitalFirst(fmtDayLong(iso, lang));
export const fmtWeekdayShort = (iso: string, lang: Lang) =>
  parts(iso, { weekday: 'short' }, lang).replace('.', '').toUpperCase();
/** „1 ian.” */
export const fmtDayMonth = (iso: string, lang: Lang) => parts(iso, { day: 'numeric', month: 'short' }, lang);
export const fmtDayNumber = (iso: string) => parts(iso, { day: 'numeric' }, 'ro');
export const fmtMonth = (iso: string | Date, lang: Lang) => parts(iso, { month: 'long' }, lang);

/** `YYYY-MM-DD` al unei zile în fusul bazei. */
export function dayKey(date: Date | string = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: FACILITY_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(date),
  );
}

/** Următoarele `count` zile (începând de azi, în fusul bazei), ca chei `YYYY-MM-DD` + o oră de referință (prânz). */
export function nextDays(count: number, now = new Date()): { key: string; noon: string }[] {
  const today = dayKey(now);
  const [y, m, d] = today.split('-').map(Number);
  return Array.from({ length: count }, (_, i) => {
    const noon = new Date(Date.UTC(y!, m! - 1, d! + i, 10));
    return { key: noon.toISOString().slice(0, 10), noon: noon.toISOString() };
  });
}

/** Zilele în care rolul poate rezerva: de azi până la ziua în care se închide fereastra de rezervare. */
export function bookableDays(terms: BookingTerms, now = new Date()): { key: string; noon: string }[] {
  const last = dayKey(new Date(now.getTime() + terms.booking_window_hours * 3_600_000));
  return nextDays(Math.ceil(terms.booking_window_hours / 24) + 2, now).filter((d) => d.key <= last);
}

/** Slotul se deschide mai târziu pentru tine (fereastra se numără în ore, nu în zile); `null` dacă e deja deschis. */
export function opensAt(start: string, terms: BookingTerms, now = Date.now()): string | null {
  const at = Date.parse(start) - terms.booking_window_hours * 3_600_000;
  return at > now ? new Date(at).toISOString() : null;
}

export function checkInWindow(start: string, terms: BookingTerms): string {
  const s = new Date(start).getTime();
  return `${fmtTime(new Date(s - terms.checkin_minutes_before * 60_000).toISOString())} – ${fmtTime(
    new Date(s + terms.checkin_minutes_after * 60_000).toISOString(),
  )}`;
}

export const sportName = (sport: Pick<Sport, 'name_ro' | 'name_en'> | undefined, lang: Lang) =>
  sport ? (lang === 'en' ? sport.name_en : sport.name_ro) || sport.name_ro : '';

/** Fotografiile locale din public/images/resources, după `icon`-ul sportului. */
const ICON_IMAGES: Record<string, string> = {
  football: '/images/resources/football.jpg',
  soccer: '/images/resources/football.jpg',
  basketball: '/images/resources/basketball.jpg',
  tennis: '/images/resources/tennis.jpg',
  volleyball: '/images/resources/volleyball.jpg',
  fitness: '/images/resources/fitness.jpg',
  gym: '/images/resources/fitness.jpg',
  swimming: '/images/resources/pool.jpg',
  pool: '/images/resources/pool.jpg',
};

const ICON_GRADIENTS: Record<string, string> = {
  football: 'from-emerald-800 to-emerald-950',
  basketball: 'from-amber-800 to-stone-900',
  tennis: 'from-blue-700 to-slate-900',
  volleyball: 'from-orange-700 to-slate-900',
  fitness: 'from-slate-700 to-slate-950',
  swimming: 'from-cyan-700 to-blue-950',
};

export const sportImage = (icon: string | undefined) => (icon ? ICON_IMAGES[icon] : undefined);
export const sportGradient = (icon: string | undefined) =>
  (icon && ICON_GRADIENTS[icon]) || 'from-slate-700 to-slate-950';

/** Cod scurt, lizibil, pentru afișare (id-ul complet rămâne în QR). */
export const bookingCode = (b: Pick<Booking, 'id'>) => `#${b.id.slice(0, 8).toUpperCase()}`;

export const isUpcoming = (b: Pick<Booking, 'status' | 'end'>) => b.status === 'active' && new Date(b.end) > new Date();

/** Locația de pe card: textul introdus de admin, dar nu coordonatele pentru hartă. */
export function placeLabel(location: string | undefined): string {
  if (!location || /^\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*$/.test(location)) return '';
  return location;
}
