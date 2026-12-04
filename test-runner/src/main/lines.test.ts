import { describe, expect, it } from 'vitest';
import { LineSplitter, Tail } from './lines';

describe('LineSplitter', () => {
  it('joins lines split across chunks and handles CRLF', () => {
    const s = new LineSplitter();
    expect(s.push('one\ntw')).toEqual(['one']);
    expect(s.push('o\r\nthree')).toEqual(['two']);
    expect(s.flush()).toEqual(['three']);
    expect(s.flush()).toEqual([]);
  });

  it('keeps empty lines', () => {
    expect(new LineSplitter().push('a\n\nb\n')).toEqual(['a', '', 'b']);
  });
});

describe('Tail', () => {
  it('keeps the last n items', () => {
    const t = new Tail<number>(3);
    t.push(1, 2);
    t.push(3, 4, 5);
    expect(t.values()).toEqual([3, 4, 5]);
  });
});
