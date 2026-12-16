import {
  ChevronDown,
  ExternalLink,
  Globe,
  Link2,
  Maximize2,
  Minimize2,
  PictureInPicture2,
  Plus,
  Puzzle,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { ExtensionSite } from '../types';
import { deriveSiteName, normalizeExtensionUrl } from '../utils/extensionStorage';

interface ExtensionsViewProps {
  isVisible: boolean;
  isDesktop: boolean;
  sites: ExtensionSite[];
  mainSiteId: string | null;
  pinnedSiteId: string | null;
  onAddSite: (site: ExtensionSite) => void;
  onRemoveSite: (id: string) => void;
  onSelectSite: (id: string) => void;
  onPinMainInPlace: () => void;
  onMinimizeToPopup: () => void;
  onStopMainSite: () => void;
  onStopPinnedSite: () => void;
}

const PIP_BAR_HEIGHT_MOBILE = 28;
const PIP_BAR_HEIGHT_DESKTOP = 30;
const PIP_PILL_WIDTH_MOBILE = 222;
const PIP_PILL_HEIGHT_MOBILE = 52;
const PIP_PILL_THUMB_WIDTH_MOBILE = 80;
const PIP_PILL_THUMB_HEIGHT_MOBILE = 44;

const PIP_PILL_WIDTH_DESKTOP = 296;
const PIP_PILL_HEIGHT_DESKTOP = 64;
const PIP_PILL_THUMB_WIDTH_DESKTOP = 108;
const PIP_PILL_THUMB_HEIGHT_DESKTOP = 56;

const PIP_TALL_WIDTH_MOBILE = 244;
const PIP_TALL_PREVIEW_MIN_HEIGHT_MOBILE = 236;
const PIP_TALL_PREVIEW_MAX_HEIGHT_MOBILE = 276;

const PIP_TALL_WIDTH_DESKTOP = 480;
const PIP_TALL_PREVIEW_MIN_HEIGHT_DESKTOP = 340;
const PIP_TALL_PREVIEW_MAX_HEIGHT_DESKTOP = 390;

function isYouTubeVideoCropSite(site: ExtensionSite): boolean {
  return site.id === 'ext_default_youtube_advance' || /youtubeadvace/i.test(site.url);
}

export function ExtensionsView({
  isVisible,
  isDesktop,
  sites,
  mainSiteId,
  pinnedSiteId,
  onAddSite,
  onRemoveSite,
  onSelectSite,
  onPinMainInPlace,
  onMinimizeToPopup,
  onStopMainSite,
  onStopPinnedSite,
}: ExtensionsViewProps) {
  const [subTab, setSubTab] = useState<'sites' | 'url'>('sites');
  const [urlInput, setUrlInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [reloadNonceMap, setReloadNonceMap] = useState<Record<string, number>>({});
  const [pipSize, setPipSize] = useState<'pill' | 'tall'>('pill');
  const [pipPos, setPipPos] = useState<{ x: number; y: number } | null>(null);
  const [hostOrder, setHostOrder] = useState<string[]>([]);
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>(() => ({
    width:
      typeof window !== 'undefined'
        ? isDesktop
          ? Math.max(390, window.innerWidth - 528)
          : window.innerWidth
        : 390,
    height: typeof window !== 'undefined' ? Math.max(360, window.innerHeight - 150) : 640,
  }));

  const viewportMeasureRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const effectivePinnedId = pinnedSiteId ?? (!isVisible ? mainSiteId : null);
  const effectiveMainId = isVisible ? mainSiteId : null;

  const mainSite = effectiveMainId ? sites.find((s) => s.id === effectiveMainId) ?? null : null;
  const pinnedSite = effectivePinnedId
    ? sites.find((s) => s.id === effectivePinnedId) ?? null
    : null;

  // Keep active iframe hosts in stable append-only order so switching sites or moving to popup never remounts an iframe
  useEffect(() => {
    const needed = Array.from(
      new Set([effectivePinnedId, effectiveMainId].filter((id): id is string => Boolean(id)))
    );
    setHostOrder((prev) => {
      const kept = prev.filter((id) => needed.includes(id));
      const added = needed.filter((id) => !kept.includes(id));
      const next = [...kept, ...added];
      if (next.length === prev.length && next.every((id, i) => id === prev[i])) {
        return prev;
      }
      return next;
    });
  }, [effectivePinnedId, effectiveMainId]);

  useEffect(() => {
    if (!isVisible) return;
    const el = viewportMeasureRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width >= 200 && rect.height >= 200) {
        setViewportSize({
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }
    };

    updateSize();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isVisible, isDesktop]);

  const isPill = pipSize === 'pill';
  const pipBarHeight = isDesktop ? PIP_BAR_HEIGHT_DESKTOP : PIP_BAR_HEIGHT_MOBILE;
  const pillWidth = isDesktop ? PIP_PILL_WIDTH_DESKTOP : PIP_PILL_WIDTH_MOBILE;
  const pillHeight = isDesktop ? PIP_PILL_HEIGHT_DESKTOP : PIP_PILL_HEIGHT_MOBILE;
  const pillThumbWidth = isDesktop ? PIP_PILL_THUMB_WIDTH_DESKTOP : PIP_PILL_THUMB_WIDTH_MOBILE;
  const pillThumbHeight = isDesktop ? PIP_PILL_THUMB_HEIGHT_DESKTOP : PIP_PILL_THUMB_HEIGHT_MOBILE;
  const maxAvailablePipWidth =
    typeof window !== 'undefined' ? Math.max(200, window.innerWidth - 24) : 480;
  const pipTallWidth = Math.min(
    isDesktop ? PIP_TALL_WIDTH_DESKTOP : PIP_TALL_WIDTH_MOBILE,
    maxAvailablePipWidth
  );

  const isPinnedYouTubeCrop =
    Boolean(pinnedSite && isYouTubeVideoCropSite(pinnedSite)) && viewportSize.width < 1024;
  const cropSidePx = viewportSize.width >= 640 ? 24 : 12;
  const cropContentWidth = isPinnedYouTubeCrop
    ? Math.max(200, viewportSize.width - cropSidePx * 2)
    : Math.max(200, viewportSize.width);

  const pipWidth = isPill ? pillWidth : pipTallWidth;
  const maxAvailableTallH =
    typeof window !== 'undefined'
      ? Math.max(180, window.innerHeight - pipBarHeight - 28)
      : 390;
  const tallPreviewMinH = Math.min(
    isDesktop ? PIP_TALL_PREVIEW_MIN_HEIGHT_DESKTOP : PIP_TALL_PREVIEW_MIN_HEIGHT_MOBILE,
    maxAvailableTallH
  );
  const tallPreviewMaxH = Math.min(
    isDesktop ? PIP_TALL_PREVIEW_MAX_HEIGHT_DESKTOP : PIP_TALL_PREVIEW_MAX_HEIGHT_MOBILE,
    maxAvailableTallH
  );
  const scaledTallHeight = Math.round(
    viewportSize.height * (pipTallWidth / Math.max(200, viewportSize.width))
  );
  const tallPreviewHeight = Math.max(
    tallPreviewMinH,
    Math.min(tallPreviewMaxH, scaledTallHeight)
  );
  const pipHeight = isPill ? pillHeight : pipBarHeight + tallPreviewHeight;

  useEffect(() => {
    if (!pipPos || typeof window === 'undefined') return;
    const maxX = Math.max(8, window.innerWidth - pipWidth - 8);
    const maxY = Math.max(8, window.innerHeight - pipHeight - 8);
    const clampedX = Math.min(maxX, Math.max(8, pipPos.x));
    const clampedY = Math.min(maxY, Math.max(8, pipPos.y));
    if (clampedX !== pipPos.x || clampedY !== pipPos.y) {
      setPipPos({ x: clampedX, y: clampedY });
    }
  }, [pipPos, pipWidth, pipHeight]);

  const handleAddSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const normalized = normalizeExtensionUrl(urlInput);
    if (!normalized) {
      setFormError('Enter a valid URL (e.g. https://git-scopex.vercel.app/)');
      return;
    }

    const existing = sites.find((s) => s.url === normalized);
    if (existing) {
      setUrlInput('');
      setNameInput('');
      onSelectSite(existing.id);
      setSubTab('sites');
      return;
    }

    const newSite: ExtensionSite = {
      id: `ext_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: deriveSiteName(normalized, nameInput),
      url: normalized,
      createdAt: Date.now(),
    };

    onAddSite(newSite);
    setUrlInput('');
    setNameInput('');
    onSelectSite(newSite.id);
    setSubTab('sites');
  };

  const handleMinimize = () => {
    setSubTab('sites');
    onMinimizeToPopup();
  };

  const handlePipPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a')) return;
    const rect = e.currentTarget.parentElement?.getBoundingClientRect();
    const originX =
      pipPos?.x ?? (rect ? rect.left : Math.max(8, window.innerWidth - pipWidth - 12));
    const originY = pipPos?.y ?? (rect ? rect.top : 64);
    dragStateRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX,
      originY,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePipPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    const maxX = Math.max(8, window.innerWidth - pipWidth - 8);
    const maxY = Math.max(8, window.innerHeight - pipHeight - 8);
    const nextX = Math.min(maxX, Math.max(8, drag.originX + (e.clientX - drag.startX)));
    const nextY = Math.min(maxY, Math.max(8, drag.originY + (e.clientY - drag.startY)));
    setPipPos({ x: nextX, y: nextY });
  };

  const handlePipPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current) return;
    dragStateRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleTogglePipSize = () => {
    const nextSize = pipSize === 'pill' ? 'tall' : 'pill';
    setPipSize(nextSize);
    if (pipPos && typeof window !== 'undefined') {
      const nextW = nextSize === 'tall' ? pipTallWidth : pillWidth;
      const nextH = nextSize === 'tall' ? pipBarHeight + tallPreviewHeight : pillHeight;
      const maxX = Math.max(8, window.innerWidth - nextW - 8);
      const maxY = Math.max(8, window.innerHeight - nextH - 8);
      setPipPos({
        x: Math.min(maxX, Math.max(8, pipPos.x)),
        y: Math.min(maxY, Math.max(8, pipPos.y)),
      });
    }
  };

  const shellBoundsClass = isDesktop
    ? 'fixed inset-y-0 right-0 left-[528px] xl:left-[552px]'
    : 'fixed inset-x-0 top-0 pt-safe bottom-[calc(4rem+1px+env(safe-area-inset-bottom))]';

  const mainHostBoundsClass = isDesktop
    ? 'fixed left-[528px] xl:left-[552px] right-0 top-[86px] bottom-0 z-[35] flex flex-col'
    : 'fixed inset-x-0 top-[calc(86px+env(safe-area-inset-top))] bottom-[calc(4rem+1px+env(safe-area-inset-bottom))] z-[35] flex flex-col';

  return (
    <>
      {/* Main Extension Shell (Top bar, Site strip, Empty state & URL manager) */}
      {isVisible && (
        <section
          aria-label="Extensions"
          style={{
            backgroundColor: 'var(--app-bg)',
            color: 'var(--app-text)',
          }}
          className={`${shellBoundsClass} z-30 flex flex-col`}
        >
          {/* Top Bar */}
          <div
            style={{
              backgroundColor: 'var(--app-surface)',
              borderColor: 'var(--app-border)',
            }}
            className="relative z-20 flex h-11 shrink-0 items-center justify-between gap-2 border-b px-3 sm:px-4"
          >
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-violet-500/15 text-violet-600 dark:text-violet-300">
                <Puzzle className="h-3.5 w-3.5" aria-hidden="true" />
              </span>

              <div
                role="tablist"
                aria-label="Extension sections"
                style={{
                  backgroundColor: 'var(--app-surface-2)',
                  borderColor: 'var(--app-border)',
                }}
                className="grid grid-cols-2 gap-0.5 rounded-lg border p-0.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={subTab === 'sites'}
                  onClick={() => setSubTab('sites')}
                  className={`flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    subTab === 'sites'
                      ? 'bg-violet-600 text-white'
                      : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                  }`}
                >
                  <Globe className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>Sites</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={subTab === 'url'}
                  onClick={() => setSubTab('url')}
                  className={`flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    subTab === 'url'
                      ? 'bg-violet-600 text-white'
                      : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                  }`}
                >
                  <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>URL</span>
                </button>
              </div>
            </div>

            {/* Right Controls */}
            <div className="flex shrink-0 items-center gap-1">
              {pinnedSite && (
                <button
                  type="button"
                  onClick={onStopPinnedSite}
                  aria-label={`Stop ${pinnedSite.name} popup`}
                  title={`Stop ${pinnedSite.name} popup`}
                  className="flex h-7 items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-1.5 sm:px-2 text-[11px] font-medium text-emerald-700 transition-colors hover:bg-rose-500/15 hover:border-rose-500/35 hover:text-rose-600 dark:text-emerald-300 dark:hover:text-rose-300"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="max-w-[52px] sm:max-w-[70px] truncate">{pinnedSite.name}</span>
                  <X className="h-3 w-3 shrink-0" aria-hidden="true" />
                </button>
              )}

              {mainSite && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setReloadNonceMap((prev) => ({
                        ...prev,
                        [mainSite.id]: (prev[mainSite.id] ?? 0) + 1,
                      }))
                    }
                    aria-label="Reload active site"
                    title="Reload site"
                    className="flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-lg text-[var(--app-text-muted)] transition-colors hover:bg-black/5 hover:text-[var(--app-text)] dark:hover:bg-white/10"
                  >
                    <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>

                  <a
                    href={mainSite.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Open site in new tab"
                    title="Open in browser tab"
                    className="hidden sm:flex h-8 w-8 items-center justify-center rounded-lg text-[var(--app-text-muted)] transition-colors hover:bg-black/5 hover:text-[var(--app-text)] dark:hover:bg-white/10"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>

                  <button
                    type="button"
                    onClick={onPinMainInPlace}
                    aria-label={`Pin ${mainSite.name} to top popup`}
                    title="Pin to top popup here"
                    className="flex h-7 sm:h-8 items-center gap-1 rounded-lg border border-violet-500/30 bg-violet-500/12 px-1.5 sm:px-2 text-[11px] font-medium text-violet-700 transition-colors hover:bg-violet-500/20 dark:text-violet-300"
                  >
                    <PictureInPicture2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="hidden sm:inline">Top popup</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={handleMinimize}
                aria-label={mainSite ? 'Minimize to corner popup' : 'Back to chats'}
                title={mainSite ? 'Minimize to corner popup' : 'Back to chats'}
                className={`flex h-7 sm:h-8 items-center gap-1 rounded-lg border px-1.5 sm:px-2 text-[11px] font-medium transition-colors ${
                  mainSite || pinnedSite
                    ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300'
                    : 'border-[var(--app-border)] bg-[var(--app-surface-2)] text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                }`}
              >
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">
                  {mainSite ? 'Popup' : 'Minimize'}
                </span>
              </button>

              {mainSite && (
                <button
                  type="button"
                  onClick={onStopMainSite}
                  aria-label="Close current site"
                  title="Close site"
                  className="flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-600 transition-colors hover:bg-rose-500/20 dark:text-rose-300"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {/* Left-Right Scrollable Site Strip (shown on Sites tab) */}
          {subTab === 'sites' && (
            <div
              style={{
                backgroundColor: 'var(--app-surface)',
                borderColor: 'var(--app-border)',
              }}
              className="flex h-[41px] shrink-0 items-center gap-1.5 overflow-x-auto border-b px-3 py-1.5"
            >
              {sites.length === 0 ? (
                <button
                  type="button"
                  onClick={() => setSubTab('url')}
                  className="flex h-7 items-center gap-1 rounded-lg border border-dashed border-violet-500/40 px-2.5 text-xs font-medium text-violet-600 hover:bg-violet-500/10 dark:text-violet-300"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add your first URL
                </button>
              ) : (
                sites.map((site) => {
                  const isMain = site.id === mainSite?.id;
                  const isPinned = site.id === pinnedSite?.id;
                  return (
                    <button
                      key={site.id}
                      type="button"
                      onClick={() => onSelectSite(site.id)}
                      style={{
                        backgroundColor:
                          isMain || isPinned ? 'var(--app-bubble-me)' : 'var(--app-surface-2)',
                        borderColor:
                          isMain || isPinned
                            ? 'var(--app-bubble-me-border)'
                            : 'var(--app-border)',
                      }}
                      className={`flex h-7 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                        isMain || isPinned
                          ? 'text-[var(--app-text)] shadow-xs'
                          : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          isPinned
                            ? 'bg-emerald-500 animate-pulse'
                            : isMain
                              ? 'bg-violet-500'
                              : 'bg-zinc-400/70'
                        }`}
                      />
                      <span>{site.name}</span>
                    </button>
                  );
                })
              )}
            </div>
          )}

          {/* Main Area Measurement Box + Empty State / URL Manager */}
          <div ref={viewportMeasureRef} className="relative flex min-h-0 flex-1 flex-col">
            {subTab === 'sites' && !mainSite && (
              <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
                <div
                  style={{
                    backgroundColor: 'var(--app-surface)',
                    borderColor: 'var(--app-border)',
                  }}
                  className="flex h-12 w-12 items-center justify-center rounded-2xl border text-violet-500 dark:text-violet-300"
                >
                  <Puzzle className="h-5 w-5" aria-hidden="true" />
                </div>
                <p className="mt-3 text-sm font-semibold">
                  {sites.length > 0 ? 'Tap a site above to open' : 'No extension sites yet'}
                </p>
                <p className="mt-1 max-w-xs text-xs text-[var(--app-text-muted)]">
                  {pinnedSite
                    ? `${pinnedSite.name} stays playing in the popup even while you browse other sites here.`
                    : 'Use the down arrow to keep music or video playing in the floating popup while you chat or open other sites.'}
                </p>
                {sites.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setSubTab('url')}
                    className="mt-4 flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-4 text-xs font-semibold text-white"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Add URL
                  </button>
                )}
              </div>
            )}

            {subTab === 'url' && (
              <div
                style={{ backgroundColor: 'var(--app-bg)' }}
                className="relative z-40 flex-1 overflow-y-auto p-4 sm:p-5"
              >
                <div className="mx-auto w-full max-w-lg space-y-4">
                  <form
                    onSubmit={handleAddSubmit}
                    style={{
                      backgroundColor: 'var(--app-surface)',
                      borderColor: 'var(--app-border)',
                    }}
                    className="space-y-2.5 rounded-2xl border p-3.5"
                  >
                    <label
                      htmlFor="ext-url-input"
                      className="block text-xs font-medium text-[var(--app-text-muted)]"
                    >
                      Add site URL
                    </label>
                    <input
                      id="ext-url-input"
                      type="text"
                      value={urlInput}
                      onChange={(e) => {
                        setUrlInput(e.target.value);
                        setFormError(null);
                      }}
                      placeholder="https://git-scopex.vercel.app/"
                      style={{
                        backgroundColor: 'var(--app-surface-2)',
                        borderColor: 'var(--app-border)',
                        color: 'var(--app-text)',
                      }}
                      className="h-9 w-full rounded-xl border px-3 text-xs placeholder:text-[var(--app-text-muted)]/70 outline-none focus:border-violet-400"
                    />

                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={nameInput}
                        onChange={(e) => setNameInput(e.target.value)}
                        maxLength={32}
                        placeholder="Label (optional, e.g. YT Music)"
                        style={{
                          backgroundColor: 'var(--app-surface-2)',
                          borderColor: 'var(--app-border)',
                          color: 'var(--app-text)',
                        }}
                        className="h-9 flex-1 rounded-xl border px-3 text-xs placeholder:text-[var(--app-text-muted)]/70 outline-none focus:border-violet-400"
                      />
                      <button
                        type="submit"
                        className="flex h-9 shrink-0 items-center gap-1 rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-3.5 text-xs font-semibold text-white transition-opacity hover:opacity-95"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        Add
                      </button>
                    </div>

                    {formError && (
                      <p role="alert" className="text-[11px] text-rose-500 dark:text-rose-400">
                        {formError}
                      </p>
                    )}
                  </form>

                  {sites.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--app-text-muted)]">
                        Saved Sites ({sites.length})
                      </p>
                      <ul
                        style={{
                          backgroundColor: 'var(--app-surface)',
                          borderColor: 'var(--app-border)',
                        }}
                        className="overflow-hidden rounded-2xl border"
                      >
                        {sites.map((site, idx) => {
                          const isRunning = site.id === mainSite?.id || site.id === pinnedSite?.id;
                          return (
                            <li
                              key={site.id}
                              style={{
                                borderTopColor: idx > 0 ? 'var(--app-border)' : undefined,
                              }}
                              className={`flex items-center justify-between gap-2 px-3 py-2.5 ${
                                idx > 0 ? 'border-t' : ''
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectSite(site.id);
                                  setSubTab('sites');
                                }}
                                className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                              >
                                <span
                                  className={`h-2 w-2 shrink-0 rounded-full ${
                                    isRunning ? 'bg-emerald-500' : 'bg-zinc-400/60'
                                  }`}
                                />
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-semibold">{site.name}</p>
                                  <p className="truncate text-[11px] text-[var(--app-text-muted)]">
                                    {site.url}
                                  </p>
                                </div>
                              </button>

                              <button
                                type="button"
                                onClick={() => onRemoveSite(site.id)}
                                aria-label={`Remove ${site.name}`}
                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--app-text-muted)] hover:bg-rose-500/10 hover:text-rose-500"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Persistent Active Site Hosts (stable key order prevents iframe reload when moving between main & popup or browsing other sites) */}
      {hostOrder.map((hostId) => {
        const site = sites.find((s) => s.id === hostId);
        if (!site) return null;

        const isThisPip = hostId === effectivePinnedId;
        const isThisMain = !isThisPip && hostId === effectiveMainId;
        const hiddenBehindUrlTab = isThisMain && subTab === 'url';

        if (!isThisPip && !isThisMain) return null;

        const isVideoCropped =
          isThisPip && isYouTubeVideoCropSite(site) && viewportSize.width < 1024;
        const hostCropContentW = isVideoCropped ? cropContentWidth : Math.max(200, viewportSize.width);
        const hostScale = isPill
          ? pillThumbWidth / hostCropContentW
          : pipTallWidth / hostCropContentW;
        const hostOffsetX = isVideoCropped ? Math.round(cropSidePx * hostScale) : 0;
        const hostOffsetY = isVideoCropped ? Math.round(68 * hostScale) : 0;
        const hostTallPreviewH = tallPreviewHeight;
        const activePipBoxH = isPill ? pillThumbHeight : hostTallPreviewH;
        const hostInnerHeight = Math.max(
          220,
          Math.ceil((activePipBoxH + hostOffsetY) / Math.max(0.05, hostScale))
        );

        const hostClass = isThisPip
          ? `fixed z-[65] flex overflow-hidden border shadow-2xl shadow-black/30 opacity-100 ${
              isPill
                ? 'flex-row-reverse items-center gap-1.5 rounded-full px-1'
                : 'flex-col rounded-2xl'
            } ${
              pipPos
                ? ''
                : isDesktop
                  ? 'bottom-5 right-5'
                  : 'top-[calc(3.65rem+env(safe-area-inset-top))] right-2.5'
            }`
          : `${mainHostBoundsClass} ${
              hiddenBehindUrlTab ? 'pointer-events-none opacity-0 -z-50' : ''
            }`;

        return (
          <div
            key={site.id}
            style={{
              backgroundColor: isThisPip && isPill ? 'var(--app-surface)' : 'var(--app-bg)',
              color: 'var(--app-text)',
              borderColor: isThisPip ? 'var(--app-border)' : undefined,
              ...(isThisPip
                ? {
                    width: `${pipWidth}px`,
                    height: `${isPill ? pillHeight : pipBarHeight + hostTallPreviewH}px`,
                  }
                : {}),
              ...(isThisPip && pipPos ? { left: `${pipPos.x}px`, top: `${pipPos.y}px` } : {}),
            }}
            className={hostClass}
          >
            {/* Popup Drag Handle + Single Small/Tall Resize Toggle (hidden in main full view) */}
            <div
              onPointerDown={isThisPip ? handlePipPointerDown : undefined}
              onPointerMove={isThisPip ? handlePipPointerMove : undefined}
              onPointerUp={isThisPip ? handlePipPointerUp : undefined}
              onPointerCancel={isThisPip ? handlePipPointerUp : undefined}
              style={{
                backgroundColor: 'var(--app-surface)',
                borderColor: 'var(--app-border)',
                height: isThisPip && !isPill ? `${pipBarHeight}px` : undefined,
              }}
              className={
                !isThisPip
                  ? 'hidden'
                  : isPill
                    ? 'relative z-20 flex h-full min-w-0 flex-1 cursor-grab select-none touch-none items-center justify-between gap-1.5 pr-2 active:cursor-grabbing'
                    : 'relative z-20 flex shrink-0 cursor-grab select-none touch-none items-center justify-between gap-1.5 border-b px-2.5 active:cursor-grabbing'
              }
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500 animate-pulse"
                />
                <span
                  className={`truncate font-semibold ${
                    isDesktop ? 'text-xs' : 'text-[11px]'
                  }`}
                >
                  {site.name}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  onClick={handleTogglePipSize}
                  aria-label={isPill ? 'Make popup bigger' : 'Shrink popup to pill'}
                  title={isPill ? 'Make bigger' : 'Make smaller'}
                  className={`flex shrink-0 items-center justify-center rounded-md text-[var(--app-text-muted)] transition-colors hover:bg-black/5 hover:text-[var(--app-text)] dark:hover:bg-white/10 ${
                    isDesktop ? 'h-6 w-6' : 'h-5 w-5'
                  }`}
                >
                  {isPill ? (
                    <Maximize2 className={isDesktop ? 'h-3.5 w-3.5' : 'h-3 w-3'} aria-hidden="true" />
                  ) : (
                    <Minimize2 className={isDesktop ? 'h-3.5 w-3.5' : 'h-3 w-3'} aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={onStopPinnedSite}
                  aria-label={`Close ${site.name} popup`}
                  title="Close popup"
                  className={`flex shrink-0 items-center justify-center rounded-md text-[var(--app-text-muted)] transition-colors hover:bg-rose-500/15 hover:text-rose-500 dark:hover:text-rose-300 ${
                    isDesktop ? 'h-6 w-6' : 'h-5 w-5'
                  }`}
                >
                  <X className={isDesktop ? 'h-3.5 w-3.5' : 'h-3 w-3'} aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Viewport container: full layout size preserved inside CSS scale & fills 100% of popup box height */}
            <div
              style={
                isThisPip && isPill
                  ? { width: `${pillThumbWidth}px`, height: `${pillThumbHeight}px` }
                  : isThisPip
                    ? { width: `${pipTallWidth}px`, height: `${hostTallPreviewH}px` }
                    : undefined
              }
              className={
                isThisPip && isPill
                  ? 'relative shrink-0 overflow-hidden rounded-full border border-white/10'
                  : isThisPip
                    ? 'relative overflow-hidden'
                    : 'relative flex min-h-0 flex-1 flex-col'
              }
            >
              <div
                style={
                  isThisPip
                    ? {
                        width: `${viewportSize.width}px`,
                        height: `${hostInnerHeight}px`,
                        transform: `translate3d(${-hostOffsetX}px, ${-hostOffsetY}px, 0px) scale(${hostScale})`,
                        transformOrigin: 'top left',
                        willChange: 'transform',
                      }
                    : {
                        transform: 'translate3d(0px, 0px, 0px) scale(1)',
                        transformOrigin: 'top left',
                        willChange: 'transform',
                      }
                }
                className="flex h-full w-full flex-col"
              >
                <iframe
                  key={`${site.id}-${reloadNonceMap[site.id] ?? 0}`}
                  src={site.url}
                  title={site.name}
                  allow="autoplay; encrypted-media; picture-in-picture; clipboard-read; clipboard-write; microphone; camera; fullscreen"
                  referrerPolicy="no-referrer-when-downgrade"
                  className="h-full w-full flex-1 border-0 bg-transparent"
                />
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
}
