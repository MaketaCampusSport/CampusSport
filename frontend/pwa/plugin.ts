import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

interface Chunk {
  type: 'chunk' | 'asset';
  fileName: string;
  isEntry?: boolean;
  facadeModuleId?: string | null;
  imports?: string[];
  viteMetadata?: { importedCss?: Set<string> };
}

/**
 * Ce se descarcă la instalare: intrarea aplicației, ecranele utilizatorilor și de autentificare, cu tot ce
 * importă ele, plus stilurile și fonturile. Panoul de administrare nu e folosit fără internet, deci nu intră.
 */
export function filesToCache(bundle: Record<string, Chunk>): string[] {
  const files = new Set<string>();
  const add = (name: string) => {
    const chunk = bundle[name];
    if (!chunk || files.has(name)) return;
    files.add(name);
    chunk.imports?.forEach(add);
    chunk.viteMetadata?.importedCss?.forEach((css) => files.add(css));
  };
  for (const [name, item] of Object.entries(bundle)) {
    if (item.type === 'chunk' && (item.isEntry || /\/src\/features\/(user|auth)\//.test(item.facadeModuleId ?? ''))) add(name);
    if (item.type === 'asset' && name.endsWith('.woff2')) files.add(name);
  }
  return [...files].sort();
}

/** Scrie `/sw.js` în build; versiunea se schimbă doar când se schimbă aplicația. */
export function serviceWorker(): Plugin {
  const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
  return {
    name: 'campussport-sw',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const files = ['/', ...filesToCache(bundle as unknown as Record<string, Chunk>).map((f) => `/${f}`)];
      const template = read('./sw.js');
      const version = createHash('sha256').update(files.join('\n')).update(read('../index.html')).update(template).digest('hex').slice(0, 12);
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: template.replace('__VERSION__', version).replace("['__FILES__']", JSON.stringify(files, null, 2)),
      });
    },
  };
}
