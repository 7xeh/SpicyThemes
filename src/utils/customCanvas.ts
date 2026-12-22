import { storage } from './storage';
import { themeState } from './state';

export const CUSTOM_CANVAS_CLASS = 'st-cc-active';
const LAYER_CLASS = 'st-cc-layer';
const AMBIENT_CLASS = 'st-cc-ambient';
const AMBIENT_W = 80;
const AMBIENT_H = 60;
const AMBIENT_MS = 100;
const OWNED_CLASS = 'st-cc-owned';
const IMMERSIVE_CLASS = 'CanvasImmersive';

const DB_NAME = 'spicy-themes-canvases';
const STORE = 'canvases';
const MAX_VIDEO_BYTES = 80 * 1024 * 1024;
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const ENABLED_KEY = 'canvas-enabled';
const PREFER_KEY = 'canvas-prefer-custom';
const INDEX_KEY = 'canvas-index';
const TRACK_ID_RE = /^[A-Za-z0-9]{22}$/;
const TICK_MS = 400;

export type CanvasKind = 'video' | 'image';

export interface CanvasEntry {
    id: string;
    title: string;
    artist: string;
    name: string;
    kind: CanvasKind;
    size: number;
    added: number;
}

interface StoredCanvas {
    blob: Blob;
    kind: CanvasKind;
}

let dbPromise: Promise<IDBDatabase> | null = null;
const urls = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();
const listeners = new Set<() => void>();
let index: Record<string, CanvasEntry> = readIndex();
let enabled = storage.get(ENABLED_KEY) !== 'off';
let preferCustom = storage.get(PREFER_KEY) !== 'off';

let timer: ReturnType<typeof setInterval> | null = null;
let songHooked = false;
let mountedPage: HTMLElement | null = null;
let mountedId = '';
let layer: HTMLElement | null = null;
let ambient: HTMLCanvasElement | null = null;
let ambientTimer: ReturnType<typeof setInterval> | null = null;
let classObserver: MutationObserver | null = null;
let loadToken = 0;

function readIndex(): Record<string, CanvasEntry> {
    try {
        const raw = storage.get(INDEX_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return {};
        const out: Record<string, CanvasEntry> = {};
        Object.values(parsed as Record<string, any>).forEach(e => {
            if (!e || typeof e.id !== 'string' || !TRACK_ID_RE.test(e.id)) return;
            out[e.id] = {
                id: e.id,
                title: String(e.title || '').slice(0, 200),
                artist: String(e.artist || '').slice(0, 200),
                name: String(e.name || 'Canvas').slice(0, 200),
                kind: e.kind === 'image' ? 'image' : 'video',
                size: Number(e.size) || 0,
                added: Number(e.added) || 0,
            };
        });
        return out;
    } catch (e) {
        return {};
    }
}

function saveIndex(): void {
    storage.set(INDEX_KEY, JSON.stringify(index));
}

function emit(): void {
    listeners.forEach(fn => {
        try {
            fn();
        } catch (e) {}
    });
}

export function onCustomCanvasChange(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
}

function openDb(): Promise<IDBDatabase> {
    if (!dbPromise) {
        dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = () => {
                if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        }).catch(err => {
            dbPromise = null;
            throw err;
        });
    }
    return dbPromise;
}

function withStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
    return openDb().then(db => new Promise<T | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = work(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(req ? req.result : undefined);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
    }));
}

function forgetUrl(id: string): void {
    const url = urls.get(id);
    if (url) URL.revokeObjectURL(url);
    urls.delete(id);
    pending.delete(id);
}

function canvasUrl(id: string): Promise<string | null> {
    const cached = urls.get(id);
    if (cached) return Promise.resolve(cached);
    let request = pending.get(id);
    if (!request) {
        request = withStore<StoredCanvas>('readonly', store => store.get(id))
            .then(record => {
                if (!record || !(record.blob instanceof Blob)) return null;
                if (!index[id]) return null;
                const url = URL.createObjectURL(record.blob);
                urls.set(id, url);
                return url;
            })
            .catch(() => null)
            .finally(() => {
                pending.delete(id);
            });
        pending.set(id, request);
    }
    return request;
}

function kindOf(file: File): CanvasKind | null {
    const type = (file.type || '').toLowerCase();
    if (type.startsWith('video/')) return 'video';
    if (type.startsWith('image/')) return 'image';
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (['mp4', 'webm', 'mov', 'm4v', 'ogv'].includes(ext)) return 'video';
    if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'apng'].includes(ext)) return 'image';
    return null;
}

function probeVideo(file: File): Promise<void> {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const video = document.createElement('video');
        let done = false;
        const finish = (err?: Error) => {
            if (done) return;
            done = true;
            clearTimeout(timeout);
            video.removeAttribute('src');
            try {
                video.load();
            } catch (e) {}
            URL.revokeObjectURL(url);
            if (err) reject(err);
            else resolve();
        };
        const timeout = setTimeout(() => finish(new Error('That video took too long to open.')), 10000);
        video.muted = true;
        video.preload = 'metadata';
        video.addEventListener('loadedmetadata', () => {
            if (!video.videoWidth || !video.videoHeight) finish(new Error('That video has no picture Spotify can show.'));
            else finish();
        });
        video.addEventListener('error', () => finish(new Error('Spotify can’t play that video. It has no H.264 or HEVC support, so use WebM (VP9 or VP8), an AV1 MP4, or an animated GIF or WebP.')));
        video.src = url;
    });
}

function probeImage(file: File): Promise<void> {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            if (!img.naturalWidth || !img.naturalHeight) reject(new Error('That image is empty.'));
            else resolve();
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('Spotify can’t open that image.'));
        };
        img.src = url;
    });
}

export async function setCustomCanvas(track: { id: string; title: string; artist: string }, file: File): Promise<void> {
    if (!TRACK_ID_RE.test(track.id)) throw new Error('Canvases can only be set on Spotify songs.');
    const kind = kindOf(file);
    if (!kind) throw new Error('Pick a video (WebM, or AV1 MP4) or an image (PNG, JPG, GIF, WebP).');
    const limit = kind === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
    if (file.size > limit) throw new Error(`That file is over ${Math.round(limit / 1024 / 1024)} MB.`);
    if (kind === 'video') await probeVideo(file);
    else await probeImage(file);

    const record: StoredCanvas = { blob: file.slice(0, file.size, file.type), kind };
    try {
        await withStore('readwrite', store => store.put(record, track.id));
    } catch (e) {
        throw new Error('Couldn’t save the canvas on this device. Your disk may be full.');
    }
    forgetUrl(track.id);
    index[track.id] = {
        id: track.id,
        title: track.title,
        artist: track.artist,
        name: file.name || (kind === 'video' ? 'Video' : 'Image'),
        kind,
        size: file.size,
        added: Date.now(),
    };
    saveIndex();
    if (mountedId === track.id) unmount();
    emit();
    tick();
}

export async function removeCustomCanvas(id: string): Promise<void> {
    if (!index[id]) return;
    delete index[id];
    saveIndex();
    if (mountedId === id) unmount();
    forgetUrl(id);
    emit();
    try {
        await withStore('readwrite', store => store.delete(id));
    } catch (e) {}
}

export async function clearCustomCanvases(): Promise<void> {
    const ids = Object.keys(index);
    index = {};
    saveIndex();
    unmount();
    ids.forEach(forgetUrl);
    emit();
    try {
        await withStore('readwrite', store => store.clear());
    } catch (e) {}
}

export async function pruneCustomCanvases(): Promise<void> {
    try {
        const keys = await withStore<IDBValidKey[]>('readonly', store => store.getAllKeys());
        const stale = (keys || []).map(String).filter(k => !index[k]);
        if (stale.length) await withStore('readwrite', store => {
            stale.forEach(k => store.delete(k));
        });
    } catch (e) {}
}

export function customCanvases(): CanvasEntry[] {
    return Object.values(index).sort((a, b) => b.added - a.added);
}

export function customCanvasFor(id: string | null): CanvasEntry | null {
    return id ? index[id] || null : null;
}

export function customCanvasesEnabled(): boolean {
    return enabled;
}

export function setCustomCanvasesEnabled(next: boolean): void {
    if (enabled === next) return;
    enabled = next;
    storage.set(ENABLED_KEY, next ? 'on' : 'off');
    emit();
    tick();
}

export function customCanvasPreferred(): boolean {
    return preferCustom;
}

export function setCustomCanvasPreferred(next: boolean): void {
    if (preferCustom === next) return;
    preferCustom = next;
    storage.set(PREFER_KEY, next ? 'on' : 'off');
    emit();
    tick();
}

export function canvasTrack(): { id: string; title: string; artist: string; spotifyCanvas: boolean } | null {
    try {
        const data = (Spicetify.Player as any).data;
        const item = data?.item || data?.track;
        const uri: string = item?.uri || '';
        if (!uri.startsWith('spotify:track:')) return null;
        const id = uri.split(':').pop() || '';
        if (!TRACK_ID_RE.test(id)) return null;
        const artists = Array.isArray(item?.artists) ? item.artists.map((a: any) => a?.name).filter(Boolean).join(', ') : '';
        const meta = item?.metadata || {};
        return {
            id,
            title: String(item?.name || meta.title || '').trim().slice(0, 200),
            artist: String(artists || meta.artist_name || '').trim().slice(0, 200),
            spotifyCanvas: !!(meta['canvas.canvasUri'] || meta['canvas.url']),
        };
    } catch (e) {
        return null;
    }
}

function mainPage(): HTMLElement | null {
    const pages = document.querySelectorAll<HTMLElement>('#SpicyLyricsPage');
    for (const page of Array.from(pages)) {
        if (!page.closest('#SpicyLyricsNPVCard, .spicy-pip-wrapper')) return page;
    }
    return null;
}

function wantedId(page: HTMLElement | null): string {
    if (!page || !enabled || !themeState.isEnabled) return '';
    if (page.classList.contains('CardMode') || page.classList.contains('st-mv-active')) return '';
    const track = canvasTrack();
    if (!track || !index[track.id]) return '';
    if (track.spotifyCanvas && !preferCustom) return '';
    return track.id;
}

function stageFrame(page: HTMLElement): HTMLElement | null {
    return page.querySelector<HTMLElement>('.ContentBox > .CanvasStage > .CanvasStageFrame');
}

function buildLayer(kind: CanvasKind, url: string): HTMLElement {
    const box = document.createElement('div');
    box.className = `CanvasLayer Current ${LAYER_CLASS}`;
    box.dataset.source = 'custom';
    if (kind === 'video') {
        const video = document.createElement('video');
        video.muted = true;
        video.defaultMuted = true;
        video.loop = true;
        video.autoplay = true;
        video.playsInline = true;
        video.setAttribute('playsinline', '');
        video.disablePictureInPicture = true;
        video.setAttribute('disableremoteplayback', '');
        video.preload = 'auto';
        video.src = url;
        box.appendChild(video);
        try {
            video.play().catch(() => {});
        } catch (e) {}
    } else {
        const img = document.createElement('img');
        img.alt = '';
        img.decoding = 'async';
        img.draggable = false;
        img.src = url;
        box.appendChild(img);
    }
    return box;
}

function drawAmbient(): void {
    if (!ambient || !layer || document.hidden) return;
    const source = layer.querySelector<HTMLVideoElement | HTMLImageElement>('video, img');
    if (!source) return;
    const sw = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
    const sh = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
    if (!sw || !sh) return;
    if (source instanceof HTMLVideoElement && source.readyState < 2) return;
    const ctx = ambient.getContext('2d');
    if (!ctx) return;
    const scale = Math.max(AMBIENT_W / sw, AMBIENT_H / sh);
    const dw = sw * scale;
    const dh = sh * scale;
    try {
        ctx.filter = 'blur(2px)';
        ctx.drawImage(source, (AMBIENT_W - dw) / 2 - 4, (AMBIENT_H - dh) / 2 - 4, dw + 8, dh + 8);
    } catch (e) {}
}

function mountAmbient(page: HTMLElement): void {
    const box = page.querySelector<HTMLElement>('.ContentBox');
    const stage = box?.querySelector<HTMLElement>(':scope > .CanvasStage');
    if (!box || !stage) return;
    if (!ambient) {
        ambient = document.createElement('canvas');
        ambient.className = AMBIENT_CLASS;
        ambient.width = AMBIENT_W;
        ambient.height = AMBIENT_H;
    }
    if (ambient.nextElementSibling !== stage) box.insertBefore(ambient, stage);
    if (!ambientTimer) ambientTimer = setInterval(drawAmbient, AMBIENT_MS);
    drawAmbient();
}

function unmountAmbient(): void {
    if (ambientTimer) {
        clearInterval(ambientTimer);
        ambientTimer = null;
    }
    ambient?.remove();
    ambient = null;
    document.querySelectorAll(`.${AMBIENT_CLASS}`).forEach(el => el.remove());
}

function holdImmersive(page: HTMLElement): void {
    if (!page.classList.contains(IMMERSIVE_CLASS)) page.classList.add(IMMERSIVE_CLASS, OWNED_CLASS);
    page.classList.add(CUSTOM_CANVAS_CLASS);
    if (classObserver) return;
    classObserver = new MutationObserver(() => {
        if (mountedPage !== page || !layer) return;
        if (!page.classList.contains(CUSTOM_CANVAS_CLASS)) page.classList.add(CUSTOM_CANVAS_CLASS);
        if (!page.classList.contains(IMMERSIVE_CLASS)) page.classList.add(IMMERSIVE_CLASS, OWNED_CLASS);
    });
    classObserver.observe(page, { attributes: true, attributeFilter: ['class'] });
}

function unmount(): void {
    loadToken++;
    classObserver?.disconnect();
    classObserver = null;
    const page = mountedPage;
    if (layer) {
        layer.querySelector('video')?.removeAttribute('src');
        layer.remove();
    }
    layer = null;
    unmountAmbient();
    mountedId = '';
    mountedPage = null;
    if (page) {
        page.classList.remove(CUSTOM_CANVAS_CLASS);
        if (page.classList.contains(OWNED_CLASS)) {
            page.classList.remove(OWNED_CLASS);
            if (!slCanvasPlaying(page)) page.classList.remove(IMMERSIVE_CLASS);
        }
    }
    document.querySelectorAll(`.${LAYER_CLASS}`).forEach(el => el.remove());
}

function slCanvasPlaying(page: HTMLElement): boolean {
    const videos = page.querySelectorAll<HTMLVideoElement>(`.ContentBox > .CanvasStage .CanvasLayer:not(.${LAYER_CLASS}) > video`);
    return Array.from(videos).some(v => !!v.currentSrc && !v.paused && v.readyState >= 2);
}

function mount(page: HTMLElement, id: string): void {
    const entry = index[id];
    if (!entry) return;
    mountedPage = page;
    mountedId = id;
    const token = ++loadToken;
    canvasUrl(id).then(url => {
        if (token !== loadToken) return;
        if (!url) {
            mountedId = '';
            return;
        }
        const frame = stageFrame(page);
        if (!frame || !page.isConnected) {
            mountedId = '';
            return;
        }
        layer = buildLayer(entry.kind, url);
        frame.appendChild(layer);
        const media = layer.querySelector('video, img');
        media?.addEventListener(media instanceof HTMLVideoElement ? 'loadeddata' : 'load', drawAmbient);
        mountAmbient(page);
        holdImmersive(page);
    });
}

function tick(): void {
    const page = mainPage();
    const id = wantedId(page);
    if (!id) {
        if (mountedId || layer) unmount();
        return;
    }
    if (mountedId === id && mountedPage === page) {
        if (layer && (!layer.isConnected || layer.parentElement !== stageFrame(page!))) {
            const frame = stageFrame(page!);
            if (frame) frame.appendChild(layer);
            else unmount();
        }
        if (layer) {
            mountAmbient(page!);
            holdImmersive(page!);
        }
        const video = layer?.querySelector('video');
        if (video && video.paused && !document.hidden) {
            try {
                video.play().catch(() => {});
            } catch (e) {}
        }
        return;
    }
    unmount();
    mount(page!, id);
}

export function customCanvasShowing(): boolean {
    return !!layer && !!mountedPage && mountedPage.classList.contains(CUSTOM_CANVAS_CLASS);
}

export function startCustomCanvas(): void {
    if (!songHooked) {
        try {
            Spicetify.Player.addEventListener('songchange', () => tick());
            songHooked = true;
        } catch (e) {}
    }
    if (!timer) timer = setInterval(tick, TICK_MS);
    tick();
}

export function stopCustomCanvas(): void {
    if (timer) {
        clearInterval(timer);
        timer = null;
    }
    unmount();
}

export function refreshCustomCanvas(): void {
    tick();
}

export function customCanvasCSS(): string {
    const page = `#SpicyLyricsPage#SpicyLyricsPage.${CUSTOM_CANVAS_CLASS}`;
    return `
${page} .ContentBox > .CanvasStage .CanvasStageFrame > .CanvasLayer:not(.${LAYER_CLASS}) {
    opacity: 0 !important;
}
${page} .ContentBox > .CanvasStage .CanvasStageFrame > .${LAYER_CLASS} {
    z-index: 1;
    opacity: 1;
    animation: st-cc-in var(--CanvasFade, 0.6s) var(--CanvasEaseOut, ease) both;
}
${page} .ContentBox > .CanvasStage .CanvasStageFrame > .${LAYER_CLASS} > img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: 50% 40%;
}
${page} .ContentBox > .CanvasAmbient {
    opacity: 0 !important;
}
#SpicyLyricsPage .ContentBox > canvas.${AMBIENT_CLASS} {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    opacity: 0;
    transition: opacity var(--CanvasFade, 0.6s) var(--CanvasEaseOut, ease);
}
${page}.CanvasImmersive .ContentBox > canvas.${AMBIENT_CLASS} {
    opacity: 1;
}
@keyframes st-cc-in {
    from { opacity: 0; }
    to { opacity: 1; }
}
`;
}
