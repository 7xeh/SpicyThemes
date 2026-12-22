import { YtModulePlayer, YtModuleQualities, YtModuleEdges, YtModuleFrame, YtModuleAmbient, YTMODULE_STATE, ytModuleParentOrigin, parseEdges } from './ytmodule';
import { debug } from './debug';
import { storage } from './storage';
import { themeState } from './state';
import { videoPermitted, onVideoListChange } from './videoList';
import { FS_NOBAR_CLASS } from './fullscreenTools';
import {
    BACKDROP_HEIGHT,
    FREE_MAX_HEIGHT,
    QualityPref,
    currentTicket,
    getQualityPref,
    isPremiumActive,
    onTubeChange,
    refreshTicketAfterRejection,
    resolvePreferredHeight,
    setQualityPref,
} from './tubeAccess';

interface VideoBreak {
    start_ms: number;
    end_ms: number;
    hold_ms?: number;
    loop_from_ms?: number;
}

interface VideoMeta {
    spotify_track_id: string;
    source_type: 'youtube' | 'mp4_url';
    source_ref: string;
    video_start_ms: number;
    video_end_ms: number;
    breaks: VideoBreak[];
    track_duration_ms: number;
    track_title?: string;
    track_artist?: string;
    track_album_art?: string;
    uploader?: VideoUploader;
    variant_id?: string;
    label?: string;
    kind?: string;
    preferred?: boolean;
    variant_count?: number;
    crop?: YtModuleEdges | null;
}

export interface VideoVariantInfo {
    id: string;
    label: string;
    preferred: boolean;
    current: boolean;
}

export interface VideoUploader {
    id: string;
    name: string;
}

const API_BASE = 'https://7xeh.dev/apps/spicythemes/api/videos.php';
const CONTAINER_ID = 'spicy-themes-mv';

const FETCH_TIMEOUT = 6000;
const SEEK_THRESHOLD_MS = 350;
const SYNC_INTERVAL_MS = 60;
const OFFICIAL_CHECK_MS = 600;
const PREFETCH_COUNT = 5;
const AD_CONFIRM_TICKS = 3;
const AD_DURATION_MARGIN_MS = 1500;
const LOAD_TIMEOUT_MS = 9000;
const YTMODULE_LOAD_TIMEOUT_MS = 14000;
const SEEK_COOLDOWN_MS = 400;
const PAUSED_SEEK_THRESHOLD_MS = 80;
const DRIFT_SEEK_MS = 1200;
const TICK_GAP_MS = 1000;
const SEEK_STRAY_MS = 800;
const META_TTL_MS = 5 * 60 * 1000;
const DRIFT_NUDGE_ENTER_MS = 40;
const DRIFT_NUDGE_EXIT_MS = 12;
const RATE_GAIN_MS = 1500;
const RATE_MAX_DELTA = 0.15;
const SEEK_SETTLE_MS = 4000;
const SEEK_LEAD_MAX_MS = 2000;
const SEEK_LEAD_LEARN = 0.6;
const PLAY_RETRY_MS = 400;
const MAX_SOURCE_ATTEMPTS = 2;
const MODE_CHECK_MS = 400;
const AUTO_COMPACT_RELEASE_MS = 2500;
const AUTO_COMPACT_SETTLE_MS = 1500;
const AUTO_COMPACT_KEY = 'mv-auto-compact';
export const MV_AUTO_COMPACT_CLASS = 'st-mv-auto-compact';
const YTMODULE_COOLDOWN_MS = 10 * 60 * 1000;
const YTMODULE_FAIL_LIMIT = 2;
const YTMODULE_VIDEO_ERRORS = ['unavailable'];
const YTMODULE_STALL_MS = 4000;
const YTMODULE_VIDEO_CODEC = 'video/mp4;codecs="av01.0.04M.08"';
const YTMODULE_ERROR_GRACE_MS = 4500;
const YTMODULE_ERROR_POLL_MS = 250;
const VARIANT_KEY = 'mv-variant:';
const VARIANT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_VARIANTS = 12;
const VARIANT_KIND_LABELS: Record<string, string> = {
    official: 'Official video',
    opening: 'Opening',
    ending: 'Ending',
    live: 'Live',
    lyric: 'Lyric video',
    fan: 'Fan video',
    other: 'Video',
};
const LAYOUT_CLASS = 'st-mv-js';
const BOXED_CLASS = 'st-mv-boxed';
const STAGE_CLASS = 'st-mv-stage';
const LAYOUT_VARS = ['--st-mv-x', '--st-mv-y', '--st-mv-w', '--st-mv-h', '--st-mv-fx', '--st-mv-fy', '--st-mv-fw', '--st-mv-fh', '--st-mv-ft', '--st-mv-mask-x', '--st-mv-mask-y'];
const AMBIENT_CLASS = 'st-mv-amb';
const AMBIENT_MIN_FADE = 24;
const BAR_DETECT_AT_MS = [1000, 26000, 56000];
const BARS_KEY = 'mv-bars';
const BARS_MAX = 300;
const BARS_MIRROR_MIN = 0.04;
const STAGE_FEATHER = 0.45;
const FX_HOST_CLASS = 'st-mv-fx';
const FX_PIXEL_ID = 'st-mv-fx-pixel';
const FX_FADE_STOPS = [[0, 1], [0.18, 0.9], [0.38, 0.64], [0.72, 0.15], [1, 0]];
const DOCK_CLASS = 'CanvasImmersive';
const DOCK_OWNED_CLASS = 'st-mv-dock';
const ZOOM_OVERSCAN = 1.04;
const TEXT_STRIP_RE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g;

const videoCache = new Map<string, VideoMeta | null>();
const variantCache = new Map<string, VideoMeta[]>();
const variantListeners = new Set<() => void>();
const videoCachedAt = new Map<string, number>();
const failCounts = new Map<string, number>();

let embedFrame: YtModuleFrame | null = null;
let layoutKey = '';
let pageObserver: ResizeObserver | null = null;
let pageObserved: HTMLElement | null = null;
let dockedPage: HTMLElement | null = null;
let dockObserver: MutationObserver | null = null;

let running = false;
let stretchObserver: ResizeObserver | null = null;
let stretchObserved: HTMLElement | null = null;
let rafId: number | null = null;
let songChangeHooked = false;
let recheckTimer: ReturnType<typeof setTimeout> | null = null;
let evaluating = false;

let currentId: string | null = null;
let currentMeta: VideoMeta | null = null;
let activeSource: 'youtube' | 'mp4_url' | null = null;
let officialForId: string | null = null;

let mp4El: HTMLVideoElement | null = null;
let ytPlayer: any = null;
let ytModulePlayer: YtModulePlayer | null = null;
let ytEngine: 'ytmodule' | 'iframe_api' | null = null;
let ytReady = false;
let buildToken = 0;

let ytModuleFails = 0;
let codecSupport: { ok: boolean; reason: string } | null = null;
let ytModuleBlockedUntil = 0;
let ytModuleLastSample = -1;
let ytModuleStallDeadline = 0;

let ytApiLoading = false;
const ytApiCallbacks: Array<() => void> = [];

let mediaPlaying = false;
let barDetectTries = 0;
let barDetectPlayedMs = 0;
let barDetectLastTs = 0;
let cachedBars: YtModuleEdges | null = null;
let mediaVisible = false;
let loadDeadline = 0;
let adActive = false;
let adSignalCount = 0;
let lastSync = 0;
let lastOfficialCheck = 0;
let lastSeekAt = 0;
let seekSettling = false;
let seekLearn = false;
let seekSettleTarget = 0;
let seekSettleDeadline = 0;
let seekLeadMs = 0;
let videoRate = 1;
let nudging = false;
let lastPlayAttempt = 0;
let lastModeCheck = 0;
let lastStatePlayAttempt = 0;
let lastStatePauseAttempt = 0;
let pausedSample = -1;
let allowCompact = false;
let allowFullscreenCompact = false;
let compactBlocked = false;
let autoCompactOwned = storage.get(AUTO_COMPACT_KEY) === '1';
let autoCompactDeclinedId: string | null = null;
let videoOffSince = 0;
let fullscreenSince = 0;

let liveQualities: YtModuleQualities | null = null;
let qualityApplied = false;
let largeView = false;
let raisedForLarge = false;
let lastTicket: string | null = null;
let tubeUnsubscribe: (() => void) | null = null;
let pendingChoice: QualityPref | null = null;
let expected: { target: number | 'auto'; resent: boolean } | null = null;
let expectTimer: ReturnType<typeof setTimeout> | null = null;
let ticketRetryTimer: ReturnType<typeof setTimeout> | null = null;

const QUALITY_CONFIRM_MS = 2500;
const TICKET_RESEND_GAP_MS = 5000;
const TICKET_MAX_RESENDS = 2;
const qualityListeners = new Set<() => void>();
const availabilityListeners = new Set<() => void>();
const creditListeners = new Set<() => void>();
let lastCreditKey = '';
let lastAvailability: boolean | null = null;
let probedId: string | null = null;

export interface VideoQualityStatus {
    engine: 'ytmodule' | 'iframe_api' | 'mp4' | null;
    qualities: YtModuleQualities | null;
    premiumReady: boolean;
    switching: number | 'auto' | null;
    large: boolean;
}

function emitQuality(): void {
    qualityListeners.forEach(fn => {
        try {
            fn();
        } catch (e) {}
    });
}

export function onVideoQualityChange(fn: () => void): () => void {
    qualityListeners.add(fn);
    return () => qualityListeners.delete(fn);
}

export function getVideoQualityStatus(): VideoQualityStatus {
    const engine = activeSource === 'mp4_url' ? 'mp4' : activeSource === 'youtube' ? ytEngine : null;
    const qualities = engine === 'ytmodule' ? liveQualities : null;
    return {
        engine,
        qualities,
        premiumReady: embedHasTicket(qualities),
        switching: engine === 'ytmodule' ? (expected ? expected.target : pendingChoice) : null,
        large: largeView,
    };
}

export function requestLiveQualities(): void {
    if (ytModulePlayer && ytEngine === 'ytmodule') ytModulePlayer.requestQualities();
}

function isLargeView(): boolean {
    const page = document.querySelector('#SpicyLyricsPage');
    if (!page || page.closest('.spicy-pip-wrapper')) return false;
    return page.classList.contains('Fullscreen');
}

function backdropHeight(levels: number[]): number | 'auto' {
    const fit = levels.filter(h => h <= BACKDROP_HEIGHT);
    return fit.length ? fit[0] : 'auto';
}

function readyPlayer(): YtModulePlayer | null {
    if (!ytModulePlayer || ytEngine !== 'ytmodule' || !ytModulePlayer.isReady()) return null;
    return ytModulePlayer;
}

function embedHasTicket(info: YtModuleQualities | null): boolean {
    return !!info && (info.premium || info.cap > FREE_MAX_HEIGHT);
}

function qualityMatches(info: YtModuleQualities, target: number | 'auto'): boolean {
    return target === 'auto' ? info.auto : !info.auto && info.current === target;
}

function clearExpectation(): void {
    if (expectTimer) {
        clearTimeout(expectTimer);
        expectTimer = null;
    }
    expected = null;
}

function flushQualityBuffer(player: YtModulePlayer): void {
    if (ytModulePlayer !== player || !currentMeta) return;
    const live = songIsPlaying();
    const ms = songMsToVideoMs(currentMeta, currentSongMs() + (live ? seekLeadMs : 0));
    if (!isFinite(ms) || ms >= currentMeta.video_end_ms) return;
    player.seekTo(ms / 1000);
    markSeek(ms, performance.now(), live, live);
}

function sendQuality(player: YtModulePlayer, target: number | 'auto'): void {
    clearExpectation();
    const token = buildToken;
    expected = { target, resent: false };
    player.setQuality(target);
    const check = () => {
        expectTimer = null;
        if (token !== buildToken || ytModulePlayer !== player || !expected) return;
        if (!expected.resent) {
            debug('video quality: no confirmation for', target, '- sending again');
            expected.resent = true;
            player.setQuality(target);
            flushQualityBuffer(player);
            player.requestQualities();
            expectTimer = setTimeout(check, QUALITY_CONFIRM_MS);
            return;
        }
        debug('video quality: embed never confirmed', target);
        expected = null;
        player.requestQualities();
        emitQuality();
    };
    expectTimer = setTimeout(check, QUALITY_CONFIRM_MS);
    emitQuality();
}

function clearTicketRetry(): void {
    if (ticketRetryTimer) {
        clearTimeout(ticketRetryTimer);
        ticketRetryTimer = null;
    }
}

function ensureEmbedHasTicket(player: YtModulePlayer): void {
    if (player.resendTicket(TICKET_RESEND_GAP_MS, TICKET_MAX_RESENDS)) {
        debug('video quality: embed is still on the free stream, sending the ticket again');
        return;
    }
    if (player.ticketResendsExhausted(TICKET_MAX_RESENDS)) {
        refreshTicketAfterRejection().catch(() => {});
        return;
    }
    const wait = player.msUntilTicketResend(TICKET_RESEND_GAP_MS);
    if (wait <= 0 || ticketRetryTimer) return;
    const token = buildToken;
    ticketRetryTimer = setTimeout(() => {
        ticketRetryTimer = null;
        if (token !== buildToken || ytModulePlayer !== player || !isPremiumActive()) return;
        if (embedHasTicket(liveQualities)) return;
        if (pendingChoice === null && qualityApplied) return;
        ensureEmbedHasTicket(player);
    }, wait + 50);
}

function applyChoiceNow(player: YtModulePlayer, info: YtModuleQualities, pref: QualityPref): void {
    qualityApplied = true;
    if (pref === 'auto') {
        raisedForLarge = largeView;
        sendQuality(player, 'auto');
        return;
    }
    raisedForLarge = false;
    sendQuality(player, resolvePreferredHeight(pref, info.levels));
}

function applyQualityPolicy(): void {
    const player = readyPlayer();
    const info = liveQualities;
    if (!player || !info || !isPremiumActive()) return;
    if (!embedHasTicket(info)) {
        qualityApplied = false;
        ensureEmbedHasTicket(player);
        return;
    }
    const pref = getQualityPref();

    if (pref === 'auto') {
        if (largeView) {
            raisedForLarge = true;
            sendQuality(player, 'auto');
        } else if (raisedForLarge) {
            raisedForLarge = false;
            sendQuality(player, backdropHeight(info.levels));
        }
        return;
    }

    raisedForLarge = false;
    const target = resolvePreferredHeight(pref, info.levels);
    if (target === 'auto') {
        if (!info.auto) sendQuality(player, 'auto');
        return;
    }
    if (info.auto || info.current !== target) sendQuality(player, target);
}

export function chooseVideoQuality(pref: QualityPref): void {
    setQualityPref(pref);
    const player = readyPlayer();
    if (!player || !isPremiumActive()) return;
    const info = liveQualities;
    if (!info || !embedHasTicket(info)) {
        debug('video quality: holding', pref, 'until the embed is on the premium stream');
        pendingChoice = pref;
        qualityApplied = true;
        if (info) ensureEmbedHasTicket(player);
        player.requestQualities();
        emitQuality();
        return;
    }
    pendingChoice = null;
    applyChoiceNow(player, info, pref);
}

function handleQualities(player: YtModulePlayer, qualities: YtModuleQualities): void {
    liveQualities = qualities;

    if (expected && qualityMatches(qualities, expected.target)) {
        clearExpectation();
        flushQualityBuffer(player);
    }

    if (isPremiumActive()) {
        if (pendingChoice !== null && embedHasTicket(qualities)) {
            const choice = pendingChoice;
            pendingChoice = null;
            applyChoiceNow(player, qualities, choice);
        } else if (pendingChoice !== null) {
            ensureEmbedHasTicket(player);
        } else if (!qualityApplied && player.isReady()) {
            qualityApplied = true;
            applyQualityPolicy();
        }
    } else {
        pendingChoice = null;
    }
    emitQuality();
}

function handleUnavailable(player: YtModulePlayer): void {
    const target = expected ? expected.target : null;
    clearExpectation();
    const info = liveQualities;
    if (typeof target === 'number' && info && isPremiumActive()) {
        const lower = resolvePreferredHeight(target, info.levels.filter(h => h < target));
        debug('video quality:', target, 'unavailable, falling back to', lower);
        sendQuality(player, lower);
        return;
    }
    player.requestQualities();
}

function resetQualityState(): void {
    clearExpectation();
    clearTicketRetry();
    liveQualities = null;
    qualityApplied = false;
    raisedForLarge = false;
    pendingChoice = null;
}

function onTubeUpdate(): void {
    const ticket = currentTicket();
    if (ytModulePlayer && ytEngine === 'ytmodule') {
        ytModulePlayer.setTicket(ticket);
        if (ticket !== lastTicket) {
            debug('video quality: ticket', ticket ? 'updated' : 'cleared', 'on the live player');
            clearExpectation();
            qualityApplied = false;
            raisedForLarge = false;
            if (!ticket) pendingChoice = null;
        }
    }
    lastTicket = ticket;
    emitQuality();
}

async function fetchWithTimeout(url: string, timeout: number = FETCH_TIMEOUT): Promise<Response> {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeout);
    try {
        return await fetch(url, { signal: controller.signal });
    } finally {
        clearTimeout(id);
    }
}

function currentTrackUri(): string | null {
    try {
        return Spicetify?.Player?.data?.item?.uri || Spicetify?.Player?.data?.track?.uri || null;
    } catch (e) {
        return null;
    }
}

function uriToId(uri: string | null): string | null {
    if (!uri) return null;
    const parts = uri.split(':');
    if (parts.length !== 3 || parts[0] !== 'spotify' || parts[1] !== 'track') return null;
    return parts[2] || null;
}

export function currentTrackId(): string | null {
    return uriToId(currentTrackUri());
}

function emitAvailability(): void {
    const next = currentVideoAvailable();
    if (next !== lastAvailability) {
        lastAvailability = next;
        availabilityListeners.forEach(fn => {
            try {
                fn();
            } catch (e) {}
        });
    }
    emitCredit();
}

function emitCredit(): void {
    const id = currentTrackId();
    const key = `${id || ''}|${videoShowing() ? 1 : 0}|${currentVideoUploader()?.id || ''}`;
    if (key === lastCreditKey) return;
    lastCreditKey = key;
    creditListeners.forEach(fn => {
        try {
            fn();
        } catch (e) {}
    });
}

export function onVideoCreditChange(fn: () => void): () => void {
    creditListeners.add(fn);
    return () => creditListeners.delete(fn);
}

export function currentVideoUploader(): VideoUploader | null {
    const id = currentTrackId();
    if (!id) return null;
    return videoCache.get(id)?.uploader || null;
}

export function videoShowing(): boolean {
    return running && !!activeSource && !!currentMeta && mediaVisible && !adActive && currentId === currentTrackId();
}

export function onVideoAvailabilityChange(fn: () => void): () => void {
    availabilityListeners.add(fn);
    return () => availabilityListeners.delete(fn);
}

export function currentVideoAvailable(): boolean {
    const id = currentTrackId();
    if (!id || officialForId === id) return false;
    if ((failCounts.get(id) || 0) >= MAX_SOURCE_ATTEMPTS) return false;
    if (!videoCache.get(id)) return false;
    if (!videoPermitted(id)) return false;
    return !spotifyHasOwnVideo();
}

export function currentVideoHeldBack(): boolean {
    const id = currentTrackId();
    if (!id || officialForId === id || !videoCache.get(id)) return false;
    return !videoPermitted(id);
}

export async function probeCurrentVideo(): Promise<void> {
    const id = currentTrackId();
    if (id && id !== probedId && !videoCache.has(id)) {
        probedId = id;
        await fetchVideo(id);
    }
    emitAvailability();
}

function currentSongMs(): number {
    try {
        return (Spicetify.Player as any).getProgress?.() || 0;
    } catch (e) {
        return 0;
    }
}

function isYouTubeHost(host: string): boolean {
    return (
        host === 'youtu.be' ||
        host === 'youtube.com' ||
        host === 'www.youtube.com' ||
        host === 'm.youtube.com' ||
        host === 'music.youtube.com' ||
        host === 'www.youtube-nocookie.com' ||
        host === 'youtube-nocookie.com'
    );
}

function extractYouTubeId(ref: string): string | null {
    const s = ref.trim();
    if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
    const m = s.match(
        /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\/?\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/))([A-Za-z0-9_-]{11})/
    );
    return m ? m[1] : null;
}

function refIsYouTubeUrl(ref: string): boolean {
    const s = ref.trim();
    if (!/^(https?:)?\/\//i.test(s) && !/^(www\.)?youtu/i.test(s)) return false;
    try {
        const u = new URL(s.startsWith('//') ? `https:${s}` : /^https?:\/\//i.test(s) ? s : `https://${s}`);
        return isYouTubeHost(u.hostname.toLowerCase());
    } catch (e) {
        return false;
    }
}

function normalizeMediaUrl(ref: string): string | null {
    let s = ref.trim();
    if (!s) return null;
    if (s.startsWith('//')) s = `https:${s}`;
    else if (/^http:\/\//i.test(s)) s = `https://${s.slice(7)}`;
    else if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s}`;
    if (!/^https:\/\//i.test(s)) return null;

    let u: URL;
    try {
        u = new URL(s);
    } catch (e) {
        return null;
    }
    const host = u.hostname.toLowerCase();

    if (host === 'drive.google.com') {
        const id = u.pathname.match(/\/file\/d\/([^/]+)/)?.[1] || u.searchParams.get('id');
        return id ? `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}` : null;
    }
    if (host === 'www.dropbox.com' || host === 'dropbox.com') {
        u.hostname = 'dl.dropboxusercontent.com';
        u.searchParams.delete('dl');
        u.searchParams.set('raw', '1');
        return u.toString();
    }
    if (host === 'github.com' && u.pathname.includes('/blob/')) {
        u.hostname = 'raw.githubusercontent.com';
        u.pathname = u.pathname.replace('/blob/', '/');
        return u.toString();
    }
    return u.toString();
}

function normalizeMeta(raw: any, id: string): VideoMeta | null {
    if (!raw || typeof raw !== 'object') return null;

    let ref = raw.source_ref == null ? '' : String(raw.source_ref).trim();
    if (!ref) return null;

    let type: 'youtube' | 'mp4_url';
    if (raw.source_type === 'youtube' || raw.source_type === 'mp4_url') {
        type = raw.source_type;
    } else {
        type = refIsYouTubeUrl(ref) || /^[A-Za-z0-9_-]{11}$/.test(ref) ? 'youtube' : 'mp4_url';
    }

    if (type === 'youtube') {
        const ytId = extractYouTubeId(ref);
        if (!ytId) return null;
        ref = ytId;
    } else if (refIsYouTubeUrl(ref)) {
        const ytId = extractYouTubeId(ref);
        if (!ytId) return null;
        type = 'youtube';
        ref = ytId;
    } else {
        const url = normalizeMediaUrl(ref);
        if (!url) return null;
        ref = url;
    }

    const num = (x: any, fallback: number) => {
        const n = typeof x === 'string' ? Number(x) : x;
        return typeof n === 'number' && isFinite(n) ? n : fallback;
    };
    const start = Math.max(num(raw.video_start_ms, 0), 0);
    const duration = Math.max(num(raw.track_duration_ms, 0), 0);
    let end = num(raw.video_end_ms, 0);
    if (end <= start && duration > 0) end = start + duration;
    if (end <= start) return null;

    const breaks: VideoBreak[] = Array.isArray(raw.breaks)
        ? raw.breaks
              .map((b: any) => {
                  if (!b) return null;
                  const br: VideoBreak = { start_ms: num(b.start_ms, NaN), end_ms: num(b.end_ms, NaN) };
                  const hold = num(b.hold_ms, 0);
                  if (isFinite(hold) && hold > 0) {
                      br.hold_ms = hold;
                      const lf = num(b.loop_from_ms, NaN);
                      if (isFinite(lf) && lf >= 0 && br.start_ms - lf >= 1000) br.loop_from_ms = lf;
                  }
                  return br;
              })
              .filter(
                  (b: any): b is VideoBreak =>
                      !!b &&
                      isFinite(b.start_ms) &&
                      isFinite(b.end_ms) &&
                      (b.end_ms > b.start_ms || (b.hold_ms ?? 0) > 0)
              )
              .sort((a: VideoBreak, b: VideoBreak) => a.start_ms - b.start_ms)
        : [];

    return {
        spotify_track_id: id,
        source_type: type,
        source_ref: ref,
        video_start_ms: start,
        video_end_ms: end,
        breaks,
        track_duration_ms: duration || end - start,
        track_title: raw.track_title,
        track_artist: raw.track_artist,
        track_album_art: raw.track_album_art,
        uploader: normalizeUploader(raw),
        variant_id: VARIANT_ID_RE.test(String(raw.variant_id ?? '')) ? String(raw.variant_id) : undefined,
        label: typeof raw.label === 'string' ? raw.label.replace(TEXT_STRIP_RE, '').trim().slice(0, 40) || undefined : undefined,
        kind: typeof raw.kind === 'string' && VARIANT_KIND_LABELS[raw.kind] ? raw.kind : undefined,
        preferred: raw.preferred === true,
        variant_count: Math.min(Math.max(Math.round(num(raw.variant_count, 1)), 1), MAX_VARIANTS),
        crop: parseEdges(raw.crop),
    };
}

function normalizeUploader(raw: any): VideoUploader | undefined {
    const id = raw.uploader_discord_id == null ? '' : String(raw.uploader_discord_id).trim();
    if (!/^\d{5,25}$/.test(id)) return undefined;
    const name = typeof raw.uploader_username === 'string'
        ? raw.uploader_username.replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, '').trim().slice(0, 64)
        : '';
    return { id, name: name || id };
}

function cacheFresh(id: string): boolean {
    return videoCache.has(id) && Date.now() - (videoCachedAt.get(id) || 0) < META_TTL_MS;
}

function cacheMeta(id: string, meta: VideoMeta | null): void {
    videoCache.set(id, meta);
    videoCachedAt.set(id, Date.now());
}

function rememberedVariant(id: string): string | null {
    const stored = storage.get(VARIANT_KEY + id);
    return stored && VARIANT_ID_RE.test(stored) ? stored : null;
}

function pickVariant(id: string, preferred: VideoMeta | null, variants: VideoMeta[]): VideoMeta | null {
    const want = rememberedVariant(id);
    if (want) {
        const hit = variants.find(v => v.variant_id === want);
        if (hit) return hit;
    }
    return preferred ?? variants.find(v => v.preferred) ?? variants[0] ?? null;
}

function emitVariants(): void {
    variantListeners.forEach(fn => {
        try {
            fn();
        } catch (e) {}
    });
}

export function onVideoVariantsChange(fn: () => void): () => void {
    variantListeners.add(fn);
    return () => variantListeners.delete(fn);
}

export function currentVideoVariants(): VideoVariantInfo[] {
    const id = currentTrackId();
    if (!id) return [];
    const list = (variantCache.get(id) || []).filter(v => v.variant_id);
    if (list.length < 2) return [];
    const playing = (videoCache.get(id) ?? (currentId === id ? currentMeta : null))?.variant_id;
    return list.map((v, i) => ({
        id: v.variant_id as string,
        label: v.label || (v.kind && VARIANT_KIND_LABELS[v.kind]) || `Video ${i + 1}`,
        preferred: !!v.preferred,
        current: v.variant_id === playing,
    }));
}

export function chooseVideoVariant(variantId: string): void {
    const id = currentTrackId();
    if (!id) return;
    const hit = (variantCache.get(id) || []).find(v => v.variant_id === variantId);
    if (!hit) return;
    if (hit.preferred) storage.remove(VARIANT_KEY + id);
    else storage.set(VARIANT_KEY + id, variantId);
    cacheMeta(id, hit);
    emitVariants();
    if (!running) return;
    if (!evaluating) evaluate();
    else setTimeout(() => {
        if (running && !evaluating) evaluate();
    }, 400);
}

async function fetchVideo(id: string): Promise<VideoMeta | null> {
    if (cacheFresh(id)) {
        const cached = videoCache.get(id) ?? null;
        if (!cached || (cached.variant_count ?? 1) < 2 || variantCache.has(id)) return cached;
    }
    try {
        const res = await fetchWithTimeout(`${API_BASE}?action=get&track=${encodeURIComponent(id)}`);
        if (res.status === 404) {
            cacheMeta(id, null);
            variantCache.delete(id);
            emitAvailability();
            emitVariants();
            return null;
        }
        if (!res.ok) return videoCache.get(id) ?? null;
        const data = await res.json();
        const preferred = normalizeMeta(data?.video, id);
        const variants: VideoMeta[] = (Array.isArray(data?.variants) ? data.variants : [])
            .slice(0, MAX_VARIANTS)
            .map((raw: any) => normalizeMeta(raw, id))
            .filter((v: VideoMeta | null): v is VideoMeta => !!v && !!v.variant_id);
        if (variants.length > 1) {
            variants.forEach(v => { v.variant_count = variants.length; });
            if (preferred) preferred.variant_count = variants.length;
            variantCache.set(id, variants);
        } else {
            variantCache.delete(id);
        }
        const meta = pickVariant(id, preferred, variants);
        cacheMeta(id, meta);
        emitAvailability();
        emitVariants();
        return meta;
    } catch (e) {
        return videoCache.get(id) ?? null;
    }
}

async function batchPrefetch(ids: string[]): Promise<void> {
    const want = ids.filter(id => id && !cacheFresh(id)).slice(0, 50);
    if (want.length === 0) return;
    try {
        const res = await fetchWithTimeout(`${API_BASE}?action=get&tracks=${want.map(encodeURIComponent).join(',')}`);
        if (!res.ok) return;
        const data = await res.json();
        const videos = data?.videos;
        const map = videos && !Array.isArray(videos) ? videos : {};
        for (const id of want) {
            const meta = map[id] ? normalizeMeta(map[id], id) : null;
            if (meta && (meta.variant_count ?? 1) > 1 && rememberedVariant(id)) continue;
            cacheMeta(id, meta);
        }
    } catch (e) {}
}

function queueIds(): string[] {
    const ids: string[] = [];
    try {
        const q = (Spicetify as any).Queue;
        const next = q?.nextTracks || q?._queue?.nextTracks || [];
        for (const t of next) {
            const uri = t?.contextTrack?.uri || t?.uri;
            const id = uriToId(uri);
            if (id && !uri.includes(':ad:')) ids.push(id);
            if (ids.length >= PREFETCH_COUNT) break;
        }
    } catch (e) {}
    return ids;
}

export function songMsToVideoMs(v: VideoMeta, songMs: number): number {
    let remaining = Math.max(songMs, 0);
    let segStart = v.video_start_ms;
    for (const b of v.breaks) {
        const segLen = b.start_ms - segStart;
        if (remaining <= segLen) return segStart + remaining;
        remaining -= segLen;
        if (b.hold_ms && b.hold_ms > 0) {
            if (remaining <= b.hold_ms) {
                if (b.loop_from_ms !== undefined) return b.loop_from_ms + (remaining % (b.start_ms - b.loop_from_ms));
                return b.start_ms;
            }
            remaining -= b.hold_ms;
            segStart = b.start_ms;
        } else {
            segStart = b.end_ms;
        }
    }
    return Math.min(segStart + remaining, v.video_end_ms);
}

function songMsInHold(v: VideoMeta, songMs: number): boolean {
    let remaining = Math.max(songMs, 0);
    let segStart = v.video_start_ms;
    for (const b of v.breaks) {
        const segLen = b.start_ms - segStart;
        if (remaining <= segLen) return false;
        remaining -= segLen;
        if (b.hold_ms && b.hold_ms > 0) {
            if (remaining <= b.hold_ms) return b.loop_from_ms === undefined;
            remaining -= b.hold_ms;
            segStart = b.start_ms;
        } else {
            segStart = b.end_ms;
        }
    }
    return false;
}

function spotifyHasOwnVideo(): boolean {
    const scopes = [
        document.querySelector('#SpicyLyricsPage'),
    ];
    for (const scope of scopes) {
        if (!scope) continue;
        const vids = scope.querySelectorAll('video');
        for (const vid of Array.from(vids) as HTMLVideoElement[]) {
            if (vid.closest(`#${CONTAINER_ID}`) || vid.closest('.CanvasStage, .CanvasAmbient') || vid.classList.contains('AnimatedArtwork')) continue;
            const src = vid.currentSrc || vid.src || vid.querySelector('source')?.getAttribute('src') || '';
            if (src && !vid.ended && vid.readyState > 0) return true;
        }
    }
    return false;
}

function isFullscreenCompact(page: Element): boolean {
    if (!page.classList.contains('Fullscreen')) return false;
    if (page.closest('.spicy-pip-wrapper')) return false;
    return page.classList.contains('CompactMode') || page.classList.contains('ForcedCompactMode');
}

function isCompactBlocked(): boolean {
    if (allowCompact) return false;
    const page = document.querySelector('#SpicyLyricsPage');
    if (!page) return false;
    if (page.classList.contains(MV_AUTO_COMPACT_CLASS) && isFullscreenCompact(page)) return false;
    if (page.classList.contains('CardMode')) return true;
    if (!page.classList.contains('CompactMode') && !page.classList.contains('ForcedCompactMode')) return false;
    return !(allowFullscreenCompact && isFullscreenCompact(page));
}

function setAutoCompactOwned(owned: boolean): void {
    autoCompactOwned = owned;
    if (owned) storage.set(AUTO_COMPACT_KEY, '1');
    else storage.remove(AUTO_COMPACT_KEY);
}

function fullscreenPage(): HTMLElement | null {
    const page = document.querySelector<HTMLElement>('#SpicyLyricsPage');
    if (!page || !page.classList.contains('Fullscreen') || page.closest('.spicy-pip-wrapper')) return null;
    return page;
}

function clickCompactToggle(page: HTMLElement): boolean {
    const toggle = page.querySelector<HTMLElement>('#CompactModeToggle');
    if (!toggle) return false;
    toggle.click();
    return true;
}

function releaseAutoCompact(): void {
    document.querySelector('#SpicyLyricsPage')?.classList.remove(MV_AUTO_COMPACT_CLASS);
    if (!autoCompactOwned) return;
    const page = fullscreenPage();
    if (!page) return;
    if (isFullscreenCompact(page) && !clickCompactToggle(page)) return;
    setAutoCompactOwned(false);
}

function onFullscreenExitClick(e: MouseEvent): void {
    if (!autoCompactOwned) return;
    const page = fullscreenPage();
    const target = e.target instanceof Element ? e.target : null;
    if (!page || !target || !page.contains(target)) return;
    if (!target.closest('#Close, a')) return;
    releaseAutoCompact();
}

function clearStrandedCompact(): void {
    const page = document.querySelector('#SpicyLyricsPage');
    if (!page) return;
    page.classList.remove(MV_AUTO_COMPACT_CLASS);
    if (!autoCompactOwned || page.classList.contains('CardMode') || page.closest('.spicy-pip-wrapper')) return;
    page.classList.remove('CompactMode', 'ForcedCompactMode', 'CompactifyEnabledCompactMode');
}

function syncBarDetect(ts: number): void {
    const elapsed = barDetectLastTs ? Math.min(ts - barDetectLastTs, 1000) : 0;
    barDetectLastTs = ts;
    if (!themeState.activeTheme.musicVideoTrimBars || currentMeta?.crop || embedFrame?.bars || cachedBars) return;
    if (ytEngine !== 'ytmodule' || !ytModulePlayer?.isReady()) return;
    if (!mediaPlaying || document.visibilityState !== 'visible') return;
    barDetectPlayedMs += elapsed;
    if (barDetectTries >= BAR_DETECT_AT_MS.length || barDetectPlayedMs < BAR_DETECT_AT_MS[barDetectTries]) return;
    barDetectTries++;
    debug('music video: re-requesting bar detection', barDetectTries);
    ytModulePlayer.detectBars();
}

function symmetricBars(bars: YtModuleEdges): YtModuleEdges {
    const pair = (a: number, b: number) => (a === 0 && b >= BARS_MIRROR_MIN ? b : a);
    return {
        top: pair(bars.top, bars.bottom),
        bottom: pair(bars.bottom, bars.top),
        left: pair(bars.left, bars.right),
        right: pair(bars.right, bars.left),
    };
}

function barsCache(): Record<string, YtModuleEdges> {
    try {
        const parsed = JSON.parse(storage.get(BARS_KEY) || '{}');
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (e) {
        return {};
    }
}

function loadCachedBars(videoId: string): YtModuleEdges | null {
    const hit = barsCache()[videoId];
    const bars = hit ? parseEdges(hit) : null;
    return bars ? symmetricBars(bars) : null;
}

function rememberBars(videoId: string, bars: YtModuleEdges): void {
    const cache = barsCache();
    delete cache[videoId];
    cache[videoId] = bars;
    const ids = Object.keys(cache);
    ids.slice(0, Math.max(0, ids.length - BARS_MAX)).forEach(id => delete cache[id]);
    storage.set(BARS_KEY, JSON.stringify(cache));
}

function canvasFullscreen(page: Element): boolean {
    return themeState.activeTheme.musicVideoFullscreenLayout === 'canvas'
        && page.classList.contains('Fullscreen')
        && !page.closest('.spicy-pip-wrapper');
}

function syncAutoCompact(ts: number): void {
    const page = fullscreenPage();
    if (themeState.activeTheme.musicVideoFullscreenLayout !== 'compact') {
        if (autoCompactOwned && page) releaseAutoCompact();
        else document.querySelector('#SpicyLyricsPage')?.classList.remove(MV_AUTO_COMPACT_CLASS);
        videoOffSince = 0;
        fullscreenSince = 0;
        autoCompactDeclinedId = null;
        return;
    }
    if (!page) {
        if (fullscreenSince) clearStrandedCompact();
        else document.querySelector('#SpicyLyricsPage')?.classList.remove(MV_AUTO_COMPACT_CLASS);
        videoOffSince = 0;
        fullscreenSince = 0;
        autoCompactDeclinedId = null;
        return;
    }
    if (!fullscreenSince) fullscreenSince = ts;
    const settled = ts - fullscreenSince >= AUTO_COMPACT_SETTLE_MS;
    const compact = isFullscreenCompact(page);
    const videoOn = !!activeSource && !!currentMeta && mediaVisible;
    const loading = !!activeSource || evaluating;
    if (videoOn) videoOffSince = 0;
    else if (!loading && !videoOffSince) videoOffSince = ts;

    if (autoCompactOwned) {
        if (!compact) {
            if (!settled) return;
            page.classList.remove(MV_AUTO_COMPACT_CLASS);
            setAutoCompactOwned(false);
            if (videoOn) autoCompactDeclinedId = currentId;
            return;
        }
        if (!videoOn && videoOffSince && ts - videoOffSince > AUTO_COMPACT_RELEASE_MS) {
            releaseAutoCompact();
            return;
        }
        page.classList.add(MV_AUTO_COMPACT_CLASS);
        return;
    }
    if (!settled || !videoOn || compact || autoCompactDeclinedId === currentId) return;
    page.classList.add(MV_AUTO_COMPACT_CLASS);
    if (!clickCompactToggle(page) || !isFullscreenCompact(page)) {
        page.classList.remove(MV_AUTO_COMPACT_CLASS);
        return;
    }
    setAutoCompactOwned(true);
}

export function setMusicVideoCompactAllowed(allowed: boolean, fullscreenAllowed?: boolean): void {
    const next = !!allowed;
    const nextFullscreen = !!fullscreenAllowed;
    if (next === allowCompact && nextFullscreen === allowFullscreenCompact) return;
    allowCompact = next;
    allowFullscreenCompact = nextFullscreen;
    if (!running) return;
    compactBlocked = isCompactBlocked();
    if (compactBlocked) teardownSource();
    else if (!evaluating) evaluate();
}

function setPageActive(active: boolean): void {
    const page = document.querySelector('#SpicyLyricsPage');
    if (page) page.classList.toggle('st-mv-active', active);
    syncDock();
    emitCredit();
}

function dockWanted(page: HTMLElement | null): boolean {
    return !!page
        && running
        && mediaVisible
        && !adActive
        && (themeState.activeTheme.musicVideoDockPlayer !== false || canvasFullscreen(page))
        && page.classList.contains('st-mv-active')
        && page.classList.contains('NowBarStatus__Open')
        && !page.classList.contains(FS_NOBAR_CLASS)
        && !page.matches('.CardMode, .CompactMode, .ForcedCompactMode');
}

function releaseDock(): void {
    dockObserver?.disconnect();
    dockObserver = null;
    const page = dockedPage;
    dockedPage = null;
    if (!page || !page.classList.contains(DOCK_OWNED_CLASS)) return;
    page.classList.remove(DOCK_OWNED_CLASS, DOCK_CLASS);
    page.querySelector<HTMLElement>('.ContentBox .NowBar')?.style.removeProperty('--CanvasSquareTop');
}

function syncDock(): void {
    const page = document.querySelector<HTMLElement>('#SpicyLyricsPage');
    if (!dockWanted(page) || !page) {
        releaseDock();
        return;
    }
    if (dockedPage !== page) {
        releaseDock();
        dockedPage = page;
        dockObserver = new MutationObserver(() => {
            if (dockedPage && !dockedPage.classList.contains(DOCK_CLASS) && dockWanted(dockedPage)) dockedPage.classList.add(DOCK_CLASS);
        });
        dockObserver.observe(page, { attributes: true, attributeFilter: ['class'] });
    }
    page.classList.add(DOCK_OWNED_CLASS, DOCK_CLASS);
    const bar = page.querySelector<HTMLElement>('.ContentBox .NowBar');
    const media = bar?.querySelector<HTMLElement>('.CenteredView .Header > .MediaBox');
    if (bar && media) {
        const top = `${Math.round(media.getBoundingClientRect().top - bar.getBoundingClientRect().top)}px`;
        if (bar.style.getPropertyValue('--CanvasSquareTop') !== top) bar.style.setProperty('--CanvasSquareTop', top);
    }
}

function updateStretch(c: HTMLElement): void {
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (!w || !h) return;
    c.style.setProperty('--st-mv-stretch', String(Math.round((h / (w * 9 / 16)) * 10000) / 10000));
}

function ensureContainer(): HTMLElement | null {
    const page = document.querySelector('#SpicyLyricsPage');
    if (!page) return null;
    let c = document.getElementById(CONTAINER_ID);
    if (!c) {
        c = document.createElement('div');
        c.id = CONTAINER_ID;
    }
    if (c.parentElement !== page) page.appendChild(c);
    if (stretchObserved !== c) {
        stretchObserver?.disconnect();
        const target = c;
        stretchObserver = new ResizeObserver(() => updateStretch(target));
        stretchObserver.observe(target);
        stretchObserved = target;
    }
    if (pageObserved !== page && typeof ResizeObserver !== 'undefined') {
        pageObserver?.disconnect();
        pageObserver = new ResizeObserver(() => updateLayout());
        pageObserver.observe(page);
        pageObserved = page as HTMLElement;
    }
    updateStretch(c);
    return c;
}

function removeContainer(): void {
    stretchObserver?.disconnect();
    stretchObserver = null;
    stretchObserved = null;
    pageObserver?.disconnect();
    pageObserver = null;
    pageObserved = null;
    clearLayout(document.getElementById(CONTAINER_ID), document.querySelector<HTMLElement>('#SpicyLyricsPage'));
    document.getElementById(CONTAINER_ID)?.remove();
}

interface Box {
    x: number;
    y: number;
    w: number;
    h: number;
}

interface StageRegion extends Box {
    feather: number;
    centered?: boolean;
}

interface FxLayer extends Box {
    filter: string;
    mask: string;
    tint: number;
}

interface VideoLayout {
    box: Box;
    frame: Box;
    transform: string;
    maskX: string;
    maskY: string;
    boxed: boolean;
    stage: boolean;
    ambient: YtModuleAmbient | null;
    fx: FxLayer[];
}

function stageRegion(page: HTMLElement, W: number, H: number): StageRegion | null {
    if (themeState.activeTheme.musicVideoLayout !== 'stage' && !canvasFullscreen(page)) return null;
    if (!page.classList.contains('NowBarStatus__Open') || page.classList.contains(FS_NOBAR_CLASS)) return null;
    if (page.matches('.CardMode, .CompactMode, .ForcedCompactMode')) return null;
    const content = page.querySelector<HTMLElement>(':scope > .ContentBox, .ContentBox');
    if (!content || content.classList.contains('LyricsHidden')) return null;
    const bar = content.querySelector<HTMLElement>('.NowBar');
    if (!bar) return null;
    const pr = page.getBoundingClientRect();
    const br = bar.getBoundingClientRect();
    if (pr.width <= 0 || br.width <= 0) return null;
    const scale = pr.width / W;
    const feather = (br.width / scale) * STAGE_FEATHER;
    const left = page.classList.contains('NowBarSide__Left') || bar.classList.contains('LeftSide');
    const region: StageRegion | null = left
        ? (() => {
            const w = Math.min(W, (br.right - pr.left) / scale + feather);
            return w < W * 0.9 ? { x: 0, y: 0, w, h: H, feather } : null;
        })()
        : (() => {
            const x = Math.max(0, (br.left - pr.left) / scale - feather);
            return x > W * 0.1 ? { x, y: 0, w: W - x, h: H, feather } : null;
        })();
    if (!region || !canvasFullscreen(page) || !ambientAvailable()) return region;
    const band = W * Math.min(Math.max(Number(themeState.activeTheme.musicVideoAmbientBand) || 0, 0), 30) / 100;
    return { x: band, y: 0, w: W - band * 2, h: H, feather: band, centered: true };
}

function sourceShape(): { aspect: number; picture: Box } {
    const full = { x: 0, y: 0, w: 1, h: 1 };
    if (activeSource === 'mp4_url') {
        const w = mp4El?.videoWidth || 0;
        const h = mp4El?.videoHeight || 0;
        return { aspect: w > 0 && h > 0 ? w / h : 16 / 9, picture: full };
    }
    const aspect = 16 / 9;
    if (ytEngine !== 'ytmodule' || !embedFrame) return { aspect, picture: full };
    const pa = embedFrame.width / embedFrame.height;
    if (Math.abs(pa - aspect) < 0.01) return { aspect, picture: full };
    return pa < aspect
        ? { aspect, picture: { x: (1 - pa / aspect) / 2, y: 0, w: pa / aspect, h: 1 } }
        : { aspect, picture: { x: 0, y: (1 - aspect / pa) / 2, w: 1, h: aspect / pa } };
}

function px(n: number): string {
    return `${Math.round(n * 10) / 10}px`;
}

function fadeStops(from: number, to: number): string[] {
    const at = (t: number) => px(from + (to - from) * t);
    return [`transparent ${px(from)}`, `rgba(0, 0, 0, 0.1) ${at(0.18)}`, `rgba(0, 0, 0, 0.36) ${at(0.38)}`, `rgba(0, 0, 0, 0.85) ${at(0.72)}`, `#000 ${px(to)}`];
}

function edgeMask(direction: string, length: number, start: number, end: number, fadeStart: number, fadeEnd: number): string {
    if (fadeStart <= 0 && fadeEnd <= 0) return 'none';
    const head = fadeStart > 0 ? fadeStops(start, start + fadeStart) : [`#000 ${px(start)}`];
    const tail = fadeEnd > 0 ? fadeStops(end, end - fadeEnd).reverse() : [`#000 ${px(end)}`];
    if (end < length) tail.push(`transparent ${px(end)}`);
    return `linear-gradient(${direction}, ${[...head, ...tail].join(', ')})`;
}

function computeLayout(page: HTMLElement): VideoLayout | null {
    const W = page.clientWidth;
    const H = page.clientHeight;
    if (!W || !H || !activeSource) return null;
    const cfg = themeState.activeTheme;
    const fit = cfg.musicVideoFit;
    const stage = stageRegion(page, W, H);
    const shape = sourceShape();
    const crop = cfg.musicVideoTrimBars
        ? (currentMeta?.crop || (ytEngine === 'ytmodule' ? embedFrame?.bars || cachedBars : null) || null)
        : null;
    const pictureFull = shape.picture.w > 0.999 && shape.picture.h > 0.999;
    if (!stage && fit !== 'blend' && fit !== 'contain' && !crop && pictureFull) return null;

    const c = crop || { top: 0, right: 0, bottom: 0, left: 0 };
    const cx = shape.picture.x + c.left * shape.picture.w;
    const cw = shape.picture.w * (1 - c.left - c.right);
    const cy = shape.picture.y + c.top * shape.picture.h;
    const ch = shape.picture.h * (1 - c.top - c.bottom);
    if (cw < 0.05 || ch < 0.05) return null;
    const contentAspect = (cw * shape.aspect) / ch;

    const clipRegion: Box = stage || { x: 0, y: 0, w: W, h: H };
    const region: Box = fit === 'stretch' ? clipRegion : { x: 0, y: 0, w: W, h: H };
    const fill = fit === 'zoom' || fit === 'cover';
    let w: number;
    let h: number;
    if (fit === 'stretch') {
        w = region.w;
        h = region.h;
    } else if (fill === region.w / region.h > contentAspect) {
        w = region.w;
        h = region.w / contentAspect;
    } else {
        h = region.h;
        w = region.h * contentAspect;
    }
    if (fit === 'zoom') {
        w *= ZOOM_OVERSCAN;
        h *= ZOOM_OVERSCAN;
    }
    const content: Box = { x: clipRegion.x + (clipRegion.w - w) / 2, y: clipRegion.y + (clipRegion.h - h) / 2, w, h };
    const x0 = Math.max(content.x, clipRegion.x);
    const y0 = Math.max(content.y, clipRegion.y);
    const box: Box = {
        x: x0,
        y: y0,
        w: Math.min(content.x + content.w, clipRegion.x + clipRegion.w) - x0,
        h: Math.min(content.y + content.h, clipRegion.y + clipRegion.h) - y0,
    };

    const frameW = w / cw;
    const frameH = h / ch;
    const frameX = content.x - cx * frameW;
    const frameY = content.y - cy * frameH;
    let drawW = frameW;
    let transform = 'none';
    if (fit === 'stretch' && activeSource === 'youtube') {
        drawW = frameH * shape.aspect;
        transform = `scaleX(${Math.round((frameW / drawW) * 10000) / 10000})`;
    }

    const feather = Math.min(Math.max(Number(cfg.musicVideoEdgeFeather) || 0, 0), 45) / 100;
    const gapL = box.x > 0.5;
    const gapR = box.x + box.w < W - 0.5;
    const gapT = box.y > 0.5;
    const gapB = box.y + box.h < H - 0.5;
    const blurFill = fit === 'blend' || ambientAvailable();
    const stageOnLeft = !!stage && stage.x <= 0.5;
    const stageEdgeL = !!stage && (!stageOnLeft || !!stage.centered);
    const stageEdgeR = !!stage && (stageOnLeft || !!stage.centered);
    const hFade = Math.min(box.w / 2, feather * box.w);
    const vFade = Math.min(box.h / 2, feather * box.h);
    const fadeL = gapL && (blurFill || stageEdgeL) ? hFade : 0;
    const fadeR = gapR && (blurFill || stageEdgeR) ? hFade : 0;
    const fadeT = gapT && blurFill ? vFade : 0;
    const fadeB = gapB && blurFill ? vFade : 0;
    const top = box.y - frameY;
    const boxed = gapL || gapR || gapT || gapB;
    const picture: Box = {
        x: frameX + shape.picture.x * frameW,
        y: frameY + shape.picture.y * frameH,
        w: shape.picture.w * frameW,
        h: shape.picture.h * frameH,
    };
    const ambient = boxed && transform === 'none' ? ambientLayout(W, H, box, picture, [fadeT, fadeR, fadeB, fadeL], [gapT, gapR, gapB, gapL]) : null;
    if (ambient) {
        const full: Box = { x: 0, y: 0, w: W, h: H };
        return { box: full, frame: full, transform: 'none', maskX: 'none', maskY: 'none', boxed: false, stage: !!stage, ambient, fx: fxLayers(W, H, ambient.clip, ambient.fade) };
    }

    return {
        box,
        frame: { x: frameX - box.x, y: frameY - box.y, w: drawW, h: frameH },
        transform,
        maskX: edgeMask('to right', box.w, 0, box.w, fadeL, fadeR),
        maskY: edgeMask('to bottom', frameH, top, top + box.h, fadeT, fadeB),
        boxed,
        stage: !!stage,
        ambient: null,
        fx: [],
    };
}

function blurStrength(): number {
    const raw = Number(themeState.activeTheme.musicVideoBlurStrength);
    return Math.min(Math.max(isFinite(raw) ? raw : 50, 0), 100) / 100;
}

function pixelCell(): number {
    return Math.round((10 + 46 * blurStrength()) / 2) * 2;
}

function fxMask(direction: string, solid: number, end: number): string {
    if (end - solid < 0.5) return `linear-gradient(${direction}, #000 ${px(solid)}, transparent ${px(solid)})`;
    const stops = FX_FADE_STOPS.map(([t, a]) => `rgba(0, 0, 0, ${a}) ${px(solid + (end - solid) * t)}`);
    return `linear-gradient(${direction}, ${stops.join(', ')})`;
}

function fxLayers(W: number, H: number, clip: Box, fade: YtModuleEdges): FxLayer[] {
    const style = themeState.activeTheme.musicVideoBlurStyle;
    if (style !== 'frosted' && style !== 'pixel' && style !== 'focus') return [];
    const s = blurStrength();
    const cell = pixelCell();
    const right = clip.x + clip.w;
    const bottom = clip.y + clip.h;
    const sides: { gap: number; fade: number; span: number; direction: string; rect: (lead: number, reach: number) => Box }[] = [
        { gap: clip.x, fade: fade.left, span: clip.w, direction: 'to right', rect: (lead, reach) => ({ x: clip.x - lead, y: 0, w: lead + reach, h: H }) },
        { gap: W - right, fade: fade.right, span: clip.w, direction: 'to left', rect: (lead, reach) => ({ x: right - reach, y: 0, w: reach + lead, h: H }) },
        { gap: clip.y, fade: fade.top, span: clip.h, direction: 'to bottom', rect: (lead, reach) => ({ x: clip.x, y: clip.y - lead, w: clip.w, h: lead + reach }) },
        { gap: H - bottom, fade: fade.bottom, span: clip.h, direction: 'to top', rect: (lead, reach) => ({ x: clip.x, y: bottom - reach, w: clip.w, h: reach + lead }) },
    ];
    const out: FxLayer[] = [];
    sides.forEach(side => {
        if (side.gap <= 0.5) return;
        const add = (filter: string, lead: number, solid: number, end: number, tint = 0, grid = 0) => {
            const box = side.rect(lead, end);
            let shift = 0;
            if (grid > 0) {
                const x = Math.floor(box.x / grid) * grid;
                const y = Math.floor(box.y / grid) * grid;
                if (side.direction === 'to right') shift = box.x - x;
                if (side.direction === 'to bottom') shift = box.y - y;
                box.w += box.x - x;
                box.h += box.y - y;
                box.x = x;
                box.y = y;
            }
            out.push({ ...box, filter, mask: fxMask(side.direction, shift + lead + solid, shift + lead + end), tint });
        };
        if (style === 'focus') {
            const depth = side.span * Math.min(0.08 + 0.22 * s, 0.45);
            const radius = 6 + 26 * s;
            const lead = side.gap;
            add(`blur(${px(radius * 0.22)})`, lead, depth * 0.45, depth);
            add(`blur(${px(radius * 0.5)})`, lead, depth * 0.15, depth * 0.6);
            add(`blur(${px(radius)})`, lead, 0, depth * 0.3);
        } else if (style === 'pixel') {
            add(`url(#${FX_PIXEL_ID})`, side.gap, 0, side.fade, 0, cell);
        } else {
            add(`blur(${px(12 + 44 * s)}) saturate(1.35) brightness(1.12)`, side.gap, 0, side.fade, Math.round((0.04 + 0.08 * s) * 1000) / 1000);
        }
    });
    return out;
}

function pixelFilterSvg(cell: number): string {
    const half = cell / 2;
    return `<svg width="0" height="0" aria-hidden="true" style="position:absolute"><filter id="${FX_PIXEL_ID}" x="0" y="0" width="100%" height="100%" primitiveUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feFlood x="${half - 1}" y="${half - 1}" width="2" height="2"/><feComposite width="${cell}" height="${cell}"/><feTile result="grid"/><feComposite in="SourceGraphic" in2="grid" operator="in"/><feMorphology operator="dilate" radius="${half - 1}"/></filter></svg>`;
}

function applyFx(c: HTMLElement, layers: FxLayer[]): void {
    let host = Array.from(c.children).find(el => el.classList.contains(FX_HOST_CLASS)) as HTMLElement | undefined;
    if (!layers.length) {
        host?.remove();
        return;
    }
    if (!host) {
        host = document.createElement('div');
        host.className = FX_HOST_CLASS;
        host.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;';
    }
    if (c.lastElementChild !== host) c.appendChild(host);
    const target = host;
    target.innerHTML = layers.some(l => l.filter.startsWith('url(')) ? pixelFilterSvg(pixelCell()) : '';
    layers.forEach(layer => {
        const el = document.createElement('div');
        el.style.cssText = `position:absolute;pointer-events:none;left:${px(layer.x)};top:${px(layer.y)};width:${px(layer.w)};height:${px(layer.h)};`;
        el.style.setProperty('backdrop-filter', layer.filter);
        el.style.setProperty('-webkit-mask-image', layer.mask);
        el.style.setProperty('mask-image', layer.mask);
        if (layer.tint > 0) el.style.background = `rgba(255, 255, 255, ${layer.tint})`;
        target.appendChild(el);
    });
}

function ambientAvailable(): boolean {
    return themeState.activeTheme.musicVideoAmbient !== false
        && activeSource === 'youtube'
        && ytEngine === 'ytmodule'
        && !!ytModulePlayer?.supportsAmbient();
}

function ambientLayout(W: number, H: number, clip: Box, picture: Box, fades: number[], gaps: boolean[]): YtModuleAmbient | null {
    if (!ambientAvailable()) return null;
    const r = (n: number) => Math.round(n * 10) / 10;
    const rect = (b: Box) => ({ x: r(b.x), y: r(b.y), w: r(b.w), h: r(b.h) });
    const fade = (i: number, length: number) => gaps[i] && fades[i] > 0 ? r(Math.min(length / 2, Math.max(fades[i], AMBIENT_MIN_FADE))) : 0;
    return {
        size: { w: W, h: H },
        picture: rect(picture),
        clip: rect(clip),
        fade: { top: fade(0, clip.h), right: fade(1, clip.w), bottom: fade(2, clip.h), left: fade(3, clip.w) },
    };
}

function clearLayout(c: HTMLElement | null, page: HTMLElement | null): void {
    layoutKey = '';
    if (c) {
        c.classList.remove(LAYOUT_CLASS);
        LAYOUT_VARS.forEach(v => c.style.removeProperty(v));
        applyFx(c, []);
    }
    page?.classList.remove(BOXED_CLASS, STAGE_CLASS, AMBIENT_CLASS);
    ytModulePlayer?.setAmbient(null);
}

function updateLayout(): void {
    const c = document.getElementById(CONTAINER_ID);
    const page = document.querySelector<HTMLElement>('#SpicyLyricsPage');
    const layout = c && page ? computeLayout(page) : null;
    if (!c || !page || !layout) {
        if (layoutKey || c?.classList.contains(LAYOUT_CLASS) || page?.classList.contains(BOXED_CLASS) || page?.classList.contains(STAGE_CLASS) || page?.classList.contains(AMBIENT_CLASS)) clearLayout(c, page);
        return;
    }
    const values: [string, string][] = [
        ['--st-mv-x', px(layout.box.x)],
        ['--st-mv-y', px(layout.box.y)],
        ['--st-mv-w', px(layout.box.w)],
        ['--st-mv-h', px(layout.box.h)],
        ['--st-mv-fx', px(layout.frame.x)],
        ['--st-mv-fy', px(layout.frame.y)],
        ['--st-mv-fw', px(layout.frame.w)],
        ['--st-mv-fh', px(layout.frame.h)],
        ['--st-mv-ft', layout.transform],
        ['--st-mv-mask-x', layout.maskX],
        ['--st-mv-mask-y', layout.maskY],
    ];
    const key = values.map(v => v[1]).join('|') + `|${layout.boxed}|${layout.stage}|${layout.ambient ? JSON.stringify(layout.ambient) : ''}|${layout.fx.length ? JSON.stringify(layout.fx) + pixelCell() : ''}`;
    if (key === layoutKey && c.classList.contains(LAYOUT_CLASS)) return;
    layoutKey = key;
    values.forEach(([name, value]) => c.style.setProperty(name, value));
    c.classList.add(LAYOUT_CLASS);
    page.classList.toggle(BOXED_CLASS, layout.boxed);
    page.classList.toggle(STAGE_CLASS, layout.stage);
    page.classList.toggle(AMBIENT_CLASS, !!layout.ambient);
    ytModulePlayer?.setAmbient(layout.ambient);
    applyFx(c, layout.fx);
}

function loadYouTubeAPI(cb: () => void): void {
    const w = window as any;
    if (w.YT && w.YT.Player) {
        cb();
        return;
    }
    ytApiCallbacks.push(cb);
    if (ytApiLoading) return;
    ytApiLoading = true;

    const prev = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => {
        try {
            if (typeof prev === 'function') prev();
        } catch (e) {}
        const cbs = ytApiCallbacks.slice();
        ytApiCallbacks.length = 0;
        cbs.forEach(fn => {
            try {
                fn();
            } catch (e) {}
        });
    };

    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    tag.onerror = () => {
        ytApiLoading = false;
        ytApiCallbacks.length = 0;
    };
    document.head.appendChild(tag);
}

function disableYtCaptions(player: any): void {
    try {
        player.unloadModule?.('captions');
        player.unloadModule?.('cc');
    } catch (e) {}
}

function ytModuleCodecSupport(): { ok: boolean; reason: string } {
    if (codecSupport) return codecSupport;
    let result: { ok: boolean; reason: string };
    try {
        const ms = (window as any).MediaSource;
        if (!ms || typeof ms.isTypeSupported !== 'function') {
            result = { ok: false, reason: 'no-mediasource' };
        } else if (!ms.isTypeSupported(YTMODULE_VIDEO_CODEC)) {
            result = { ok: false, reason: 'no-av1' };
        } else {
            result = { ok: true, reason: 'ok' };
        }
    } catch (e) {
        result = { ok: true, reason: 'probe-failed' };
    }
    codecSupport = result;
    debug('music video: yt module codec preflight', result.reason);
    return result;
}

function ytModuleAvailable(): boolean {
    if (ytModuleBlockedUntil && Date.now() >= ytModuleBlockedUntil) {
        ytModuleBlockedUntil = 0;
        ytModuleFails = 0;
    }
    return ytModuleBlockedUntil === 0;
}

function createYtModulePlayer(container: HTMLElement, videoId: string): void {
    if (!running || activeSource !== 'youtube' || currentMeta?.source_ref !== videoId) return;
    ytReady = false;
    const token = buildToken;
    const startSec = Math.max(0, Math.floor(songMsToVideoMs(currentMeta, currentSongMs()) / 1000));
    debug('music video: yt module embed', videoId, 'parent origin', ytModuleParentOrigin());
    try {
        resetQualityState();
        largeView = isLargeView();
        lastTicket = currentTicket();
        ytModulePlayer = new YtModulePlayer(container, {
            videoId,
            start: startSec,
            vq: lastTicket,
            autoplay: true,
            controls: false,
            className: 'st-mv-yt',
            onReady: player => {
                if (token !== buildToken || ytModulePlayer !== player) return;
                ytModuleFails = 0;
                ytReady = true;
                player.mute();
                if (currentMeta) {
                    const live = songIsPlaying();
                    const target = songMsToVideoMs(currentMeta, currentSongMs() + (live ? seekLeadMs : 0));
                    player.seekTo(target / 1000);
                    markSeek(target, performance.now(), live, live);
                }
                player.playVideo();
                if (!qualityApplied) player.requestQualities();
                if (player.getCaptionsShowing() > 0) {
                    debug('music video: captions showing despite captions=0, forcing off');
                    player.setCaptions(false);
                }
                ytModuleLastSample = -1;
                ytModuleStallDeadline = performance.now() + YTMODULE_STALL_MS;
            },
            onCaptionsChange: (showing, tracks) => {
                debug('music video: yt module captions', showing, 'of', tracks);
            },
            onFrame: (frame, player) => {
                if (token !== buildToken || ytModulePlayer !== player) return;
                const measured = frame.measured && frame.bars ? { ...frame, bars: symmetricBars(frame.bars) } : frame;
                embedFrame = measured.measured || !embedFrame ? measured : { ...measured, bars: embedFrame.bars, measured: embedFrame.measured };
                if (measured.measured && measured.bars) rememberBars(videoId, measured.bars);
                updateLayout();
            },
            onQualities: (qualities, player) => {
                if (token !== buildToken || ytModulePlayer !== player) return;
                handleQualities(player, qualities);
            },
            onCommandError: (cmd, message, player, code) => {
                debug('music video: yt module command rejected', cmd, code || '', message || '');
                if (token !== buildToken || ytModulePlayer !== player || cmd !== 'quality') return;
                if (code === 'premium_required') {
                    const retry = expected ? expected.target : null;
                    clearExpectation();
                    refreshTicketAfterRejection()
                        .then(premium => {
                            if (token !== buildToken || ytModulePlayer !== player) return;
                            if (premium) {
                                if (retry !== null && pendingChoice === null) pendingChoice = retry;
                                qualityApplied = false;
                                ensureEmbedHasTicket(player);
                                player.requestQualities();
                            } else {
                                pendingChoice = null;
                            }
                            emitQuality();
                        })
                        .catch(() => {});
                } else if (code === 'unavailable') {
                    handleUnavailable(player);
                }
            },
            onError: (code, message, player) => {
                if (token !== buildToken || ytModulePlayer !== player) return;
                debug('music video: yt module error', code, message);
                const videoFault = YTMODULE_VIDEO_ERRORS.indexOf(code) !== -1;
                const deadline = performance.now() + YTMODULE_ERROR_GRACE_MS;
                const settle = () => {
                    if (token !== buildToken) return;
                    if (ytModulePlayer && ytModulePlayer.getPlayerState() === YTMODULE_STATE.playing) {
                        debug('music video: yt module recovered after', code);
                        return;
                    }
                    if (performance.now() >= deadline) {
                        fallbackToIframeApi(code || 'error', videoFault);
                        return;
                    }
                    setTimeout(settle, YTMODULE_ERROR_POLL_MS);
                };
                setTimeout(settle, YTMODULE_ERROR_POLL_MS);
            },
        });
    } catch (e) {
        fallbackToIframeApi('exception');
    }
}

function fallbackToIframeApi(reason: string, videoFault = false): void {
    if (!running || activeSource !== 'youtube' || ytEngine !== 'ytmodule') return;
    debug('music video: falling back to youtube iframe', reason);
    embedFrame = null;
    const meta = currentMeta;
    const container = document.getElementById(CONTAINER_ID);
    if (!meta || !container) return;

    if (!videoFault) {
        ytModuleFails++;
        if (ytModuleFails >= YTMODULE_FAIL_LIMIT) {
            ytModuleBlockedUntil = Date.now() + YTMODULE_COOLDOWN_MS;
        }
    }

    destroyPlayers();
    container.innerHTML = '';
    resetQualityState();
    emitQuality();
    mediaPlaying = false;
    mediaVisible = false;
    adActive = false;
    adSignalCount = 0;
    lastSeekAt = 0;
    resetSyncState();
    lastPlayAttempt = 0;
    lastStatePlayAttempt = 0;
    lastStatePauseAttempt = 0;
    pausedSample = -1;
    ytModuleLastSample = -1;
    ytModuleStallDeadline = 0;
    loadDeadline = performance.now() + LOAD_TIMEOUT_MS;
    setPageActive(false);

    ytEngine = 'iframe_api';
    const token = buildToken;
    loadYouTubeAPI(() => {
        if (token !== buildToken) return;
        createYtPlayer(container, meta.source_ref);
    });
}

function createYtPlayer(container: HTMLElement, videoId: string): void {
    if (!running || activeSource !== 'youtube' || currentMeta?.source_ref !== videoId) return;
    const host = document.createElement('div');
    host.className = 'st-mv-yt';
    container.appendChild(host);
    ytReady = false;
    const startSec = Math.max(0, Math.floor(songMsToVideoMs(currentMeta, currentSongMs()) / 1000));
    try {
        ytPlayer = new (window as any).YT.Player(host, {
            videoId,
            playerVars: {
                controls: 0,
                disablekb: 1,
                modestbranding: 1,
                rel: 0,
                fs: 0,
                iv_load_policy: 3,
                playsinline: 1,
                autoplay: 1,
                mute: 1,
                start: startSec,
            },
            events: {
                onReady: (e: any) => {
                    ytReady = true;
                    disableYtCaptions(e.target);
                    try {
                        e.target.mute();
                        e.target.seekTo(songMsToVideoMs(currentMeta as VideoMeta, currentSongMs()) / 1000, true);
                    } catch (err) {}
                },
                onStateChange: (e: any) => {
                    disableYtCaptions(e.target);
                },
                onError: () => {
                    setTimeout(() => failSource(), 0);
                },
            },
        });
    } catch (e) {
        failSource();
    }
}

function attachMp4(container: HTMLElement, meta: VideoMeta): void {
    const video = document.createElement('video');
    video.muted = true;
    video.defaultMuted = true;
    video.volume = 0;
    video.loop = false;
    video.controls = false;
    video.preload = 'auto';
    video.setAttribute('playsinline', '');
    video.playsInline = true;
    video.disablePictureInPicture = true;
    (video as any).disableRemotePlayback = true;
    video.setAttribute('disableremoteplayback', '');

    const disableTextTracks = () => {
        try {
            for (let i = 0; i < video.textTracks.length; i++) {
                video.textTracks[i].mode = 'disabled';
            }
        } catch (e) {}
    };
    try {
        video.textTracks.addEventListener('addtrack', disableTextTracks);
    } catch (e) {}

    video.addEventListener('loadedmetadata', () => {
        if (mp4El !== video) return;
        disableTextTracks();
        updateLayout();
        try {
            video.currentTime = songMsToVideoMs(meta, currentSongMs()) / 1000;
        } catch (e) {}
    });
    video.addEventListener('error', () => {
        if (mp4El === video) failSource();
    });

    video.autoplay = true;
    video.src = meta.source_ref;
    container.appendChild(video);
    mp4El = video;
    try {
        video.play().catch(() => {});
    } catch (e) {}
}

function buildSource(id: string, meta: VideoMeta): void {
    teardownSource();
    const container = ensureContainer();
    if (!container) return;

    currentId = id;
    currentMeta = meta;
    activeSource = meta.source_type;
    embedFrame = null;
    cachedBars = meta.source_type === 'youtube' ? loadCachedBars(meta.source_ref) : null;
    barDetectTries = 0;
    barDetectPlayedMs = 0;
    mediaPlaying = false;
    mediaVisible = false;
    adActive = false;
    adSignalCount = 0;

    lastSync = 0;
    lastOfficialCheck = 0;
    lastSeekAt = 0;
    resetSyncState();
    lastPlayAttempt = 0;
    lastStatePlayAttempt = 0;
    lastStatePauseAttempt = 0;
    pausedSample = -1;
    ytModuleLastSample = -1;
    ytModuleStallDeadline = 0;
    loadDeadline = performance.now() + LOAD_TIMEOUT_MS;

    if (meta.source_type === 'mp4_url') {
        attachMp4(container, meta);
    } else {
        const support = ytModuleCodecSupport();
        if (support.ok && ytModuleAvailable()) {
            ytEngine = 'ytmodule';
            loadDeadline = performance.now() + YTMODULE_LOAD_TIMEOUT_MS;
            createYtModulePlayer(container, meta.source_ref);
        } else {
            debug('music video: using youtube iframe', support.ok ? 'ytmodule-cooldown' : support.reason);
            ytEngine = 'iframe_api';
            const token = buildToken;
            loadYouTubeAPI(() => {
                if (token !== buildToken) return;
                createYtPlayer(container, meta.source_ref);
            });
        }
    }
    updateLayout();
}

function destroyPlayers(): void {
    if (mp4El) {
        const el = mp4El;
        mp4El = null;
        try {
            el.pause();
            el.removeAttribute('src');
            el.load();
        } catch (e) {}
        el.remove();
    }
    if (ytModulePlayer) {
        const p = ytModulePlayer;
        ytModulePlayer = null;
        try {
            p.pauseVideo();
        } catch (e) {}
        try {
            p.destroy();
        } catch (e) {}
    }
    if (ytPlayer) {
        const p = ytPlayer;
        ytPlayer = null;
        try {
            p.stopVideo?.();
        } catch (e) {}
        try {
            p.destroy?.();
        } catch (e) {}
    }
    ytReady = false;
}

function teardownSource(): void {
    buildToken++;
    destroyPlayers();
    const hadQualities = liveQualities !== null;
    resetQualityState();
    ytEngine = null;
    mediaPlaying = false;
    mediaVisible = false;
    adActive = false;
    adSignalCount = 0;
    const c = document.getElementById(CONTAINER_ID);
    if (c) {
        c.querySelectorAll('iframe').forEach(f => {
            try {
                f.src = 'about:blank';
            } catch (e) {}
        });
        c.innerHTML = '';
    }
    clearLayout(c, document.querySelector<HTMLElement>('#SpicyLyricsPage'));
    embedFrame = null;
    setPageActive(false);
    currentId = null;
    currentMeta = null;
    activeSource = null;
    if (hadQualities) emitQuality();
}

function failSource(): void {
    const id = currentId;
    if (id) failCounts.set(id, (failCounts.get(id) || 0) + 1);
    teardownSource();
    emitAvailability();
}

function isMediaReady(): boolean {
    if (activeSource === 'mp4_url') return !!mp4El && mp4El.readyState >= 2;
    if (activeSource === 'youtube') return ytReady && (!!ytPlayer || !!ytModulePlayer);
    return false;
}

function hasRenderableFrame(): boolean {
    try {
        if (activeSource === 'mp4_url') return !!mp4El && mp4El.readyState >= 2 && mp4El.videoWidth > 0;
        if (activeSource === 'youtube') {
            if (ytModulePlayer) {
                return (
                    ytReady &&
                    (ytModulePlayer.getDuration() > 0 ||
                        ytModulePlayer.getPlayerState() === YTMODULE_STATE.playing)
                );
            }
            return ytReady && !!ytPlayer && (ytPlayer.getDuration?.() || 0) > 0;
        }
    } catch (e) {}
    return false;
}

function isYtAdPlaying(): boolean {
    if (ytEngine === 'ytmodule') return false;
    if (activeSource !== 'youtube' || !ytReady || !ytPlayer || !currentMeta) return false;
    try {
        const data = ytPlayer.getVideoData?.();
        const playingId = data && typeof data.video_id === 'string' ? data.video_id : '';
        if (playingId && playingId !== currentMeta.source_ref) return true;

        const durMs = (ytPlayer.getDuration?.() || 0) * 1000;
        if (durMs > 0 && durMs < currentMeta.video_end_ms - AD_DURATION_MARGIN_MS) return true;
    } catch (e) {}
    return false;
}

function songIsPlaying(): boolean {
    try {
        const player = Spicetify.Player as any;
        return typeof player.isPlaying === 'function'
            ? !!player.isPlaying()
            : !(player.data?.isPaused ?? player.data?.is_paused ?? true);
    } catch (e) {
        return false;
    }
}

function getVideoMs(): number {
    try {
        if (activeSource === 'mp4_url' && mp4El) return mp4El.currentTime * 1000;
        if (activeSource === 'youtube') {
            if (ytModulePlayer) return ytModulePlayer.getCurrentTime() * 1000;
            if (ytPlayer?.getCurrentTime) return ytPlayer.getCurrentTime() * 1000;
        }
    } catch (e) {}
    return NaN;
}

function resetSyncState(): void {
    seekSettling = false;
    seekLearn = false;
    videoRate = 1;
    nudging = false;
}

function markSeek(ms: number, ts: number, settle: boolean, learn: boolean): void {
    lastSeekAt = ts;
    seekSettling = settle;
    seekLearn = settle && learn;
    seekSettleTarget = ms;
    seekSettleDeadline = ts + SEEK_SETTLE_MS;
}

function seekSettled(): boolean {
    try {
        if (activeSource === 'mp4_url' && mp4El) {
            return !mp4El.seeking && !mp4El.paused && mp4El.readyState >= 3;
        }
        if (activeSource === 'youtube' && ytModulePlayer) {
            return (
                ytModulePlayer.getPlayerState() === YTMODULE_STATE.playing &&
                ytModulePlayer.getSampleTime() * 1000 > seekSettleTarget + 30
            );
        }
        if (activeSource === 'youtube' && ytPlayer) {
            return ytPlayer.getPlayerState?.() === 1 && (ytPlayer.getCurrentTime?.() || 0) * 1000 > seekSettleTarget + 30;
        }
    } catch (e) {}
    return true;
}

function mediaStatePlaying(): boolean {
    try {
        if (activeSource === 'mp4_url' && mp4El) return !mp4El.paused && !mp4El.seeking;
        if (activeSource === 'youtube' && ytModulePlayer) return ytModulePlayer.getPlayerState() === YTMODULE_STATE.playing;
        if (activeSource === 'youtube' && ytPlayer) return ytPlayer.getPlayerState?.() === 1;
    } catch (e) {}
    return false;
}

function canNudgeRate(): boolean {
    return activeSource === 'mp4_url' || (activeSource === 'youtube' && ytEngine === 'ytmodule');
}

function songRate(): number {
    try {
        const r = Number((Spicetify.Player as any).data?.playbackSpeed);
        return isFinite(r) && r > 0 ? r : 1;
    } catch (e) {
        return 1;
    }
}

function setVideoRate(rate: number): void {
    if (!canNudgeRate() || Math.abs(rate - videoRate) < 0.005) return;
    videoRate = rate;
    try {
        if (activeSource === 'mp4_url' && mp4El) mp4El.playbackRate = rate;
        else if (ytModulePlayer) ytModulePlayer.setPlaybackRate(rate);
    } catch (e) {}
}

function nudgedRate(drift: number, base: number): number {
    const limit = nudging ? DRIFT_NUDGE_EXIT_MS : DRIFT_NUDGE_ENTER_MS;
    nudging = Math.abs(drift) >= limit;
    if (!nudging) return base;
    const delta = Math.min(Math.max(drift / RATE_GAIN_MS, -RATE_MAX_DELTA), RATE_MAX_DELTA);
    return Math.round(base * (1 + delta) * 100) / 100;
}

function seekVideo(ms: number, ts: number, settle = false, learn = false): void {
    if (ts - lastSeekAt < SEEK_COOLDOWN_MS) return;
    try {
        if (activeSource === 'mp4_url' && mp4El) {
            if (mp4El.seeking) return;
            mp4El.currentTime = ms / 1000;
        } else if (activeSource === 'youtube' && ytModulePlayer) {
            if (ytModulePlayer.getPlayerState() === YTMODULE_STATE.buffering) return;
            ytModulePlayer.seekTo(ms / 1000);
        } else if (activeSource === 'youtube' && ytPlayer?.seekTo) {
            ytPlayer.seekTo(ms / 1000, true);
        } else {
            return;
        }
        markSeek(ms, ts, settle, learn);
    } catch (e) {}
}

function setMediaPlaying(play: boolean, ts: number): void {
    try {
        if (activeSource === 'mp4_url' && mp4El) {
            mediaPlaying = play;
            const paused = mp4El.paused || mp4El.ended;
            if (play && paused) {
                if (ts - lastPlayAttempt < PLAY_RETRY_MS) return;
                lastPlayAttempt = ts;
                mp4El.play().catch(() => {});
            } else if (!play && !paused) {
                mp4El.pause();
            }
            return;
        }
        if (activeSource === 'youtube' && ytModulePlayer) {
            const p = ytModulePlayer;
            const state = p.getPlayerState();
            const active = state === YTMODULE_STATE.playing || state === YTMODULE_STATE.buffering;
            mediaPlaying = play;
            if (play) {
                pausedSample = -1;
                if (!active && ts - lastStatePlayAttempt >= PLAY_RETRY_MS) {
                    lastStatePlayAttempt = ts;
                    p.mute();
                    p.playVideo();
                }
            } else if ((active || p.getSampleTime() !== pausedSample) && ts - lastStatePauseAttempt >= PLAY_RETRY_MS) {
                lastStatePauseAttempt = ts;
                pausedSample = p.getSampleTime();
                p.pauseVideo();
            }
            return;
        }
        if (activeSource === 'youtube' && ytPlayer) {
            mediaPlaying = play;
            const state = ytPlayer.getPlayerState?.();
            const active = state === 1 || state === 3;
            if (play) {
                if (!active && ts - lastStatePlayAttempt >= PLAY_RETRY_MS) {
                    lastStatePlayAttempt = ts;
                    ytPlayer.playVideo?.();
                }
            } else if (active && ts - lastStatePauseAttempt >= PLAY_RETRY_MS) {
                lastStatePauseAttempt = ts;
                ytPlayer.pauseVideo?.();
            }
            return;
        }
        mediaPlaying = play;
    } catch (e) {}
}

async function evaluate(): Promise<void> {
    if (!running || evaluating) return;
    evaluating = true;
    try {
        compactBlocked = isCompactBlocked();
        if (compactBlocked) {
            teardownSource();
            return;
        }
        const id = currentTrackId();
        if (!id) {
            teardownSource();
            return;
        }
        if (officialForId === id) {
            teardownSource();
            return;
        }
        if ((failCounts.get(id) || 0) >= MAX_SOURCE_ATTEMPTS) {
            teardownSource();
            return;
        }
        if (spotifyHasOwnVideo()) {
            officialForId = id;
            teardownSource();
            emitAvailability();
            return;
        }
        const meta = await fetchVideo(id);
        if (!running || currentTrackId() !== id) return;
        if (!meta || !videoPermitted(id)) {
            teardownSource();
            return;
        }
        if (currentId === id && currentMeta && activeSource) {
            if (meta.source_type !== currentMeta.source_type || meta.source_ref !== currentMeta.source_ref) {
                buildSource(id, meta);
            } else {
                currentMeta = meta;
            }
            return;
        }
        buildSource(id, meta);
    } finally {
        evaluating = false;
    }
}

function tick(ts: number): void {
    if (!running) return;
    rafId = requestAnimationFrame(tick);
    if (ts - lastSync < SYNC_INTERVAL_MS) return;
    const resumed = ts - lastSync > TICK_GAP_MS;
    lastSync = ts;

    if (ts - lastModeCheck > MODE_CHECK_MS) {
        lastModeCheck = ts;
        syncAutoCompact(ts);
        syncBarDetect(ts);
        updateLayout();
        syncDock();
        const large = isLargeView();
        if (large !== largeView) {
            largeView = large;
            applyQualityPolicy();
            emitQuality();
        }
        const blocked = isCompactBlocked();
        if (blocked !== compactBlocked) {
            compactBlocked = blocked;
            if (blocked) {
                teardownSource();
                return;
            }
            if (!evaluating) evaluate();
        }
    }
    if (compactBlocked) return;

    if (!currentMeta || !activeSource) return;

    if (currentId !== currentTrackId()) {
        onSongChange();
        return;
    }

    if (ts - lastOfficialCheck > OFFICIAL_CHECK_MS) {
        lastOfficialCheck = ts;
        if (spotifyHasOwnVideo()) {
            officialForId = currentId;
            teardownSource();
            emitAvailability();
            return;
        }
    }

    if (!mediaVisible) {
        if (hasRenderableFrame()) {
            mediaVisible = true;
            setPageActive(true);
        } else if (ts > loadDeadline) {
            debug('music video: load timeout', activeSource, ytEngine || 'none');
            failSource();
            return;
        }
    }

    if (!isMediaReady()) {
        if (activeSource === 'mp4_url') setMediaPlaying(songIsPlaying(), ts);
        return;
    }

    if (ytEngine === 'ytmodule' && ytModulePlayer) {
        const sample = ytModulePlayer.getSampleTime();
        if (sample !== ytModuleLastSample || !mediaPlaying || resumed || document.visibilityState === 'hidden') {
            ytModuleLastSample = sample;
            ytModuleStallDeadline = ts + YTMODULE_STALL_MS;
        } else if (ts > ytModuleStallDeadline) {
            fallbackToIframeApi('stall');
            return;
        }
    }

    if (activeSource === 'youtube') {
        adSignalCount = isYtAdPlaying() ? Math.min(adSignalCount + 1, AD_CONFIRM_TICKS) : 0;
        const hide = adSignalCount >= AD_CONFIRM_TICKS;
        if (hide !== adActive) {
            adActive = hide;
            setPageActive(mediaVisible && !adActive);
        }
        if (adActive) {
            setMediaPlaying(songIsPlaying(), ts);
            return;
        }
    }

    const v = currentMeta;
    let songMs = 0;
    try {
        songMs = (Spicetify.Player as any).getProgress?.() || 0;
    } catch (e) {}
    const playing = songIsPlaying();

    const targetVideoMs = songMsToVideoMs(v, songMs);

    if (targetVideoMs >= v.video_end_ms) {
        setMediaPlaying(false, ts);
        return;
    }

    let actualVideoMs = getVideoMs();

    const holding = songMsInHold(v, songMs);

    if (isFinite(actualVideoMs)) {
        for (const b of v.breaks) {
            if (b.hold_ms && b.hold_ms > 0) continue;
            if (actualVideoMs >= b.start_ms && actualVideoMs < b.end_ms) {
                seekVideo(b.end_ms, ts);
                actualVideoMs = b.end_ms;
                break;
            }
        }
    }

    const live = playing && !holding;
    const base = songRate();
    const drift = targetVideoMs - actualVideoMs;

    if (seekSettling) {
        if (!live || ts >= seekSettleDeadline) {
            seekSettling = false;
        } else if (seekSettled()) {
            seekSettling = false;
            if (seekLearn && isFinite(drift) && Math.abs(drift) < DRIFT_SEEK_MS) {
                seekLeadMs = Math.min(Math.max(seekLeadMs + drift * SEEK_LEAD_LEARN, 0), SEEK_LEAD_MAX_MS);
                debug('music video: seek settled, drift', Math.round(drift), 'lead now', Math.round(seekLeadMs));
            }
        } else if (ts - lastSeekAt > SEEK_STRAY_MS && isFinite(drift) && Math.abs(drift) > DRIFT_SEEK_MS && mediaStatePlaying()) {
            debug('music video: video strayed while settling, drift', Math.round(drift));
            seekSettling = false;
        } else {
            setMediaPlaying(live, ts);
            return;
        }
    }

    if (!isFinite(actualVideoMs)) {
        seekVideo(songMsToVideoMs(v, songMs + (live ? seekLeadMs : 0)), ts, live, live);
    } else if (live) {
        if (Math.abs(drift) > (canNudgeRate() ? DRIFT_SEEK_MS : SEEK_THRESHOLD_MS)) {
            nudging = false;
            setVideoRate(base);
            seekVideo(songMsToVideoMs(v, songMs + seekLeadMs), ts, true, true);
        } else {
            setVideoRate(nudgedRate(drift, base));
        }
    } else {
        nudging = false;
        setVideoRate(base);
        if (Math.abs(drift) > PAUSED_SEEK_THRESHOLD_MS) seekVideo(targetVideoMs, ts);
    }

    setMediaPlaying(live, ts);
}

function onListChange(): void {
    emitAvailability();
    if (!running) return;
    if (!evaluating) evaluate();
    else setTimeout(() => {
        if (running && !evaluating) evaluate();
    }, 400);
}

onVideoListChange(onListChange);

function onSongChange(): void {
    officialForId = null;
    teardownSource();
    if (recheckTimer) {
        clearTimeout(recheckTimer);
        recheckTimer = null;
    }
    if (!running) return;
    evaluate();
    batchPrefetch(queueIds());
    recheckTimer = setTimeout(() => {
        recheckTimer = null;
        if (running) evaluate();
    }, 1200);
}

export function startMusicVideo(): void {
    if (running) return;
    running = true;
    if (!tubeUnsubscribe) tubeUnsubscribe = onTubeChange(onTubeUpdate);
    if (!songChangeHooked) {
        try {
            Spicetify.Player.addEventListener('songchange', onSongChange);
            songChangeHooked = true;
        } catch (e) {}
    }
    lastSync = 0;
    lastOfficialCheck = 0;
    lastModeCheck = 0;
    document.addEventListener('click', onFullscreenExitClick, true);
    compactBlocked = isCompactBlocked();
    evaluate();
    batchPrefetch(queueIds());
    rafId = requestAnimationFrame(tick);
}

export function stopMusicVideo(): void {
    if (!running) return;
    running = false;
    if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
    }
    if (recheckTimer) {
        clearTimeout(recheckTimer);
        recheckTimer = null;
    }
    document.removeEventListener('click', onFullscreenExitClick, true);
    teardownSource();
    releaseAutoCompact();
    releaseDock();
    removeContainer();
    officialForId = null;
}

export function refreshMusicVideoLayer(): void {
    if (!running) return;
    const page = document.querySelector('#SpicyLyricsPage');
    if (!page) return;
    compactBlocked = isCompactBlocked();
    if (compactBlocked) {
        teardownSource();
        return;
    }
    if (!currentMeta || !activeSource) {
        if (!evaluating) evaluate();
        return;
    }
    const c = document.getElementById(CONTAINER_ID);
    if (!c) {
        const id = currentId;
        const meta = currentMeta;
        if (id && meta) buildSource(id, meta);
        return;
    }
    if (c.parentElement !== page) page.appendChild(c);
    layoutKey = '';
    updateLayout();
    setPageActive(mediaVisible && !adActive);
}
