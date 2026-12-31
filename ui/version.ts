// Which version of the app the page runs, as its build wrote it in index.html (pwa/build.mjs).

export interface AppVersion {
  /** The start of the hash of everything the version is made of: the same content is the same version. */
  version: string;
  /** When it was built. */
  built: Date | null;
}

/** The page's own version; null for a page that buildPwa did not write (npm run dev, a build from before 2.17.0). */
export function appVersion(doc: Document = document): AppVersion | null {
  const meta = (name: string): string => doc.querySelector(`meta[name="${name}"]`)?.getAttribute('content') || '';
  const version = meta('pwa-version'),
    built = new Date(meta('pwa-built'));
  return version ? { version, built: Number.isNaN(built.getTime()) ? null : built } : null;
}
