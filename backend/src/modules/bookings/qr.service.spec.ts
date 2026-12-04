import { loadConfig } from '../../config/configuration';
import { TEST_CONFIG } from '../../testing/test-app';
import { QrService } from './qr.service';

const BOOKING = '3f2a1b0c-9d8e-4f7a-8b6c-5d4e3f2a1b0c';
const NONCE = 'k7Qm2pXv';
const DAY = '2026-11-12';

describe('QrService (FR-03, NFR-09)', () => {
  const qr = new QrService(TEST_CONFIG);
  const token = qr.sign({ bookingId: BOOKING, nonce: NONCE, day: DAY });

  it('signs as id.nonce.signature with a base64url signature', () => {
    const [id, nonce, sig] = token.split('.');
    expect(id).toBe(BOOKING);
    expect(nonce).toBe(NONCE);
    expect(sig).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('is deterministic for the same booking, nonce and day', () => {
    expect(qr.sign({ bookingId: BOOKING, nonce: NONCE, day: DAY })).toBe(token);
  });

  it('verifies its own token on the booking day', () => {
    expect(qr.verify(token, DAY)).toEqual({ bookingId: BOOKING, nonce: NONCE });
  });

  it('rejects the token on another day', () => {
    expect(qr.verify(token, '2026-11-13')).toBeNull();
  });

  it('rejects a reissued nonce (an old screenshot)', () => {
    const [id, , sig] = token.split('.');
    expect(qr.verify(`${id}.otherNonce.${sig}`, DAY)).toBeNull();
  });

  it('rejects a token for another booking with the same signature', () => {
    const [, nonce, sig] = token.split('.');
    expect(qr.verify(`00000000-0000-4000-8000-000000000000.${nonce}.${sig}`, DAY)).toBeNull();
  });

  it('rejects a tampered signature of the same length', () => {
    const sig = token.split('.')[2];
    const flipped = (sig[0] === 'A' ? 'B' : 'A') + sig.slice(1);
    expect(qr.verify(`${BOOKING}.${NONCE}.${flipped}`, DAY)).toBeNull();
  });

  it('rejects a shorter or longer signature without throwing', () => {
    const sig = token.split('.')[2];
    expect(qr.verify(`${BOOKING}.${NONCE}.${sig.slice(0, -1)}`, DAY)).toBeNull();
    expect(qr.verify(`${BOOKING}.${NONCE}.${sig}x`, DAY)).toBeNull();
    expect(qr.verify(`${BOOKING}.${NONCE}.`, DAY)).toBeNull();
  });

  it.each(['', BOOKING, `${BOOKING}.${NONCE}`, `${token}.extra`])('rejects a malformed token %#', (bad) => {
    expect(qr.verify(bad, DAY)).toBeNull();
  });

  it('a token signed with another secret is not accepted', () => {
    const other = new QrService(loadConfig({ NODE_ENV: 'test', QR_HMAC_SECRET: 'another-secret' }));
    const forged = other.sign({ bookingId: BOOKING, nonce: NONCE, day: DAY });
    expect(forged).not.toBe(token);
    expect(qr.verify(forged, DAY)).toBeNull();
  });
});
