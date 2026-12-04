import { AnsiUp } from 'ansi_up';
import type { LogLine, SuiteId } from '@shared/types';
import { stripAnsi } from './format';

export const LOG_LIMIT = 20_000;

export interface LogEntry {
  id: number;
  suite: SuiteId;
  stream: LogLine['stream'];
  /** Without colours, for search and copy. */
  text: string;
  /** Escaped HTML with colour spans. */
  html: string;
}

/** The live log: the last LOG_LIMIT lines, converted to HTML once as they arrive. */
export class LogStore {
  private entries: LogEntry[] = [];
  private nextId = 0;
  /** One converter per stream, so a colour that spans lines carries over. */
  private converters = new Map<string, AnsiUp>();

  get lines(): readonly LogEntry[] {
    return this.entries;
  }

  append(lines: LogLine[]): void {
    for (const line of lines) {
      const key = `${line.suite}:${line.stream}`;
      let converter = this.converters.get(key);
      if (!converter) {
        converter = new AnsiUp();
        converter.use_classes = true;
        converter.url_allowlist = {};
        this.converters.set(key, converter);
      }
      this.entries.push({
        id: this.nextId++,
        suite: line.suite,
        stream: line.stream,
        text: stripAnsi(line.text),
        html: converter.ansi_to_html(line.text),
      });
    }
    if (this.entries.length > LOG_LIMIT) this.entries = this.entries.slice(this.entries.length - LOG_LIMIT);
  }

  clear(): void {
    this.entries = [];
    this.converters.clear();
  }
}

/** One-off conversion for failure messages. */
export function ansiToHtml(text: string): string {
  const converter = new AnsiUp();
  converter.use_classes = true;
  converter.url_allowlist = {};
  return converter.ansi_to_html(text);
}
