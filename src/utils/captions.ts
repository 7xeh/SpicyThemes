import { themeState } from './state';
import { storage } from './storage';
import { videoShowing } from './musicVideo';
import { collectLineSlots, lineUnits, inInstrumentalBreak, LineUnit, injectThemeStyles, startLineTagLoop } from './themeEngine';

export const CAPTION_PAGE_CLASS = 'st-cap-on';
export const CAPTION_ATTR = 'data-st-cap';

const GLIDE_MS = 110;
const NPV_OR_PIP = '#SpicyLyricsNPVCard, .spicy-pip-wrapper';
const FX_VARS = ['--st-cap-o', '--st-cap-f', '--st-cap-s', '--st-cap-clip'];

type Offset = { dx: number; dy: number };
type Motion = { start: number; dir: number; em: number };
type Leaving = Motion & { until: number; top: number; dx: number };
type Fx = { o: number; x: number; y: number; s: number; b: number; reveal: number };

const REST: Fx = { o: 1, x: 0, y: 0, s: 1, b: 0, reveal: 1 };

const applied = new Map<HTMLElement, Offset>();
const shownTop = new Map<HTMLElement, number>();
const entering = new Map<HTMLElement, Motion>();
const leaving = new Map<HTMLElement, Leaving>();
const fxApplied = new Map<HTMLElement, string>();
let current = new Set<HTMLElement>();
let activePage: HTMLElement | null = null;
let lastTick = 0;

const BROWSE_IDLE_MS = 3000;
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);
let browseUntil = 0;
let browsePage: HTMLElement | null = null;

function markBrowse(): void {
    browseUntil = performance.now() + BROWSE_IDLE_MS;
}

function onBrowseWheel(e: WheelEvent): void {
    if (e.ctrlKey || !e.deltaY) return;
    if (!(e.target as Element | null)?.closest?.('.LyricsContainer')) return;
    markBrowse();
}

function onBrowseTouch(e: TouchEvent): void {
    if ((e.target as Element | null)?.closest?.('.LyricsContainer')) markBrowse();
}

function onBrowseKey(e: KeyboardEvent): void {
    if (!SCROLL_KEYS.has(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as Element | null;
    if (target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    if (target?.closest?.('.LyricsContainer')) markBrowse();
}

function onBrowseClick(e: MouseEvent): void {
    if ((e.target as Element | null)?.closest?.('.ScrollToActive')) browseUntil = 0;
}

function hookBrowse(page: HTMLElement): void {
    if (browsePage === page) return;
    unhookBrowse();
    browsePage = page;
    page.addEventListener('wheel', onBrowseWheel, { capture: true, passive: true });
    page.addEventListener('touchmove', onBrowseTouch, { capture: true, passive: true });
    page.addEventListener('keydown', onBrowseKey, true);
    page.addEventListener('click', onBrowseClick, true);
}

function unhookBrowse(): void {
    if (!browsePage) return;
    browsePage.removeEventListener('wheel', onBrowseWheel, true);
    browsePage.removeEventListener('touchmove', onBrowseTouch, true);
    browsePage.removeEventListener('keydown', onBrowseKey, true);
    browsePage.removeEventListener('click', onBrowseClick, true);
    browsePage = null;
    browseUntil = 0;
}

function enterMs(): number {
    const t = themeState.activeTheme;
    if (t.captionAnimation === 'none') return 0;
    return Math.round(Math.min(Math.max(t.captionAnimMs, 0), 1500));
}

function exitMs(): number {
    const ms = enterMs();
    const style = themeState.activeTheme.captionAnimation;
    if (style === 'fade' || style === 'type') return Math.round(Math.min(ms * 0.4, 180));
    return Math.round(ms * 0.55);
}

const VIDEO_PREF_KEY = 'caption-video';
const BUTTON_ID = 'STCaptionToggle';
const VARIANT_ID = 'STVideoVariants';
const ICON = '<svg class="NoFill" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"></rect><path d="M10.5 10.2a2.2 2.2 0 1 0 0 3.6M17 10.2a2.2 2.2 0 1 0 0 3.6"></path></svg>';

let videoPref: boolean | null = readVideoPref();

function readVideoPref(): boolean | null {
    const raw = storage.get(VIDEO_PREF_KEY);
    return raw === 'on' ? true : raw === 'off' ? false : null;
}

function themeCaptions(): boolean {
    const t = themeState.activeTheme;
    return themeState.isEnabled && !!t.lyricsStylingEnabled && !!t.captionModeEnabled;
}

export function captionVideoOverride(): boolean | null {
    return videoPref;
}

export function captionsPossible(): boolean {
    return themeState.isEnabled && (themeCaptions() || videoPref === true);
}

export function captionsWanted(): boolean {
    if (!themeState.isEnabled) return false;
    if (videoPref !== null && videoShowing()) return videoPref;
    return themeCaptions();
}

function buttonLabel(on: boolean): string {
    return on ? 'Show the lyrics wall' : 'Show lyrics as captions';
}

function paintButton(button: HTMLElement, on: boolean): void {
    const state = on ? 'on' : 'off';
    if (button.dataset.stState === state) return;
    button.dataset.stState = state;
    button.classList.toggle('active', on);
    button.setAttribute('aria-pressed', String(on));
    const label = buttonLabel(on);
    button.setAttribute('aria-label', label);
    (button as any)._tippy?.setContent(label);
}

function retire(button: HTMLElement): void {
    try {
        (button as any)._tippy?.destroy();
    } catch (e) {}
    button.remove();
}

export function syncCaptionButton(): void {
    const existing = document.getElementById(BUTTON_ID);
    const controls = document.querySelector<HTMLElement>('#SpicyLyricsPage:not(.CardMode) .ViewControls');
    const anchor = controls && (controls.querySelector<HTMLElement>(`#${VARIANT_ID}`) || controls.querySelector<HTMLElement>('#ThemeToggle'));
    if (!themeState.isEnabled || !controls || !anchor || !videoShowing()) {
        if (existing) retire(existing);
        return;
    }
    let button = existing;
    if (!button) {
        button = document.createElement('button');
        button.id = BUTTON_ID;
        button.className = 'ViewControl ViewToggle';
        button.innerHTML = ICON;
        if (typeof Spicetify !== 'undefined' && Spicetify.Tippy) {
            Spicetify.Tippy(button, { ...Spicetify.TippyProps, content: buttonLabel(captionsWanted()) });
        }
        button.addEventListener('click', (e) => {
            e.stopPropagation();
            (e.currentTarget as any)?._tippy?.hide();
            setCaptionVideoOverride(!captionsWanted());
        });
    }
    if (anchor.nextElementSibling !== button) anchor.after(button);
    paintButton(button, captionsWanted());
}

export function setCaptionVideoOverride(on: boolean): void {
    videoPref = on;
    storage.set(VIDEO_PREF_KEY, on ? 'on' : 'off');
    injectThemeStyles();
    startLineTagLoop();
    syncCaptionButton();
}

export function captionsHideNowBar(): boolean {
    return captionsWanted() && !!themeState.activeTheme.captionHideNowBar;
}

function easeOut(p: number): number {
    return p >= 1 ? 1 : 1 - Math.pow(2, -10 * p);
}

function easeIn(p: number): number {
    return p * p;
}

function enterFx(style: string, p: number, dir: number): Fx {
    const e = easeOut(p);
    const k = 1 - e;
    switch (style) {
        case 'fade': return { ...REST, o: e };
        case 'dash': return { ...REST, o: Math.min(1, easeOut(p / 0.55)), x: -1.8 * k * dir, b: 6 * k };
        case 'rise': return { ...REST, o: e, y: 0.7 * k };
        case 'drop': return { ...REST, o: e, y: -0.7 * k };
        case 'zoom': return { ...REST, o: e, s: 0.82 + 0.18 * e };
        case 'blur': return { ...REST, o: e, b: 14 * k };
        case 'type': return { ...REST, reveal: e };
        default: return REST;
    }
}

function exitFx(style: string, p: number, dir: number): Fx {
    const q = easeIn(p);
    const o = 1 - Math.min(1, easeOut(p * 1.8));
    switch (style) {
        case 'dash': return { ...REST, o, x: 1.8 * q * dir, b: 6 * q };
        case 'rise': return { ...REST, o, y: -0.45 * q };
        case 'drop': return { ...REST, o, y: 0.45 * q };
        case 'zoom': return { ...REST, o, s: 1 + 0.1 * q };
        case 'blur': return { ...REST, o, b: 14 * q };
        default: return { ...REST, o };
    }
}

function motionFor(el: HTMLElement, now: number): Motion {
    const line = el.querySelector<HTMLElement>(':scope > .line') || el;
    const em = parseFloat(getComputedStyle(line).fontSize) || 32;
    return { start: now, dir: line.classList.contains('rtl') ? -1 : 1, em };
}

function applyFx(el: HTMLElement, fx: Fx, dir: number): void {
    const vars: Array<[string, string]> = [];
    if (fx.o < 1) vars.push(['--st-cap-o', fx.o.toFixed(3)]);
    if (fx.b > 0.05) vars.push(['--st-cap-f', `blur(${fx.b.toFixed(2)}px)`]);
    if (fx.s !== 1) vars.push(['--st-cap-s', fx.s.toFixed(4)]);
    if (fx.reveal < 1) {
        const hide = ((1 - fx.reveal) * 100).toFixed(2);
        vars.push(['--st-cap-clip', dir < 0 ? `inset(-1em -1em -1em ${hide}%)` : `inset(-1em ${hide}% -1em -1em)`]);
    }
    const key = vars.map(v => v.join(':')).join(';');
    if (fxApplied.get(el) === key) return;
    fxApplied.set(el, key);
    FX_VARS.forEach(name => {
        const hit = vars.find(v => v[0] === name);
        if (hit) el.style.setProperty(name, hit[1]);
        else el.style.removeProperty(name);
    });
}

function captionPage(): HTMLElement | null {
    const pages = document.querySelectorAll<HTMLElement>('#SpicyLyricsPage');
    for (const page of Array.from(pages)) {
        if (!page.closest(NPV_OR_PIP)) return page;
    }
    return null;
}

function syncedScroll(page: HTMLElement): HTMLElement | null {
    if (page.querySelector('.ContentBox.LyricsHidden')) return null;
    const scroll = page.querySelector<HTMLElement>('.LyricsContainer .SpicyLyricsScrollContainer');
    if (!scroll) return null;
    const type = scroll.getAttribute('data-lyrics-type');
    if (!type || type === 'Static') return null;
    if (scroll.querySelector('.line.static')) return null;
    return scroll;
}

const CAPTION_OBSTACLES = '.ContentBox > .ViewControls, .ContentBox > .NextUp.Shown';
const OBSTACLE_GAP = 28;

function clearOfObstacles(page: HTMLElement, anchor: DOMRect, rects: DOMRect[], top: number, height: number): number {
    const left = Math.min(...rects.map(r => r.left));
    const right = Math.max(...rects.map(r => r.right));
    const mid = anchor.top + anchor.height / 2;
    let floor = Infinity;
    let ceiling = -Infinity;
    page.querySelectorAll<HTMLElement>(CAPTION_OBSTACLES).forEach(el => {
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1 || r.right <= left || r.left >= right) return;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return;
        if (r.top >= mid) floor = Math.min(floor, r.top - OBSTACLE_GAP);
        else if (r.bottom <= mid) ceiling = Math.max(ceiling, r.bottom + OBSTACLE_GAP);
    });
    let next = top;
    if (next + height > floor) next = floor - height;
    if (next < ceiling) next = ceiling;
    return next;
}

function setOffset(el: HTMLElement, dx: number, dy: number): void {
    const prev = applied.get(el);
    const rx = Math.round(dx * 10) / 10;
    const ry = Math.round(dy * 10) / 10;
    if (prev && prev.dx === rx && prev.dy === ry) return;
    applied.set(el, { dx: rx, dy: ry });
    el.style.setProperty('translate', `${rx}px ${ry}px`, 'important');
}

function release(el: HTMLElement): void {
    applied.delete(el);
    shownTop.delete(el);
    leaving.delete(el);
    entering.delete(el);
    fxApplied.delete(el);
    el.style.removeProperty('translate');
    FX_VARS.forEach(name => el.style.removeProperty(name));
    el.removeAttribute(CAPTION_ATTR);
}

function naturalTop(el: HTMLElement, rect: DOMRect): number {
    return rect.top - (applied.get(el)?.dy || 0);
}

function naturalCenterX(el: HTMLElement, rect: DOMRect): number {
    return rect.left - (applied.get(el)?.dx || 0) + rect.width / 2;
}

function pickShown(units: LineUnit[], lines: number): Array<[HTMLElement, string]> {
    const order = units.filter(u => !u.musical);
    let lo = -1;
    let hi = -1;
    order.forEach((u, r) => {
        if (!u.active) return;
        if (lo < 0) lo = r;
        hi = r;
    });
    if (lo < 0) {
        if (inInstrumentalBreak(units)) return [];
        let lastSung = -1;
        order.forEach((u, r) => {
            if (u.sung) lastSung = r;
        });
        if (lastSung < 0) return [];
        lo = hi = lastSung;
    }
    const out: Array<[HTMLElement, string]> = [];
    for (let r = Math.max(0, lo - (lines - 1)); r <= hi; r++) {
        const tag = r < lo ? String(r - lo) : '0';
        order[r].slots.forEach(el => out.push([el, tag]));
    }
    return out;
}

function songFinished(units: LineUnit[]): boolean {
    const order = units.filter(u => !u.musical);
    if (!order.length || units.some(u => u.active)) return false;
    if (order.some(u => u.notSung)) return false;
    const last = order[order.length - 1];
    if (!last.sung) return false;
    const tail = last.slots[last.slots.length - 1];
    const list = tail.parentElement;
    if (!list) return false;
    const listBottom = list.getBoundingClientRect().bottom;
    const tailBottom = tail.getBoundingClientRect().bottom - (applied.get(tail)?.dy || 0);
    return tailBottom >= listBottom - 4;
}

function creditsIn(page: HTMLElement, scroll: HTMLElement): HTMLElement | null {
    return scroll.querySelector<HTMLElement>(':scope > .SongCredits')
        || page.querySelector<HTMLElement>('.LyricsContainer .LyricsPinnedCredits');
}

function clearAll(): void {
    const all = new Set<HTMLElement>([...applied.keys(), ...leaving.keys(), ...shownTop.keys(), ...entering.keys(), ...current]);
    all.forEach(release);
    document.querySelectorAll<HTMLElement>(`[${CAPTION_ATTR}]`).forEach(release);
    current = new Set();
    applied.clear();
    shownTop.clear();
    leaving.clear();
    entering.clear();
    fxApplied.clear();
    document.querySelectorAll(`.${CAPTION_PAGE_CLASS}`).forEach(el => el.classList.remove(CAPTION_PAGE_CLASS));
    activePage = null;
}

export function refreshCaptions(possible: boolean): void {
    const on = possible && captionsWanted();
    const page = on ? captionPage() : null;
    const scroll = page ? syncedScroll(page) : null;
    if (!page || !scroll) {
        if (activePage || current.size || leaving.size) clearAll();
        if (!page) unhookBrowse();
        return;
    }
    hookBrowse(page);
    if (performance.now() < browseUntil) {
        if (activePage || current.size || leaving.size) clearAll();
        return;
    }
    if (activePage !== page) {
        clearAll();
        activePage = page;
    }
    if (!page.classList.contains(CAPTION_PAGE_CLASS)) page.classList.add(CAPTION_PAGE_CLASS);

    const t = themeState.activeTheme;
    const style = t.captionAnimation;
    const inMs = enterMs();
    const outMs = exitMs();
    const now = performance.now();
    const dt = lastTick ? Math.min(now - lastTick, 100) : 16;
    lastTick = now;
    const glide = 1 - Math.exp(-dt / GLIDE_MS);

    const lines = Math.min(Math.max(Math.round(t.captionLines), 1), 3);
    const shown: Array<[HTMLElement, string]> = [];
    let finished = false;
    collectLineSlots(document).forEach(slots => {
        const first = slots.values().next().value;
        if (!first || !scroll.contains(first.wrapper)) return;
        const units = lineUnits(slots);
        if (songFinished(units)) finished = true;
        else shown.push(...pickShown(units, lines));
    });
    const credits = finished ? creditsIn(page, scroll) : null;
    if (credits && credits.getBoundingClientRect().height > 0) shown.push([credits, '0']);

    const next = new Set(shown.map(([el]) => el));

    current.forEach(el => {
        if (next.has(el) || leaving.has(el) || !el.isConnected) return;
        const top = shownTop.get(el);
        if (outMs <= 0 || top === undefined) {
            release(el);
            return;
        }
        entering.delete(el);
        leaving.set(el, { ...motionFor(el, now), until: now + outMs, top, dx: applied.get(el)?.dx || 0 });
        el.setAttribute(CAPTION_ATTR, 'out');
    });

    const handoff = leaving.size > 0 ? Math.min(90, outMs * 0.4) : 0;

    const anchorEl = page.querySelector<HTMLElement>('.LyricsContainer .LyricsContent') || scroll;
    const anchor = anchorEl.getBoundingClientRect();
    const centerX = !page.classList.contains('NowBarStatus__Open') || page.classList.contains('st-fs-nobar');

    if (shown.length) {
        const rects = shown.map(([el]) => el.getBoundingClientRect());
        const tops = shown.map(([el], i) => naturalTop(el, rects[i]));
        const lastEl = shown[shown.length - 1][0];
        const lastPad = parseFloat(getComputedStyle(lastEl).paddingBottom) || 0;
        const stackTop = Math.min(...tops);
        const stackBottom = Math.max(...tops.map((top, i) => top + rects[i].height)) - lastPad;
        const height = stackBottom - stackTop;
        const edge = anchor.height * Math.min(Math.max(t.captionOffset, 0), 40) / 100;

        let targetTop: number;
        if (t.captionPosition === 'top') targetTop = anchor.top + edge;
        else if (t.captionPosition === 'center') targetTop = anchor.top + (anchor.height - height) / 2;
        else targetTop = anchor.bottom - edge - height;
        targetTop = clearOfObstacles(page, anchor, rects, targetTop, height);

        shown.forEach(([el, tag], i) => {
            const wasLeaving = leaving.has(el);
            if (wasLeaving) leaving.delete(el);
            const fresh = !current.has(el) || wasLeaving;
            if (el.getAttribute(CAPTION_ATTR) !== tag) el.setAttribute(CAPTION_ATTR, tag);
            if (fresh && inMs > 0) entering.set(el, motionFor(el, tag === '0' ? now + handoff : now));

            const desired = targetTop + (tops[i] - stackTop);
            const prev = shownTop.get(el);
            const top = fresh || prev === undefined ? desired : prev + (desired - prev) * glide;
            shownTop.set(el, top);

            const dx = centerX ? anchor.left + anchor.width / 2 - naturalCenterX(el, rects[i]) : 0;
            const motion = entering.get(el);
            let fx = REST;
            if (motion) {
                const p = (now - motion.start) / inMs;
                if (p >= 1) entering.delete(el);
                else fx = enterFx(style, Math.max(0, p), motion.dir);
            }
            const em = motion ? motion.em : 0;
            setOffset(el, dx + fx.x * em, top - tops[i] + fx.y * em);
            applyFx(el, fx, motion ? motion.dir : 1);
        });
    }

    leaving.forEach((info, el) => {
        if (!el.isConnected || now >= info.until) {
            release(el);
            return;
        }
        const fx = exitFx(style, (now - info.start) / (info.until - info.start), info.dir);
        const rect = el.getBoundingClientRect();
        setOffset(el, info.dx + fx.x * info.em, info.top - naturalTop(el, rect) + fx.y * info.em);
        applyFx(el, fx, info.dir);
    });

    applied.forEach((_, el) => {
        if (!next.has(el) && !leaving.has(el)) release(el);
    });

    current = next;
}
