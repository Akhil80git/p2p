import type { ExtensionSite } from '../types';

const EXTENSION_SITES_KEY = 'blinkqr_extension_sites_v1';
const EXTENSION_INIT_KEY = 'blinkqr_extension_sites_init_v1';
const EXTENSION_YT_SEED_KEY = 'blinkqr_extension_seed_yt_v2';

const YOUTUBE_DEFAULT_SITE: ExtensionSite = {
  id: 'ext_default_youtube_advance',
  name: 'YouTube',
  url: 'https://youtubeadvace-sdsd.vercel.app/',
  createdAt: 2,
};

const DEFAULT_SITES: ExtensionSite[] = [
  YOUTUBE_DEFAULT_SITE,
  {
    id: 'ext_default_git_scopex',
    name: 'git-scopex',
    url: 'https://git-scopex.vercel.app/',
    createdAt: 1,
  },
];

export function normalizeExtensionUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function deriveSiteName(normalizedUrl: string, customName?: string): string {
  const cleanCustom = customName?.trim();
  if (cleanCustom) return cleanCustom.slice(0, 32);
  try {
    const { hostname } = new URL(normalizedUrl);
    const host = hostname.replace(/^www\./i, '');
    if (host === 'music.youtube.com') return 'YT Music';
    if (host.startsWith('youtubeadvace')) return 'YouTube';
    const first = host.split('.')[0];
    return (first && first.length >= 2 ? first : host).slice(0, 32);
  } catch {
    return 'Site';
  }
}

export function loadExtensionSites(): ExtensionSite[] {
  if (typeof window === 'undefined') return [];
  try {
    const initialized = window.localStorage.getItem(EXTENSION_INIT_KEY);
    const raw = window.localStorage.getItem(EXTENSION_SITES_KEY);
    if (!initialized && raw === null) {
      window.localStorage.setItem(EXTENSION_INIT_KEY, '1');
      window.localStorage.setItem(EXTENSION_YT_SEED_KEY, '1');
      window.localStorage.setItem(EXTENSION_SITES_KEY, JSON.stringify(DEFAULT_SITES));
      return DEFAULT_SITES;
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (item): item is ExtensionSite =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as ExtensionSite).id === 'string' &&
            typeof (item as ExtensionSite).name === 'string' &&
            typeof (item as ExtensionSite).url === 'string'
        )
    );

    if (!window.localStorage.getItem(EXTENSION_YT_SEED_KEY)) {
      window.localStorage.setItem(EXTENSION_YT_SEED_KEY, '1');
      const alreadyHasYt = valid.some(
        (site) => site.url.replace(/\/+$/, '') === YOUTUBE_DEFAULT_SITE.url.replace(/\/+$/, '')
      );
      if (!alreadyHasYt) {
        const updated = [YOUTUBE_DEFAULT_SITE, ...valid];
        window.localStorage.setItem(EXTENSION_SITES_KEY, JSON.stringify(updated));
        return updated;
      }
    }

    return valid;
  } catch {
    return [];
  }
}

export function saveExtensionSites(sites: ExtensionSite[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(EXTENSION_INIT_KEY, '1');
    window.localStorage.setItem(EXTENSION_SITES_KEY, JSON.stringify(sites));
  } catch {
    // Ignore storage quota errors
  }
}
