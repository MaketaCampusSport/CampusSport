import { useQuery } from '@tanstack/react-query';
import { client, type Block, type Equipment, type Resource, type Sport } from '@/api/client';
import { keys } from '@/api/keys';

/** Dotările vin din baza de date (`GET /equipment`); lista e fixă, deci se păstrează mult în cache. */
export function useEquipment() {
  return useQuery({ queryKey: keys.equipment, queryFn: ({ signal }) => client.catalog.equipment(signal), staleTime: 60 * 60_000 });
}

export function useSports() {
  return useQuery({ queryKey: keys.sports, queryFn: ({ signal }) => client.catalog.sports(signal), staleTime: 5 * 60_000 });
}

/** Toate resursele, inclusiv cele dezactivate (parametrul e respectat doar pentru admin). */
export function useResources() {
  return useQuery({
    queryKey: keys.resources,
    queryFn: ({ signal }) => client.catalog.resources({ include_inactive: true }, signal),
  });
}

/**
 * Blocările de urgență / mentenanță care se suprapun cu momentul curent: starea „blocată acum”
 * și urgențele active din panou. Contractul nu are un câmp `blocked` pe resursă.
 */
export function useActiveBlocks() {
  return useQuery({
    queryKey: keys.activeBlocks,
    queryFn: async () => {
      const now = new Date();
      const page = await client.admin.blocks({
        from: now.toISOString(),
        to: new Date(now.getTime() + 60_000).toISOString(),
        page_size: 100,
      });
      return page.items.filter((b) => b.kind === 'emergency' || b.kind === 'maintenance');
    },
    refetchInterval: 60_000,
  });
}

/** Blocarea activă a fiecărei resurse (urgența are prioritate). */
export function activeBlockByResource(blocks: Block[] | undefined): Map<string, Block> {
  const map = new Map<string, Block>();
  for (const b of blocks ?? []) {
    const existing = map.get(b.resource_id);
    if (!existing || (existing.kind !== 'emergency' && b.kind === 'emergency')) map.set(b.resource_id, b);
  }
  return map;
}

/** Numele unui sport în limba curentă. */
export function sportName(sport: Sport, lng: string): string {
  return lng.startsWith('en') ? sport.name_en : sport.name_ro;
}

export function activeResources(list: Resource[] | undefined): Resource[] {
  return (list ?? []).filter((r) => r.active !== false);
}

export function resourceName(resources: Resource[] | undefined, id: string): string {
  return resources?.find((r) => r.id === id)?.name ?? id;
}

/** Codurile dotărilor propuse în formulare: exact catalogul din baza de date, în ordinea lui. */
export function equipmentOptions(catalog: Equipment[] | undefined): string[] {
  return (catalog ?? []).map((e) => e.code);
}

/** Numele unei dotări în limba curentă; codul, dacă nu e în catalog. */
export function equipmentName(catalog: Equipment[] | undefined, code: string, lng: string): string {
  const item = catalog?.find((e) => e.code === code);
  if (!item) return code;
  return lng.startsWith('en') ? item.name_en : item.name_ro;
}

/** Păstrează doar codurile din catalog (cele vechi dispar la salvare); fără catalog încărcat, nu atinge lista. */
export function knownEquipment(catalog: Equipment[] | undefined, codes: string[]): string[] {
  if (!catalog) return codes;
  return codes.filter((c) => catalog.some((e) => e.code === c));
}
