import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import type { AuditEntry, Block, Equipment, Resource, Settings, Slot, Sport } from '@/api/generated';
import { ApiError } from '@/api/http';
import { summary, toneOf } from '@/features/admin/audit/AuditPage';
import { deliveryComplete } from '@/features/admin/blocks/queries';
import { cellState } from '@/features/admin/dashboard/grid';
import { toRulesForm, toSettings } from '@/features/admin/rules/RulesPage';
import { errorMessage, isNotImplemented } from '@/features/admin/shared/errors';
import {
  activeBlockByResource,
  activeResources,
  equipmentName,
  equipmentOptions,
  knownEquipment,
  resourceName,
  sportName,
} from '@/features/admin/shared/queries';

const block = (id: string, resource_id: string, kind: Block['kind']) => ({ id, resource_id, kind }) as Block;
const resource = (id: string, name: string, active?: boolean) => ({ id, name, active }) as Resource;

describe('activeBlockByResource', () => {
  it('o blocare pe resursă; urgența are prioritate, oricare ar fi ordinea', () => {
    const map = activeBlockByResource([
      block('m1', 'r1', 'maintenance'),
      block('e1', 'r1', 'emergency'),
      block('m2', 'r1', 'maintenance'),
      block('e2', 'r2', 'emergency'),
      block('m3', 'r2', 'maintenance'),
    ]);
    expect(map.get('r1')?.id).toBe('e1');
    expect(map.get('r2')?.id).toBe('e2');
  });

  it('între două blocări de același fel o păstrează pe prima', () => {
    expect(activeBlockByResource([block('a', 'r1', 'maintenance'), block('b', 'r1', 'maintenance')]).get('r1')?.id).toBe('a');
  });

  it('fără date: hartă goală', () => {
    expect(activeBlockByResource(undefined).size).toBe(0);
  });
});

describe('resurse și sporturi', () => {
  const list = [resource('r1', 'Teren 1', true), resource('r2', 'Teren 2', false), resource('r3', 'Sala')];

  it('activeResources păstrează și resursele fără câmpul active', () => {
    expect(activeResources(list).map((r) => r.id)).toEqual(['r1', 'r3']);
    expect(activeResources(undefined)).toEqual([]);
  });

  it('resourceName cade pe id când resursa nu e (încă) încărcată', () => {
    expect(resourceName(list, 'r3')).toBe('Sala');
    expect(resourceName(list, 'r9')).toBe('r9');
    expect(resourceName(undefined, 'r1')).toBe('r1');
  });

  it('sportName după limbă', () => {
    const sport = { name_ro: 'Baschet', name_en: 'Basketball' } as Sport;
    expect(sportName(sport, 'en-GB')).toBe('Basketball');
    expect(sportName(sport, 'ro')).toBe('Baschet');
  });

  const catalog: Equipment[] = [
    { code: 'panou-baschet', name_ro: 'Panou baschet', name_en: 'Basketball hoop' },
    { code: 'vestiar', name_ro: 'Vestiar', name_en: 'Locker room' },
  ];

  it('equipmentOptions: exact catalogul din baza de date, în ordinea lui', () => {
    expect(equipmentOptions(catalog)).toEqual(['panou-baschet', 'vestiar']);
    expect(equipmentOptions(undefined)).toEqual([]);
  });

  it('equipmentName: numele din catalog în limba curentă; codul dacă nu e în catalog', () => {
    expect(equipmentName(catalog, 'panou-baschet', 'ro')).toBe('Panou baschet');
    expect(equipmentName(catalog, 'panou-baschet', 'en-GB')).toBe('Basketball hoop');
    expect(equipmentName(catalog, 'trambulina', 'ro')).toBe('trambulina');
  });

  it('knownEquipment: dotările vechi dispar la salvare; fără catalog încărcat lista rămâne neatinsă', () => {
    expect(knownEquipment(catalog, ['vestiar', 'panouri', 'panou-baschet'])).toEqual(['vestiar', 'panou-baschet']);
    expect(knownEquipment(undefined, ['panouri'])).toEqual(['panouri']);
  });
});

describe('erori', () => {
  const t = ((key: string) => `t:${key}`) as unknown as TFunction;

  it('errorMessage: mesajul serverului sau unul generic', () => {
    expect(errorMessage(new ApiError(409, 'Intervalul e ocupat.', 'SLOT_TAKEN'), t)).toBe('Intervalul e ocupat.');
    expect(errorMessage(new Error('boom'), t)).toBe('t:errors.generic');
    expect(errorMessage(undefined, t)).toBe('t:errors.generic');
  });

  it('isNotImplemented: 501 sau codul NOT_IMPLEMENTED', () => {
    expect(isNotImplemented(new ApiError(501, 'x'))).toBe(true);
    expect(isNotImplemented(new ApiError(400, 'x', 'NOT_IMPLEMENTED'))).toBe(true);
    expect(isNotImplemented(new ApiError(500, 'x'))).toBe(false);
    expect(isNotImplemented({ status: 501 })).toBe(false);
  });
});

describe('deliveryComplete (SDD 7.3)', () => {
  it.each([
    [{ notified: 3, delivered: 2, failed: 1 }, true],
    [{ notified: 3, delivered: 2, failed: 0 }, false],
    [{ notified: 0, delivered: 0, failed: 0 }, true],
  ])('%j → %s', (counts, expected) => {
    expect(deliveryComplete(counts as never)).toBe(expected);
  });
});

describe('cellState', () => {
  it.each([
    [{ status: 'free' }, 'free'],
    [{ status: 'occupied' }, 'booked'],
    [{ status: 'mine' }, 'booked'],
    [{ status: 'blocked', block_kind: 'pe_class' }, 'pe_class'],
    [{ status: 'blocked', block_kind: 'event' }, 'event'],
    [{ status: 'blocked', block_kind: 'emergency' }, 'blocked'],
    [{ status: 'blocked', block_kind: 'maintenance' }, 'blocked'],
    [{ status: 'blocked' }, 'blocked'],
  ])('%j → %s', (slot, expected) => {
    expect(cellState(slot as Slot)).toBe(expected);
  });
});

describe('RulesPage: toRulesForm / toSettings (FR-46)', () => {
  const settings = {
    monthly_quota: 4,
    monthly_quota_per_sport: {},
    max_active_bookings: 2,
    max_active_bookings_teacher: 5,
    max_consecutive_hours: 3,
    max_consecutive_hours_teacher: 6,
    booking_window_days_student: 7,
    booking_window_days_teacher: 14,
    booking_window_hours_external: 24,
    cancel_free_hours: 2,
    checkin_minutes_before: 10,
    checkin_minutes_after: 15,
    no_show_threshold: 3,
    no_show_suspension_days: 14,
    waitlist_offer_minutes: 10,
    waitlist_simultaneous_under_hours: 2,
    default_slot_minutes: 60,
    member_replaces_external: true,
    updated_by: 'admin',
    updated_at: '2026-11-01T10:00:00+02:00',
  } satisfies Settings;

  it('numerele devin text, iar cotele pe sport sunt oprite când lipsesc', () => {
    const form = toRulesForm(settings);
    expect(form.values.monthly_quota).toBe('4');
    expect(form.values.default_slot_minutes).toBe('60');
    expect(form.perSport).toBe(false);
    expect(form.sportQuotas).toEqual({});
    expect(form.memberReplacesExternal).toBe(true);
  });

  it('dus-întors păstrează valorile și nu trimite câmpurile doar-citire', () => {
    const { updated_by: _by, updated_at: _at, ...writable } = settings;
    expect(toSettings(toRulesForm(settings))).toEqual(writable);
  });

  it('cotele pe sport: pornite se trimit ca numere, oprite se trimit goale', () => {
    const form = toRulesForm({ ...settings, monthly_quota_per_sport: { basketball: 2, tennis: 1 } });
    expect(form.perSport).toBe(true);
    expect(form.sportQuotas).toEqual({ basketball: '2', tennis: '1' });
    expect(toSettings(form).monthly_quota_per_sport).toEqual({ basketball: 2, tennis: 1 });
    expect(toSettings({ ...form, perSport: false }).monthly_quota_per_sport).toEqual({});
  });
});

describe('AuditPage: toneOf / summary (FR-45)', () => {
  it.each([
    ['block.create', 'danger'],
    ['user.suspend', 'danger'],
    ['user.delete', 'danger'],
    ['booking.cancel', 'warn'],
    ['event.reschedule', 'warn'],
    ['sport.create', 'success'],
    ['user.reactivate', 'success'],
    ['settings.update', 'brand'],
  ])('%s → %s', (action, tone) => {
    expect(toneOf(action)).toBe(tone);
  });

  const entry = (before: object | null, after: object | null, entity_id: string | null = 'id-1') =>
    ({ before, after, entity_id }) as AuditEntry;

  it('preferă un nume sau un motiv, cu `after` peste `before`', () => {
    expect(summary(entry({ name: 'Vechi' }, { name: 'Nou' }))).toBe('Nou');
    expect(summary(entry({ full_name: 'Ion Popescu' }, { status: 'suspended' }))).toBe('Ion Popescu');
    expect(summary(entry(null, { reason: 'Avarie', message_ro: 'x' }))).toBe('Avarie');
  });

  it('fără text util: identificatorul, sau nimic', () => {
    expect(summary(entry(null, { name: '' }))).toBe('id-1');
    expect(summary(entry(null, null, null))).toBe('');
  });
});
