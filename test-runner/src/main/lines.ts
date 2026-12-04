/** Splits a byte stream into whole lines; a trailing partial line waits for the next chunk or `flush()`. */
export class LineSplitter {
  private rest = '';

  push(chunk: string): string[] {
    const text = this.rest + chunk;
    const parts = text.split(/\r?\n/);
    this.rest = parts.pop() ?? '';
    return parts;
  }

  flush(): string[] {
    const rest = this.rest;
    this.rest = '';
    return rest ? [rest] : [];
  }
}

/** Keeps the last `size` items. */
export class Tail<T> {
  private items: T[] = [];
  constructor(private readonly size: number) {}

  push(...values: T[]): void {
    this.items.push(...values);
    if (this.items.length > this.size) this.items.splice(0, this.items.length - this.size);
  }

  values(): T[] {
    return [...this.items];
  }
}

/** Collects items and hands them over in batches, at most every `intervalMs` (keeps IPC traffic low). */
export class Batcher<T> {
  private pending: T[] = [];
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly send: (items: T[]) => void,
    private readonly intervalMs = 50,
  ) {}

  push(item: T): void {
    this.pending.push(item);
    this.timer ??= setTimeout(() => this.flush(), this.intervalMs);
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.pending.length) return;
    const items = this.pending;
    this.pending = [];
    this.send(items);
  }
}
