import { themeState } from './state';
import { acquireEqAudio, releaseEqAudio, eqSnapshot } from './eqAudio';
import { coverUrl, rgbToHsl, hslToRgb, Rgb } from './coverPalette';

export const COVER_VIZ_ID = 'spicy-themes-coverviz';

const AUDIO_KEY = 'cover-visualizer';
const RESCAN_MS = 400;
const SAMPLE = 32;
const NOISE_RATE = 11;
const SPIN_REVS = 0.06;
const GAP = 3;
const CLEARANCE = 6;
const TEXT_OBSTACLES = '.LyricsContainer [data-index] > .line, .LyricsContainer .SongCredits, .LyricsContainer .LyricsPinnedCredits, .LyricsContainer .NextUp';
const OBSTACLES = '.NowBar .Header .Metadata, .NowBar .st-eq, .NowBar .Timeline, .NowBar .PlaybackControls, .NowBar .VolumeControl, .NowBar .Heart';

type Box = { l: number; t: number; r: number; b: number };

type Frame = { x: number; y: number; w: number; h: number; r: number; alpha: number };

let rafId: number | null = null;
let acquired = false;
let canvas: HTMLCanvasElement | null = null;
let page: HTMLElement | null = null;
let cover: HTMLElement | null = null;
let lastScan = 0;
let lastTick = 0;
let rotation = 0;
let lastKey = '';
let obstacleEls: HTMLElement[] = [];
const room = [1, 1, 1, 1];

let edgePixels: Uint8ClampedArray | null = null;
let edgeUrl = '';
let loadingUrl = '';
let colorCache: string[] = [];
let colorKey = '';

function wanted(): boolean {
    return themeState.isEnabled && !!themeState.activeTheme.coverVizEnabled;
}

function clampNum(v: number, lo: number, hi: number): number {
    return Math.min(Math.max(v, lo), hi);
}

function hash(i: number, slot: number): number {
    const x = Math.sin(i * 127.1 + slot * 311.7) * 43758.5453;
    return x - Math.floor(x);
}

function findPage(): HTMLElement | null {
    const pages = Array.from(document.querySelectorAll<HTMLElement>('#SpicyLyricsPage'));
    return pages.find(p => !p.closest('#SpicyLyricsNPVCard, .spicy-pip-wrapper') && !p.classList.contains('CardMode')) || null;
}

function rescan(now: number): void {
    if (now - lastScan < RESCAN_MS && page && page.isConnected && cover && cover.isConnected) return;
    lastScan = now;
    page = findPage();
    cover = page ? page.querySelector<HTMLElement>('.ContentBox .NowBar .MediaBox .MediaImageContainer') : null;
    if (page && (!canvas || canvas.parentElement !== page)) {
        canvas?.remove();
        canvas = document.createElement('canvas');
        canvas.id = COVER_VIZ_ID;
        canvas.setAttribute('aria-hidden', 'true');
        page.appendChild(canvas);
        lastKey = '';
    }
    if (!page && canvas) {
        canvas.remove();
        canvas = null;
    }
    const box = cover ? cover.closest('.MediaBox') : null;
    obstacleEls = page && box
        ? Array.from(page.querySelectorAll<HTMLElement>(OBSTACLES)).filter(el => !box.contains(el) && !el.contains(box) && visibleOpacity(el, page!) > 0.05)
        : [];
    const lyrics = page ? page.querySelector<HTMLElement>('.LyricsContainer') : null;
    if (page && cover && lyrics && visibleOpacity(lyrics, page) > 0.05) {
        const cr = cover.getBoundingClientRect();
        const reach = Math.min(cr.width, cr.height) * 0.16 * clampNum(themeState.activeTheme.coverVizSize, 0.3, 1.5) + GAP + CLEARANCE + 4;
        page.querySelectorAll<HTMLElement>(TEXT_OBSTACLES).forEach(el => {
            const r = el.getBoundingClientRect();
            if (r.width < 1 || r.height < 1) return;
            if (r.right < cr.left - reach || r.left > cr.right + reach || r.bottom < cr.top - reach || r.top > cr.bottom + reach) return;
            if (visibleOpacity(el, lyrics) < 0.05) return;
            obstacleEls.push(el);
        });
    }
    loadEdges();
}

function obstacleBoxes(pr: DOMRect, ox: number, oy: number): Box[] {
    const out: Box[] = [];
    obstacleEls.forEach(el => {
        if (!el.isConnected) return;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) return;
        out.push({
            l: r.left - pr.left - ox - CLEARANCE,
            t: r.top - pr.top - oy - CLEARANCE,
            r: r.right - pr.left - ox + CLEARANCE,
            b: r.bottom - pr.top - oy + CLEARANCE,
        });
    });
    return out;
}

function clipRay(x: number, y: number, nx: number, ny: number, len: number, boxes: Box[]): number {
    let out = len;
    for (const b of boxes) {
        if (x >= b.l && x <= b.r && y >= b.t && y <= b.b) continue;
        let t0 = -Infinity;
        let t1 = Infinity;
        if (Math.abs(nx) < 1e-6) {
            if (x < b.l || x > b.r) continue;
        } else {
            const a = (b.l - x) / nx;
            const c = (b.r - x) / nx;
            t0 = Math.max(t0, Math.min(a, c));
            t1 = Math.min(t1, Math.max(a, c));
        }
        if (Math.abs(ny) < 1e-6) {
            if (y < b.t || y > b.b) continue;
        } else {
            const a = (b.t - y) / ny;
            const c = (b.b - y) / ny;
            t0 = Math.max(t0, Math.min(a, c));
            t1 = Math.min(t1, Math.max(a, c));
        }
        if (t1 < 0 || t0 > t1 || t0 > out) continue;
        out = Math.max(0, t0);
    }
    return out;
}

function loadEdges(): void {
    if (themeState.activeTheme.coverVizColorMode !== 'cover') return;
    const url = coverUrl();
    if (!url || url === edgeUrl || url === loadingUrl) return;
    loadingUrl = url;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = url;
    img.decode().then(() => {
        if (loadingUrl !== url) return;
        loadingUrl = '';
        const off = document.createElement('canvas');
        off.width = SAMPLE;
        off.height = SAMPLE;
        const ctx = off.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, SAMPLE, SAMPLE);
        edgePixels = ctx.getImageData(0, 0, SAMPLE, SAMPLE).data;
        edgeUrl = url;
        colorKey = '';
    }).catch(() => {
        if (loadingUrl === url) loadingUrl = '';
    });
}

function visibleOpacity(el: HTMLElement, stop: HTMLElement): number {
    let alpha = 1;
    for (let node: HTMLElement | null = el; node && node !== stop; node = node.parentElement) {
        const cs = getComputedStyle(node);
        if (cs.display === 'none' || cs.visibility === 'hidden') return 0;
        alpha *= parseFloat(cs.opacity) || 0;
        if (alpha < 0.02) return 0;
    }
    return alpha;
}

function measure(): Frame | null {
    if (!page || !cover) return null;
    const pr = page.getBoundingClientRect();
    const cr = cover.getBoundingClientRect();
    if (cr.width < 24 || cr.height < 24) return null;
    const cx = cr.left + cr.width / 2;
    const cy = cr.top + cr.height / 2;
    if (cx < pr.left || cx > pr.right || cy < pr.top || cy > pr.bottom) return null;
    const alpha = visibleOpacity(cover, page);
    if (alpha <= 0) return null;
    const raw = getComputedStyle(cover).borderTopLeftRadius || '0';
    const side = Math.min(cr.width, cr.height);
    const r = raw.endsWith('%') ? side * parseFloat(raw) / 100 : parseFloat(raw) || 0;
    return { x: cr.left - pr.left, y: cr.top - pr.top, w: cr.width, h: cr.height, r: clampNum(r, 0, side / 2), alpha };
}

function perimeterPoint(f: Frame, s: number): { x: number; y: number; nx: number; ny: number } {
    const { w, h, r } = f;
    const sw = w - 2 * r;
    const sh = h - 2 * r;
    const arc = (Math.PI / 2) * r;
    const segs = [sw, arc, sh, arc, sw, arc, sh, arc];
    const total = segs.reduce((a, b) => a + b, 0);
    let d = (((s % 1) + 1) % 1) * total;
    let k = 0;
    while (k < 7 && d > segs[k]) {
        d -= segs[k];
        k++;
    }
    const corner = (cx: number, cy: number, start: number) => {
        const a = start + (r > 0 ? d / r : 0);
        const nx = Math.cos(a);
        const ny = Math.sin(a);
        return { x: cx + nx * r, y: cy + ny * r, nx, ny };
    };
    switch (k) {
        case 0: return { x: r + d, y: 0, nx: 0, ny: -1 };
        case 1: return corner(w - r, r, -Math.PI / 2);
        case 2: return { x: w, y: r + d, nx: 1, ny: 0 };
        case 3: return corner(w - r, h - r, 0);
        case 4: return { x: w - r - d, y: h, nx: 0, ny: 1 };
        case 5: return corner(r, h - r, Math.PI / 2);
        case 6: return { x: 0, y: h - r - d, nx: -1, ny: 0 };
        default: return corner(r, r, Math.PI);
    }
}

function perimeterLength(f: Frame): number {
    return 2 * (f.w - 2 * f.r) + 2 * (f.h - 2 * f.r) + 2 * Math.PI * f.r;
}

function vivid(rgb: Rgb): string {
    const [h, s, l] = rgbToHsl(rgb);
    const [r, g, b] = hslToRgb([h, Math.min(1, s * 1.25 + 0.08), clampNum(l, 0.45, 0.74)]);
    return `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;
}

function barColors(f: Frame, count: number): string[] {
    const t = themeState.activeTheme;
    const key = `${t.coverVizColorMode}|${t.coverVizColor}|${edgeUrl}|${count}|${Math.round(f.r / Math.max(f.w, 1) * 100)}`;
    if (key === colorKey && colorCache.length === count) return colorCache;
    colorKey = key;
    if (t.coverVizColorMode !== 'cover' || !edgePixels) {
        colorCache = new Array(count).fill(t.coverVizColor || '#ffffff');
        return colorCache;
    }
    const px = edgePixels;
    colorCache = Array.from({ length: count }, (_, i) => {
        const p = perimeterPoint(f, i / count);
        const sx = clampNum(Math.round((p.x - p.nx * f.w * 0.04) / f.w * (SAMPLE - 1)), 0, SAMPLE - 1);
        const sy = clampNum(Math.round((p.y - p.ny * f.h * 0.04) / f.h * (SAMPLE - 1)), 0, SAMPLE - 1);
        let rs = 0, gs = 0, bs = 0, n = 0;
        for (let oy = -1; oy <= 1; oy++) {
            for (let ox = -1; ox <= 1; ox++) {
                const x = clampNum(sx + ox, 0, SAMPLE - 1);
                const y = clampNum(sy + oy, 0, SAMPLE - 1);
                const o = (y * SAMPLE + x) * 4;
                rs += px[o];
                gs += px[o + 1];
                bs += px[o + 2];
                n++;
            }
        }
        return vivid([rs / n / 255, gs / n / 255, bs / n / 255]);
    });
    return colorCache;
}

function bandAt(levels: readonly number[], pos: number): number {
    if (!levels.length) return 0;
    const x = clampNum(pos, 0, 1) * (levels.length - 1);
    const i = Math.floor(x);
    const fr = x - i;
    const a = levels[i] || 0;
    const b = levels[Math.min(i + 1, levels.length - 1)] || 0;
    return a + (b - a) * fr;
}

function draw(now: number, dt: number): void {
    if (!canvas) return;
    const f = measure();
    if (!f) {
        if (canvas.style.display !== 'none') canvas.style.display = 'none';
        lastKey = '';
        return;
    }
    const t = themeState.activeTheme;
    const snap = eqSnapshot();
    const size = clampNum(t.coverVizSize, 0.3, 1.5);
    const density = clampNum(t.coverVizDensity, 0, 1);
    const spin = clampNum(t.coverVizSpin, -2, 2);
    const side = Math.min(f.w, f.h);
    const maxLen = side * 0.16 * size;
    const spacing = 11 - 7 * density;
    const lineW = Math.max(1.4, spacing * 0.42);
    const pad = Math.ceil(maxLen + GAP + lineW * 2);

    if (snap.playing) rotation = (rotation + (dt / 1000) * spin * SPIN_REVS * (1 + snap.pulse * 0.6)) % 1;

    const key = `${f.x.toFixed(1)}|${f.y.toFixed(1)}|${f.w.toFixed(1)}|${f.alpha.toFixed(2)}|${rotation.toFixed(4)}|${snap.overall.toFixed(3)}|${colorKey}|${size}|${density}`;
    if (!snap.playing && key === lastKey) return;
    lastKey = key;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = f.w + pad * 2;
    const ch = f.h + pad * 2;
    const bw = Math.round(cw * dpr);
    const bh = Math.round(ch * dpr);
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;
    const st = canvas.style;
    if (st.display === 'none') st.display = '';
    const left = `${(f.x - pad).toFixed(1)}px`;
    const top = `${(f.y - pad).toFixed(1)}px`;
    if (st.left !== left) st.left = left;
    if (st.top !== top) st.top = top;
    st.width = `${cw}px`;
    st.height = `${ch}px`;
    st.opacity = f.alpha.toFixed(3);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    ctx.lineCap = 'round';
    ctx.lineWidth = lineW;

    const boxes = page ? obstacleBoxes(page.getBoundingClientRect(), f.x - pad, f.y - pad) : [];
    const count = Math.max(24, Math.round(perimeterLength(f) / spacing));
    const colors = barColors(f, count);
    const clock = (now / 1000) * NOISE_RATE;
    const slot = Math.floor(clock);
    const frac = clock - slot;
    const idle = snap.playing ? 0 : 0.35;

    const points = Array.from({ length: count }, (_, i) => perimeterPoint(f, i / count));
    const target = [1, 1, 1, 1];
    const sidesOf = (nx: number, ny: number): number[] => {
        const out: number[] = [];
        if (ny < -0.2) out.push(0);
        if (nx > 0.2) out.push(1);
        if (ny > 0.2) out.push(2);
        if (nx < -0.2) out.push(3);
        return out;
    };
    if (boxes.length) {
        points.forEach(p => {
            const free = clipRay(pad + p.x + p.nx * GAP, pad + p.y + p.ny * GAP, p.nx, p.ny, maxLen, boxes) / maxLen;
            const sides = sidesOf(p.nx, p.ny);
            if (sides.length === 1 && free < target[sides[0]]) target[sides[0]] = free;
        });
    }
    const ease = 1 - Math.exp(-dt / 140);
    for (let k = 0; k < 4; k++) {
        room[k] = target[k] < room[k] ? target[k] : room[k] + (target[k] - room[k]) * ease;
    }

    for (let i = 0; i < count; i++) {
        const s = i / count;
        const u = (s + rotation) % 1;
        const w = Math.abs(((u * 4) % 2) - 1);
        const level = bandAt(snap.levels, w);
        const nz = hash(i, slot) + (hash(i, slot + 1) - hash(i, slot)) * frac;
        const lv = Math.max(level * (0.55 + 0.45 * nz), idle * 0.08);
        const p = points[i];
        const x0 = pad + p.x + p.nx * GAP;
        const y0 = pad + p.y + p.ny * GAP;
        const scale = Math.min(1, ...sidesOf(p.nx, p.ny).map(k => room[k]));
        const len = maxLen * scale * (0.06 + 0.94 * clampNum(lv, 0, 1));
        if (len < 0.5) continue;
        ctx.strokeStyle = colors[i];
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x0 + p.nx * len, y0 + p.ny * len);
        ctx.stroke();
    }
}

function loop(now: number): void {
    rafId = null;
    if (!wanted()) {
        stopCoverVisualizer();
        return;
    }
    const dt = lastTick ? Math.min(now - lastTick, 100) : 16;
    lastTick = now;
    try {
        rescan(now);
        draw(now, dt);
    } catch (e) {}
    rafId = requestAnimationFrame(loop);
}

export function updateCoverVisualizer(): void {
    if (!wanted()) {
        stopCoverVisualizer();
        return;
    }
    if (!acquired) {
        acquireEqAudio(AUDIO_KEY);
        acquired = true;
    }
    lastScan = 0;
    colorKey = '';
    lastKey = '';
    if (rafId === null) rafId = requestAnimationFrame(loop);
}

export function stopCoverVisualizer(): void {
    if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
    }
    if (acquired) {
        releaseEqAudio(AUDIO_KEY);
        acquired = false;
    }
    canvas?.remove();
    canvas = null;
    document.querySelectorAll(`#${COVER_VIZ_ID}`).forEach(el => el.remove());
    page = null;
    cover = null;
    lastTick = 0;
    lastKey = '';
}
