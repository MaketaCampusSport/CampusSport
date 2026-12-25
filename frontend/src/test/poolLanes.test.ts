import { describe, expect, it } from 'vitest';
import type { ResourceAvailability, Slot } from '@/api/generated';
import { eventsOf, freeLanesAt, groupLanes, poolSlots } from '@/features/user/booking/lanes';

const AT = '2026-12-18T10:00:00+02:00';
const END = '2026-12-18T11:00:00+02:00';
const slot = (s: Partial<Slot>): Slot => ({ start: AT, end: END, status: 'free', bookable: true, ...s });
const lane = (n: number, s: Partial<Slot>): ResourceAvailability => ({
  resource_id: `lane-${n}`,
  resource_name: `Bazin · Culoar ${n}`,
  parent_id: 'pool',
  parent_name: 'Bazin',
  lane_number: n,
  slots: [slot(s)],
});
const court: ResourceAvailability = { resource_id: 'court', resource_name: 'Teren baschet 2', parent_id: null, slots: [slot({})] };

describe('culoarele bazinului (varianta C)', () => {
  it('groupLanes: culoarele devin un singur card „Bazin”; terenurile rămân cum sunt', () => {
    const rows = groupLanes([court, lane(2, {}), lane(1, {}), lane(3, {}), lane(4, {})]);
    expect(rows.map((r) => r.resource_name)).toEqual(['Teren baschet 2', 'Bazin']);
    expect(rows[1].resource_id).toBe('pool');
    expect(rows[1].lanes!.map((l) => l.lane_number)).toEqual([1, 2, 3, 4]);
    expect(rows[0]).toBe(court);
  });

  it('poolSlots: liber cât timp măcar un culoar e liber, cu numărul de culoare libere', () => {
    const [s] = poolSlots([lane(1, { status: 'occupied', bookable: false }), lane(2, {}), lane(3, {}), lane(4, { status: 'blocked', bookable: false })]);
    expect(s).toMatchObject({ status: 'free', bookable: true, free_lanes: 2, total_lanes: 4 });
  });

  it('durata: bazinul oferă cât cel mai lung culoar; pentru mai multe ore rămân doar culoarele potrivite', () => {
    const lanes = [lane(1, { max_slots: 1 }), lane(2, { max_slots: 3 }), lane(3, { status: 'occupied', bookable: false })];
    expect(poolSlots(lanes)[0]).toMatchObject({ max_slots: 3, free_lanes: 2 });
    expect(freeLanesAt(lanes, AT, 1).map((l) => l.lane_number)).toEqual([1, 2]);
    expect(freeLanesAt(lanes, AT, 2).map((l) => l.lane_number)).toEqual([2]);
  });

  it('poolSlots: plin → ocupat cu listă de așteptare; „rezervarea mea” are prioritate', () => {
    const full = [1, 2, 3, 4].map((n) => lane(n, { status: 'occupied', bookable: false, waitlist_available: true }));
    expect(poolSlots(full)[0]).toMatchObject({ status: 'occupied', waitlist_available: true, free_lanes: 0 });
    const mine = [lane(1, { status: 'mine', bookable: false, booking_id: 'b1' }), lane(2, {})];
    expect(poolSlots(mine)[0]).toMatchObject({ status: 'mine', booking_id: 'b1' });
  });

  it('poolSlots: toate blocate → blocat; ore trecute → liber, dar nerezervabil', () => {
    const blocked = [1, 2].map((n) => lane(n, { status: 'blocked', bookable: false, block_kind: 'pe_class' }));
    expect(poolSlots(blocked)[0]).toMatchObject({ status: 'blocked', block_kind: 'pe_class' });
    const past = [1, 2].map((n) => lane(n, { bookable: false }));
    expect(poolSlots(past)[0]).toMatchObject({ status: 'free', bookable: false });
  });

  it('freeLanesAt: doar culoarele libere și rezervabile la ora aleasă', () => {
    const lanes = [lane(1, { status: 'occupied', bookable: false }), lane(2, {}), lane(3, {})];
    expect(freeLanesAt(lanes, AT).map((l) => l.resource_id)).toEqual(['lane-2', 'lane-3']);
    expect(freeLanesAt(lanes, '2026-12-18T12:00:00+02:00')).toEqual([]);
  });
});

describe('evenimentele pe o resursă', () => {
  it('sloturile alăturate ale aceluiași eveniment devin un interval; cele încheiate dispar', () => {
    const h = (n: number) => `2026-12-18T${n}:00:00+02:00`;
    const ev = (from: number, name?: string) => slot({ start: h(from), end: h(from + 1), ...(name ? { status: 'blocked', bookable: false, block_kind: 'event', event_name: name } : {}) });
    const day = [ev(10, 'Cupa'), ev(11, 'Cupa'), ev(12), ev(13, 'Cupa'), ev(14, 'Gala')];
    const names = (now: string) => eventsOf(day, Date.parse(now)).map((e) => `${e.name} ${e.start.slice(11, 13)}-${e.end.slice(11, 13)}`);
    expect(names(h(10))).toEqual(['Cupa 10-12', 'Cupa 13-14', 'Gala 14-15']);
    expect(names(h(12))).toEqual(['Cupa 13-14', 'Gala 14-15']);
  });
});
