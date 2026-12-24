import { useEffect, useRef } from 'react';

/** Un rând derulabil orizontal aduce în mijloc butonul ales (`aria-pressed`) când se schimbă `selected`. */
export function useCenterSelected<T extends HTMLElement>(selected: string, ready: boolean) {
  const row = useRef<T>(null);
  useEffect(() => {
    const box = row.current;
    const button = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!box || !button) return;
    const from = box.getBoundingClientRect();
    const to = button.getBoundingClientRect();
    box.scrollLeft += to.left + to.width / 2 - (from.left + from.width / 2);
  }, [selected, ready]);
  return row;
}
