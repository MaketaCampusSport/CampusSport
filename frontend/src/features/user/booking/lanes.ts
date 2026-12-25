import type { ResourceAvailability, Slot } from '@/api/generated';

/** Un slot al bazinului: starea agregată a culoarelor la ora respectivă. */
export type PoolSlot = Slot & { free_lanes?: number; total_lanes?: number };

/** Un rând din lista de căutare: o resursă obișnuită sau un bazin cu culoarele lui. */
export type AvailabilityRow = Omit<ResourceAvailability, 'slots'> & { slots: PoolSlot[]; lanes?: ResourceAvailability[] };

const isFree = (s: Slot) => s.status === 'free' && s.bookable;

/** Câte sloturi la rând poți rezerva din `start` pe resursa dată (0 = ora nu e liberă pentru tine). */
export function slotsFrom(resource: ResourceAvailability, start: string): number {
  const slot = resource.slots.find((s) => s.start === start);
  return slot && isFree(slot) ? (slot.max_slots ?? 1) : 0;
}

/** Culoarele libere și rezervabile pentru `slots` ore la rând începând cu `start`, în ordinea numerelor. */
export function freeLanesAt(lanes: ResourceAvailability[], start: string, slots = 1): ResourceAvailability[] {
  return lanes.filter((l) => slotsFrom(l, start) >= slots);
}

/**
 * Starea bazinului la fiecare oră (varianta C): liber cât timp măcar un culoar e liber (cu „x/N”),
 * „Rezervarea mea” dacă ai deja un culoar, altfel ocupat (cu listă de așteptare) sau blocat.
 */
export function poolSlots(lanes: ResourceAvailability[]): PoolSlot[] {
  const starts = [...new Set(lanes.flatMap((l) => l.slots.map((s) => s.start)))].sort();
  const total = lanes.length;
  return starts.map((start) => {
    const at = lanes.map((l) => l.slots.find((s) => s.start === start)).filter((s): s is Slot => !!s);
    const end = at[0].end;
    const free = at.filter(isFree).length;
    const counts = { free_lanes: free, total_lanes: total };
    const longest = Math.max(...at.map((s) => (isFree(s) ? (s.max_slots ?? 1) : 0)));
    const mine = at.find((s) => s.status === 'mine');
    if (mine) return { ...mine, ...counts };
    if (free > 0) return { start, end, status: 'free', bookable: true, max_slots: longest, ...counts };
    if (at.some((s) => s.waitlist_available)) return { start, end, status: 'occupied', bookable: false, waitlist_available: true, ...counts };
    if (at.every((s) => s.status === 'blocked')) return { start, end, status: 'blocked', bookable: false, block_kind: at[0].block_kind, event_name: at[0].event_name, ...counts };
    if (at.every((s) => s.status === 'free')) return { start, end, status: 'free', bookable: false, own_overlap: at.some((s) => s.own_overlap), ...counts };
    return { start, end, status: 'occupied', bookable: false, ...counts };
  });
}

/** Grupează culoarele sub bazinul lor; resursele obișnuite rămân neschimbate, în ordinea primită. */
export function groupLanes(resources: ResourceAvailability[]): AvailabilityRow[] {
  const rows: AvailabilityRow[] = [];
  const pools = new Map<string, AvailabilityRow & { lanes: ResourceAvailability[] }>();
  for (const r of resources) {
    if (!r.parent_id) {
      rows.push(r);
      continue;
    }
    let pool = pools.get(r.parent_id);
    if (!pool) {
      pool = { resource_id: r.parent_id, resource_name: r.parent_name ?? r.resource_name, parent_id: null, slots: [], lanes: [] };
      pools.set(r.parent_id, pool);
      rows.push(pool);
    }
    pool.lanes.push(r);
  }
  for (const pool of pools.values()) {
    pool.lanes.sort((a, b) => (a.lane_number ?? 0) - (b.lane_number ?? 0));
    pool.slots = poolSlots(pool.lanes);
  }
  return rows;
}

/** Evenimentele zilei pe o resursă: sloturile alăturate cu aceeași denumire devin un singur interval. */
export function eventsOf(slots: Slot[], now = Date.now()): { name: string; start: string; end: string }[] {
  const events: { name: string; start: string; end: string }[] = [];
  for (const s of slots) {
    if (!s.event_name) continue;
    const last = events.at(-1);
    if (last && last.name === s.event_name && last.end === s.start) last.end = s.end;
    else events.push({ name: s.event_name, start: s.start, end: s.end });
  }
  return events.filter((e) => Date.parse(e.end) > now);
}
