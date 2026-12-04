import { afterEach, describe, expect, it, vi } from 'vitest';
import { AVATAR_MAX_BYTES, ImageError, prepareAvatar } from './image';

const fileOf = (type: string, size = 10, name = 'poza') => new File([new Uint8Array(size)], name, { type });

/** jsdom nu are createImageBitmap și nici canvas; le simulăm pe amândouă. */
function fakeCanvas(opts: { width: number; height: number; context?: boolean; blob?: boolean }) {
  const bitmap = { width: opts.width, height: opts.height, close: vi.fn() };
  vi.stubGlobal('createImageBitmap', vi.fn(async () => bitmap));
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => (opts.context === false ? null : ({ drawImage } as unknown as CanvasRenderingContext2D)) as never,
  );
  const toBlob = vi
    .spyOn(HTMLCanvasElement.prototype, 'toBlob')
    .mockImplementation(function (this: HTMLCanvasElement, cb: BlobCallback) {
      cb(opts.blob === false ? null : new Blob([new Uint8Array(this.width)], { type: 'image/jpeg' }));
    });
  return { bitmap, drawImage, toBlob };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('prepareAvatar', () => {
  it.each(['image/gif', 'image/svg+xml', 'application/pdf', ''])('refuză tipul %j', async (type) => {
    await expect(prepareAvatar(fileOf(type))).rejects.toEqual(new ImageError('type'));
  });

  it('decupează centrul unei imagini late la pătrat și o micșorează la 512 px', async () => {
    const { drawImage, bitmap, toBlob } = fakeCanvas({ width: 1600, height: 1000 });
    const out = await prepareAvatar(fileOf('image/png'));
    expect(out).toBeInstanceOf(File);
    expect((out as File).name).toBe('avatar.jpg');
    expect(out.type).toBe('image/jpeg');
    // sursa: pătratul 1000×1000 din mijloc; destinația: 512×512
    expect(drawImage).toHaveBeenCalledWith(bitmap, 300, 0, 1000, 1000, 0, 0, 512, 512);
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.85);
    expect(bitmap.close).toHaveBeenCalled();
  });

  it('o imagine mai mică de 512 px nu se mărește', async () => {
    const { drawImage, bitmap } = fakeCanvas({ width: 300, height: 400 });
    await prepareAvatar(fileOf('image/webp'));
    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 50, 300, 300, 0, 0, 300, 300);
  });

  it('fără context 2D sau fără blob trimite originalul (dacă respectă limita)', async () => {
    fakeCanvas({ width: 800, height: 800, context: false });
    const small = fileOf('image/jpeg');
    await expect(prepareAvatar(small)).resolves.toBe(small);

    vi.restoreAllMocks();
    fakeCanvas({ width: 800, height: 800, blob: false });
    await expect(prepareAvatar(small)).resolves.toBe(small);
  });

  it('când browserul nu poate citi imaginea: originalul, sau eroare de mărime peste 2 MB', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => Promise.reject(new Error('decode'))));
    const exact = fileOf('image/png', AVATAR_MAX_BYTES);
    await expect(prepareAvatar(exact)).resolves.toBe(exact);
    await expect(prepareAvatar(fileOf('image/png', AVATAR_MAX_BYTES + 1))).rejects.toEqual(new ImageError('size'));
  });
});
