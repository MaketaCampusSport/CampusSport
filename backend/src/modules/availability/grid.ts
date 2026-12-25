import type { AuthUser } from '../../common/auth/auth.types';
import { toIsoInZone } from '../../common/time';
import type { Resource } from '../../database/entities';
import type { BlockKind, OccupancyKind, Role } from '../../database/enums';
import { bookingHorizon, checkBookingRules, QuotaCounters } from '../bookings/booking-rules';
import type { Rules } from '../settings/settings.service';
import { Interval, overlaps, slotsForDay } from './slots';

export type SlotState = 'free' | 'occupied' | 'mine' | 'blocked';

/** An active occupancy row as needed for the grid. */
export interface GridOccupancy {
  id: string;
  resourceId: string;
  start: Date;
  end: Date | null;
  kind: OccupancyKind;
  userId: string | null;
  holderName: string | null;
  holderRole: Role | null;
  /** Name of a university event; null for anything else, so the reasons of other blocks stay private. */
  eventName?: string | null;
}

/** `Slot` schema; optional fields are omitted when they do not apply to the caller. */
export interface SlotView {
  start: string;
  end: string;
  status: SlotState;
  bookable: boolean;
  /** Consecutive slots the caller may book at once from here; only on bookable slots, for signed-in callers. */
  max_slots?: number;
  /** Free, but the caller has another booking at that time (students and externals). */
  own_overlap?: boolean;
  waitlist_available?: boolean;
  replaceable?: boolean;
  block_kind?: BlockKind;
  event_name?: string;
  booking_id?: string;
  holder_name?: string;
}

export interface ResourceAvailabilityView {
  resource_id: string;
  resource_name: string;
  /** Pool lanes: the group (pool) the lane belongs to and its number; null for an ordinary resource. */
  parent_id: string | null;
  parent_name: string | null;
  lane_number: number | null;
  slots: SlotView[];
}

export interface GridInput {
  resources: Resource[];
  /** Names of the groups (pools) of the lanes in `resources`, by id. */
  parentNames?: Map<string, string>;
  occupancies: GridOccupancy[];
  date: string;
  zone: string;
  now: Date;
  rules: Rules;
  caller?: AuthUser;
  /** Caller's quota for the month of `date`, and active future bookings. */
  quota: QuotaCounters;
  activeBookings: number;
  /** Caller's bookings on any resource that day, when the role may not overlap them. */
  ownBookings?: Interval[];
}

/**
 * Builds the slot grid (FR-09, FR-10). Visibility:
 * public sees states only; users see their own bookings and a role-specific `bookable`;
 * externals do not see slots starting beyond their 24 h window (SRS 9.5); admins see holder names.
 */
export function buildGrid(input: GridInput): ResourceAvailabilityView[] {
  const { caller, now, rules, zone } = input;
  const horizon = caller?.role === 'external' ? bookingHorizon('external', now, rules) : null;
  const isMember = caller?.role === 'student' || caller?.role === 'teacher';

  return input.resources.map((resource) => {
    const occupancies = input.occupancies.filter((o) => o.resourceId === resource.id);
    const day = slotsForDay(resource.openingHours, resource.slotMinutes, input.date, zone);
    const slots = day
      .filter((slot) => !horizon || slot.start <= horizon)
      .map((slot) => {
        const occ = occupancies.find((o) => overlaps(o, slot));
        const view: SlotView = {
          start: toIsoInZone(slot.start, zone),
          end: toIsoInZone(slot.end, zone),
          status: stateOf(occ, caller),
          bookable: false,
        };
        if (!occ) {
          view.bookable = caller ? isBookable(input, resource, slot) : slot.start > now;
          if (caller && slot.start > now && overlapsOwn(input, slot)) view.own_overlap = true;
          if (caller && view.bookable) view.max_slots = maxSlots(input, resource, day, slot, occupancies);
          return view;
        }
        if (occ.kind !== 'booking') {
          view.block_kind = occ.kind;
          if (occ.eventName) view.event_name = occ.eventName;
          return view;
        }
        if (caller && (occ.userId === caller.id || caller.role === 'admin')) view.booking_id = occ.id;
        if (caller?.role === 'admin' && occ.holderName) view.holder_name = occ.holderName;
        if (view.status === 'occupied' && caller && caller.role !== 'admin' && slot.start > now) {
          view.waitlist_available = true;
          if (isMember && rules.member_replaces_external && occ.holderRole === 'external')
            view.replaceable = true;
        }
        return view;
      });
    const parentId = resource.parentId ?? null;
    return {
      resource_id: resource.id,
      resource_name: resource.name,
      parent_id: parentId,
      parent_name: parentId ? (input.parentNames?.get(parentId) ?? null) : null,
      lane_number: resource.laneNumber ?? null,
      slots,
    };
  });
}

function stateOf(occ: GridOccupancy | undefined, caller: AuthUser | undefined): SlotState {
  if (!occ) return 'free';
  if (occ.kind !== 'booking') return 'blocked';
  return caller && occ.userId === caller.id ? 'mine' : 'occupied';
}

/** Extends the booking slot by slot while the next one touches it, is free and the rules still allow it. */
function maxSlots(
  input: GridInput,
  resource: Resource,
  day: Interval[],
  first: Interval,
  occupancies: GridOccupancy[],
): number {
  let count = 1;
  let end = first.end;
  for (const next of day.slice(day.indexOf(first) + 1)) {
    if (next.start.getTime() !== end.getTime() || occupancies.some((o) => overlaps(o, next))) break;
    if (!isBookable(input, resource, { start: first.start, end: next.end }, count + 1)) break;
    count++;
    end = next.end;
  }
  return count;
}

function overlapsOwn(input: GridInput, slot: Interval): boolean {
  return (input.ownBookings ?? []).some((b) => overlaps(b, slot));
}

function isBookable(input: GridInput, resource: Resource, slot: Interval, slotCount = 1): boolean {
  return (
    !overlapsOwn(input, slot) &&
    checkBookingRules({
      user: input.caller!,
      resource,
      slot,
      slotCount,
      now: input.now,
      rules: input.rules,
      zone: input.zone,
      quota: input.quota,
      activeBookings: input.activeBookings,
    }) === null
  );
}
