import { File as NodeFile } from 'node:buffer';
import { vi } from 'vitest';

/**
 * Încărcări: jsdom are propriile FormData/File, dar fetch și Request (pe care le citește MSW) sunt ale lui Node.
 * Un browser are o singură implementare din fiecare; aici le folosim pe cele din Node pentru ambele.
 * Apelați în `beforeAll`; `vi.unstubAllGlobals()` în `afterAll` le anulează.
 */
export async function stubUploadGlobals() {
  const form = await new Response('a=1', {
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
  }).formData();
  vi.stubGlobal('FormData', form.constructor);
  vi.stubGlobal('File', NodeFile);
  // jsdom nu are URL-uri de obiect; previzualizarea unei fotografii neîncărcate încă are nevoie de unul.
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:preview', revokeObjectURL: () => undefined }));
}

/** Un PNG mic, construit cu File din Node (vezi mai sus). jsdom nu poate desena, deci se trimite originalul. */
export const photo = (name = 'poza.png'): File =>
  new NodeFile([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])], name, {
    type: 'image/png',
  }) as File;
