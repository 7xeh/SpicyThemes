import { themeState, ThemeConfig, WordEffectTrigger, resolveWordTrigger, eqStyleMeta, eqStyleBands, parseCoverColors } from './state';
import { coverColorHex, refreshCoverPalette, registerCoverConsumer } from './coverPalette';
import { refreshSurfaceTokens } from './surface';
import { startEqAudio, stopEqAudio, refreshEqElements } from './eqAudio';
import { startMusicVideo, stopMusicVideo, refreshMusicVideoLayer, setMusicVideoCompactAllowed, MV_AUTO_COMPACT_CLASS, VideoUploader, currentVideoUploader, videoShowing, onVideoCreditChange } from './musicVideo';
import { openExternal } from './tubeAccess';
import { BG_IMAGE_LAYER_ID, BG_IMAGE_ACTIVE_CLASS, updateBackgroundImage, removeBackgroundImage, bgImageSize, bgImageRepeat, bgImagePosition } from './backgroundImage';
import { ANIM_BG_LAYER_ID, ANIM_BG_SOLID_CLASS, updateAnimatedBackground, removeAnimatedBackground } from './animatedBackground';
import { videoWanted, noteThemeModeApplied } from './videoMode';
import { updateCoverVisualizer, stopCoverVisualizer, COVER_VIZ_ID } from './coverVisualizer';
import { refreshCaptions, captionsPossible, captionVideoOverride, CAPTION_PAGE_CLASS, CAPTION_ATTR } from './captions';
import { customCanvasCSS, startCustomCanvas, stopCustomCanvas } from './customCanvas';


const STYLE_ID = 'spicy-themes-injected-styles';
const BASE_STYLE_ID = 'spicy-themes-base-styles';
const MUSIC_VIDEO_ID = 'spicy-themes-mv';

const NPV_CARD = '#SpicyLyricsNPVCard';
const METADATA_SELECTOR = '#SpicyLyricsPage:not(.CardMode) .ContentBox .NowBar .Header .Metadata';
const THEME_CREDIT_CLASS = 'st-theme-credit';
const VIDEO_CREDIT_CLASS = 'st-video-credit';
const VIDEO_CREDIT_LINK_CLASS = 'st-video-credit-link';
const UPLOADER_PROFILE_URL = 'https://7xeh.dev/apps/spicythemes/u/?id=';

function hexToRgba(hex: string, alpha: number): string {
    if (hex.startsWith('rgba') || hex.startsWith('rgb')) return hex;
    hex = hex.replace('#', '');
    if (hex.length === 3) {
        hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    }
    const r = parseInt(hex.substring(0, 2), 16);
    const g = parseInt(hex.substring(2, 4), 16);
    const b = parseInt(hex.substring(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
    if (hex.startsWith('rgb')) {
        const match = hex.match(/(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
        if (match) return { r: parseInt(match[1]), g: parseInt(match[2]), b: parseInt(match[3]) };
    }
    hex = hex.replace('#', '');
    if (hex.length === 3) {
        hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    }
    return {
        r: parseInt(hex.substring(0, 2), 16),
        g: parseInt(hex.substring(2, 4), 16),
        b: parseInt(hex.substring(4, 6), 16),
    };
}

function readableOn(color: string): string {
    const { r, g, b } = hexToRgb(color);
    return (r * 0.299 + g * 0.587 + b * 0.114) > 150 ? 'rgba(0, 0, 0, 0.68)' : '#fff';
}

function gradientRule(r: number, g: number, b: number, r2?: number, g2?: number, b2?: number, feather = 20): string {
    const er = r2 ?? r, eg = g2 ?? g, eb = b2 ?? b;
    return `background-image: linear-gradient(
        var(--gradient-degrees, 180deg),
        rgba(${r}, ${g}, ${b}, var(--gradient-alpha, 1)) var(--gradient-position, 0%),
        rgba(${er}, ${eg}, ${eb}, var(--gradient-alpha-end, 1)) calc(var(--gradient-position, 0%) + ${feather}% + var(--gradient-offset, 0%))
    ) !important;
    background-size: 100% 100% !important;
    background-repeat: no-repeat !important;
    -webkit-background-clip: text !important;
    background-clip: text !important;
    -webkit-text-fill-color: transparent !important;`;
}

function colorRule(color: string): string {
    const { r, g, b } = hexToRgb(color);
    return `color: ${color} !important;
    background-image: linear-gradient(
        rgba(${r}, ${g}, ${b}, 1),
        rgba(${r}, ${g}, ${b}, 1)
    ) !important;
    background-size: 100% 100% !important;
    background-repeat: no-repeat !important;
    -webkit-background-clip: text !important;
    background-clip: text !important;
    -webkit-text-fill-color: transparent !important;`;
}

function silhouetteRule(color: string, alphaVar: string, fallbackAlpha: number): string {
    const { r, g, b } = hexToRgb(color);
    return `text-shadow: 0 0 var(--BlurAmount, 0) rgba(${r}, ${g}, ${b}, var(${alphaVar}, ${fallbackAlpha})) !important;`;
}

function sel(bases: string[], suffix: string): string {
    return bases.map(b => suffix ? `${b} ${suffix}` : b).join(',\n');
}

function lineSelectors(bases: string[], state: string): string {
    return bases.flatMap(base => [
        `${base} .line.${state}`,
        `${base} .line.${state} .word`,
        `${base} .line.${state} .letter`,
    ]).join(',\n');
}

function syllableScope(base: string): string {
    return base.endsWith('.SpicyLyricsScrollContainer')
        ? `${base}[data-lyrics-type="Syllable"]`
        : `${base} [data-lyrics-type="Syllable"]`;
}

function buildProps(...decls: (string | false | null | undefined | 0 | '')[]): string {
    return (decls.filter(Boolean) as string[]).join('\n    ');
}

function filterList(...fns: (string | false | null | undefined | '')[]): string {
    return (fns.filter(Boolean) as string[]).join(' ');
}

function filterDecl(...fns: (string | false | null | undefined | '')[]): string {
    const list = filterList(...fns);
    return list ? `filter: ${list} !important;` : '';
}

function lineOriginRules(lineTargets: string[]): string {
    const variant = (suffix: string) => lineTargets.map(t => `${t}${suffix}`).join(',\n');
    return `
${variant('')} {
    transform-origin: left center !important;
}
${variant('.OppositeAligned')},
${variant('.rtl')} {
    transform-origin: right center !important;
}
${variant('.rtl.OppositeAligned')} {
    transform-origin: left center !important;
}
`;
}

function round(value: number, digits = 3): number {
    const f = 10 ** digits;
    return Math.round(value * f) / f;
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), max);
}

interface WordAnimSpec {
    duration: number;
    easing: string;
    origin?: string;
    perspective?: boolean;
    frames: (intensity: number, baseShadow: string, accents: [string, string]) => string;
}

const GLITCH_FALLBACK: [string, string] = ['#ff005c', '#00e8ff'];

function saturation(color: string): number {
    const { r, g, b } = hexToRgb(color);
    const max = Math.max(r, g, b) / 255;
    const min = Math.min(r, g, b) / 255;
    const light = (max + min) / 2;
    if (max === min) return 0;
    return (max - min) / (1 - Math.abs(2 * light - 1));
}

function effectAccents(primary: string, secondary: string): [string, string] {
    return saturation(primary) >= 0.3 && saturation(secondary) >= 0.3 ? [primary, secondary] : GLITCH_FALLBACK;
}

const WORD_ANIMS: Record<string, WordAnimSpec> = {
    pop: {
        duration: 0.34,
        easing: 'cubic-bezier(0.2, 0.85, 0.25, 1)',
        frames: (i) => `
    0% { scale: 1; }
    38% { scale: ${round(1 + 0.1 * i)}; }
    100% { scale: 1; }`,
    },

    wave: {
        duration: 1.1,
        easing: 'ease-in-out',
        frames: (i) => `
    0%, 100% { translate: 0 0; }
    50% { translate: 0 -${round(0.14 * i)}em; }`,
    },

    bounce: {
        duration: 0.62,
        easing: 'cubic-bezier(0.28, 0.84, 0.42, 1)',
        origin: '50% 90%',
        frames: (i) => {
            const squash = round(0.06 * i);
            return `
    0% { translate: 0 0; scale: 1 1; }
    22% { translate: 0 -${round(0.22 * i)}em; scale: ${round(1 - squash * 0.6)} ${round(1 + squash)}; }
    52% { translate: 0 ${round(0.07 * i)}em; scale: ${round(1 + squash)} ${round(1 - squash)}; }
    76% { translate: 0 -${round(0.07 * i)}em; scale: 1 1; }
    100% { translate: 0 0; scale: 1 1; }`;
        },
    },

    stamp: {
        duration: 0.42,
        easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
        frames: (i) => `
    0% { scale: ${round(1 + 0.55 * i)}; opacity: 0.3; filter: blur(${round(2.4 * i)}px); }
    48% { opacity: 1; }
    100% { scale: 1; opacity: 1; filter: blur(0px); }`,
    },

    shake: {
        duration: 0.42,
        easing: 'cubic-bezier(0.36, 0.07, 0.19, 0.97)',
        frames: (i) => `
    0%, 100% { translate: 0 0; }
    12% { translate: -${round(0.055 * i)}em 0; }
    28% { translate: ${round(0.055 * i)}em 0; }
    44% { translate: -${round(0.038 * i)}em 0; }
    60% { translate: ${round(0.038 * i)}em 0; }
    80% { translate: -${round(0.018 * i)}em 0; }`,
    },

    glitch: {
        duration: 0.45,
        easing: 'steps(1, end)',
        frames: (i, _baseShadow, accents) => {
            const [left, right] = accents.map(c => hexToRgba(c, 0.85));
            const split = (offset: number) =>
                `drop-shadow(${round(offset)}em 0 0 ${left}) drop-shadow(${round(-offset)}em 0 0 ${right})`;
            return `
    0% { translate: 0 0; opacity: 1; filter: none; }
    14% { translate: -${round(0.07 * i)}em 0; opacity: 1; filter: ${split(0.05 * i)}; }
    26% { translate: ${round(0.055 * i)}em 0; opacity: 0.78; filter: ${split(-0.05 * i)}; }
    38% { translate: -${round(0.03 * i)}em 0; opacity: 1; filter: ${split(0.028 * i)}; }
    54% { translate: ${round(0.03 * i)}em 0; opacity: 0.9; filter: ${split(-0.028 * i)}; }
    70% { translate: -${round(0.014 * i)}em 0; opacity: 1; filter: none; }
    100% { translate: 0 0; opacity: 1; filter: none; }`;
        },
    },

    rise: {
        duration: 0.46,
        easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
        frames: (i) => `
    0% { translate: 0 ${round(0.38 * i)}em; opacity: 0.35; }
    100% { translate: 0 0; opacity: 1; }`,
    },

    sway: {
        duration: 2.4,
        easing: 'ease-in-out',
        origin: '50% 80%',
        frames: (i) => `
    0%, 100% { rotate: -${round(2.4 * i)}deg; }
    50% { rotate: ${round(2.4 * i)}deg; }`,
    },

    focus: {
        duration: 0.42,
        easing: 'ease-out',
        frames: (i) => `
    0% { filter: blur(${round(3.2 * i)}px); opacity: 0.35; }
    100% { filter: blur(0px); opacity: 1; }`,
    },

    swell: {
        duration: 2.2,
        easing: 'ease-in-out',
        frames: (i) => `
    0%, 100% { scale: 1; }
    50% { scale: ${round(1 + 0.05 * i)}; }`,
    },

    flip: {
        duration: 0.5,
        easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)',
        origin: '50% 80%',
        perspective: true,
        frames: (i) => `
    0% { rotate: x ${round(72 * i)}deg; opacity: 0.4; }
    55% { opacity: 1; }
    100% { rotate: x 0deg; opacity: 1; }`,
    },

    depth: {
        duration: 0.55,
        easing: 'cubic-bezier(0.25, 0.8, 0.3, 1)',
        perspective: true,
        frames: (i) => `
    0% { translate: 0 0 0; }
    40% { translate: 0 0 ${round(70 * i)}px; }
    100% { translate: 0 0 0; }`,
    },

    lean: {
        duration: 0.48,
        easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
        origin: '50% 90%',
        frames: (i) => `
    0% { rotate: -${round(7 * i)}deg; scale: 1 ${round(1 + 0.09 * i)}; opacity: 0.3; }
    100% { rotate: 0deg; scale: 1 1; opacity: 1; }`,
    },
};

const WORD_STAGGER_DEPTH = 48;

export function wordEffectTrigger(config: ThemeConfig): WordEffectTrigger | null {
    if (!WORD_ANIMS[config.wordEffect]) return null;
    return resolveWordTrigger(config.wordEffect, config.wordEffectTrigger);
}

const SLT_WORD_ANIM_TARGETS = (nth: string, gate: string) => [
    `.slt-interleaved-translation.Active .slt-sync-word${nth}${gate}`,
    `.slt-bg-translation.Active .slt-sync-word${nth}${gate}`,
    `.slt-replace-line.Active .slt-replace-word${nth}${gate}`,
];

const SLT_LINE_ANIM_TARGETS = [
    '.slt-interleaved-translation.Active',
    '.slt-bg-translation.Active',
    '.slt-replace-line.Active',
];

interface WordAnimOptions {
    effect: string;
    trigger: string;
    intensity: number;
    speed: number;
    stagger: number;
    baseShadow: string;
    accents: [string, string];
    name: string;
    scope: string;
    words: (root: string, nth: string, gate: string) => string[];
    lines: (root: string) => string[];
}

function wordAnimCSS(options: WordAnimOptions): string[] {
    const spec = WORD_ANIMS[options.effect];
    if (!spec) return [];

    const trigger = resolveWordTrigger(options.effect, options.trigger);
    const intensity = clamp(options.intensity, 0.1, 2);
    const speed = clamp(options.speed, 0.3, 3);
    const stagger = clamp(options.stagger, 0, 150) / 1000;
    const duration = round(spec.duration / speed, 4);
    const name = options.name;
    const gate = trigger === 'word' ? '.st-word-live' : '';

    const targets = (root: string, nth: string) => options.words(root, nth, gate).join(',\n');

    const iterations = trigger === 'loop' ? 'infinite' : '1';
    const fill = trigger === 'line' ? 'backwards' : 'none';
    const out: string[] = [];

    out.push(`
@keyframes ${name} {${spec.frames(intensity, options.baseShadow, options.accents)}
}
${targets(options.scope, '')} {
    ${buildProps(
        'display: inline-block !important;',
        `animation: ${name} ${duration}s ${spec.easing} ${iterations} ${fill} !important;`,
        spec.origin && `transform-origin: ${spec.origin} !important;`,
        trigger === 'loop' && 'will-change: transform, opacity !important;',
        'backface-visibility: hidden !important;',
    )}
}
`);

    if (spec.perspective) {
        const lines = options.lines(options.scope);
        if (lines.length) {
            out.push(`
${lines.join(',\n')} {
    perspective: 640px !important;
    transform-style: preserve-3d !important;
}
`);
        }
    }

    if (trigger !== 'word' && stagger > 0) {
        const sign = trigger === 'loop' ? '-' : '';
        const delays: string[] = [];
        for (let n = 1; n <= WORD_STAGGER_DEPTH; n++) {
            delays.push(`${targets('#SpicyLyricsPage', `:nth-child(${n})`)} {\n    animation-delay: ${sign}${round((n - 1) * stagger, 4)}s !important;\n}`);
        }
        out.push(delays.join('\n'));
    }

    out.push(`
@media (prefers-reduced-motion: reduce) {
    ${targets('#SpicyLyricsPage', '')} {
        animation: none !important;
    }
}
`);

    return out;
}

function lyricAccents(config: ThemeConfig): [string, string] {
    return effectAccents(
        config.glowEnabled ? config.activeGlowColor : config.gradientEnabled ? config.gradientEndColor : config.activeLineColor,
        config.sungLineColor,
    );
}

function wordEffectCSS(config: ThemeConfig, bases: string[], baseShadow: string, includeTranslations: boolean): string[] {
    const scope = `:is(${bases.join(', ')})`;
    return wordAnimCSS({
        effect: config.wordEffect,
        trigger: config.wordEffectTrigger,
        intensity: config.wordEffectIntensity,
        speed: config.wordEffectSpeed,
        stagger: config.wordEffectStagger,
        baseShadow,
        accents: lyricAccents(config),
        name: `st-word-${config.wordEffect}`,
        scope,
        words: (root, nth, gate) => [
            `${root} .line.Active :is(.word, .letterGroup)${nth}${gate}`,
            ...(includeTranslations ? SLT_WORD_ANIM_TARGETS(nth, gate) : []),
        ],
        lines: (root) => [
            `${root} .line.Active`,
            ...(includeTranslations ? SLT_LINE_ANIM_TARGETS : []),
        ],
    });
}

const SLT_BG_LINE = '.slt-bg-translation';
const SLT_LINE_BASE = ['.slt-replace-line', '.slt-interleaved-translation', SLT_BG_LINE];
const SLT_WORD_BASE = ['.slt-replace-word', '.slt-sync-word'];
const SLT_ACTIVE_REPLACE = ':is(.slt-replace-line.Active, .slt-replace-line.active, .line.Active + .slt-replace-line)';
const SLT_ACTIVE_SYNC = [
    ':is(.slt-interleaved-translation.Active, .slt-interleaved-translation.active, .line.Active + .slt-interleaved-translation)',
    ':is(.slt-bg-translation.Active, .slt-bg-translation.active, .line.bg-line.Active + .slt-bg-translation)',
];
const SLT_ACTIVE_LINE = [SLT_ACTIVE_REPLACE, ...SLT_ACTIVE_SYNC];
const SLT_SUNG_LINE = [
    ':is(.slt-replace-line.Sung, .line.Sung + .slt-replace-line)',
    ':is(.slt-interleaved-translation.Sung, .line.Sung + .slt-interleaved-translation)',
    ':is(.slt-bg-translation.Sung, .line.bg-line.Sung + .slt-bg-translation)',
];
const SLT_NOTSUNG_LINE = [
    ':is(.slt-replace-line.NotSung, .line.NotSung + .slt-replace-line)',
    ':is(.slt-interleaved-translation.NotSung, .line.NotSung + .slt-interleaved-translation)',
    ':is(.slt-bg-translation.NotSung, .line.bg-line.NotSung + .slt-bg-translation)',
];
const SLT_ACTIVE_WORD = ['.slt-replace-word.word-active', '.slt-sync-word.slt-word-active'];
const SLT_SUNG_WORD = ['.slt-replace-word.word-sung', '.slt-sync-word.slt-word-past'];
const SLT_NOTSUNG_WORD = [
    '.slt-replace-word.word-notsung',
    '.slt-replace-word.word-notsng',
    '.slt-sync-word.slt-word-future',
];
const SLT_SYNC_LINES = ['.slt-sync-translation.slt-interleaved-translation', SLT_BG_LINE];

const LEARNING_HEADER = '#SpicyLyricsPage .slt-learning-row .slt-learning-translation';
const LEARNING_HEADER_COMPACT = [
    '#SpicyLyricsPage.CardMode .slt-learning-row .slt-learning-translation',
];

function learningHeaderCSS(color: string, scale: number, ...decls: (string | false | null | undefined | 0 | '')[]): string {
    const size = (base: number) => `font-size: calc(${base}em * var(--slt-overlay-font-scale, 1) * ${scale}) !important;`;
    return `
${LEARNING_HEADER} {
    ${buildProps(colorRule(color), ...decls, scale !== 1 && size(0.45))}
}
${scale !== 1 ? `
${LEARNING_HEADER_COMPACT.join(',\n')} {
    ${size(0.6)}
}
` : ''}`;
}

function translationCSS(config: ThemeConfig): string[] {
    const out: string[] = [];

    const flat = config.sltDisableHighlight;
    const activeColor = flat ? config.sltHighlightColor : config.sltActiveLineColor;
    const sungColor = flat ? config.sltHighlightColor : config.sltSungLineColor;
    const baseColor = flat ? config.sltHighlightColor : config.sltNotSungLineColor;

    const feather = round(clamp(config.sltGradientFeather, 0, 60), 2);
    const gradStart = hexToRgb(config.sltGradientStartColor);
    const gradEnd = hexToRgb(config.sltGradientEndColor);
    const activePaint = (!flat && config.sltGradientEnabled)
        ? gradientRule(gradStart.r, gradStart.g, gradStart.b, gradEnd.r, gradEnd.g, gradEnd.b, feather)
        : colorRule(activeColor);
    const sungPaint = colorRule(sungColor);
    const notSungPaint = colorRule(baseColor);

    const fontFamily = config.sltFontFamily || config.fontFamily;
    const fontFamilyDecl = fontFamily ? `font-family: ${fontFamily}, system-ui, sans-serif !important;` : '';
    const scale = round(clamp(config.sltLyricsScale, 0.25, 2), 4);
    const bgScale = round(clamp(config.sltBgLineScale, 0.25, 1.5), 4);
    const animationSpeed = clamp(config.sltAnimationSpeed, 0.3, 3);
    const transitionMs = Math.max(8.333, 110 / animationSpeed).toFixed(3);
    const snapMs = Math.max(8.333, 56 / animationSpeed).toFixed(3);

    const activeGlowPx = Math.min(config.sltActiveGlowIntensity, 15);
    const glowPx = Math.min(config.sltGlowIntensity, 15);
    const shadowFn = config.sltTextShadowEnabled
        ? `drop-shadow(${config.sltTextShadowOffsetX}px ${config.sltTextShadowOffsetY}px ${config.sltTextShadowBlur}px ${hexToRgba(config.sltTextShadowColor, config.sltTextShadowOpacity)})`
        : '';
    const activeGlowFn = config.sltGlowEnabled && `drop-shadow(0 0 ${activeGlowPx}px ${config.sltActiveGlowColor})`;
    const normalGlowFn = config.sltGlowEnabled && `drop-shadow(0 0 ${glowPx}px ${config.sltInactiveGlowColor})`;
    const blurFn = config.sltBlurUnsung && `blur(${config.sltBlurAmount}px)`;
    const activeFilter = filterDecl(activeGlowFn, shadowFn);
    const unsungFilter = filterDecl(blurFn, normalGlowFn, shadowFn);
    const baseFilter = filterDecl(normalGlowFn, shadowFn);

    const bgGlowRgb = hexToRgb(config.sltBgGlowColor);
    const bgGlowPx = Math.min(config.sltBgGlowIntensity, 30);
    const bgGlowDecl = config.sltBgGlowEnabled
        ? `text-shadow: 0 0 ${bgGlowPx}px rgba(${bgGlowRgb.r}, ${bgGlowRgb.g}, ${bgGlowRgb.b}, var(--text-shadow-opacity, 1)) !important;`
        : '';
    const wordBaseShadow = config.sltBgGlowEnabled
        ? `0 0 ${bgGlowPx}px rgba(${bgGlowRgb.r}, ${bgGlowRgb.g}, ${bgGlowRgb.b}, var(--text-shadow-opacity, 1))`
        : '';

    const glowPulseOn = config.sltGlowEnabled && config.sltGlowPulse;
    const pulseSpeed = clamp(config.sltGlowPulseSpeed, 0.3, 3);
    const pulsePeak = Math.min(Math.round(activeGlowPx * 1.9) + 2, 30);
    const pulseAnim = glowPulseOn ? `st-slt-glow-pulse ${(1.6 / pulseSpeed).toFixed(2)}s ease-in-out infinite` : '';
    const scaleEffect = !config.sltScaleInEffect && config.sltScaleActive !== 1.0
        && `transform: scale3d(${config.sltScaleActive}, ${config.sltScaleActive}, 1) !important;`;

    const DIRECTION_ANGLES: Record<string, number> = { horizontal: 90, vertical: 180, diagonal: 135 };
    const gradientAngle = config.sltGradientDirection === 'auto'
        ? null
        : (config.sltGradientDirection === 'custom'
            ? clamp(Math.round(config.sltGradientAngle), 0, 360)
            : DIRECTION_ANGLES[config.sltGradientDirection] ?? 90);

    const lineTransition = `transition-property: opacity, filter, transform, color, -webkit-text-fill-color, --gradient-position, --gradient-offset, --gradient-alpha, --gradient-alpha-end !important;
    transition-duration: ${transitionMs}ms !important;
    transition-timing-function: linear !important;
    backface-visibility: hidden !important;`;
    const wordTransition = `transition-property: color, -webkit-text-fill-color, transform, filter, text-shadow !important;
    transition-duration: ${snapMs}ms !important;
    transition-timing-function: linear !important;
    backface-visibility: hidden !important;`;

    const syncExtras = `background-size: 100% 100% !important;
    background-repeat: no-repeat !important;
    -webkit-box-decoration-break: slice !important;
    box-decoration-break: slice !important;`;

    if (fontFamilyDecl) {
        out.push(`
#SpicyLyricsPage .slt-interleaved-translation.slt-interleaved-translation,
#SpicyLyricsPage .slt-interleaved-translation.slt-interleaved-translation *,
#SpicyLyricsPage .slt-bg-translation.slt-bg-translation,
#SpicyLyricsPage .slt-bg-translation.slt-bg-translation *,
#SpicyLyricsPage .slt-replace-line.slt-replace-line,
#SpicyLyricsPage .slt-replace-line.slt-replace-line * {
    ${fontFamilyDecl}
}
`);
    }

    out.push(`
${SLT_LINE_BASE.join(',\n')} {
    ${buildProps(
        notSungPaint,
        `opacity: ${config.sltNotSungLineOpacity} !important;`,
        scale !== 1.0 && `font-size: calc(1em * ${scale}) !important;`,
        fontFamilyDecl,
        `font-weight: ${config.sltFontWeight} !important;`,
        config.sltLetterSpacing !== 0 && `letter-spacing: ${config.sltLetterSpacing}em !important;`,
        config.sltWordSpacing !== 0 && `word-spacing: ${round(clamp(config.sltWordSpacing, -0.1, 1), 3)}em !important;`,
        `line-height: ${config.sltLineHeight} !important;`,
        config.sltFontStyle !== 'normal' && `font-style: ${config.sltFontStyle} !important;`,
        config.sltTextTransform !== 'none' && `text-transform: ${config.sltTextTransform} !important;`,
        config.sltTextAlign !== 'default' && `text-align: ${config.sltTextAlign} !important;`,
        config.sltMaxLineWidth > 0 && `max-width: ${round(clamp(config.sltMaxLineWidth, 0, 100), 2)}% !important;`,
        config.sltMaxLineWidth > 0 && (config.sltTextAlign === 'right'
            ? 'margin-inline: auto 0 !important;'
            : config.sltTextAlign === 'left'
                ? 'margin-inline: 0 auto !important;'
                : 'margin-inline: auto !important;'),
        gradientAngle !== null && `--gradient-degrees: ${gradientAngle}deg !important;`,
        baseFilter,
    )}
    ${lineTransition}
}

${SLT_BG_LINE} {
    font-size: calc(1em * ${round(scale * bgScale, 4)}) !important;
}

${SLT_SYNC_LINES.join(',\n')} {
    ${syncExtras}
}

.slt-replace-line:has(.slt-replace-word),
${SLT_SYNC_LINES.map(s => `${s}:has(.slt-sync-word)`).join(',\n')} {
    background-image: none !important;
    -webkit-text-fill-color: ${baseColor} !important;
}

${SLT_WORD_BASE.join(',\n')} {
    ${buildProps(
        notSungPaint,
        fontFamilyDecl,
        `font-weight: ${config.sltFontWeight} !important;`,
        'display: inline-block !important;',
        'white-space: pre-wrap !important;',
        gradientAngle !== null && `--gradient-degrees: ${gradientAngle}deg !important;`,
    )}
    ${wordTransition}
}
`);

    out.push(`
${SLT_ACTIVE_LINE.join(',\n')} {
    ${buildProps(
        activePaint,
        `opacity: ${config.sltActiveLineOpacity} !important;`,
        config.sltActiveLineWeight > 0 && `font-weight: ${Math.round(config.sltActiveLineWeight)} !important;`,
        scaleEffect,
        activeFilter,
    )}
}

${SLT_ACTIVE_WORD.join(',\n')} {
    ${buildProps(
        activePaint,
        config.sltActiveLineWeight > 0 && `font-weight: ${Math.round(config.sltActiveLineWeight)} !important;`,
        bgGlowDecl,
    )}
}

${SLT_SUNG_LINE.join(',\n')} {
    ${buildProps(
        sungPaint,
        `opacity: ${config.sltSungLineOpacity} !important;`,
        '--gradient-position: 100% !important;',
        unsungFilter,
    )}
}

${SLT_SUNG_WORD.join(',\n')} {
    ${sungPaint}
}

${SLT_NOTSUNG_LINE.join(',\n')} {
    ${buildProps(
        notSungPaint,
        `opacity: ${config.sltNotSungLineOpacity} !important;`,
        '--gradient-position: -20% !important;',
        unsungFilter,
    )}
}

${SLT_NOTSUNG_WORD.join(',\n')} {
    ${notSungPaint}
}
`);

    if (config.sltBlurSungWords) {
        const targets = [
            `${SLT_ACTIVE_REPLACE} .slt-replace-word.word-sung`,
            ...SLT_ACTIVE_SYNC.map(s => `${s} .slt-sync-word.slt-word-past`),
        ].join(',\n');
        out.push(`
${targets} {
    filter: blur(${config.sltBlurSungWordsAmount}px) opacity(${config.sltBlurSungWordsOpacity}) !important;
}
`);
    }

    if (config.sltTextStrokeEnabled && config.sltTextStrokeWidth > 0) {
        const strokeWidth = round(clamp(config.sltTextStrokeWidth, 0, 3), 2);
        out.push(`
${[...SLT_LINE_BASE, ...SLT_WORD_BASE].join(',\n')} {
    -webkit-text-stroke: ${strokeWidth}px ${config.sltTextStrokeColor} !important;
    paint-order: stroke fill !important;
}
`);
    }

    if (glowPulseOn) {
        out.push(`
@keyframes st-slt-glow-pulse {
    0%, 100% { filter: ${filterList(`drop-shadow(0 0 ${activeGlowPx}px ${config.sltActiveGlowColor})`, shadowFn)}; }
    50% { filter: ${filterList(`drop-shadow(0 0 ${pulsePeak}px ${config.sltActiveGlowColor})`, shadowFn)}; }
}
`);
        if (!config.sltScaleInEffect) {
            out.push(`
${SLT_ACTIVE_LINE.join(',\n')} {
    animation: ${pulseAnim} !important;
    will-change: filter !important;
}
`);
        }
    }

    if (config.sltScaleInEffect) {
        out.push(`
@keyframes st-slt-line-scale-in {
    from { transform: scale3d(${config.sltScaleInFrom}, ${config.sltScaleInFrom}, 1); }
    to { transform: scale3d(${config.sltScaleActive}, ${config.sltScaleActive}, 1); }
}
${SLT_ACTIVE_LINE.join(',\n')} {
    animation: ${[`st-slt-line-scale-in ${config.sltScaleInDuration}s cubic-bezier(0.16, 1, 0.3, 1) both`, pulseAnim].filter(Boolean).join(', ')} !important;
    will-change: transform${glowPulseOn ? ', filter' : ''} !important;
}
${lineOriginRules(SLT_ACTIVE_LINE)}
`);
    }

    out.push(...wordAnimCSS({
        effect: config.sltWordEffect,
        trigger: config.sltWordEffectTrigger,
        intensity: config.sltWordEffectIntensity,
        speed: config.sltWordEffectSpeed,
        stagger: config.sltWordEffectStagger,
        baseShadow: wordBaseShadow,
        accents: config.sltIndependent
            ? effectAccents(
                config.sltGlowEnabled ? config.sltActiveGlowColor : config.sltGradientEnabled ? config.sltGradientEndColor : config.sltActiveLineColor,
                config.sltSungLineColor,
            )
            : lyricAccents(config),
        name: `st-slt-word-${config.sltWordEffect}`,
        scope: '#SpicyLyricsPage',
        words: (_root, nth, gate) => (gate
            ? [
                `${SLT_ACTIVE_REPLACE} .slt-replace-word.word-active${nth}`,
                ...SLT_ACTIVE_SYNC.map(s => `${s} .slt-sync-word.slt-word-active${nth}`),
            ]
            : [
                `${SLT_ACTIVE_REPLACE} .slt-replace-word${nth}`,
                ...SLT_ACTIVE_SYNC.map(s => `${s} .slt-sync-word${nth}`),
            ]),
        lines: () => SLT_ACTIVE_LINE,
    }));

    out.push(learningHeaderCSS(
        flat ? config.sltHighlightColor : (config.sltGradientEnabled ? config.sltGradientStartColor : config.sltActiveLineColor),
        scale,
        `opacity: ${config.sltActiveLineOpacity} !important;`,
        `font-weight: ${config.sltActiveLineWeight > 0 ? Math.round(config.sltActiveLineWeight) : config.sltFontWeight} !important;`,
        config.sltLetterSpacing !== 0 && `letter-spacing: ${config.sltLetterSpacing}em !important;`,
        config.sltFontStyle !== 'normal' && `font-style: ${config.sltFontStyle} !important;`,
        config.sltTextTransform !== 'none' && `text-transform: ${config.sltTextTransform} !important;`,
        config.sltTextStrokeEnabled && config.sltTextStrokeWidth > 0
            && `-webkit-text-stroke: ${round(clamp(config.sltTextStrokeWidth, 0, 3), 2)}px ${config.sltTextStrokeColor} !important;\n    paint-order: stroke fill !important;`,
        activeFilter,
    ));

    out.push(`
#SpicyLyricsPage .slt-replace-line:has(.slt-replace-word),
${SLT_SYNC_LINES.map(s => `#SpicyLyricsPage ${s}:has(.slt-sync-word)`).join(',\n')} {
    background-image: none !important;
}
`);

    return out;
}

function learningCSS(config: ThemeConfig): string {
    const indep = config.sltIndependent;
    const text = indep ? config.sltActiveLineColor : config.sltHighlightStartColor;
    const muted = indep
        ? config.sltSungLineColor
        : (config.sltTranslationColorEnabled && config.sltTranslationColor ? config.sltTranslationColor : config.sungLineColor);
    const usable = (f: string) => (f === 'Custom Font' ? '' : f);
    const font = indep
        ? (config.sltFontFamily || config.fontFamily)
        : (usable(config.sltTranslationFont) || usable(config.fontFamily));
    const ink = (color: string) => `color: ${color} !important;
    -webkit-text-fill-color: ${color} !important;`;
    const scope = (items: string[]) => items.map(s => `#SpicyLyricsPage ${s}`).join(',\n');

    return `
${scope(['.slt-learning-row'])} {
    ${buildProps(
        'background-image: none !important;',
        'filter: none !important;',
        '-webkit-text-stroke: 0 !important;',
    )}
}
${font ? `
${scope(['.slt-learning-row.slt-learning-row', '.slt-learning-row.slt-learning-row *'])} {
    font-family: ${font}, system-ui, sans-serif !important;
}
` : ''}
${scope(['.slt-learning-token'])} {
    background-color: ${hexToRgba(text, 0.07)} !important;
    border-color: ${hexToRgba(text, 0.12)} !important;
}

${scope(['.slt-learning-source'])} {
    ${ink(hexToRgba(text, 0.96))}
}

${scope(['.slt-learning-target'])} {
    ${ink(hexToRgba(muted, 0.85))}
}

${scope([
    '.slt-learning-token[data-confidence="medium"] .slt-learning-target',
    '.slt-learning-token[data-confidence="low"] .slt-learning-target',
])} {
    text-decoration-color: ${hexToRgba(muted, 0.4)} !important;
}

${scope(['.slt-learning-lemma'])} {
    ${ink(hexToRgba(muted, 0.6))}
}

${scope(['.slt-learning-pos'])} {
    ${ink(hexToRgba(muted, 0.5))}
}
`;
}

function captionCSS(config: ThemeConfig): string {
    const page = `#SpicyLyricsPage#SpicyLyricsPage.${CAPTION_PAGE_CLASS}`;
    const wrap = `${page} .LyricsContainer .LyricsContent [data-index]`;
    const scrim = clamp(config.captionScrim, 0, 1);
    const pos = config.captionPosition;

    const out: string[] = [`
${page} .LyricsContainer .LyricsContent {
    -webkit-mask-image: none !important;
    mask-image: none !important;
}
${page} .LyricsContainer .LyricsContent .simplebar-content-wrapper {
    overflow: hidden !important;
}
${wrap}:not([${CAPTION_ATTR}]) {
    opacity: 0 !important;
    visibility: hidden !important;
    pointer-events: none !important;
    transition: none !important;
}
${wrap}[${CAPTION_ATTR}] {
    opacity: var(--st-cap-o, 1) !important;
    filter: var(--st-cap-f, none) !important;
    scale: var(--st-cap-s, 1) !important;
    clip-path: var(--st-cap-clip, none) !important;
    visibility: visible !important;
    pointer-events: auto !important;
    transition: none !important;
    z-index: 2;
}
${page} .LyricsContainer :is(.SpicyLyricsScrollContainer > .SongCredits, .LyricsPinnedCredits):not([${CAPTION_ATTR}]) {
    opacity: 0 !important;
    visibility: hidden !important;
    pointer-events: none !important;
}
${page} .LyricsContainer :is(.SpicyLyricsScrollContainer > .SongCredits, .LyricsPinnedCredits)[${CAPTION_ATTR}] {
    opacity: calc(var(--st-cap-o, 1) * 0.75) !important;
    filter: var(--st-cap-f, none) !important;
    scale: var(--st-cap-s, 1) !important;
    clip-path: var(--st-cap-clip, none) !important;
    visibility: visible !important;
    position: relative !important;
    z-index: 2;
    width: auto !important;
    max-width: min(46em, 78%) !important;
    margin-left: auto !important;
    margin-right: auto !important;
    text-align: center !important;
}
${page} .LyricsContainer :is(.SpicyLyricsScrollContainer > .SongCredits, .LyricsPinnedCredits)[${CAPTION_ATTR}] :is(div, span, p) {
    text-align: center !important;
    justify-content: center !important;
}
${wrap}[${CAPTION_ATTR}="out"] {
    pointer-events: none !important;
    z-index: 1;
}
${wrap}[${CAPTION_ATTR}] > .line {
    justify-content: center !important;
    text-align: center !important;
    transform-origin: center center !important;
    margin-left: auto !important;
    margin-right: auto !important;
}
${wrap}[${CAPTION_ATTR}] > :not(.line) {
    text-align: center !important;
    justify-content: center !important;
    margin-left: auto !important;
    margin-right: auto !important;
}
`];

    if (scrim > 0) {
        const a = (f: number) => `rgba(0, 0, 0, ${round(scrim * f, 3)})`;
        const gradient = pos === 'top'
            ? `linear-gradient(to bottom, ${a(1)} 0%, ${a(0.55)} 22%, transparent 48%)`
            : pos === 'center'
                ? `linear-gradient(to bottom, transparent 22%, ${a(0.7)} 50%, transparent 78%)`
                : `linear-gradient(to top, ${a(1)} 0%, ${a(0.55)} 22%, transparent 48%)`;
        out.push(`
${page} .LyricsContainer {
    position: relative;
}
${page} .LyricsContainer::after {
    content: '';
    position: absolute;
    inset: 0;
    background: ${gradient};
    pointer-events: none;
    z-index: 0;
}
${page} .LyricsContainer .LyricsContent {
    position: relative;
    z-index: 1;
}
`);
    }

    return out.join('\n');
}

export function generateThemeCSS(config: ThemeConfig): string {
    const css: string[] = [];
    const lyrics: string[] = config.lyricsStylingEnabled ? css : [];

    const activeRgb = hexToRgb(config.activeLineColor);
    const sungRgb = hexToRgb(config.sungLineColor);
    const notSungRgb = hexToRgb(config.notSungLineColor);
    const gradStartRgb = hexToRgb(config.gradientStartColor);
    const gradEndRgb = hexToRgb(config.gradientEndColor);

    const BASES = [
        '#SpicyLyricsPage.SpicyRenderer .LyricsContainer .LyricsContent',
        '#SpicyLyricsPage .SpicyLyricsScrollContainer',
    ];
    const SIDEBAR = [
        `${NPV_CARD} #SpicyLyricsPage.SpicyRenderer .LyricsContainer .LyricsContent`,
        `${NPV_CARD} #SpicyLyricsPage .SpicyLyricsScrollContainer`,
    ];
    const PIP = [
        '.spicy-pip-wrapper #SpicyLyricsPage .LyricsContainer .LyricsContent',
        '.spicy-pip-wrapper #SpicyLyricsPage .SpicyLyricsScrollContainer',
        '.spicy-pip-wrapper #SpicyLyricsPage .LyricsContent',
    ];
    const ALL = [...BASES, ...PIP];

    const sltIndep = config.sltStylingEnabled && config.sltIndependent;
    const sltShared = (items: string[]): string[] => sltIndep ? [] : items;

    const gradientFeather = round(clamp(config.gradientFeather, 0, 60), 2);
    const activeGrad = config.gradientEnabled
        ? gradientRule(gradStartRgb.r, gradStartRgb.g, gradStartRgb.b, gradEndRgb.r, gradEndRgb.g, gradEndRgb.b, gradientFeather)
        : colorRule(config.activeLineColor);
    const sungGrad = colorRule(config.sungLineColor);
    const notSungGrad = colorRule(config.notSungLineColor);

    const clampedActiveGlow = Math.min(config.activeGlowIntensity, 15);
    const clampedGlow = Math.min(config.glowIntensity, 15);
    const clampedSidebarGlow = Math.min(Math.round(config.activeGlowIntensity * 0.7), 15);
    const shadowFilter = config.textShadowEnabled
        ? `drop-shadow(${config.textShadowOffsetX}px ${config.textShadowOffsetY}px ${config.textShadowBlur}px ${hexToRgba(config.textShadowColor, config.textShadowOpacity)})`
        : '';
    const glowActiveFn = config.glowEnabled && `drop-shadow(0 0 ${clampedActiveGlow}px ${config.activeGlowColor})`;
    const glowNormalFn = config.glowEnabled && `drop-shadow(0 0 ${clampedGlow}px ${config.glowColor})`;
    const glowSidebarFn = config.glowEnabled && `drop-shadow(0 0 ${clampedSidebarGlow}px ${config.activeGlowColor})`;
    const glowActive = filterDecl(glowActiveFn, shadowFilter);
    const glowNormal = filterDecl(glowNormalFn, shadowFilter);
    const glowSidebar = filterDecl(glowSidebarFn, shadowFilter);
    const inactiveScale = round(clamp(Number(config.inactiveLineScale) || 1, 0.5, 1), 3);
    const shrinkLines = inactiveScale < 1;
    const scaleInOn = config.scaleInEffect && !shrinkLines;
    const scaleEffect = !scaleInOn && config.scaleActive !== 1.0 && `transform: scale3d(${config.scaleActive}, ${config.scaleActive}, 1) !important;`;
    const glowPulseOn = config.glowEnabled && config.glowPulse;
    const pulseSpeed = Math.min(Math.max(config.glowPulseSpeed, 0.3), 3);
    const pulsePeak = Math.min(Math.round(clampedActiveGlow * 1.9) + 2, 30);
    const pulseAnim = glowPulseOn ? `st-glow-pulse ${(1.6 / pulseSpeed).toFixed(2)}s ease-in-out infinite` : '';
    const bgGlowRgb = hexToRgb(config.bgGlowColor);
    const clampedBgGlow = Math.min(config.bgGlowIntensity, 30);
    const bgGlowDecl = config.bgGlowEnabled
        ? `text-shadow: 0 0 ${clampedBgGlow}px rgba(${bgGlowRgb.r}, ${bgGlowRgb.g}, ${bgGlowRgb.b}, var(--text-shadow-opacity, 1)) !important;`
        : '';
    const wordBaseShadow = config.bgGlowEnabled
        ? `0 0 ${clampedBgGlow}px rgba(${bgGlowRgb.r}, ${bgGlowRgb.g}, ${bgGlowRgb.b}, var(--text-shadow-opacity, 1))`
        : '';
    const lyricTransitionMs = Math.max(8.333, 110 / config.animationSpeed).toFixed(3);
    const lyricSnapMs = Math.max(8.333, 56 / config.animationSpeed).toFixed(3);

    const fontFamily = config.fontFamily === 'Custom Font' ? '' : config.fontFamily;
    const sltTranslationFont = config.sltTranslationFont === 'Custom Font' ? '' : config.sltTranslationFont;
    const sltFont = sltTranslationFont || fontFamily;
    const sltFontFamilyDecl = sltFont ? `font-family: ${sltFont}, system-ui, sans-serif !important;` : '';
    const sltCombinedScale = Math.round(config.sltTranslationFontSize * config.lyricsScale * 10000) / 10000;
    const sltBgScale = round(clamp(config.sltBgLineScale, 0.25, 1.5), 4);
    const sltFontOverrides = buildProps(
        sltCombinedScale !== 1.0 && `font-size: calc(1em * ${sltCombinedScale}) !important;`,
        sltFontFamilyDecl,
        `font-weight: ${config.fontWeight} !important;`,
    );

    lyrics.push(`
@property --gradient-position {
    syntax: '<percentage>';
    inherits: true;
    initial-value: 0%;
}

@property --gradient-offset {
    syntax: '<percentage>';
    inherits: true;
    initial-value: 0%;
}

@property --gradient-alpha {
    syntax: '<number>';
    inherits: true;
    initial-value: 1;
}

@property --gradient-alpha-end {
    syntax: '<number>';
    inherits: true;
    initial-value: 1;
}
`);

    lyrics.push(`
${sel(ALL, '.line')} {
    ${buildProps(
        `--Vocal-Active-opacity: ${config.activeLineOpacity} !important;`,
        `--Vocal-Sung-opacity: ${config.sungLineOpacity} !important;`,
        `--Vocal-NotSung-opacity: ${config.notSungLineOpacity} !important;`,
        `--st-lyric-transition: ${lyricTransitionMs}ms !important;`,
        `--st-lyric-snap: ${lyricSnapMs}ms !important;`,
        fontFamily && `font-family: ${fontFamily}, system-ui, sans-serif !important;`,
        `font-weight: ${config.fontWeight} !important;`,
        config.lyricsScale !== 1.0 && `font-size: calc(1em * ${config.lyricsScale}) !important;`,
        config.letterSpacing !== 0 && `letter-spacing: ${config.letterSpacing}em !important;`,
        config.wordSpacing !== 0 && `word-spacing: ${round(clamp(config.wordSpacing, -0.1, 1), 3)}em !important;`,
        config.fontStyle !== 'normal' && `font-style: ${config.fontStyle} !important;`,
        config.lineHeight !== 1.1818181818 && `--lyrics-line-height: ${config.lineHeight} !important;`,
    )}
    transition-property: opacity, filter, transform, color, -webkit-text-fill-color, --gradient-position, --gradient-offset, --gradient-alpha, --gradient-alpha-end !important;
    transition-duration: var(--st-lyric-transition) !important;
    transition-timing-function: linear !important;
    backface-visibility: hidden !important;
    transform-style: preserve-3d !important;
    contain: layout style !important;
}
`);

    lyrics.push(`
${ALL.flatMap(b => [
    `${b} .line .word`,
    `${b} .line .letter`,
    `${b} .line .letterGroup`,
]).join(',\n')} {
    font-weight: ${config.fontWeight} !important;
    ${fontFamily ? `font-family: ${fontFamily}, system-ui, sans-serif !important;` : ''}
    transition-property: color, -webkit-text-fill-color !important;
    transition-duration: var(--st-lyric-snap) !important;
    transition-timing-function: linear !important;
    backface-visibility: hidden !important;
}
${ALL.map(b => `${b} .line.musical-line.musical-line`).join(',\n')} {
    background-image: none !important;
    contain: style !important;
}
${ALL.map(b => `${b} .line.musical-line .dotGroup .dot`).join(',\n')} {
    font-family: inherit !important;
    font-style: normal !important;
    letter-spacing: normal !important;
    text-transform: none !important;
}
`);

    if (config.textTransform !== 'none') {
        lyrics.push(`
${ALL.map(b => `${b} .line`).join(',\n')} {
    text-transform: ${config.textTransform} !important;
}
`);
    }

    if (config.textAlign !== 'default' || config.maxLineWidth > 0) {
        const width = round(clamp(config.maxLineWidth, 0, 100), 2);
        const inlineMargin: Record<string, string> = {
            center: 'margin-inline: auto !important;',
            right: 'margin-inline: auto 0 !important;',
            left: 'margin-inline: 0 auto !important;',
        };
        lyrics.push(`
${ALL.map(b => `${b} .line`).join(',\n')} {
    ${buildProps(
        config.textAlign !== 'default' && `text-align: ${config.textAlign} !important;`,
        width > 0 && `max-width: ${width}% !important;`,
        width > 0 && (inlineMargin[config.textAlign] || 'margin-inline: 0 auto !important;'),
    )}
}
`);
    }

    if (config.activeLineWeight > 0) {
        lyrics.push(`
${ALL.flatMap(b => [
    `${b} .line.Active`,
    `${b} .line.Active .word`,
    `${b} .line.Active .letter`,
    `${b} .line.Active .letterGroup`,
]).join(',\n')} {
    font-weight: ${Math.round(config.activeLineWeight)} !important;
}
`);
    }

    if (config.gradientEnabled && config.gradientDirection !== 'auto') {
        const custom = clamp(Math.round(config.gradientAngle), 0, 360);
        const DIRECTIONS: Record<string, [number, number]> = {
            horizontal: [90, -90],
            vertical: [180, 180],
            diagonal: [135, -135],
            custom: [custom, -custom],
        };
        const [ltr, rtl] = DIRECTIONS[config.gradientDirection] || DIRECTIONS.horizontal;
        const paints = (base: string, prefix: string) => [
            `${base} ${prefix}`,
            `${base} ${prefix} .word`,
            `${base} ${prefix} .letter`,
            `${base} ${prefix} .letterGroup`,
        ];
        lyrics.push(`
${ALL.flatMap(b => paints(b, '.line:not(.rtl)')).join(',\n')} {
    --gradient-degrees: ${ltr}deg !important;
}
${ALL.flatMap(b => paints(b, '.line.rtl')).join(',\n')} {
    --gradient-degrees: ${rtl}deg !important;
}
`);
    }

    lyrics.push(`
${ALL.map(b => `${b} .line.Active`).join(',\n')} {
    will-change: opacity, filter, transform !important;
}
`);

    lyrics.push(`
${lineSelectors(ALL, 'Active')} {
    ${activeGrad}
}
${ALL.flatMap(b => ['Active', 'Sung', 'NotSung'].map(state => `${syllableScope(b)} .line.${state}`)).join(',\n')} {
    background-image: none !important;
}
`);

    if (scaleEffect) {
        lyrics.push(`
${ALL.map(b => `${b} .line.Active`).join(',\n')} {
    ${scaleEffect}
}
${lineOriginRules(ALL.map(b => `${b} .line.Active`))}
`);
    }


    lyrics.push(`
${lineSelectors(ALL, 'Sung')} {
    ${sungGrad}
    ${silhouetteRule(config.sungLineColor, '--gradient-alpha', 0.85)}
}
`);

    lyrics.push(`
${lineSelectors(ALL, 'NotSung')} {
    ${notSungGrad}
    ${silhouetteRule(config.notSungLineColor, '--gradient-alpha-end', 0.35)}
}
`);

    if (config.glowEnabled || config.textShadowEnabled) {
        lyrics.push(`
${ALL.map(b => `${b} .line.Active`).join(',\n')} {
    ${glowActive}
}
${ALL.map(b => `${b} .line.Sung`).join(',\n')},
${ALL.map(b => `${b} .line.NotSung`).join(',\n')} {
    ${glowNormal}
}
`);
    }

    if (glowPulseOn) {
        lyrics.push(`
@keyframes st-glow-pulse {
    0%, 100% { filter: ${filterList(`drop-shadow(0 0 ${clampedActiveGlow}px ${config.activeGlowColor})`, shadowFilter)}; }
    50% { filter: ${filterList(`drop-shadow(0 0 ${pulsePeak}px ${config.activeGlowColor})`, shadowFilter)}; }
}
`);
        if (!scaleInOn) {
            lyrics.push(`
${ALL.map(b => `${b} .line.Active`).join(',\n')} {
    animation: ${pulseAnim} !important;
    will-change: filter !important;
}
`);
        }
    }

    if (config.blurUnsung) {
        const blurTargets = [
            ...ALL.flatMap(b => [`${b} .line.Sung`, `${b} .line.NotSung`]),
            ...sltShared([
                '.slt-replace-line.Sung',
                '.slt-replace-line.NotSung',
                '.line.Sung + .slt-replace-line',
                '.line.NotSung + .slt-replace-line',
                '.line.Sung + .slt-interleaved-translation',
                '.line.NotSung + .slt-interleaved-translation',
                '.slt-bg-translation.Sung',
                '.slt-bg-translation.NotSung',
                '.line.bg-line.Sung + .slt-bg-translation',
                '.line.bg-line.NotSung + .slt-bg-translation',
            ]),
        ].join(',\n');
        const blurFilter = filterDecl(`blur(${config.blurAmount}px)`, glowNormalFn, shadowFilter);
        lyrics.push(`
${blurTargets} {
    ${blurFilter}
    will-change: filter, opacity, transform;
}
`);

        if (config.blurProgressive) {
            const rampRules = BLUR_RAMP.map((factor, idx) => {
                const k = idx + 1;
                const targets = ALL.flatMap(b => [
                    `${b} [data-index][${BLUR_RAMP_ATTR}="${k}"]:not(.st-preview-line) > .line`,
                    `${b} [data-index][${BLUR_RAMP_ATTR}="-${k}"]:not(.st-preview-line) > .line`,
                ]).join(',\n');

                const amount = Math.round(config.blurAmount * factor * 100) / 100;
                return `${targets} {\n    ${filterDecl(`blur(${amount}px)`, glowNormalFn, shadowFilter)}\n}`;
            });
            lyrics.push(rampRules.join('\n'));
        }

        const unblurFilter = filterDecl(glowNormalFn, shadowFilter) || `filter: none !important;`;
        const unblurTargets = [
            ...ALL.map(b => `${b} [data-index].st-preview-line > .line`),
            ...ALL.map(b => `${b} [data-index].st-preview-line > .line.Sung`),
            ...ALL.map(b => `${b} [data-index].st-preview-line > .line.NotSung`),
            ...sltShared([
                '[data-index].st-preview-line .slt-interleaved-translation',
                '[data-index].st-preview-line .slt-bg-translation',
                '[data-index].st-preview-line .slt-replace-line',
                '.slt-replace-line.Active',
                '.slt-replace-line.active',
                '.line.Active + .slt-replace-line',
                '.slt-interleaved-translation.Active',
                '.slt-interleaved-translation.active',
                '.line.Active + .slt-interleaved-translation',
                '.slt-bg-translation.Active',
                '.slt-bg-translation.active',
                '.line.bg-line.Active + .slt-bg-translation',
            ]),
        ];
        lyrics.push(`
${unblurTargets.join(',\n')} {
    ${unblurFilter}
}
`);
    }

    if (config.blurSungWords) {
        const sungWordTargets = ALL.flatMap(b => [
            `${b} .line.Active .word.st-sung-word`,
            `${b} .line.Active .letterGroup.st-sung-word`,
        ]).join(',\n');
        const sungWordTransitions = ALL.flatMap(b => [
            `${b} .line.Active .word`,
            `${b} .line.Active .letterGroup`,
        ]).join(',\n');
        lyrics.push(`
${sungWordTransitions} {
    transition-property: color, -webkit-text-fill-color, filter !important;
    transition-duration: 180ms !important;
    transition-timing-function: linear !important;
}
${sungWordTargets} {
    filter: blur(${config.blurSungWordsAmount}px) opacity(${config.blurSungWordsOpacity}) !important;
}
`);
    }

    if (config.textShadowEnabled) {
        const shadowTargets = [
            ...ALL.map(b => `${b} .line`),
            ...sltShared([
                '.slt-replace-line',
                '.slt-interleaved-translation',
                '.slt-bg-translation',
            ]),
        ].join(',\n');
        lyrics.push(`
${shadowTargets} {
    ${filterDecl(shadowFilter)}
}
`);
    }

    if (config.textStrokeEnabled && config.textStrokeWidth > 0) {
        const strokeWidth = round(clamp(config.textStrokeWidth, 0, 3), 2);
        const strokeTargets = [
            ...ALL.flatMap(b => [
                `${b} .line`,
                `${b} .line :is(.word, .letter, .letterGroup)`,
            ]),
            ...sltShared([
                '.slt-replace-line',
                '.slt-replace-line .slt-replace-word',
                '.slt-interleaved-translation',
                '.slt-interleaved-translation .slt-sync-word',
                '.slt-bg-translation',
                '.slt-bg-translation .slt-sync-word',
            ]),
        ].join(',\n');
        lyrics.push(`
${strokeTargets} {
    -webkit-text-stroke: ${strokeWidth}px ${config.textStrokeColor} !important;
    paint-order: stroke fill !important;
}
`);
    }

    if (config.lineWindowEnabled) {
        const sungN = Math.min(Math.max(Math.round(config.lineWindowSungLines), 0), 10);
        const unsungN = Math.min(Math.max(Math.round(config.lineWindowUnsungLines), 0), 10);

        const fadeMs = config.lineWindowFadeStyle === 'cut'
            ? 0
            : Math.min(Math.max(Math.round(config.lineWindowFadeMs), 0), 1000);
        const gradient = config.lineWindowFadeStyle === 'gradient';
        const edgeBlur = Math.min(Math.max(config.lineWindowEdgeBlur, 0), 6);

        lyrics.push(`
${ALL.map(b => `${b} [data-index]:has(> .line:not(.static)):not([${LINE_WINDOW_ATTR}]):not([data-lyrics-type="Static"] *)`).join(',\n')} {
    opacity: 0 !important;
    visibility: hidden !important;
    pointer-events: none !important;
    transition: transform 0.5s cubic-bezier(0.22, 1, 0.36, 1), opacity ${fadeMs}ms ease, filter ${fadeMs}ms ease, visibility 0s linear ${fadeMs}ms !important;
}
${ALL.map(b => `${b} [data-index][${LINE_WINDOW_ATTR}]`).join(',\n')} {
    opacity: 1 !important;
    visibility: visible !important;
    pointer-events: auto !important;
    filter: none !important;
    transition: transform 0.5s cubic-bezier(0.22, 1, 0.36, 1), opacity ${fadeMs}ms ease, filter ${fadeMs}ms ease, visibility 0s !important;
}
`);

        const sides: Array<[number, number]> = [[-1, sungN], [1, unsungN]];
        for (const [sign, n] of sides) {
            for (let d = 1; d <= n; d++) {
                const decls: string[] = [];
                if (gradient) decls.push(`opacity: ${(1 - d / (n + 1)).toFixed(3)} !important;`);
                if (edgeBlur > 0) decls.push(`filter: blur(${(edgeBlur * d / n).toFixed(2)}px) !important;`);
                if (decls.length === 0) continue;
                lyrics.push(`
${ALL.map(b => `${b} [data-index][${LINE_WINDOW_ATTR}="${sign * d}"]`).join(',\n')} {
    ${decls.join('\n    ')}
}
`);
            }
        }

        if (config.lineWindowHoverReveal) {
            lyrics.push(`
${ALL.map(b => `${b}:hover [data-index]:has(> .line)`).join(',\n')} {
    opacity: 1 !important;
    visibility: visible !important;
    pointer-events: auto !important;
    filter: none !important;
    transition: transform 0.5s cubic-bezier(0.22, 1, 0.36, 1), opacity ${fadeMs}ms ease, filter ${fadeMs}ms ease, visibility 0s !important;
}
`);
        }
    }

    if (config.coverVizEnabled) {
        css.push(`
#SpicyLyricsPage > #${COVER_VIZ_ID} {
    position: absolute !important;
    z-index: 11 !important;
    pointer-events: none !important;
    display: block;
}
`);
    }

    if (config.captionModeEnabled || captionVideoOverride() === true) {
        css.push(captionCSS(config));
    }

    css.push(customCanvasCSS());

    if (config.bgGlowEnabled) {
        const bgGlowTargets = ALL.flatMap(b => [
            `${b} .line.Active`,
            `${b} .line.Active .word`,
            `${b} .line.Active .letter`,
            `${b} .line.Active .letterGroup`,
        ]).join(',\n');
        lyrics.push(`
${bgGlowTargets} {
    ${bgGlowDecl}
}
`);
    }

    if (config.disableHighlight) {
        const states = ['Active', 'Sung', 'NotSung'];
        const highlightTargets = ALL.flatMap(b =>
            states.flatMap(s => [
                `${b} .line.${s}`,
                `${b} .line.${s} .word`,
                `${b} .line.${s} .letter`,
                `${b} .line.${s} .syllable`,
                `${b} .line.${s} .syllableGroup`,
            ])
        ).join(',\n');
        const highlightSilhouetteTargets = ALL.flatMap(b =>
            ['Sung', 'NotSung'].flatMap(s => [
                `${b} .line.${s}`,
                `${b} .line.${s} .word`,
                `${b} .line.${s} .letter`,
            ])
        ).join(',\n');
        lyrics.push(`
${highlightTargets} {
    ${colorRule(config.highlightColor)}
    transition-property: color, -webkit-text-fill-color, opacity, filter, transform !important;
    transition-duration: var(--st-lyric-snap, ${lyricSnapMs}ms) !important;
    transition-timing-function: linear !important;
}
${highlightSilhouetteTargets} {
    ${silhouetteRule(config.highlightColor, '--gradient-alpha-end', 0.35)}
}
`);
    }

    const flat = config.disableHighlight ? config.highlightColor : '';
    const BLOOM_LINE = '#SpicyLyricsPage.SpicyRenderer.BloomRenderer .LyricsContainer .LyricsContent .SpicyLyricsScrollContainer[data-lyrics-type="Line"]';
    lyrics.push(`
${BLOOM_LINE} .line.Active:not(.musical-line) {
    ${flat ? colorRule(flat) : activeGrad}
    ${bgGlowDecl || 'text-shadow: none !important;'}
}
${BLOOM_LINE} .line.Sung:not(.musical-line) {
    ${flat ? colorRule(flat) : sungGrad}
    ${silhouetteRule(flat || config.sungLineColor, flat ? '--gradient-alpha-end' : '--gradient-alpha', flat ? 0.35 : 0.85)}
}
${BLOOM_LINE} .line.NotSung:not(.musical-line) {
    ${flat ? colorRule(flat) : notSungGrad}
    ${silhouetteRule(flat || config.notSungLineColor, '--gradient-alpha-end', 0.35)}
}
`);

    const romanLitColor = flat || (config.gradientEnabled ? config.gradientStartColor : config.activeLineColor);
    const romanActive = hexToRgb(romanLitColor);
    const romanAhead = hexToRgb(flat || (config.gradientEnabled ? config.gradientEndColor : config.activeLineColor));
    const romanRow = (state: string, color: string) => {
        const rgb = hexToRgb(color);
        return `${ALL.map(base => `${base} .line.${state} .RomanizedRow`).join(',\n')} {
    text-shadow: 0 0 var(--BlurAmount, 0) rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, var(--RomanizedAlpha, 1)) !important;
}`;
    };
    lyrics.push(`
${romanRow('Active', romanLitColor)}
${romanRow('Sung', flat || config.sungLineColor)}
${romanRow('NotSung', flat || config.notSungLineColor)}
${ALL.map(b => `${b} .line.Active .RomanizedRow.Timed`).join(',\n')} {
    text-shadow: none !important;
}
${ALL.map(b => `${b} .line.Active .RomanizedRow.Timed .RomanizedPiece`).join(',\n')} {
    background-image: linear-gradient(
        to right,
        rgba(${romanActive.r}, ${romanActive.g}, ${romanActive.b}, var(--gradient-alpha, 1)) var(--RomanizedPosition, -20%),
        rgba(${romanAhead.r}, ${romanAhead.g}, ${romanAhead.b}, var(--gradient-alpha-end, 0.5)) calc(var(--RomanizedPosition, -20%) + 20%)
    ) !important;
}
`);

    if (config.pageBgOverlay) {
        css.push(`
#SpicyLyricsPage:not(.CardMode):not(.CompactMode) .LyricsContainer::before,
#SpicyLyricsPage.CompactMode .ContentBox::after {
    content: '';
    position: absolute;
    inset: 0;
    background: ${hexToRgba(config.pageBgColor, config.pageBgOpacity)};
    pointer-events: none;
    z-index: 0;
}
#SpicyLyricsPage .LyricsContainer {
    position: relative;
}
#SpicyLyricsPage.SpicyRenderer .LyricsContainer .LyricsContent,
.spicy-pip-wrapper #SpicyLyricsPage .LyricsContainer .LyricsContent,
.spicy-pip-wrapper #SpicyLyricsPage .LyricsContent {
    position: relative;
    z-index: 1;
}
#SpicyLyricsPage.CompactMode .ContentBox {
    position: relative;
}
`);
    }

    if (config.animBgEnabled && !config.animBgHideOnCanvas) {
        css.push(`
#SpicyLyricsPage#SpicyLyricsPage.CanvasImmersive:not(.CardMode) > #${ANIM_BG_LAYER_ID} {
    z-index: auto !important;
}
`);
    }

    if (config.pageBgOverlay || (config.pageBgImageEnabled && config.pageBgImage) || (config.animBgEnabled && config.animBgHideOnCanvas)) {
        css.push(`
${config.animBgHideOnCanvas ? `#SpicyLyricsPage#SpicyLyricsPage.CanvasImmersive:not(.CardMode) #${ANIM_BG_LAYER_ID},
` : ''}#SpicyLyricsPage#SpicyLyricsPage.CanvasImmersive:not(.CardMode) #${BG_IMAGE_LAYER_ID},
#SpicyLyricsPage#SpicyLyricsPage.CanvasImmersive:not(.CardMode):not(.CompactMode) .LyricsContainer::before,
#SpicyLyricsPage#SpicyLyricsPage.CanvasImmersive.CompactMode .ContentBox::after {
    opacity: 0 !important;
    transition: opacity var(--CanvasFade, 0.6s) ease !important;
}
`);
    }

    if (config.pageBgImageEnabled && config.pageBgImage) {
        const bgBlur = Math.round(clamp(config.pageBgImageBlur, 0, 40));
        const bgDim = clamp(config.pageBgImageDim, 0, 1);
        css.push(`
#SpicyLyricsPage #${BG_IMAGE_LAYER_ID} {
    position: absolute !important;
    inset: 0 !important;
    z-index: -2 !important;
    overflow: hidden !important;
    pointer-events: none !important;
}
#SpicyLyricsPage #${BG_IMAGE_LAYER_ID}::before,
#SpicyLyricsPage #${BG_IMAGE_LAYER_ID}::after {
    content: '' !important;
    position: absolute !important;
    pointer-events: none !important;
}
#SpicyLyricsPage #${BG_IMAGE_LAYER_ID}::before {
    inset: ${bgBlur > 0 ? `-${bgBlur * 2}px` : '0'} !important;
    background-image: var(--st-bgimg) !important;
    background-size: ${bgImageSize(config.pageBgImageFit)} !important;
    background-repeat: ${bgImageRepeat(config.pageBgImageFit)} !important;
    background-position: ${bgImagePosition(config.pageBgImagePosition)} !important;${bgBlur > 0 ? `
    filter: blur(${bgBlur}px) !important;` : ''}
}
#SpicyLyricsPage #${BG_IMAGE_LAYER_ID}::after {
    inset: 0 !important;
    background: rgba(0, 0, 0, ${bgDim}) !important;
}
#SpicyLyricsPage.CardMode #${BG_IMAGE_LAYER_ID} {
    display: none !important;
}
#SpicyLyricsPage.${BG_IMAGE_ACTIVE_CLASS}:not(.CardMode) .spicy-dynamic-bg {
    opacity: 0 !important;
}
`);
    }

    if (config.animBgEnabled) {
        const animBlur = Math.round(clamp(config.animBgBlur, 0, 30));
        const animOpacity = clamp(config.animBgOpacity, 0.05, 1);
        css.push(`
#SpicyLyricsPage #${ANIM_BG_LAYER_ID} {
    position: absolute !important;
    inset: 0 !important;
    z-index: auto !important;
    overflow: hidden !important;
    pointer-events: none !important;
    opacity: ${animOpacity} !important;
    transition: opacity 0.4s ease !important;
}
#SpicyLyricsPage > #${ANIM_BG_LAYER_ID} {
    z-index: -2 !important;
}
#SpicyLyricsPage #${ANIM_BG_LAYER_ID} > canvas {
    position: absolute !important;
    inset: ${animBlur > 0 ? `-${animBlur * 2}px` : '0'} !important;
    width: ${animBlur > 0 ? `calc(100% + ${animBlur * 4}px)` : '100%'} !important;
    height: ${animBlur > 0 ? `calc(100% + ${animBlur * 4}px)` : '100%'} !important;
    display: block !important;${animBlur > 0 ? `
    filter: blur(${animBlur}px) !important;` : ''}
}
#SpicyLyricsPage.CardMode #${ANIM_BG_LAYER_ID} {
    display: none !important;
}
#SpicyLyricsPage.${ANIM_BG_SOLID_CLASS}:not(.CardMode) .spicy-dynamic-bg {
    opacity: 0 !important;
}
`);
        if (config.animBgBackdrop === 'blend' && config.musicVideoEnabled) {
            const mvHidden = config.musicVideoCompact ? [] : ['CardMode', config.musicVideoFullscreenCompact ? 'CompactMode:not(.Fullscreen)' : `CompactMode:not(.${MV_AUTO_COMPACT_CLASS})`];
            css.push(`
#SpicyLyricsPage.st-mv-active .ContentBox > #${ANIM_BG_LAYER_ID} {
    opacity: 0 !important;
}${mvHidden.length ? `
${mvHidden.map(c => `#SpicyLyricsPage.${c}.st-mv-active .ContentBox > #${ANIM_BG_LAYER_ID}`).join(',\n')} {
    opacity: ${animOpacity} !important;
}` : ''}
`);
        }
    }

    if (sltIndep) {
        lyrics.push(...translationCSS(config));
    }

    if (config.sltStylingEnabled) {
        lyrics.push(learningCSS(config));
    }

    if (config.sltStylingEnabled && !config.sltIndependent) {
    const useSltColor = config.sltTranslationColorEnabled && !!config.sltTranslationColor;
    const sltBaseColor = useSltColor ? config.sltTranslationColor : config.notSungLineColor;
    const useSltGlow = config.sltGlowColorEnabled && !!config.sltGlowColor;
    const sltGlowActiveFn = config.glowEnabled && `drop-shadow(0 0 ${clampedActiveGlow}px ${useSltGlow ? config.sltGlowColor : config.activeGlowColor})`;
    const sltGlowActive = filterDecl(sltGlowActiveFn, shadowFilter);
    const sltBgGlowRgb = hexToRgb(useSltGlow ? config.sltGlowColor : config.bgGlowColor);
    const sltBgGlowDecl = config.bgGlowEnabled
        ? `text-shadow: 0 0 ${clampedBgGlow}px rgba(${sltBgGlowRgb.r}, ${sltBgGlowRgb.g}, ${sltBgGlowRgb.b}, var(--text-shadow-opacity, 1)) !important;`
        : '';
    const sltKaraokeGlowDecl = `text-shadow: 0 0 7px ${hexToRgba(useSltGlow ? config.sltGlowColor : (config.gradientEnabled ? config.gradientStartColor : config.activeLineColor), 0.5)} !important;`;
    if (sltFontFamilyDecl) {
        lyrics.push(`
#SpicyLyricsPage .slt-interleaved-translation.slt-interleaved-translation,
#SpicyLyricsPage .slt-interleaved-translation.slt-interleaved-translation *,
#SpicyLyricsPage .slt-bg-translation.slt-bg-translation,
#SpicyLyricsPage .slt-bg-translation.slt-bg-translation *,
#SpicyLyricsPage .slt-replace-line.slt-replace-line,
#SpicyLyricsPage .slt-replace-line.slt-replace-line * {
    ${sltFontFamilyDecl}
}
`);
    }
    const sltHlStartRgb = hexToRgb(config.sltHighlightStartColor);
    const sltHlEndRgb = hexToRgb(config.sltHighlightEndColor);
    const sltHlGrad = gradientRule(sltHlStartRgb.r, sltHlStartRgb.g, sltHlStartRgb.b, sltHlEndRgb.r, sltHlEndRgb.g, sltHlEndRgb.b, gradientFeather);
    const activeGrad = sltHlGrad;
    const sungGrad = sltHlGrad;
    const notSungGrad = colorRule(sltBaseColor);
    const sltActiveOpacity = Math.round(config.activeLineOpacity * config.sltTranslationOpacity * 1000) / 1000;
    const sltSungOpacity = Math.round(config.sungLineOpacity * config.sltTranslationOpacity * 1000) / 1000;
    const sltNotSungOpacity = Math.round(config.notSungLineOpacity * config.sltTranslationOpacity * 1000) / 1000;
    lyrics.push(`
.slt-replace-line {
    ${buildProps(notSungGrad, `opacity: ${config.sltTranslationOpacity} !important;`, sltFontOverrides)}
    transition-property: opacity, filter, transform, color, -webkit-text-fill-color, --gradient-position, --gradient-offset, --gradient-alpha, --gradient-alpha-end !important;
    transition-duration: ${lyricTransitionMs}ms !important;
    transition-timing-function: linear !important;
    backface-visibility: hidden !important;
}

.slt-replace-line:has(.slt-replace-word) {
    background-image: none !important;
    -webkit-text-fill-color: ${sltBaseColor} !important;
}

.slt-replace-word {
    ${notSungGrad}
    ${sltFontFamilyDecl}
    display: inline-block !important;
    white-space: pre-wrap !important;
    transition-property: color, -webkit-text-fill-color, transform, text-shadow !important;
    transition-duration: ${lyricSnapMs}ms !important;
    transition-timing-function: linear !important;
    backface-visibility: hidden !important;
}

.slt-interleaved-translation:not(.slt-sync-translation) {
    ${buildProps(
        notSungGrad,
        `opacity: ${config.sltTranslationOpacity} !important;`,
        sltFontOverrides,
    )}
    transition-property: opacity, filter, transform, color, -webkit-text-fill-color, --gradient-position, --gradient-offset, --gradient-alpha, --gradient-alpha-end !important;
    transition-duration: ${lyricTransitionMs}ms !important;
    transition-timing-function: linear !important;
    backface-visibility: hidden !important;
}

.slt-sync-translation.slt-interleaved-translation,
.slt-bg-translation {
    ${buildProps(
        notSungGrad,
        `opacity: ${config.sltTranslationOpacity} !important;`,
        `background-size: 100% 100% !important;`,
        `background-repeat: no-repeat !important;`,
        `-webkit-box-decoration-break: slice !important;`,
        `box-decoration-break: slice !important;`,
        sltFontOverrides,
    )}
    transition-property: opacity, filter, transform, color, -webkit-text-fill-color, --gradient-position, --gradient-offset, --gradient-alpha, --gradient-alpha-end !important;
    transition-duration: ${lyricTransitionMs}ms !important;
    transition-timing-function: linear !important;
    backface-visibility: hidden !important;
}

.slt-bg-translation {
    font-size: calc(1em * ${round(sltCombinedScale * sltBgScale, 4)}) !important;
}

.slt-sync-translation.slt-interleaved-translation:has(.slt-sync-word),
.slt-bg-translation:has(.slt-sync-word) {
    background-image: none !important;
    -webkit-text-fill-color: ${sltBaseColor} !important;
}

.slt-sync-word {
    ${notSungGrad}
    ${sltFontFamilyDecl}
    display: inline-block !important;
    white-space: pre-wrap !important;
    transition-property: color, -webkit-text-fill-color, transform, text-shadow !important;
    transition-duration: ${lyricSnapMs}ms !important;
    transition-timing-function: linear !important;
    backface-visibility: hidden !important;
}

.slt-replace-line.Active,
.slt-replace-line.active,
.line.Active + .slt-replace-line {
    ${buildProps(activeGrad, `opacity: ${sltActiveOpacity} !important;`, sltGlowActive)}
}

.slt-replace-line.active .slt-replace-word.word-active,
.slt-replace-line.Active .slt-replace-word.word-active {
    ${buildProps(activeGrad, scaleEffect, sltBgGlowDecl || sltKaraokeGlowDecl)}
}

.line.Active + .slt-interleaved-translation:not(.slt-sync-translation),
.slt-interleaved-translation.active:not(.slt-sync-translation),
.slt-interleaved-translation.Active:not(.slt-sync-translation) {
    ${buildProps(
        activeGrad,
        `opacity: ${sltActiveOpacity} !important;`,
        sltGlowActive,
    )}
}

.line.Active + .slt-sync-translation.slt-interleaved-translation,
.slt-sync-translation.slt-interleaved-translation.active,
.line.bg-line.Active + .slt-bg-translation,
.slt-bg-translation.active,
.slt-bg-translation.Active {
    ${buildProps(
        activeGrad,
        `opacity: ${sltActiveOpacity} !important;`,
        `background-size: 100% 100% !important;`,
        `background-repeat: no-repeat !important;`,
        `-webkit-box-decoration-break: slice !important;`,
        `box-decoration-break: slice !important;`,
        sltGlowActive || `filter: none !important;`,
    )}
}

.slt-sync-word.slt-word-active {
    ${buildProps(activeGrad, scaleEffect, sltBgGlowDecl || sltKaraokeGlowDecl)}
}

.slt-replace-line.Sung,
.line.Sung + .slt-replace-line {
    ${buildProps(sungGrad, `opacity: ${sltSungOpacity} !important;`)}
}

.slt-replace-word.word-sung {
    ${sungGrad}
}

.line.Sung + .slt-interleaved-translation:not(.slt-sync-translation) {
    ${buildProps(
        sungGrad,
        `opacity: ${sltSungOpacity} !important;`,
    )}
}

.line.Sung + .slt-sync-translation.slt-interleaved-translation,
.line.bg-line.Sung + .slt-bg-translation,
.slt-bg-translation.Sung {
    ${buildProps(
        sungGrad,
        `opacity: ${sltSungOpacity} !important;`,
        `--gradient-position: 100% !important;`,
        `background-size: 100% 100% !important;`,
        `background-repeat: no-repeat !important;`,
        `-webkit-box-decoration-break: slice !important;`,
        `box-decoration-break: slice !important;`,
    )}
}

.slt-sync-word.slt-word-past {
    ${sungGrad}
}

.slt-replace-line.NotSung,
.line.NotSung + .slt-replace-line {
    ${buildProps(notSungGrad, `opacity: ${sltNotSungOpacity} !important;`)}
}

.slt-replace-word.word-notsung,
.slt-replace-word.word-notsng {
    ${notSungGrad}
}

.line.NotSung + .slt-interleaved-translation:not(.slt-sync-translation) {
    ${buildProps(
        notSungGrad,
        `opacity: ${sltNotSungOpacity} !important;`,
    )}
}

.line.NotSung + .slt-sync-translation.slt-interleaved-translation,
.line.bg-line.NotSung + .slt-bg-translation,
.slt-bg-translation.NotSung {
    ${buildProps(
        notSungGrad,
        `opacity: ${sltNotSungOpacity} !important;`,
        `--gradient-position: -20% !important;`,
        `background-size: 100% 100% !important;`,
        `background-repeat: no-repeat !important;`,
        `-webkit-box-decoration-break: slice !important;`,
        `box-decoration-break: slice !important;`,
    )}
}

.slt-sync-word.slt-word-future {
    ${notSungGrad}
}

#SpicyLyricsPage .slt-replace-line:has(.slt-replace-word),
#SpicyLyricsPage .slt-sync-translation.slt-interleaved-translation:has(.slt-sync-word),
#SpicyLyricsPage .slt-bg-translation:has(.slt-sync-word) {
    background-image: none !important;
}
`);
    lyrics.push(learningHeaderCSS(
        config.sltHighlightStartColor,
        sltCombinedScale,
        `opacity: ${sltActiveOpacity} !important;`,
        `font-weight: ${config.fontWeight} !important;`,
        config.textStrokeEnabled && config.textStrokeWidth > 0
            && `-webkit-text-stroke: ${round(clamp(config.textStrokeWidth, 0, 3), 2)}px ${config.textStrokeColor} !important;\n    paint-order: stroke fill !important;`,
        sltGlowActive,
    ));
    }

    if (shrinkLines) {
        const focusS = round(clamp(Number(config.focusDuration) || 0.5, 0.1, 1.5), 3);
        const baseDur = config.disableHighlight ? `var(--st-lyric-snap, ${lyricSnapMs}ms)` : 'var(--st-lyric-transition)';
        const props = ['opacity', 'filter', 'transform', 'color', '-webkit-text-fill-color', '--gradient-position', '--gradient-offset', '--gradient-alpha', '--gradient-alpha-end'];
        const inactive = ALL.flatMap(b => [`${b} .line.Sung`, `${b} .line.NotSung`]);
        lyrics.push(`
${ALL.flatMap(b => [`${b} .line.line`, `${b} .line.Sung`, `${b} .line.NotSung`, `${b} .line.Active`]).join(',\n')} {
    transition-property: ${props.join(', ')} !important;
    transition-duration: ${props.map(p => p === 'transform' ? `${focusS}s` : baseDur).join(', ')} !important;
    transition-timing-function: ${props.map(p => p === 'transform' ? 'cubic-bezier(0.22, 1, 0.36, 1)' : 'linear').join(', ')} !important;
    will-change: transform !important;
}
${inactive.join(',\n')} {
    transform: scale3d(${inactiveScale}, ${inactiveScale}, 1) !important;
}
${scaleEffect ? '' : `${ALL.map(b => `${b} .line.Active`).join(',\n')} {
    transform: scale3d(1, 1, 1) !important;
}`}
${lineOriginRules(ALL.flatMap(b => [`${b} .line.Sung`, `${b} .line.NotSung`, `${b} .line.Active`]))}
`);
    }

    lyrics.push(...wordEffectCSS(config, ALL, wordBaseShadow, !sltIndep));

    if (scaleInOn) {
        const scaleInTargets = [
            ...ALL.map(b => `${b} .line.Active`),
            ...sltShared([
                '.slt-replace-line.Active',
                '.slt-replace-line.active',
                '.line.Active + .slt-replace-line',
                '.slt-interleaved-translation.Active',
                '.slt-interleaved-translation.active',
                '.line.Active + .slt-interleaved-translation',
                '.slt-bg-translation.Active',
                '.slt-bg-translation.active',
                '.line.bg-line.Active + .slt-bg-translation',
            ]),
        ].join(',\n');
        lyrics.push(`
@keyframes st-line-scale-in {
    from { transform: scale3d(${config.scaleInFrom}, ${config.scaleInFrom}, 1); }
    to { transform: scale3d(${config.scaleActive}, ${config.scaleActive}, 1); }
}
${scaleInTargets} {
    animation: ${[`st-line-scale-in ${config.scaleInDuration}s cubic-bezier(0.16, 1, 0.3, 1) both`, pulseAnim].filter(Boolean).join(', ')} !important;
    will-change: transform${glowPulseOn ? ', filter' : ''} !important;
}
${lineOriginRules([
    ...ALL.map(b => `${b} .line.Active`),
    ...sltShared([
        '.slt-replace-line.Active',
        '.slt-interleaved-translation.Active',
        '.slt-bg-translation.Active',
    ]),
])}
`);
    }

    if (config.glowEnabled || config.textShadowEnabled) {
        lyrics.push(`
${SIDEBAR.map(b => `${b} .line.Active`).join(',\n')} {
    ${glowSidebar}
}
`);
    }

    const PLAYER = ['#SpicyLyricsPage', '.spicy-pip-wrapper #SpicyLyricsPage'];
    const playerSel = (mod: string, rest: string) => PLAYER.map(p => `${p}${mod} ${rest}`).join(',\n');

    if (config.playerStylingEnabled) {
        const radius = Math.min(Math.max(config.playerArtRadius, 0), 50);
        const barT = Math.min(Math.max(config.playerProgressThickness, 0.5), 5);

        const artTargets = [
            ...PLAYER.map(p => `${p} .ContentBox .NowBar .MediaImageContainer`),
            '.spicy-pip-wrapper #SpicyLyricsPage.CompactMode .ContentBox .NowBar .Header .MediaBox:not(:hover) .MediaImageContainer',
            '.spicy-pip-wrapper #SpicyLyricsPage.CompactMode .ContentBox .NowBar .Header .MediaBox:hover .MediaImageContainer',
        ];
        css.push(`
${artTargets.join(',\n')} {
    border-radius: ${radius}% !important;
    --BorderRadius: ${radius}% !important;
}
`);

        if (barT !== 1) {
            const SKINS = [
                { mod: '.Exp_NewProgressBar', bar: 2.2, header: 1.7, barHover: 3, headerHover: 2.3, canvas: 1.5, canvasHover: 2.6 },
                { mod: ':not(.Exp_NewProgressBar)', bar: 1.3, header: 1, barHover: 0, headerHover: 0, canvas: 0.9, canvasHover: 0 },
            ];
            const CANVAS = '.CanvasImmersive:not(.CompactMode):not(.ForcedCompactMode)';
            const barHeight = (cqh: number) => `height: calc(${cqh}cqh * ${barT}) !important;`;
            const canvasRules = (mod: string, state: string, cqw: number) => !cqw ? '' : `
${playerSel(`${mod}${CANVAS}`, `.ContentBox .NowBar .Timeline .SliderBar${state}`)} {
    height: min(calc(${cqw}cqw * ${barT}), 4cqw) !important;
}
`;
            const barRules = (mod: string, state: string, bar: number, header: number) => !bar ? '' : `
${playerSel(mod, `.Timeline .SliderBar${state}`)} {
    ${barHeight(bar)}
}
${playerSel(mod, `.Header > .Timeline .SliderBar${state}`)} {
    ${barHeight(header)}
}
`;
            css.push(SKINS.map(s =>
                barRules(s.mod, '', s.bar, s.header) +
                barRules(s.mod, ':is(:hover, .Dragging)', s.barHover, s.headerHover) +
                canvasRules(s.mod, '', s.canvas) +
                canvasRules(s.mod, ':is(:hover, .Dragging)', s.canvasHover)
            ).join('\n'));
        }

        if (config.playerAccentEnabled) {
            const accent = config.playerAccentColor;
            css.push(`
${playerSel(':not(.Exp_NewProgressBar)', '.Timeline .SliderBar')},
${playerSel(':not(.Exp_NewProgressBar)', '.VolumeControl')} {
    --TraveledColor: ${accent} !important;
}
${playerSel(':not(.Exp_NewProgressBar)', '.Timeline .SliderBar .Handle')},
${playerSel(':not(.Exp_NewProgressBar)', '.VolumeControl .Handle')} {
    background: ${readableOn(accent)} !important;
}
${playerSel('.Exp_NewProgressBar', '.Timeline .SliderBar::before')},
${playerSel('.Exp_NewProgressBar', '.VolumeControl .VolumeFill')} {
    background: ${accent} !important;
}
${playerSel('.Exp_NewProgressBar', '.VolumeControl.IconOnFill .VolumeIcon')} {
    fill: ${readableOn(accent)} !important;
}
`);
        }

        if (config.playerHideShuffle) {
            css.push(`${PLAYER.map(p => `${p} .PlaybackControls .ShuffleToggle`).join(',\n')} {\n    display: none !important;\n}`);
        }
        if (config.playerHideRepeat) {
            css.push(`${PLAYER.map(p => `${p} .PlaybackControls .LoopToggle`).join(',\n')} {\n    display: none !important;\n}`);
        }
        if (config.playerHideLike) {
            css.push(`${PLAYER.map(p => `${p} .NowBar .Heart`).join(',\n')} {\n    display: none !important;\n}`);
        }
        if (config.playerHideVolume) {
            css.push(`${PLAYER.map(p => `${p} .VolumeControl`).join(',\n')} {\n    display: none !important;\n}`);
        }
        if (config.playerHideProgress === 'hover' || config.playerHideProgress === 'always') {
            const bar = PLAYER.map(p => `${p}#SpicyLyricsPage .ContentBox .NowBar .Timeline`);
            const hidden = config.playerHideProgress === 'always'
                ? bar.map(b => `${b}:not(:hover):not(:has(.Dragging))`)
                : [
                    ...PLAYER.map(p => `${p}#SpicyLyricsPage:not(:hover) .ContentBox .NowBar .Timeline:not(:has(.Dragging))`),
                    ...PLAYER.map(p => `${p}#SpicyLyricsPage.st-fs-idle .ContentBox .NowBar .Timeline:not(:hover):not(:has(.Dragging))`),
                ];
            css.push(`
${bar.join(',\n')} {
    transition: opacity 0.25s ease !important;
}
${hidden.join(',\n')} {
    opacity: 0 !important;
}
`);
        }
        if (config.playerHideViewControls) {
            css.push(`
${PLAYER.map(p => `${p}#SpicyLyricsPage .ContentBox .ViewControls`).join(',\n')} {
    opacity: 0 !important;
    transition: opacity 0.2s ease !important;
}
${PLAYER.map(p => `${p}#SpicyLyricsPage .ContentBox .ViewControls:is(:hover, :focus-within)`).join(',\n')} {
    opacity: 1 !important;
}
`);
        }

        if (config.playerControlsAnimation) {
            const notFs = PLAYER.map(p => `${p}:not(.Fullscreen)`);
            css.push(`
${PLAYER.map(p => `${p} .PlaybackControls .PlaybackControl`).join(',\n')} {
    --ShrinkScale: 0.86;
    --ShrinkDelta: calc(1 - var(--ShrinkScale));
    transition: transform 0.18s cubic-bezier(0.34, 1.56, 0.64, 1), filter 0.175s ease-out, opacity 0.175s cubic-bezier(0.37, 0, 0.63, 1) !important;
}
${PLAYER.map(p => `${p} .PlaybackControls .PlaybackControl:hover`).join(',\n')} {
    filter: drop-shadow(0 0 6px rgba(255, 255, 255, 0.55)) !important;
}
${notFs.map(p => `${p} .PlaybackControls .PlaybackControl:hover:not(.Pressed)`).join(',\n')} {
    transform: scale(1.18);
}
${notFs.map(p => `${p} .PlaybackControls .PlaybackControl.Pressed`).join(',\n')} {
    transform: scale(var(--ShrinkScale));
}
`);
        }
    }

    if (config.musicVideoEnabled) {
        const mvDim = Math.min(Math.max(config.musicVideoDim, 0), 1);
        const mvMix = round(clamp(config.musicVideoBlend, 0.1, 1), 3);
        const mvFit = config.musicVideoFit;
        const mvIframeSizes: Record<string, string> = {
            zoom: `    min-width: calc(100% + max(160px, 24%)) !important;
    min-height: calc(100% + max(160px, 24%)) !important;
    width: auto !important;
    height: auto !important;`,
            cover: `    min-width: 100% !important;
    min-height: 100% !important;
    width: auto !important;
    height: auto !important;`,
            contain: `    min-width: 0 !important;
    min-height: 0 !important;
    width: min(100cqw, calc(100cqh * 16 / 9)) !important;
    height: auto !important;`,
            blend: `    min-width: 0 !important;
    min-height: 0 !important;
    width: min(100cqw, calc(100cqh * 16 / 9)) !important;
    height: auto !important;`,
            stretch: `    min-width: 0 !important;
    min-height: 0 !important;
    width: 100cqw !important;
    height: auto !important;`,
        };
        const mvIframeSize = mvIframeSizes[mvFit] ?? mvIframeSizes.zoom;
        const mvFade = clamp(Number(config.musicVideoPlayerFade) || 0, 0, 100);
        const mvPlayerFade = mvFade > 0 ? `
#SpicyLyricsPage.st-mv-active:not(.CardMode) .ContentBox .NowBar {
    opacity: ${round(1 - mvFade / 100, 3)} !important;
    transition: opacity 0.3s ease !important;
}
#SpicyLyricsPage.st-mv-active:not(.CardMode) .ContentBox .NowBar:hover {
    opacity: 1 !important;
}` : '';
        const mvBackdrop = config.musicVideoBackdrop === 'blend' ? `
#SpicyLyricsPage.st-mv-active:not(.st-mv-boxed) .spicy-dynamic-bg {
    opacity: ${round(1 - mvMix, 3)} !important;
    transition: opacity 0.4s ease !important;
}
#SpicyLyricsPage.st-mv-active.${BG_IMAGE_ACTIVE_CLASS}:not(.CardMode) #${MUSIC_VIDEO_ID},
#SpicyLyricsPage.st-mv-active.${ANIM_BG_SOLID_CLASS}:not(.CardMode) #${MUSIC_VIDEO_ID},
#SpicyLyricsPage.st-mv-active.st-mv-boxed:not(.CardMode) #${MUSIC_VIDEO_ID} {
    opacity: ${mvMix} !important;
}
` : `
#SpicyLyricsPage.st-mv-active:not(.st-mv-boxed) .spicy-dynamic-bg {
    opacity: 0 !important;
    transition: opacity 0.4s ease !important;
}
#SpicyLyricsPage.st-mv-active:not(.st-mv-boxed) .LyricsContainer::before,
#SpicyLyricsPage.st-mv-active.CompactMode:not(.st-mv-boxed) .ContentBox::after {
    background: transparent !important;
}
`;
        const mvStage = `
#SpicyLyricsPage #${MUSIC_VIDEO_ID}.st-mv-js {
    inset: auto !important;
    left: var(--st-mv-x, 0px) !important;
    top: var(--st-mv-y, 0px) !important;
    width: var(--st-mv-w, 100%) !important;
    height: var(--st-mv-h, 100%) !important;
    -webkit-mask-image: var(--st-mv-mask-x, none) !important;
    mask-image: var(--st-mv-mask-x, none) !important;
}
#SpicyLyricsPage #${MUSIC_VIDEO_ID}.st-mv-js iframe,
#SpicyLyricsPage #${MUSIC_VIDEO_ID}.st-mv-js video {
    inset: auto !important;
    left: var(--st-mv-fx, 0px) !important;
    top: var(--st-mv-fy, 0px) !important;
    width: var(--st-mv-fw, 100%) !important;
    height: var(--st-mv-fh, 100%) !important;
    min-width: 0 !important;
    min-height: 0 !important;
    max-width: none !important;
    max-height: none !important;
    aspect-ratio: auto !important;
    transform: var(--st-mv-ft, none) !important;
    transform-origin: 0 0 !important;
    object-fit: fill !important;
    -webkit-mask-image: var(--st-mv-mask-y, none) !important;
    mask-image: var(--st-mv-mask-y, none) !important;
}
#SpicyLyricsPage.st-mv-active.st-mv-boxed .spicy-dynamic-bg,
#SpicyLyricsPage.st-mv-active.st-mv-boxed .ContentBox > #${ANIM_BG_LAYER_ID} {
    z-index: -2 !important;
}
#SpicyLyricsPage.st-mv-dock .ContentBox > .CanvasAmbient,
#SpicyLyricsPage.st-mv-dock .ContentBox > .CanvasStage {
    opacity: 0 !important;
}
#SpicyLyricsPage.st-mv-dock.st-mv-boxed:not(.${BG_IMAGE_ACTIVE_CLASS}):not(.${ANIM_BG_SOLID_CLASS}) .ContentBox > canvas.spicy-dynamic-bg {
    opacity: 1 !important;
}
#SpicyLyricsPage.st-mv-active.st-mv-stage:not(.CardMode) .ContentBox .NowBar .Header .MediaBox .MediaImageContainer {
    opacity: 0 !important;
    transition: opacity 0.4s ease !important;
}
#SpicyLyricsPage.st-mv-active.st-mv-stage:not(.CardMode):not(.st-mv-dock) .ContentBox .NowBar .Header .MediaBox:hover .MediaImageContainer {
    opacity: 1 !important;
}`;
        css.push(`
#SpicyLyricsPage #${MUSIC_VIDEO_ID} {
    position: absolute !important;
    inset: 0 !important;
    z-index: -1 !important;
    overflow: hidden !important;
    container-type: size !important;
    pointer-events: none !important;
    opacity: 0 !important;
    transition: opacity 0.4s ease !important;
}
#SpicyLyricsPage.st-mv-active #${MUSIC_VIDEO_ID} {
    opacity: 1 !important;
}
#SpicyLyricsPage #${MUSIC_VIDEO_ID} video {
    position: absolute !important;
    inset: 0 !important;
    width: 100% !important;
    height: 100% !important;
    object-fit: ${mvFit === 'contain' || mvFit === 'blend' ? 'contain' : mvFit === 'stretch' ? 'fill' : 'cover'} !important;
    object-position: center !important;
    display: block !important;
    background: transparent !important;
}
#SpicyLyricsPage #${MUSIC_VIDEO_ID} video::-webkit-media-text-track-container {
    display: none !important;
}
#SpicyLyricsPage #${MUSIC_VIDEO_ID} video::cue {
    visibility: hidden !important;
    color: transparent !important;
    background: transparent !important;
}
#SpicyLyricsPage #${MUSIC_VIDEO_ID} iframe {
    position: absolute !important;
    top: 50% !important;
    left: 50% !important;
    transform: ${mvFit === 'stretch' ? 'translate(-50%, -50%) scaleY(var(--st-mv-stretch, 1))' : 'translate(-50%, -50%)'} !important;
${mvIframeSize}
    aspect-ratio: 16 / 9 !important;
    border: 0 !important;
    pointer-events: none !important;
}
#SpicyLyricsPage #${MUSIC_VIDEO_ID}::after {
    content: '' !important;
    position: absolute !important;
    inset: 0 !important;
    background: rgba(0, 0, 0, ${mvDim}) !important;
    pointer-events: none !important;
}
#SpicyLyricsPage.st-mv-active .LyricsContainer .LyricsNotice {
    display: none !important;
}${mvStage}${mvPlayerFade}${mvBackdrop}`);
        if (!config.musicVideoCompact) {
            const bgImageGuard = (config.pageBgImageEnabled && config.pageBgImage ? `:not(.${BG_IMAGE_ACTIVE_CLASS})` : '')
                + (config.animBgEnabled ? `:not(.${ANIM_BG_SOLID_CLASS})` : '');
            const compactScopes = ['CardMode', config.musicVideoFullscreenCompact ? 'CompactMode:not(.Fullscreen)' : `CompactMode:not(.${MV_AUTO_COMPACT_CLASS})`];
            css.push(`
${compactScopes.map(c => `#SpicyLyricsPage.${c} #${MUSIC_VIDEO_ID}`).join(',\n')} {
    display: none !important;
}
${compactScopes.map(c => `#SpicyLyricsPage.${c}.st-mv-active${bgImageGuard} .spicy-dynamic-bg`).join(',\n')} {
    opacity: 1 !important;
}
${compactScopes.flatMap(c => [
    `#SpicyLyricsPage.${c}.st-mv-active .LyricsContainer::before`,
    `#SpicyLyricsPage.${c}.st-mv-active .ContentBox::after`,
]).join(',\n')} {
    background: revert !important;
}
`);
        }
    }

    if (config.eqEnabled) {
        const eqU = (6 * config.eqSize).toFixed(2);
        const beatCalc = (n: number) => `calc(var(--st-eq-beat, 0.5s) * ${(n / config.eqSpeed).toFixed(3)})`;
        const u = (n: number) => `calc(var(--st-eq-u) * ${round(n)})`;
        const styleRule = (style: string, suffix: string, decl: (band: number, i: number) => string) => {
            const meta = eqStyleMeta(style);
            return eqStyleBands(meta ? meta.count : 10)
                .map((band, i) => `.st-eq[data-style="${style}"] i:nth-child(${i + 1})${suffix} { ${decl(band, i)} }`)
                .join('\n');
        };
        const bandVars = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
        const glitchBar = 'scaleY(calc(0.12 + 0.88 * var(--st-eq-amp)))';
        const swayBar = 'scaleY(calc(0.5 + 0.65 * var(--st-eq-amp)))';
        css.push(`
#SpicyLyricsPage:not(.CardMode):not(.CompactMode):not(.ForcedCompactMode) .ContentBox .NowBar .Header .Metadata {
    position: relative;
}
.st-eq {
    --st-eq-u: ${eqU}cqh;
    --st-eq-level: 0;
    --st-eq-pulse: 0;
    --st-eq-phase: 0;
    --st-eq-phase2: 0.5;
${bandVars.map(v => `    --st-eq-b${v}: 0;`).join('\n')}
${bandVars.map(v => `    --st-eq-p${v}: 0;`).join('\n')}
    position: absolute;
    top: 30cqh;
    translate: 0 -50%;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: ${u(0.45)};
    pointer-events: none;
    z-index: 5;
    color: ${config.eqColor};
    opacity: 0.92;
    visibility: hidden;
}
.st-eq-left { left: 2cqw; flex-direction: row-reverse; }
.st-eq-right { right: 2cqw; }
.st-eq i {
    --st-eq-amp: 0;
    display: block;
    background: currentColor;
}
.st-eq.st-eq-paused,
.st-eq.st-eq-paused i {
    animation-play-state: paused;
}
@media (prefers-reduced-motion: reduce) {
    .st-eq,
    .st-eq i {
        animation: none;
    }
}
`);
        const blocks: Record<string, string> = {};
        blocks.equalizer = `
.st-eq[data-style="equalizer"] {
    gap: ${u(0.3)};
}
.st-eq[data-style="equalizer"] i {
    position: relative;
    width: ${u(0.55)};
    height: ${u(3.6)};
    background: none;
}
.st-eq[data-style="equalizer"] i::before {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: ${u(0.28)};
    background: currentColor;
    will-change: transform;
}
.st-eq[data-style="equalizer"] i::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    top: 50%;
    height: max(1px, ${u(0.12)});
    margin-top: ${u(-0.06)};
    border-radius: ${u(0.06)};
    background: currentColor;
    opacity: 0.5;
    will-change: transform;
}
${styleRule('equalizer', '::before', b => `transform: scaleY(calc(0.14 + 0.86 * var(--st-eq-b${b}))); opacity: calc(0.62 + 0.38 * var(--st-eq-b${b}));`)}
${styleRule('equalizer', '::after', b => `transform: translateY(calc(var(--st-eq-u) * -1.74 * var(--st-eq-p${b})));`)}

`;
        blocks.dotwave = `
.st-eq[data-style="dotwave"] {
    gap: ${u(0.28)};
}
.st-eq[data-style="dotwave"] i {
    width: ${u(0.55)};
    height: ${u(0.55)};
    border-radius: 50%;
    will-change: transform, opacity;
}
${styleRule('dotwave', '', b => `transform: translateY(calc(var(--st-eq-u) * (0.45 - 1.35 * var(--st-eq-b${b})))) scale(calc(0.72 + 0.5 * var(--st-eq-b${b}))); opacity: calc(0.42 + 0.58 * var(--st-eq-b${b}));`)}

`;
        blocks.waveform = `
.st-eq[data-style="waveform"] {
    gap: ${u(0.32)};
}
.st-eq[data-style="waveform"] i {
    position: relative;
    width: ${u(0.4)};
    height: ${u(3.4)};
    background: none;
}
.st-eq[data-style="waveform"] i::before {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: ${u(0.2)};
    background: currentColor;
    will-change: transform;
}
.st-eq[data-style="waveform"] i::after {
    content: '';
    position: absolute;
    left: ${u(-0.05)};
    right: ${u(-0.05)};
    top: 50%;
    height: max(1px, ${u(0.1)});
    margin-top: ${u(-0.05)};
    border-radius: ${u(0.05)};
    background: currentColor;
    opacity: 0.42;
    will-change: transform, box-shadow;
}
${styleRule('waveform', '::before', b => `transform: scaleY(calc(0.05 + 0.95 * var(--st-eq-b${b})));`)}
${styleRule('waveform', '::after', b => `transform: translateY(calc(var(--st-eq-u) * -1.7 * var(--st-eq-p${b}))); box-shadow: 0 calc(var(--st-eq-u) * 3.4 * var(--st-eq-p${b})) 0 0 currentColor;`)}

`;
        blocks.ladder = `
.st-eq[data-style="ladder"] {
    flex-direction: column-reverse;
    gap: ${u(0.1)};
    transform: scaleY(calc(1 + 0.05 * var(--st-eq-pulse)));
}
.st-eq[data-style="ladder"] i {
    width: ${u(1.6)};
    height: ${u(0.22)};
    border-radius: ${u(0.07)};
    will-change: transform, opacity;
}
${styleRule('ladder', '', (b, i) => {
    const t = round((i + 0.4) / 12, 4);
    const lit = `(var(--st-eq-level) - ${t}) * 9`;
    return `opacity: clamp(0.12, calc(${lit}), 1); transform: scaleX(clamp(0.6, calc(0.6 + ${lit}), 1));`;
})}

`;
        blocks.bounce = `
.st-eq[data-style="bounce"] {
    gap: ${u(0.42)};
}
.st-eq[data-style="bounce"] i {
    width: ${u(0.7)};
    height: ${u(0.7)};
    border-radius: 50%;
    transform-origin: 50% 100%;
    animation: st-eq-bounce ${beatCalc(1)} cubic-bezier(0.3, 0, 0.25, 1) infinite;
    will-change: transform;
}
${styleRule('bounce', '', (b, i) => `--st-eq-amp: var(--st-eq-b${b}); animation-delay: ${beatCalc(-0.14 * i)}; opacity: calc(0.55 + 0.45 * var(--st-eq-b${b}));`)}
@keyframes st-eq-bounce {
    0% { transform: translateY(0) scale(1.16, 0.82); }
    38% { transform: translateY(calc(var(--st-eq-u) * -1 * (0.3 + 1.5 * var(--st-eq-amp)))) scale(0.9, 1.12); }
    74% { transform: translateY(0) scale(1.12, 0.86); }
    100% { transform: translateY(0) scale(1, 1); }
}

`;
        blocks.glitch = `
.st-eq[data-style="glitch"] {
    gap: ${u(0.32)};
}
.st-eq[data-style="glitch"] i {
    width: ${u(0.5)};
    height: ${u(3.4)};
    border-radius: ${u(0.07)};
    animation: st-eq-glitch ${beatCalc(2)} steps(1, end) infinite;
    will-change: transform, opacity;
}
${styleRule('glitch', '', (b, i) => `--st-eq-amp: var(--st-eq-b${b}); animation-delay: ${beatCalc(-0.21 * i)};`)}
@keyframes st-eq-glitch {
    0%, 100% { transform: translate(0, 0) ${glitchBar}; opacity: 1; }
    16% { transform: translate(${u(0.3)}, ${u(-0.16)}) ${glitchBar}; opacity: 0.5; }
    28% { transform: translate(${u(-0.34)}, ${u(0.12)}) ${glitchBar}; opacity: 1; }
    42% { transform: translate(${u(0.18)}, 0) ${glitchBar}; opacity: 0.78; }
    56% { transform: translate(${u(-0.1)}, ${u(-0.06)}) ${glitchBar}; opacity: 1; }
    70% { transform: translate(0, 0) ${glitchBar}; opacity: 0.88; }
}

`;
        blocks.pulsedot = `
.st-eq[data-style="pulsedot"] {
    width: ${u(3.4)};
    height: ${u(3.4)};
}
.st-eq[data-style="pulsedot"] i:first-child {
    position: absolute;
    top: 50%;
    left: 50%;
    width: ${u(1.1)};
    height: ${u(1.1)};
    margin: ${u(-0.55)} 0 0 ${u(-0.55)};
    border-radius: 50%;
    transform: scale(calc(0.5 + 0.5 * var(--st-eq-b1) + 0.35 * var(--st-eq-pulse)));
    will-change: transform;
}
.st-eq[data-style="pulsedot"] i:nth-child(n+2) {
    position: absolute;
    inset: 0;
    background: transparent;
    border: ${u(0.16)} solid currentColor;
    border-radius: 50%;
    will-change: transform, opacity;
}
.st-eq[data-style="pulsedot"] i:nth-child(2) {
    transform: scale(calc(0.32 + 0.68 * var(--st-eq-phase)));
    opacity: calc((1 - var(--st-eq-phase)) * (0.3 + 0.7 * var(--st-eq-level)));
}
.st-eq[data-style="pulsedot"] i:nth-child(3) {
    transform: scale(calc(0.32 + 0.68 * var(--st-eq-phase2)));
    opacity: calc((1 - var(--st-eq-phase2)) * (0.2 + 0.5 * var(--st-eq-level)));
}

`;
        blocks.signal = `
.st-eq[data-style="signal"] {
    gap: ${u(0.26)};
}
.st-eq[data-style="signal"] i {
    width: ${u(0.34)};
    height: ${u(0.9)};
    border-radius: ${u(0.17)};
    will-change: transform, opacity;
}
${styleRule('signal', '', b => `transform: translateY(calc(var(--st-eq-u) * (0.7 - 1.4 * var(--st-eq-b${b})))) scaleY(calc(0.7 + 0.9 * var(--st-eq-b${b}))); opacity: calc(0.45 + 0.55 * var(--st-eq-b${b}));`)}

`;
        blocks.breathe = `
.st-eq[data-style="breathe"] {
    width: ${u(3.8)};
    height: ${u(3.8)};
}
.st-eq[data-style="breathe"] i {
    position: absolute;
    top: 50%;
    left: 50%;
    border-radius: 50%;
    will-change: transform, opacity;
}
.st-eq[data-style="breathe"] i:nth-child(1) {
    width: ${u(1)};
    height: ${u(1)};
    margin: ${u(-0.5)} 0 0 ${u(-0.5)};
    transform: scale(calc(0.68 + 0.55 * var(--st-eq-level)));
    opacity: calc(0.7 + 0.3 * var(--st-eq-level));
}
.st-eq[data-style="breathe"] i:nth-child(2) {
    width: ${u(2)};
    height: ${u(2)};
    margin: ${u(-1)} 0 0 ${u(-1)};
    filter: blur(${u(0.22)});
    transform: scale(calc(0.7 + 0.5 * var(--st-eq-level)));
    opacity: calc(0.16 + 0.3 * var(--st-eq-level));
}
.st-eq[data-style="breathe"] i:nth-child(3) {
    width: ${u(3.4)};
    height: ${u(3.4)};
    margin: ${u(-1.7)} 0 0 ${u(-1.7)};
    filter: blur(${u(0.45)});
    transform: scale(calc(0.7 + 0.4 * var(--st-eq-level)));
    opacity: calc(0.06 + 0.14 * var(--st-eq-level) + 0.16 * var(--st-eq-pulse));
}

`;
        blocks.sway = `
.st-eq[data-style="sway"] {
    gap: ${u(0.5)};
}
.st-eq[data-style="sway"] i {
    width: ${u(0.3)};
    height: ${u(2.2)};
    border-radius: ${u(0.15)};
    transform-origin: 50% 100%;
    animation: st-eq-sway ${beatCalc(4)} ease-in-out infinite;
    will-change: transform;
}
${styleRule('sway', '', (b, i) => `--st-eq-amp: var(--st-eq-b${b}); animation-delay: ${beatCalc(-0.3 * i)}; opacity: calc(0.5 + 0.5 * var(--st-eq-b${b}));`)}
@keyframes st-eq-sway {
    0%, 100% { transform: rotate(calc(-13deg * (0.25 + 0.75 * var(--st-eq-level)))) ${swayBar}; }
    50% { transform: rotate(calc(13deg * (0.25 + 0.75 * var(--st-eq-level)))) ${swayBar}; }
}

`;
        blocks.orbit = `
.st-eq[data-style="orbit"] {
    width: ${u(4)};
    height: ${u(4)};
    transform: scale(calc(0.7 + 0.5 * var(--st-eq-level)));
    will-change: transform;
}
.st-eq[data-style="orbit"] i {
    position: absolute;
    top: 50%;
    left: 50%;
    width: ${u(0.7)};
    height: ${u(0.7)};
    margin: ${u(-0.35)} 0 0 ${u(-0.35)};
    border-radius: 50%;
    animation: st-eq-orbit ${beatCalc(4)} linear infinite;
    will-change: transform, scale;
}
${[0, 1, 2].map(i => `.st-eq[data-style="orbit"] i:nth-child(${i + 1}) { animation-delay: ${beatCalc(-i * 4 / 3)}; scale: calc(0.55 + 0.85 * var(--st-eq-b${[1, 5, 10][i]})); opacity: calc(0.5 + 0.5 * var(--st-eq-b${[1, 5, 10][i]})); }`).join('\n')}
.st-eq[data-style="orbit"] i:nth-child(4) {
    width: ${u(0.9)};
    height: ${u(0.9)};
    margin: ${u(-0.45)} 0 0 ${u(-0.45)};
    animation: none;
    scale: calc(0.6 + 0.9 * var(--st-eq-b1));
}
@keyframes st-eq-orbit {
    from { transform: rotate(0deg) translateX(calc(var(--st-eq-u) * (1.15 + 0.5 * var(--st-eq-level)))); }
    to { transform: rotate(360deg) translateX(calc(var(--st-eq-u) * (1.15 + 0.5 * var(--st-eq-level)))); }
}

`;
        blocks.spectrumring = `
.st-eq[data-style="spectrumring"] {
    width: ${u(5.2)};
    height: ${u(5.2)};
    animation: st-eq-slow-spin ${beatCalc(16)} linear infinite;
}
.st-eq[data-style="spectrumring"] i {
    position: absolute;
    top: 50%;
    left: 50%;
    width: ${u(0.24)};
    height: ${u(1.05)};
    margin: ${u(-1.05)} 0 0 ${u(-0.12)};
    border-radius: ${u(0.12)};
    transform-origin: 50% 100%;
    will-change: transform, opacity;
}
${styleRule('spectrumring', '', (b, i) => `transform: rotate(${round(i * 18)}deg) translateY(${u(-1.1)}) scaleY(calc(0.22 + 1.2 * var(--st-eq-b${b}))); opacity: calc(0.4 + 0.6 * var(--st-eq-b${b}));`)}
@keyframes st-eq-slow-spin {
    from { rotate: 0deg; }
    to { rotate: 360deg; }
}

`;
        blocks.helix = `
.st-eq[data-style="helix"] {
    gap: ${u(0.38)};
    perspective: ${u(9)};
}
.st-eq[data-style="helix"] i {
    width: ${u(0.5)};
    height: ${u(2.6)};
    border-radius: ${u(0.1)};
    animation: st-eq-helix ${beatCalc(4)} linear infinite;
    will-change: transform, opacity;
}
${styleRule('helix', '', (b, i) => `--st-eq-amp: var(--st-eq-b${b}); animation-delay: ${beatCalc(-0.5 * i)}; opacity: calc(0.45 + 0.55 * var(--st-eq-b${b}));`)}
@keyframes st-eq-helix {
    from { transform: rotateY(0deg) scaleY(calc(0.3 + 0.9 * var(--st-eq-amp))); }
    to { transform: rotateY(360deg) scaleY(calc(0.3 + 0.9 * var(--st-eq-amp))); }
}
`;
        css.push(blocks[config.eqStyle] || blocks.equalizer);
    }

    lyrics.push(`
#SpicyLyricsPage .Credits,
#SpicyLyricsPage .SongInfo,
#SpicyLyricsPage .LyricsProvider,
#SpicyLyricsPage .${THEME_CREDIT_CLASS},
#SpicyLyricsPage .${VIDEO_CREDIT_CLASS} {
    ${buildProps(
        `color: ${config.sungLineColor} !important;`,
        fontFamily && `font-family: ${fontFamily}, system-ui, sans-serif !important;`,
    )}
}
${fontFamily ? `#SpicyLyricsPage :is(.SongCredits, .LyricsPinnedCredits),
#SpicyLyricsPage :is(.SongCredits, .LyricsPinnedCredits) :is(div, span, a, p) {
    font-family: ${fontFamily}, system-ui, sans-serif !important;
}
` : ''}${config.fontFamily && config.fontEverywhere ? `${PLAYER.flatMap(p => [
    `${p} .ContentBox .NowBar .Header .Metadata :is(.SongName, .Artists, .ReleaseYear)`,
    `${p} .ContentBox .NowBar .Header .Metadata :is(.SongName, .Artists) *`,
    `${p} .ContentBox .NowBar .Timeline .Time`,
    `${p} .ContentBox > .NextUp`,
    `${p} .ContentBox > .NextUp :is(div, span)`,
    `${p} .ViewSwitch`,
    `${p} .ViewSwitch :is(div, span, button)`,
    `${p} :is(.LoadStats, .LoadStatsButton, .SkeletonStatus, .ScrubPreview)`,
    `${p} .LoadStats *`,
    `${p} .QueuePanel`,
    `${p} .QueuePanel :is(div, span, button, a)`,
]).join(',\n')} {
    font-family: ${config.fontFamily}, system-ui, sans-serif !important;
}
` : ''}#SpicyLyricsPage .${THEME_CREDIT_CLASS} {
    opacity: 0.5;
}
#SpicyLyricsPage .LyricsProvider ~ .${THEME_CREDIT_CLASS} {
    font-size: clamp(0.7rem, 3cqw, max(0.34em, 0.875rem));
    font-weight: 600;
    margin: max(0.3cqw, 0.3em) 1px 0;
}
`);

    css.push(`
#SpicyLyricsPage .TimelineCredits :is(.${THEME_CREDIT_CLASS}, .${VIDEO_CREDIT_CLASS}) {
    display: flex !important;
    align-items: center !important;
    flex-shrink: 0 !important;
    margin: 0 !important;
    font-size: 1em !important;
    font-weight: inherit !important;
    white-space: nowrap !important;
    color: inherit !important;
    opacity: 1 !important;
}
#SpicyLyricsPage .TimelineCredits :is(.${THEME_CREDIT_CLASS}, .${VIDEO_CREDIT_CLASS})::before {
    content: "\\00b7";
    margin-inline: 0.45em;
}
`);

    return css.join('\n');
}

function getPIPWindow(): Window | null {
    try {
        const docPiP = (window as any).documentPictureInPicture;
        if (docPiP && docPiP.window) return docPiP.window;
    } catch (e) {}
    return null;
}

function injectIntoPIPDocument(css: string): void {
    const pipWindow = getPIPWindow();
    if (!pipWindow) return;
    const pipDoc = pipWindow.document;
    const old = pipDoc.getElementById(STYLE_ID);
    if (old) old.remove();

    const style = pipDoc.createElement('style');
    style.id = STYLE_ID;
    pipDoc.head.appendChild(style);
    style.textContent = css;
}

function updateEqualizerIn(doc: Document): void {
    const config = themeState.activeTheme;
    const enabled = themeState.isEnabled && config.eqEnabled;
    const existing = Array.from(doc.querySelectorAll<HTMLElement>('.st-eq'));

    const metadata = doc.querySelector(METADATA_SELECTOR);
    if (!enabled || !metadata) {
        existing.forEach(el => el.remove());
        return;
    }

    const sides = config.eqPosition === 'both' ? ['left', 'right'] : [config.eqPosition];
    const count = eqStyleMeta(config.eqStyle)?.count ?? 10;
    existing.forEach(el => {
        const side = el.classList.contains('st-eq-left') ? 'left' : 'right';
        if (!sides.includes(side) || el.parentElement !== metadata || el.getAttribute('data-style') !== config.eqStyle || el.children.length !== count) {
            el.remove();
        }
    });

    sides.forEach(side => {
        if (metadata.querySelector(`.st-eq-${side}`)) return;
        const eq = doc.createElement('div');
        eq.className = `st-eq st-eq-${side}`;
        eq.setAttribute('data-style', config.eqStyle);
        for (let i = 0; i < count; i++) {
            eq.appendChild(doc.createElement('i'));
        }
        metadata.appendChild(eq);
    });
}

export function updateEqualizer(): void {
    try {
        updateEqualizerIn(document);
        const pipWindow = getPIPWindow();
        if (pipWindow) updateEqualizerIn(pipWindow.document);
        refreshEqElements();
        if (themeState.isEnabled && themeState.activeTheme.eqEnabled) {
            startEqAudio();
        } else {
            stopEqAudio();
        }
    } catch (e) {}
}

function removeEqualizer(): void {
    stopEqAudio();
    document.querySelectorAll('.st-eq').forEach(el => el.remove());
    const pipWindow = getPIPWindow();
    if (pipWindow) pipWindow.document.querySelectorAll('.st-eq').forEach(el => el.remove());
}

function themeCreditText(): string {
    const name = (themeState.activePresetName || '').trim();
    return `Theme: ${name || 'Custom'}`;
}

function videoCreditUploader(): VideoUploader | null {
    const mode = themeState.activeTheme.musicVideoCredit;
    if (mode === 'off') return null;
    if (mode === 'video' && !videoShowing()) return null;
    return currentVideoUploader();
}

function creditElement(doc: Document, parent: HTMLElement, cls: string): HTMLElement {
    const found = Array.from(parent.children).find(el => el.classList.contains(cls)) as HTMLElement | undefined;
    if (found) return found;
    const el = doc.createElement('div');
    el.className = cls;
    return el;
}

function paintVideoCredit(doc: Document, el: HTMLElement, uploader: VideoUploader): void {
    if (el.dataset.uploader === `${uploader.id}|${uploader.name}`) return;
    el.dataset.uploader = `${uploader.id}|${uploader.name}`;
    el.textContent = 'Video synced by ';
    const link = doc.createElement('a');
    link.className = VIDEO_CREDIT_LINK_CLASS;
    link.href = `${UPLOADER_PROFILE_URL}${encodeURIComponent(uploader.id)}`;
    link.textContent = uploader.name;
    link.title = `Open ${uploader.name}’s profile`;
    link.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        openExternal(link.href);
    });
    el.appendChild(link);
}

function updateThemeCreditIn(doc: Document): void {
    const classes = [VIDEO_CREDIT_CLASS, THEME_CREDIT_CLASS];
    const existing = Array.from(doc.querySelectorAll<HTMLElement>(classes.map(c => `.${c}`).join(', ')));

    const enabled = themeState.isEnabled;
    const songInfo = enabled ? doc.querySelector<HTMLElement>('#SpicyLyricsPage .SongInfo') : null;
    const provider = songInfo || !enabled ? null : doc.querySelector<HTMLElement>('#SpicyLyricsPage .LyricsProvider');
    const parent = songInfo || provider?.parentElement || null;

    const uploader = parent ? videoCreditUploader() : null;
    const showTheme = !!parent && themeState.activeTheme.lyricsStylingEnabled;

    const wanted: HTMLElement[] = [];
    if (parent && uploader) {
        const el = creditElement(doc, parent, VIDEO_CREDIT_CLASS);
        paintVideoCredit(doc, el, uploader);
        wanted.push(el);
    }
    if (parent && showTheme) {
        const el = creditElement(doc, parent, THEME_CREDIT_CLASS);
        const text = themeCreditText();
        if (el.textContent !== text) el.textContent = text;
        wanted.push(el);
    }

    existing.forEach(el => {
        if (!wanted.includes(el)) el.remove();
    });
    if (!parent || wanted.length === 0) return;

    if (songInfo) {
        const tail = Array.from(songInfo.children).slice(-wanted.length);
        if (wanted.some((el, i) => tail[i] !== el)) wanted.forEach(el => songInfo.appendChild(el));
        return;
    }
    let ref: Element = provider!;
    wanted.forEach(el => {
        if (ref.nextElementSibling !== el) ref.after(el);
        ref = el;
    });
}

export function updateThemeCredit(): void {
    try {
        updateThemeCreditIn(document);
        const pipWindow = getPIPWindow();
        if (pipWindow) updateThemeCreditIn(pipWindow.document);
    } catch (e) {}
}

function removeThemeCredit(): void {
    const sel = `.${THEME_CREDIT_CLASS}, .${VIDEO_CREDIT_CLASS}`;
    document.querySelectorAll(sel).forEach(el => el.remove());
    const pipWindow = getPIPWindow();
    if (pipWindow) pipWindow.document.querySelectorAll(sel).forEach(el => el.remove());
}

onVideoCreditChange(updateThemeCredit);

function coverResolved(theme: ThemeConfig): Partial<ThemeConfig> {
    const out: Partial<Record<keyof ThemeConfig, string>> = {};
    if (!theme.coverColors) return {};
    const choices = parseCoverColors(theme.coverColors);
    (Object.keys(choices) as (keyof ThemeConfig)[]).forEach(key => {
        const hex = coverColorHex(choices[key]!);
        if (hex) out[key] = hex;
    });
    return out as unknown as Partial<ThemeConfig>;
}

function renderedTheme(): ThemeConfig {
    const theme = themeState.activeTheme;
    const video = videoWanted();
    const cover = coverResolved(theme);
    if (theme.musicVideoEnabled === video && Object.keys(cover).length === 0) return theme;
    return { ...theme, ...cover, musicVideoEnabled: video };
}

function coverColorsWanted(): boolean {
    return themeState.isEnabled && !!themeState.activeTheme.coverColors;
}

function refreshThemeCss(): void {
    if (!themeState.isEnabled) return;
    const css = generateThemeCSS(renderedTheme());
    const style = document.getElementById(STYLE_ID);
    if (style && style.textContent !== css) style.textContent = css;
    const pipWindow = getPIPWindow();
    const pipStyle = pipWindow?.document.getElementById(STYLE_ID);
    if (pipStyle && pipStyle.textContent !== css) pipStyle.textContent = css;
}

registerCoverConsumer(coverColorsWanted, refreshThemeCss);

export function updateMusicVideo(): void {
    try {
        if (videoWanted()) {
            setMusicVideoCompactAllowed(themeState.activeTheme.musicVideoCompact, themeState.activeTheme.musicVideoFullscreenCompact);
            startMusicVideo();
            refreshMusicVideoLayer();
        } else {
            stopMusicVideo();
        }
    } catch (e) {}
}

function removeMusicVideo(): void {
    stopMusicVideo();
}

const LINE_WINDOW_ATTR = 'data-st-win';
const BLUR_RAMP_ATTR = 'data-st-dist';
const BLUR_RAMP = [0.3, 0.6, 0.85];
const WORD_TAG_CLASSES = ['st-sung-word', 'st-word-live'];
const NOT_STARTED = -19.5;
const FINISHED = 99;

let wordTagFrame: number | null = null;
let wordTagSung = false;
let wordTagLive = false;
let wordTagWhole = false;
const activeLineCache = new Map<Document, HTMLElement[]>();

function gradientPos(el: HTMLElement): number {
    const raw = el.style.getPropertyValue('--gradient-position')
        || el.style.getPropertyValue('--SLM_GradientPosition');
    const v = parseFloat(raw);
    return Number.isNaN(v) ? Number.NEGATIVE_INFINITY : v;
}

function clearWordTags(root: ParentNode, classes: string[] = WORD_TAG_CLASSES): void {
    root.querySelectorAll(classes.map(c => `.${c}`).join(',')).forEach(el => {
        el.classList.remove(...classes);
    });
}

function clearLiveTags(): void {
    try {
        clearWordTags(document, ['st-word-live']);
        const pipWindow = getPIPWindow();
        if (pipWindow) clearWordTags(pipWindow.document, ['st-word-live']);
    } catch (e) {}
}

function tagWordsIn(doc: Document): void {
    const active = Array.from(doc.querySelectorAll<HTMLElement>('#SpicyLyricsPage .line.Active'));
    const previous = activeLineCache.get(doc) || [];

    previous.forEach(line => {
        if (!active.includes(line)) clearWordTags(line);
    });
    activeLineCache.set(doc, active);

    active.forEach(line => {
        line.querySelectorAll<HTMLElement>('.word, .letterGroup').forEach(el => {
            const isGroup = el.classList.contains('letterGroup');

            if (wordTagLive && !el.classList.contains('st-word-live')) {
                const head = isGroup ? (el.querySelector<HTMLElement>('.letter') || el) : el;
                if (gradientPos(head) > NOT_STARTED) el.classList.add('st-word-live');
            }

            if (wordTagSung) {
                const group = wordTagWhole ? el.parentElement : null;
                const unit = group && group.classList.contains('word-group')
                    ? (Array.from(group.children).reverse().find(c => c.matches('.word, .letterGroup')) as HTMLElement | undefined) || el
                    : el;
                const tail = unit.classList.contains('letterGroup') ? (unit.querySelector<HTMLElement>('.letter:last-child') || unit) : unit;
                const sung = gradientPos(tail) >= FINISHED;
                if (el.classList.contains('st-sung-word') !== sung) {
                    el.classList.toggle('st-sung-word', sung);
                }
            }
        });
    });
}

function tagWords(): void {
    try {
        tagWordsIn(document);
        const pipWindow = getPIPWindow();
        if (pipWindow) tagWordsIn(pipWindow.document);
    } catch (e) {}
}

function wordTagLoop(): void {
    tagWords();
    wordTagFrame = requestAnimationFrame(wordTagLoop);
}

function startWordTagger(sung: boolean, live: boolean, whole: boolean): void {
    wordTagSung = sung;
    wordTagLive = live;
    wordTagWhole = whole;
    if (wordTagFrame !== null) return;
    wordTagFrame = requestAnimationFrame(wordTagLoop);
}

export function stopSungWordTagger(): void {
    if (wordTagFrame !== null) {
        cancelAnimationFrame(wordTagFrame);
        wordTagFrame = null;
    }
    wordTagSung = false;
    wordTagLive = false;
    wordTagWhole = false;
    activeLineCache.clear();
    clearWordTags(document);
    const pipWindow = getPIPWindow();
    if (pipWindow) clearWordTags(pipWindow.document);
}

type LineWindowSpec = { sungN: number; unsungN: number; gapMode: string };
export type LineSlot = { wrapper: HTMLElement; bg: boolean; active: boolean; musical: boolean; sung: boolean; notSung: boolean };
export type LineUnit = { slots: HTMLElement[]; active: boolean; musical: boolean; sung: boolean; notSung: boolean };

export function collectLineSlots(doc: Document): Map<number, LineSlot>[] {
    const containers = new Map<Element, Map<number, LineSlot>>();
    doc.querySelectorAll<HTMLElement>('#SpicyLyricsPage [data-index] > .line').forEach(line => {
        const wrapper = line.parentElement as HTMLElement;
        const container = wrapper.parentElement;
        const idx = parseInt(wrapper.getAttribute('data-index') || '', 10);
        if (!container || Number.isNaN(idx)) return;
        let slots = containers.get(container);
        if (!slots) {
            slots = new Map();
            containers.set(container, slots);
        }
        let slot = slots.get(idx);
        if (!slot) {
            slot = { wrapper, bg: true, active: false, musical: false, sung: false, notSung: false };
            slots.set(idx, slot);
        }
        const cl = line.classList;
        slot.bg &&= cl.contains('bg-line');
        slot.active ||= cl.contains('Active');
        slot.musical ||= cl.contains('musical-line');
        slot.sung ||= cl.contains('Sung');
        slot.notSung ||= cl.contains('NotSung');
    });
    return Array.from(containers.values());
}

export function lineUnits(slots: Map<number, LineSlot>): LineUnit[] {
    const units: LineUnit[] = [];
    Array.from(slots.keys()).sort((a, b) => a - b).forEach(i => {
        const s = slots.get(i)!;
        let unit = units[units.length - 1];
        if (!unit || !s.bg) {
            unit = { slots: [], active: false, musical: false, sung: false, notSung: false };
            units.push(unit);
        }
        unit.slots.push(s.wrapper);
        unit.active ||= s.active;
        unit.musical ||= s.musical;
        unit.sung ||= s.sung;
        unit.notSung ||= s.notSung;
    });
    return units;
}

export function inInstrumentalBreak(units: LineUnit[]): boolean {
    if (units.some(u => u.musical && u.active)) return true;

    let last = -1;
    units.forEach((u, r) => {
        if (u.sung && !u.musical) last = r;
    });
    for (let r = last + 1; r < units.length; r++) {
        if (units[r].musical) return true;
        if (units[r].notSung) return false;
    }
    return false;
}

function lineWindowTags(units: LineUnit[], spec: LineWindowSpec): Map<HTMLElement, string> {
    const tags = new Map<HTMLElement, string>();
    const tag = (u: LineUnit, v: string) => u.slots.forEach(el => tags.set(el, v));
    const order = units.filter(u => !u.musical);

    let lo = -1;
    let hi = -1;
    order.forEach((u, r) => {
        if (!u.active) return;
        if (lo < 0) lo = r;
        hi = r;
    });

    if (lo < 0) {
        let lastSung = -1;
        order.forEach((u, r) => {
            if (u.sung) lastSung = r;
        });

        if (inInstrumentalBreak(units)) {
            if (spec.gapMode === 'hide') return tags;
            units.forEach(u => {
                if (u.musical && u.active) tag(u, '0');
            });
            if (spec.gapMode === 'line') {
                if (lastSung >= 0) tag(order[lastSung], '0');
                return tags;
            }
        }

        if (lastSung >= 0) lo = hi = lastSung;
        else if (order.some(u => u.notSung)) lo = hi = order.findIndex(u => u.notSung) - 1;
        else return tags;
    }

    order.forEach((u, r) => {
        const d = r < lo ? r - lo : r > hi ? r - hi : 0;
        if (d < -spec.sungN || d > spec.unsungN) return;
        tag(u, String(d));
    });
    return tags;
}

function blurRampTags(units: LineUnit[]): Map<HTMLElement, string> {
    const tags = new Map<HTMLElement, string>();
    let lo = -1;
    let hi = -1;
    units.forEach((u, r) => {
        if (!u.active) return;
        if (lo < 0) lo = r;
        hi = r;
    });
    if (lo < 0) return tags;
    units.forEach((u, r) => {
        const d = r < lo ? r - lo : r > hi ? r - hi : 0;
        if (d === 0 || Math.abs(d) > BLUR_RAMP.length) return;
        u.slots.forEach(el => tags.set(el, String(d)));
    });
    return tags;
}

function previewWrappers(units: LineUnit[], n: number): HTMLElement[] {
    if (n <= 0) return [];
    let hi = -1;
    units.forEach((u, r) => {
        if (u.active) hi = r;
    });
    if (hi < 0) return [];
    const out: HTMLElement[] = [];
    for (let k = 1; k <= n; k++) {
        const u = units[hi + k];
        if (u) out.push(...u.slots);
    }
    return out;
}

function applyLineAttr(doc: Document, attr: string, wanted: Map<HTMLElement, string>): void {
    doc.querySelectorAll<HTMLElement>(`#SpicyLyricsPage [${attr}]`).forEach(el => {
        if (!wanted.has(el)) el.removeAttribute(attr);
    });
    wanted.forEach((v, el) => {
        if (el.getAttribute(attr) !== v) el.setAttribute(attr, v);
    });
}

function applyLineClass(doc: Document, cls: string, wanted: Set<HTMLElement>): void {
    doc.querySelectorAll<HTMLElement>(`#SpicyLyricsPage [data-index].${cls}`).forEach(el => {
        if (!wanted.has(el)) el.classList.remove(cls);
    });
    wanted.forEach(el => {
        if (!el.classList.contains(cls)) el.classList.add(cls);
    });
}

function unsyncedSlots(slots: Map<number, LineSlot>): boolean {
    const first = slots.values().next().value;
    if (!first) return false;
    if (first.wrapper.closest('[data-lyrics-type="Static"]')) return true;
    return Array.from(slots.values()).every(s => !!s.wrapper.querySelector(':scope > .line.static'));
}

function refreshLineTagsIn(doc: Document, job: LineTagJob): void {
    const windowTags = new Map<HTMLElement, string>();
    const rampTags = new Map<HTMLElement, string>();
    const preview = new Set<HTMLElement>();

    if (job.spec || job.ramp || job.preview > 0) {
        collectLineSlots(doc).forEach(slots => {
            const units = lineUnits(slots);
            if (job.spec && unsyncedSlots(slots)) {
                units.forEach(u => u.slots.forEach(el => windowTags.set(el, '0')));
            } else if (job.spec) lineWindowTags(units, job.spec).forEach((v, el) => windowTags.set(el, v));
            if (job.ramp) blurRampTags(units).forEach((v, el) => rampTags.set(el, v));
            previewWrappers(units, job.preview).forEach(el => preview.add(el));
        });
    }

    applyLineAttr(doc, LINE_WINDOW_ATTR, windowTags);
    applyLineAttr(doc, BLUR_RAMP_ATTR, rampTags);
    applyLineClass(doc, 'st-preview-line', preview);
}

function lineWindowSpec(): LineWindowSpec | null {
    const t = themeState.activeTheme;
    if (!themeState.isEnabled || !t.lyricsStylingEnabled || !t.lineWindowEnabled) return null;
    return {
        sungN: Math.min(Math.max(Math.round(t.lineWindowSungLines), 0), 10),
        unsungN: Math.min(Math.max(Math.round(t.lineWindowUnsungLines), 0), 10),
        gapMode: t.lineWindowGapMode,
    };
}

type LineTagJob = { spec: LineWindowSpec | null; ramp: boolean; preview: number; captions: boolean };

const IDLE_LINE_TAG_JOB: LineTagJob = { spec: null, ramp: false, preview: 0, captions: false };

let lineTagFrame: number | null = null;

function lineTagJob(): LineTagJob {
    const t = themeState.activeTheme;
    const blur = themeState.isEnabled && !!t.blurUnsung;
    return {
        spec: lineWindowSpec(),
        ramp: blur && !!t.lyricsStylingEnabled && !!t.blurProgressive,
        preview: blur ? Math.max(0, Math.round(t.blurPreviewLines)) : 0,
        captions: captionsPossible(),
    };
}

function lineTagJobIdle(job: LineTagJob): boolean {
    return !job.spec && !job.ramp && job.preview <= 0 && !job.captions;
}

function refreshLineTags(job: LineTagJob): void {
    try {
        refreshLineTagsIn(document, job);
        const pipWindow = getPIPWindow();
        if (pipWindow) refreshLineTagsIn(pipWindow.document, job);
    } catch (e) {}
    try {
        refreshCaptions(job.captions);
    } catch (e) {}
}

function lineTagLoop(): void {
    const job = lineTagJob();
    refreshLineTags(job);
    if (lineTagJobIdle(job)) {
        lineTagFrame = null;
        return;
    }
    lineTagFrame = requestAnimationFrame(lineTagLoop);
}

export function startLineTagLoop(): void {
    const job = lineTagJob();
    if (lineTagJobIdle(job)) {
        if (lineTagFrame === null) refreshLineTags(job);
        return;
    }
    if (lineTagFrame !== null) return;
    refreshLineTags(job);
    lineTagFrame = requestAnimationFrame(lineTagLoop);
}

export function stopLineTagLoop(): void {
    if (lineTagFrame !== null) {
        cancelAnimationFrame(lineTagFrame);
        lineTagFrame = null;
    }
    refreshLineTags(IDLE_LINE_TAG_JOB);
}

export function injectThemeStyles(): void {
    refreshSurfaceTokens();
    if (!themeState.isEnabled) {
        removeThemeStyles();
        return;
    }

    const css = generateThemeCSS(renderedTheme());

    const old = document.getElementById(STYLE_ID);
    if (old) old.remove();

    const style = document.createElement('style');
    style.id = STYLE_ID;
    document.head.appendChild(style);
    style.textContent = css;

    injectIntoPIPDocument(css);

    refreshCoverPalette();
    updateEqualizer();
    updateCoverVisualizer();
    updateMusicVideo();
    updateBackgroundImage();
    updateAnimatedBackground();
    updateThemeCredit();
    startCustomCanvas();
    const styled = themeState.activeTheme.lyricsStylingEnabled;
    const needSung = styled && themeState.activeTheme.blurSungWords;
    const needLive = styled && wordEffectTrigger(themeState.activeTheme) === 'word';
    if (needSung || needLive) {
        if (!needLive) clearLiveTags();
        startWordTagger(needSung, needLive, needSung && !!themeState.activeTheme.blurSungWholeWords);
    } else {
        stopSungWordTagger();
    }
    startLineTagLoop();
    noteThemeModeApplied();
}

export function removeThemeStyles(): void {
    const style = document.getElementById(STYLE_ID);
    if (style) {
        style.remove();
    }

    const pipWindow = getPIPWindow();
    if (pipWindow) {
        const pipStyle = pipWindow.document.getElementById(STYLE_ID);
        if (pipStyle) pipStyle.remove();
    }

    removeEqualizer();
    stopCoverVisualizer();
    removeMusicVideo();
    removeBackgroundImage();
    removeAnimatedBackground();
    removeThemeCredit();
    stopCustomCanvas();
    stopSungWordTagger();
    stopLineTagLoop();
    noteThemeModeApplied();
}

export function injectBaseStyles(): void {
    if (document.getElementById(BASE_STYLE_ID)) return;

    const style = document.createElement('style');
    style.id = BASE_STYLE_ID;
    style.textContent = BASE_STYLES;
    document.head.appendChild(style);
}

const BASE_STYLES = `
#SpicyLyricsPage .${VIDEO_CREDIT_CLASS} {
    opacity: 0.5;
    font-weight: 600;
}
#SpicyLyricsPage .LyricsProvider ~ .${VIDEO_CREDIT_CLASS} {
    font-size: clamp(0.7rem, 3cqw, max(0.34em, 0.875rem));
    margin: max(0.3cqw, 0.3em) 1px 0;
}
#SpicyLyricsPage .${VIDEO_CREDIT_LINK_CLASS} {
    color: inherit;
    cursor: pointer;
    text-decoration: underline 1px color-mix(in srgb, currentColor 45%, transparent);
    text-underline-offset: 0.18em;
    transition: text-decoration-color 0.21s;
}
#SpicyLyricsPage .${VIDEO_CREDIT_LINK_CLASS}:hover,
#SpicyLyricsPage .${VIDEO_CREDIT_LINK_CLASS}:focus-visible {
    text-decoration-color: currentColor;
}
#SpicyLyricsPage.CreditsFollowLastLine .EndsOnOppositeLine > .SongCredits :is(.${THEME_CREDIT_CLASS}, .${VIDEO_CREDIT_CLASS}),
#SpicyLyricsPage.CreditsFollowLastLine .LyricsPinnedCredits.EndsOnOppositeLine .SongCredits :is(.${THEME_CREDIT_CLASS}, .${VIDEO_CREDIT_CLASS}) {
    text-align: right;
}

#SpicyLyricsPage.Fullscreen.st-fs-cursor-hidden,
#SpicyLyricsPage.Fullscreen.st-fs-cursor-hidden * {
    cursor: none !important;
}
#SpicyLyricsPage:not(.Fullscreen) #STNowBarToggle,
#SpicyLyricsPage#SpicyLyricsPage.st-fs-nobar #NowBarSideToggle {
    display: none !important;
}
#SpicyLyricsPage#SpicyLyricsPage.st-fs-nobar {
    --LyricsLeftSidePadding: 18cqw !important;
    --LyricsRightSidePadding: 15.5cqw !important;
}
#SpicyLyricsPage#SpicyLyricsPage.st-fs-nobar:not(.SpicyRenderer) {
    --LyricsLeftSidePadding: 10cqw !important;
    --LyricsRightSidePadding: 8cqw !important;
}
#SpicyLyricsPage#SpicyLyricsPage.st-fs-nobar .ContentBox .NowBar + .LyricsContainer .LyricsContent .simplebar-content-wrapper .SpicyLyricsScrollContainer,
#SpicyLyricsPage#SpicyLyricsPage.st-fs-nobar .ContentBox .NowBar + .LyricsContainer .LyricsSkeleton .SkeletonLines,
#SpicyLyricsPage#SpicyLyricsPage.st-fs-nobar:not(.SpicyRenderer) .ContentBox .NowBar + .LyricsContainer .LyricsContent {
    padding-left: var(--LyricsLeftSidePadding) !important;
    padding-right: var(--LyricsRightSidePadding) !important;
}
#SpicyLyricsPage#SpicyLyricsPage.st-fs-nobar .ContentBox .NowBar + .LyricsContainer .loaderContainer {
    padding-left: 0 !important;
    padding-right: 0 !important;
}
#SpicyLyricsPage#SpicyLyricsPage.st-fs-nobar .ContentBox .NowBar:not(.RightSide) {
    left: var(--unactive-spacing) !important;
}
#SpicyLyricsPage#SpicyLyricsPage.st-fs-nobar .ContentBox .NowBar.RightSide {
    left: calc(100cqw - var(--unactive-spacing)) !important;
}
#SpicyLyricsPage#SpicyLyricsPage.st-fs-nobar .ContentBox > .CanvasStage {
    opacity: 0 !important;
}
#SpicyLyricsPage#SpicyLyricsPage.st-fs-nobar .ContentBox .NowBar .CenteredView .Header .MediaBox .MediaContent {
    opacity: 1 !important;
}
#SpicyLyricsPage#SpicyLyricsPage.st-fs-nobar .ContentBox .NowBar,
#SpicyLyricsPage#SpicyLyricsPage.st-fs-nobar .ContentBox .NowBar .CenteredView,
#SpicyLyricsPage#SpicyLyricsPage.st-fs-nobar .ContentBox .NowBar .CenteredView .Header,
#SpicyLyricsPage#SpicyLyricsPage.st-fs-nobar .ContentBox .NowBar .CenteredView .Header .MediaBox,
#SpicyLyricsPage#SpicyLyricsPage.st-fs-nobar .ContentBox .NowBar .CenteredView .Header .MediaBox .MediaContent {
    translate: none !important;
    transform: none !important;
    rotate: none !important;
    scale: none !important;
    filter: none !important;
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
    perspective: none !important;
    contain: none !important;
    will-change: auto !important;
}
#SpicyLyricsPage#SpicyLyricsPage.st-fs-nobar .ContentBox .NowBar .CenteredView .Header .MediaBox .MediaContent .ViewControls {
    position: fixed !important;
    top: max(20px, 2.6vh) !important;
    left: 0 !important;
    right: 0 !important;
    bottom: auto !important;
    width: auto !important;
    height: clamp(38px, 5vh, 60px) !important;
    margin: 0 !important;
    padding: 0 !important;
    flex-direction: row !important;
    justify-content: center !important;
    container-type: size !important;
    --ViewControlSize: 100cqh !important;
    translate: none !important;
    opacity: 0.7 !important;
    transition: opacity 0.3s !important;
}
#SpicyLyricsPage#SpicyLyricsPage.st-fs-nobar.Exp_GroupedViewControls .ContentBox .NowBar .CenteredView .Header .MediaBox .MediaContent .ViewControls {
    --ViewControlSize: clamp(38px, 5vh, 60px) !important;
    --VCPad: calc(var(--ViewControlSize) * 0.11) !important;
    width: fit-content !important;
    height: auto !important;
    margin: 0 auto !important;
    padding: var(--VCPad) !important;
    gap: calc(var(--ViewControlSize) * 0.2) !important;
    container-type: normal !important;
}
#SpicyLyricsPage#SpicyLyricsPage.st-fs-nobar.Exp_PlayerBelowCover .ContentBox .NowBar .CenteredView .Header .MediaBox .MediaContent .ViewControls::before {
    content: none !important;
}
#SpicyLyricsPage#SpicyLyricsPage.st-fs-nobar.Exp_PlayerBelowCover .ContentBox .NowBar .CenteredView .Header .MediaBox .MediaContent .ViewControls .ViewControl {
    opacity: 1 !important;
}
#SpicyLyricsPage#SpicyLyricsPage.st-fs-nobar .ContentBox .NowBar .CenteredView .Header .MediaBox .MediaContent .ViewControls:hover {
    opacity: 1 !important;
}
#SpicyLyricsPage#SpicyLyricsPage.st-fs-nobar.st-fs-idle .ContentBox .NowBar .CenteredView .Header .MediaBox .MediaContent .ViewControls {
    opacity: 0 !important;
    pointer-events: none !important;
}

.spicy-themes-settings {
    position: relative;
    z-index: 1;
    width: 100%;
    box-sizing: border-box;
}

.spicy-themes-settings.st-standalone {
    max-width: 780px;
    margin: 0 auto;
    padding: 0 16px 24px;
}

.spicy-themes-settings.x-settings-section {
    width: 100%;
}

.spicy-themes-settings .x-settings-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    width: 100%;
    padding: 6px 0;
    box-sizing: border-box;
}

.spicy-themes-settings .x-settings-firstColumn {
    display: flex;
    align-items: center;
    flex: 1 1 auto;
    min-width: 0;
}

.spicy-themes-settings .x-settings-secondColumn {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    flex: 0 0 auto;
}

.spicy-themes-settings .st-color-swatch {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    border: 2px solid rgba(255, 255, 255, 0.2);
    cursor: pointer;
    padding: 0;
    appearance: none;
    -webkit-appearance: none;
    background: none;
    outline: none;
}

.spicy-themes-settings .st-color-swatch::-webkit-color-swatch-wrapper {
    padding: 0;
}

.spicy-themes-settings .st-color-swatch::-webkit-color-swatch {
    border: none;
    border-radius: 50%;
}

.spicy-themes-settings .st-slider {
    -webkit-appearance: none;
    appearance: none;
    width: 120px;
    height: 4px;
    border-radius: 2px;
    background: rgba(255, 255, 255, 0.2);
    outline: none;
    cursor: pointer;
}

.spicy-themes-settings .st-slider::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--spice-button-active, #1db954);
    cursor: pointer;
}

.spicy-themes-settings .st-preset-card {
    display: inline-block;
    padding: 8px 16px;
    margin: 4px;
    border-radius: 20px;
    background: rgba(255, 255, 255, 0.07);
    color: var(--spice-text, #fff);
    cursor: pointer;
    transition: background 0.2s, transform 0.15s;
    border: 1px solid transparent;
    font-size: 13px;
}

.spicy-themes-settings .st-preset-card:hover {
    background: rgba(255, 255, 255, 0.12);
    transform: scale(1.03);
}

.spicy-themes-settings .st-preset-card.active {
    border-color: var(--spice-button-active, #1db954);
    background: rgba(29, 185, 84, 0.15);
}

.spicy-themes-settings .st-preset-card .st-preset-delete {
    margin-left: 8px;
    opacity: 0.5;
    cursor: pointer;
    font-size: 11px;
}

.spicy-themes-settings .st-preset-card .st-preset-delete:hover {
    opacity: 1;
    color: #e74c3c;
}

.spicy-themes-settings .st-section-header {
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--spice-subtext, #b3b3b3);
    margin: 16px 0 8px;
    padding-bottom: 4px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.06);
}

.spicy-themes-settings .st-value-display {
    font-family: 'JetBrains Mono', 'Consolas', monospace;
    font-size: 11px;
    color: var(--spice-subtext, #b3b3b3);
    min-width: 40px;
    text-align: right;
}

.spicy-themes-settings .st-inline-group {
    display: flex;
    align-items: center;
    gap: 8px;
}

.spicy-themes-settings .st-coming-soon {
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--spice-button-active, #1db954);
    background: rgba(29, 185, 84, 0.12);
    padding: 3px 8px;
    border-radius: 999px;
    white-space: nowrap;
}

#ThemeToggle.active svg {
    color: var(--spice-button-active, #1db954);
}

.st-ci-button {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 12px;
    border-radius: 20px;
    background: transparent;
    cursor: pointer;
    transition: background 0.25s ease;
    overflow: visible;
    white-space: nowrap;
}

.st-ci-button:hover {
    background: rgba(255, 255, 255, 0.07);
}

.st-ci-dot {
    width: 8px;
    height: 8px;
    min-width: 8px;
    border-radius: 50%;
    background: #555;
    transition: background 0.3s ease, box-shadow 0.3s ease;
    flex-shrink: 0;
}

.st-ci-dot.st-ci-connected {
    background: #1db954;
    box-shadow: 0 0 6px rgba(29, 185, 84, 0.4);
}

.st-ci-expanded {
    display: flex;
    align-items: center;
    white-space: nowrap;
}

.st-ci-stats-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    font-size: 0.65rem;
    color: var(--spice-subtext, #b3b3b3);
}

.st-ci-stats-row .slt-ci-users-count.slt-ci-active .st-ci-active-count {
    color: #1db954;
    font-weight: 600;
}

.st-modal-root {
    --st-accent: var(--st-ui-accent, #1db954);
    --st-accent-soft: var(--st-ui-accent-soft, rgba(29, 185, 84, 0.12));
    --st-accent-ink: var(--st-ui-accent-ink, #000);
    --st-bg: var(--st-ui-field-deep, #121214);
    --st-bg-elev: color-mix(in oklab, var(--st-ui-ink, #fff) 4%, transparent);
    --st-border: var(--st-ui-line, rgba(255, 255, 255, 0.08));
    --st-text: var(--st-ui-ink, #fff);
    --st-text-dim: var(--st-ui-ink-muted, #b3b3b3);
    --st-radius: 12px;
    --st-radius-sm: 9px;
    display: grid;
    grid-template-columns: 232px minmax(0, 1fr);
    width: 100%;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    box-sizing: border-box;
    color: var(--st-text);
    font-size: 13px;
    line-height: 1.4;
}

.st-modal-root *,
.st-modal-root *::before,
.st-modal-root *::after {
    box-sizing: border-box;
}

.st-ui-panel.st-settings-dialog {
    height: min(86vh, 820px);
}
.st-settings-dialog .st-ui-body {
    overflow: hidden;
    height: 100%;
}

.st-modal-root .st-m-side {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-height: 0;
    padding: 22px 14px 14px;
    border-right: 1px solid var(--st-border);
    background: rgba(0, 0, 0, 0.12);
    overflow-y: auto;
}
.st-modal-root .st-m-brand {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 6px;
}
.st-modal-root .st-m-brand-mark {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--st-text);
}
.st-modal-root .st-m-brand-mark svg { width: 20px; height: 20px; }
.st-modal-root .st-m-brand-name { font-weight: 700; font-size: 14px; }
.st-modal-root .st-m-brand-ver {
    font-size: 11px;
    color: var(--st-text-dim);
}
.st-modal-root .st-m-side-nav {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: 1 1 auto;
}
.st-modal-root .st-m-side-label {
    padding: 12px 10px 6px;
    font-size: 10.5px;
    font-weight: 750;
    text-transform: uppercase;
    letter-spacing: 0.09em;
    color: var(--st-ui-ink-faint, var(--st-text-dim));
}
.st-modal-root .st-m-side-item {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    text-align: left;
    background: transparent;
    border: none;
    color: var(--st-text-dim);
    padding: 8px 10px;
    border-radius: 10px;
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.18s cubic-bezier(0.16, 1, 0.3, 1), color 0.18s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-side-item:hover { background: var(--st-bg-elev); color: var(--st-text); }
.st-modal-root .st-m-side-item.active { background: var(--st-accent-soft); color: var(--st-text); }
.st-modal-root .st-m-side-item.active::before {
    content: '';
    position: absolute;
    left: -14px;
    top: 8px;
    bottom: 8px;
    width: 3px;
    border-radius: 0 3px 3px 0;
    background: var(--st-accent);
}
.st-modal-root .st-m-side-search {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 9px 10px;
    border-radius: 11px;
    border: 1px solid var(--st-border);
    background: var(--st-bg-elev);
    color: var(--st-text-dim);
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    transition: border-color 0.18s ease, color 0.18s ease;
}
.st-modal-root .st-m-side-search:hover { border-color: var(--st-ui-accent-line, var(--st-accent)); color: var(--st-text); }
.st-modal-root .st-m-side-search-icon { display: inline-flex; }
.st-modal-root .st-m-side-search-label { flex: 1; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.st-modal-root kbd, .st-m-pal kbd {
    display: inline-flex;
    align-items: center;
    padding: 1px 6px;
    border-radius: 6px;
    border: 1px solid var(--st-ui-line, rgba(255,255,255,0.12));
    background: color-mix(in oklab, var(--st-ui-ink, #fff) 6%, transparent);
    font-family: inherit;
    font-size: 10.5px;
    font-weight: 700;
    color: var(--st-ui-ink-muted, #b3b3b3);
}

.st-modal-root .st-m-main {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
}
.st-modal-root .st-m-topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 20px 18px 14px 26px;
    border-bottom: 1px solid var(--st-border);
}
.st-modal-root .st-m-crumb { min-width: 0; }
.st-modal-root .st-m-crumb-title {
    font-size: 20px;
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 1.2;
}
.st-modal-root .st-m-crumb-sub {
    margin-top: 2px;
    font-size: 12.5px;
    color: var(--st-text-dim);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}
.st-modal-root .st-m-tools {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
}
.st-modal-root .st-m-icon-btn {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 34px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 10px;
    background: transparent;
    color: var(--st-text-dim);
    cursor: pointer;
    transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}
.st-modal-root .st-m-icon-btn:hover { background: var(--st-bg-elev); color: var(--st-text); }
.st-modal-root .st-m-peek:active { background: var(--st-accent-soft); color: var(--st-text); border-color: var(--st-ui-accent-line, var(--st-accent)); }
.st-modal-root .st-m-bell.st-m-has-unread::after {
    content: '';
    position: absolute;
    top: 7px;
    right: 7px;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--st-accent);
    box-shadow: 0 0 0 2px var(--st-ui-field, #111);
}
.st-modal-root .st-m-review-btn {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    height: 34px;
    padding: 0 12px;
    border-radius: 10px;
    border: 1px solid var(--st-border);
    background: transparent;
    color: var(--st-text-dim);
    font: inherit;
    font-size: 12.5px;
    font-weight: 650;
    cursor: pointer;
    transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}
.st-modal-root .st-m-review-btn:hover { background: var(--st-bg-elev); color: var(--st-text); }
.st-modal-root .st-m-review-btn.st-m-has-changes {
    color: var(--st-text);
}
.st-modal-root .st-m-review-icon { display: inline-flex; }
.st-modal-root .st-m-update-chip {
    height: 34px;
    padding: 0 12px;
    border: 0;
    border-radius: 10px;
    background: var(--st-accent);
    color: var(--st-accent-ink);
    font: inherit;
    font-size: 12.5px;
    font-weight: 750;
    cursor: pointer;
}
.st-modal-root .st-m-update-chip[hidden] { display: none; }
.st-modal-root .st-m-icon-btn:focus-visible,
.st-modal-root .st-m-review-btn:focus-visible,
.st-modal-root .st-m-update-chip:focus-visible,
.st-modal-root .st-m-side-item:focus-visible,
.st-modal-root .st-m-side-search:focus-visible {
    outline: 2px solid var(--st-accent);
    outline-offset: 2px;
}
.st-modal-root .st-m-main > .st-m-update-banner {
    margin: 12px 26px 0;
}

.st-modal-root .st-m-enabled-bar {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    background: var(--st-bg-elev);
    border: 1px solid var(--st-border);
    border-radius: var(--st-radius);
    transition: background 0.24s cubic-bezier(0.16, 1, 0.3, 1), border-color 0.24s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-enabled-bar:not(.st-m-enabled-off) {
    border-color: var(--st-border);
}
.st-modal-root .st-m-enabled-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
}
.st-modal-root .st-m-enabled-title {
    font-weight: 750;
    font-size: 12.5px;
}
.st-modal-root .st-m-enabled-sub {
    font-size: 11px;
    color: var(--st-text-dim);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: help;
    width: fit-content;
    max-width: 100%;
    border-bottom: 1px dotted var(--st-border);
    border-radius: 2px;
    outline-offset: 3px;
}
.st-modal-root .st-m-enabled-sub:hover,
.st-modal-root .st-m-enabled-sub:focus-visible {
    color: var(--st-text);
    border-bottom-color: var(--st-text-dim);
}

.st-modal-root .st-m-field.st-m-spot {
    border-radius: 10px;
    animation: st-m-spot 2.2s cubic-bezier(0.2, 0.9, 0.1, 1);
}
@keyframes st-m-spot {
    0% { box-shadow: 0 0 0 0 var(--st-accent); background: var(--st-accent-soft); }
    20% { box-shadow: 0 0 0 3px var(--st-ui-accent-line, var(--st-accent)); background: var(--st-accent-soft); }
    100% { box-shadow: 0 0 0 0 transparent; background: transparent; }
}

.st-m-rv-list { display: flex; flex-direction: column; gap: 6px; }
.st-m-rv-list[hidden] { display: none; }
.st-m-rv-row {
    display: grid;
    grid-template-columns: minmax(0, 1.1fr) minmax(0, 1.4fr) auto;
    align-items: center;
    gap: 14px;
    padding: 10px 12px;
    border-radius: 12px;
    border: 1px solid var(--st-ui-line);
    background: color-mix(in oklab, var(--st-ui-ink) 3%, transparent);
}
.st-m-rv-head { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.st-m-rv-label {
    padding: 0;
    border: 0;
    background: none;
    color: var(--st-ui-ink);
    font: inherit;
    font-size: 13.5px;
    font-weight: 650;
    text-align: left;
    cursor: pointer;
}
.st-m-rv-label:hover { text-decoration: underline; text-decoration-color: var(--st-ui-accent-line); text-underline-offset: 3px; }
.st-m-rv-where { font-size: 11.5px; color: var(--st-ui-ink-faint); }
.st-m-rv-diff { display: flex; align-items: center; gap: 10px; min-width: 0; flex-wrap: wrap; }
.st-m-rv-value {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    font-family: 'JetBrains Mono', ui-monospace, Consolas, monospace;
    font-size: 12px;
    color: var(--st-ui-ink-muted);
}
.st-m-rv-value:last-child { color: var(--st-ui-ink); }
.st-m-rv-swatch { width: 14px; height: 14px; border-radius: 5px; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.2); }
.st-m-rv-arrow { width: 14px; height: 1px; background: var(--st-ui-ink-faint); flex: 0 0 auto; }
.st-m-rv-revert {
    padding: 6px 12px;
    border-radius: 9px;
    border: 1px solid var(--st-ui-line);
    background: transparent;
    color: var(--st-ui-ink);
    font: inherit;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
}
.st-m-rv-revert:hover { background: var(--st-ui-line); }

.st-m-pal-dialog { --st-ui-w: 38rem; }
.st-m-pal { display: flex; flex-direction: column; max-height: min(68vh, 560px); }
.st-m-pal-bar {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 18px 20px 14px;
    border-bottom: 1px solid var(--st-ui-line);
    color: var(--st-ui-ink-muted);
}
.st-m-pal-icon { display: inline-flex; }
.st-m-pal-input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: none;
    background: transparent;
    color: var(--st-ui-ink);
    font: inherit;
    font-size: 17px;
    font-weight: 550;
}
.st-m-pal-input::placeholder { color: var(--st-ui-ink-faint); }
.st-m-pal-results { overflow-y: auto; padding: 8px; min-height: 120px; }
.st-m-pal-results::-webkit-scrollbar { width: 6px; }
.st-m-pal-results::-webkit-scrollbar-thumb { background: var(--st-ui-line); border-radius: 6px; }
.st-m-pal-group {
    padding: 10px 12px 4px;
    font-size: 10.5px;
    font-weight: 750;
    text-transform: uppercase;
    letter-spacing: 0.09em;
    color: var(--st-ui-ink-faint);
}
.st-m-pal-item {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 14px;
    width: 100%;
    padding: 9px 12px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--st-ui-ink);
    font: inherit;
    font-size: 13.5px;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
}
.st-m-pal-item.active { background: var(--st-ui-accent-soft); box-shadow: inset 2px 0 0 var(--st-ui-accent); }
.st-m-pal-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.st-m-pal-hint {
    flex: 0 1 auto;
    min-width: 0;
    max-width: 55%;
    font-size: 12px;
    font-weight: 500;
    color: var(--st-ui-ink-faint);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.st-m-pal-empty { padding: 28px 12px; text-align: center; color: var(--st-ui-ink-faint); font-size: 13px; }
.st-m-pal-foot {
    display: flex;
    gap: 16px;
    padding: 10px 20px;
    border-top: 1px solid var(--st-ui-line);
    font-size: 11.5px;
    color: var(--st-ui-ink-faint);
}
.st-m-pal-foot kbd { margin-right: 3px; }

.st-m-inbox { display: flex; flex-direction: column; gap: 6px; }
.st-m-inbox-row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: start;
    gap: 12px;
    padding: 12px;
    border-radius: 12px;
    border: 1px solid var(--st-ui-line);
    background: color-mix(in oklab, var(--st-ui-ink) 3%, transparent);
}
.st-m-inbox-row.unread { border-color: var(--st-ui-accent-line); }
.st-m-inbox-dot { width: 9px; height: 9px; margin-top: 5px; border-radius: 50%; background: var(--st-ui-accent); }
.st-m-inbox-title { font-weight: 650; font-size: 13.5px; }
.st-m-inbox-desc { font-size: 12.5px; color: var(--st-ui-ink-muted); margin-top: 2px; overflow-wrap: anywhere; }
.st-m-inbox-time { font-size: 11.5px; color: var(--st-ui-ink-faint); margin-top: 4px; }
.st-m-inbox-row .st-m-btn {
    padding: 6px 12px;
    border-radius: 9px;
    border: 1px solid var(--st-ui-line);
    background: transparent;
    color: var(--st-ui-ink);
    font: inherit;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
}
.st-m-inbox-empty { padding: 26px 8px; text-align: center; }
.st-m-inbox-empty-title { font-weight: 750; font-size: 15px; color: var(--st-ui-ink); }
.st-m-inbox-empty-sub { font-size: 13px; color: var(--st-ui-ink-faint); margin-top: 4px; }

.st-m-enabled-tip {
    position: fixed;
    z-index: 2147483000;
    width: max-content;
    max-width: min(300px, calc(100vw - 24px));
    max-height: min(60vh, 420px);
    overflow-y: auto;
    box-sizing: border-box;
    padding: 12px 14px 14px;
    background: linear-gradient(170deg, var(--st-ui-raised, #1c1c20), var(--st-ui-field, #17171a));
    border: 1px solid var(--st-ui-line, rgba(255, 255, 255, 0.1));
    border-radius: 14px;
    box-shadow: 0 18px 40px -16px rgba(0, 0, 0, 0.75);
    color: var(--st-ui-ink, #fff);
    font-family: var(--encore-body-font-stack, inherit);
    font-size: 12px;
    line-height: 1.4;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: var(--st-ui-line, rgba(255, 255, 255, 0.15)) transparent;
    animation: st-tip-in 0.16s cubic-bezier(0.2, 0.9, 0.1, 1);
}
.st-m-enabled-tip::-webkit-scrollbar { width: 4px; }
.st-m-enabled-tip::-webkit-scrollbar-button { display: none; }
.st-m-enabled-tip::-webkit-scrollbar-thumb { background: var(--st-ui-line, rgba(255, 255, 255, 0.15)); border-radius: 4px; }
@keyframes st-tip-in {
    from { opacity: 0; transform: translateX(-4px); }
    to { opacity: 1; transform: none; }
}
.st-m-enabled-tip-head {
    font-size: 13px;
    font-weight: 700;
    margin-bottom: 10px;
}
.st-m-enabled-tip-empty {
    color: var(--st-ui-ink-muted, #b3b3b3);
    max-width: 240px;
}
.st-m-enabled-tip-group + .st-m-enabled-tip-group {
    margin-top: 10px;
}
.st-m-enabled-tip-cat {
    font-size: 11px;
    font-weight: 600;
    color: var(--st-ui-ink-faint, #8a8a8a);
    margin-bottom: 5px;
}
.st-m-enabled-tip-list {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
}
.st-m-enabled-tip-list span {
    padding: 3px 8px;
    border-radius: 999px;
    background: var(--st-ui-accent-soft, rgba(255, 255, 255, 0.08));
    color: var(--st-ui-ink, #fff);
    font-size: 11.5px;
    white-space: nowrap;
}
.st-modal-root .st-m-toggle {
    position: relative;
    width: 38px;
    height: 22px;
    flex-shrink: 0;
    display: inline-block;
}
.st-modal-root .st-m-toggle input {
    opacity: 0;
    width: 0;
    height: 0;
    position: absolute;
}
.st-modal-root .st-m-toggle-slider {
    position: absolute;
    inset: 0;
    background: rgba(255, 255, 255, 0.18);
    border-radius: 22px;
    cursor: pointer;
    transition: background 0.22s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-toggle-slider::before {
    content: '';
    position: absolute;
    width: 16px;
    height: 16px;
    left: 3px;
    top: 3px;
    background: #fff;
    border-radius: 50%;
    transition: transform 0.22s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-toggle input:checked + .st-m-toggle-slider {
    background: var(--st-accent);
}
.st-modal-root .st-m-toggle input:checked + .st-m-toggle-slider::before {
    transform: translateX(16px);
}

.st-modal-root .st-prv-line {
    font-size: calc(18px * var(--st-prv-scale, 1));
    font-weight: 800;
    line-height: 1.4;
    transition: color 0.28s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.28s cubic-bezier(0.16, 1, 0.3, 1), transform 0.28s cubic-bezier(0.16, 1, 0.3, 1), filter 0.28s cubic-bezier(0.16, 1, 0.3, 1), text-shadow 0.28s cubic-bezier(0.16, 1, 0.3, 1);
    transform-origin: left center;
}

.st-modal-root .st-m-tab-host {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    scrollbar-gutter: stable;
    padding: 18px 20px 26px 26px;
}
.st-modal-root .st-m-tab-host::-webkit-scrollbar { width: 8px; }
.st-modal-root .st-m-tab-host::-webkit-scrollbar-thumb { background: var(--st-border); border-radius: 8px; border: 2px solid transparent; background-clip: padding-box; }

.st-modal-root .st-m-tab-content {
    display: flex;
    flex-direction: column;
    gap: 12px;
    animation: st-tab-in 0.28s cubic-bezier(0.16, 1, 0.3, 1);
}

.st-modal-root .st-m-cz {
    gap: 0;
}
.st-modal-root .st-m-cz-toolbar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 9px 12px;
    margin-bottom: 14px;
    border: 1px solid var(--st-border);
    border-radius: var(--st-radius);
    background: rgba(255, 255, 255, 0.03);
    transition: border-color 0.2s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-cz-toolbar:focus-within {
    border-color: var(--st-accent);
}
.st-modal-root .st-m-cz-search-icon {
    display: flex;
    align-items: center;
    color: var(--st-text-dim);
    flex-shrink: 0;
    line-height: 0;
}
.st-modal-root .st-m-cz-search {
    flex: 1;
    border: none !important;
    background: transparent !important;
    padding: 2px 0 !important;
    font-size: 13px;
}
.st-modal-root .st-m-cz-search:focus {
    outline: none;
}

.st-modal-root .st-m-cz-body {
    display: block;
}
.st-modal-root .st-m-cz-nav {
    display: flex;
    flex-direction: column;
    gap: 2px;
    transition: opacity 0.2s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-cz-nav.st-m-cz-nav-muted {
    opacity: 0.4;
}
.st-modal-root .st-m-cz-nav-icon {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    flex-shrink: 0;
    border-radius: 7px;
    background: var(--st-bg-elev);
    font-size: 11px;
    line-height: 1;
    transition: background 0.18s cubic-bezier(0.16, 1, 0.3, 1), color 0.18s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-side-item-dirty .st-m-cz-nav-icon::after {
    content: '';
    position: absolute;
    top: -1px;
    right: -1px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--st-accent);
    box-shadow: 0 0 0 2px var(--st-ui-surface, #16161a);
}
.st-modal-root .st-m-side-item.active .st-m-cz-nav-icon::after {
    display: none;
}
.st-modal-root .st-m-side-item.active .st-m-cz-nav-icon {
    background: var(--st-accent);
    color: var(--st-accent-ink);
}

.st-modal-root .st-m-cz-clear {
    background: transparent;
    border: none;
    color: var(--st-text-dim);
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 3px 6px;
    border-radius: 4px;
    cursor: pointer;
    flex-shrink: 0;
    transition: color 0.18s cubic-bezier(0.16, 1, 0.3, 1), background 0.18s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-cz-clear:hover {
    color: var(--st-text);
    background: rgba(255, 255, 255, 0.08);
}

.st-modal-root .st-m-cz-status {
    font-size: 12px;
    color: var(--st-text-dim);
    padding: 0 2px 10px;
}
.st-modal-root .st-m-cz-status-empty {
    color: var(--st-text);
}

.st-modal-root .st-m-cz-sections {
    display: flex;
    flex-direction: column;
    gap: 30px;
    min-width: 0;
}
.st-modal-root .st-m-cz-category {
    display: flex;
    flex-direction: column;
    min-width: 0;
    animation: st-tab-in 0.22s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-cz-cat-head {
    padding: 0 0 13px;
    min-width: 0;
}
.st-modal-root:not(.st-m-searching) .st-m-cz-cat-title,
.st-modal-root:not(.st-m-searching) .st-m-cz-cat-desc {
    display: none;
}
.st-modal-root:not(.st-m-searching) .st-m-cz-cat-meta {
    margin-top: 0;
}
.st-modal-root .st-m-cz-cat-title {
    font-size: 21px;
    font-weight: 800;
    letter-spacing: -0.014em;
    line-height: 1.2;
    color: var(--st-text);
}
.st-modal-root .st-m-cz-cat-desc {
    margin: 5px 0 0;
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--st-text-dim);
    max-width: 64ch;
}
.st-modal-root .st-m-cz-cat-meta {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 11px;
    min-height: 24px;
}
.st-modal-root.st-m-searching .st-m-cz-cat-meta {
    display: none;
}
.st-modal-root .st-m-cz-cat-count {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--st-text-dim);
}
.st-modal-root .st-m-cz-cat-reset {
    border: 1px solid var(--st-border);
    border-radius: 999px;
    background: transparent;
    color: var(--st-text-dim);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.02em;
    padding: 4px 12px;
    cursor: pointer;
    transition: color 0.18s cubic-bezier(0.16, 1, 0.3, 1), border-color 0.18s cubic-bezier(0.16, 1, 0.3, 1), background 0.18s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-cz-cat-reset:hover {
    color: var(--st-text);
    border-color: rgba(255, 255, 255, 0.24);
    background: rgba(255, 255, 255, 0.05);
}

.st-modal-root .st-m-cz-jump {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 0 0 4px;
}
.st-modal-root.st-m-searching .st-m-cz-jump {
    display: none;
}
.st-modal-root .st-m-cz-jump-item {
    position: relative;
    border: 1px solid var(--st-border);
    border-radius: 999px;
    background: transparent;
    color: var(--st-text-dim);
    font-size: 11.5px;
    font-weight: 600;
    padding: 4px 11px;
    cursor: pointer;
    white-space: nowrap;
    transition: color 0.16s cubic-bezier(0.16, 1, 0.3, 1), border-color 0.16s cubic-bezier(0.16, 1, 0.3, 1), background 0.16s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-cz-jump-item:hover {
    color: var(--st-text);
    border-color: rgba(255, 255, 255, 0.24);
    background: rgba(255, 255, 255, 0.05);
}
.st-modal-root .st-m-cz-jump-dirty {
    color: var(--st-text);
    border-color: var(--st-accent-soft);
}
.st-modal-root .st-m-cz-jump-dirty::after {
    content: '';
    position: absolute;
    top: 3px;
    right: 4px;
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: var(--st-accent);
}

.st-modal-root .st-m-cz .st-m-section {
    display: block;
    min-width: 0;
    border-top: 1px solid var(--st-border);
    container-type: inline-size;
}
.st-modal-root .st-m-about .st-m-section {
    background: var(--st-bg-elev);
    border: 1px solid var(--st-border);
    border-radius: var(--st-radius);
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
}
.st-modal-root .st-m-section-title {
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--st-text-dim);
}
.st-modal-root .st-m-sec-flash {
    animation: st-sec-flash 1.1s cubic-bezier(0.16, 1, 0.3, 1);
}
@keyframes st-sec-flash {
    0% { background: var(--st-accent-soft); }
    100% { background: transparent; }
}
.st-modal-root .st-m-sec-head {
    display: flex;
    align-items: flex-start;
    gap: 18px;
    padding: 15px 0 11px;
    min-width: 0;
}
.st-modal-root .st-m-sec-folded .st-m-sec-head {
    padding-bottom: 15px;
}
.st-modal-root .st-m-sec-text {
    flex: 1 1 auto;
    min-width: 0;
}
.st-modal-root .st-m-sec-title {
    font-size: 14px;
    font-weight: 700;
    letter-spacing: -0.004em;
    line-height: 1.3;
    color: var(--st-text);
}
.st-modal-root .st-m-sec-desc {
    margin: 4px 0 0;
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--st-text-dim);
    max-width: 60ch;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
}
.st-modal-root .st-m-sec-aside {
    display: flex;
    align-items: center;
    gap: 12px;
    flex: 0 0 auto;
    padding-top: 1px;
}
.st-modal-root .st-m-sec-chip {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 22px;
    height: 20px;
    padding: 0 7px;
    border: none;
    border-radius: 999px;
    background: var(--st-accent-soft);
    color: var(--st-accent);
    font-size: 11px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    transition: background 0.18s cubic-bezier(0.16, 1, 0.3, 1), color 0.18s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-sec-chip[hidden] {
    display: none;
}
.st-modal-root .st-m-sec-chip:hover {
    background: var(--st-accent);
    color: var(--st-accent-ink);
}
.st-modal-root .st-m-field.st-m-sec-master {
    display: block;
    min-height: 0;
    padding: 0;
    border-top: none;
}
.st-modal-root .st-m-sec-master .st-m-field-labelbox {
    display: none;
}
.st-modal-root .st-m-sec-master .st-m-field-control {
    width: auto;
}

.st-modal-root .st-m-sec-body {
    display: flex;
    flex-direction: column;
    padding-bottom: 15px;
    min-width: 0;
}
.st-modal-root .st-m-sec-folded .st-m-sec-body {
    display: none;
}

.st-modal-root .st-m-field {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 14px;
    min-height: 36px;
    padding: 7px 0 7px 14px;
    position: relative;
    border-top: 1px solid rgba(255, 255, 255, 0.05);
    transition: opacity 0.18s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-sec-body > .st-m-field:first-child {
    border-top: none;
}
.st-modal-root .st-m-sec-body .st-m-field::before {
    content: '';
    position: absolute;
    left: 2px;
    top: 50%;
    width: 4px;
    height: 4px;
    margin-top: -2px;
    border-radius: 50%;
    background: var(--st-accent);
    opacity: 0;
    transition: opacity 0.2s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-sec-body .st-m-changed::before {
    opacity: 0.85;
}
.st-modal-root .st-m-field-labelbox {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
}
.st-modal-root .st-m-field-label {
    min-width: 0;
    font-size: 13px;
    color: var(--st-text);
    overflow-wrap: normal;
    line-height: 1.3;
}
.st-modal-root .st-m-field-hint {
    font-size: 11.5px;
    line-height: 1.45;
    color: var(--st-text-dim);
    max-width: 56ch;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
}
.st-modal-root .st-m-field-control {
    display: flex;
    align-items: center;
    gap: 8px;
    justify-content: flex-end;
    min-width: 0;
    width: 100%;
}

.st-modal-root .st-m-field-reset {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    flex: 0 0 22px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: var(--st-text-dim);
    cursor: pointer;
    visibility: hidden;
    opacity: 0;
    transition: opacity 0.18s cubic-bezier(0.16, 1, 0.3, 1), background 0.18s cubic-bezier(0.16, 1, 0.3, 1), color 0.18s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-field-reset-on {
    visibility: visible;
    opacity: 0.45;
}
.st-modal-root .st-m-field-reset-on:hover,
.st-modal-root .st-m-field-reset-on:focus-visible {
    opacity: 1;
    color: var(--st-text);
    background: rgba(255, 255, 255, 0.1);
}

.st-modal-root .st-m-subgroup {
    display: flex;
    flex-direction: column;
    margin: 0 0 2px 14px;
    padding-left: 14px;
    border-left: 2px solid var(--st-accent-soft);
}
.st-modal-root .st-m-subgroup .st-m-field {
    min-height: 34px;
    padding: 5px 0 5px 12px;
    border-top: 1px solid rgba(255, 255, 255, 0.04);
}
.st-modal-root .st-m-subgroup > .st-m-field:first-child {
    border-top: none;
}
.st-modal-root .st-m-subgroup .st-m-field-label {
    font-size: 12.5px;
    color: var(--st-text-dim);
}
.st-modal-root .st-m-subgroup .st-m-subgroup {
    border-left-color: rgba(255, 255, 255, 0.07);
}

.st-modal-root .st-m-field-color,
.st-modal-root .st-m-field-toggle {
    grid-template-columns: minmax(0, 1fr) max-content;
}

.st-modal-root .st-m-field-coming-soon {
    grid-template-columns: minmax(0, 1fr) max-content;
}
.st-modal-root .st-m-field-coming-soon .st-m-field-label {
    opacity: 0.5;
}
.st-modal-root .st-m-coming-soon {
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--st-accent);
    background: var(--st-accent-soft);
    padding: 3px 8px;
    border-radius: 999px;
    white-space: nowrap;
}

.st-modal-root .st-m-field-slider {
    grid-template-columns: minmax(0, 1fr) minmax(170px, 300px);
}

.st-modal-root .st-m-field-dropdown,
.st-modal-root .st-m-field-text {
    grid-template-columns: minmax(0, 1fr) minmax(170px, 300px);
}

.st-modal-root .st-m-field-text {
    grid-template-columns: 1fr;
    gap: 6px;
    align-items: stretch;
}
.st-modal-root .st-m-field-text .st-m-field-control {
    max-width: 440px;
}

.st-modal-root .st-m-field-image {
    grid-template-columns: 1fr;
    gap: 6px;
    align-items: stretch;
}
.st-modal-root .st-m-field-image .st-m-field-control {
    justify-content: flex-start;
    flex-wrap: wrap;
    row-gap: 6px;
    max-width: 440px;
}
.st-modal-root .st-m-image-thumb {
    flex: 0 0 64px;
    width: 64px;
    height: 40px;
    border-radius: var(--st-radius-sm);
    border: 1px solid var(--st-border);
    background-color: rgba(255, 255, 255, 0.04);
    background-position: center;
    background-size: cover;
    background-repeat: no-repeat;
}
.st-modal-root .st-m-image-meta {
    flex: 1 1 140px;
    min-width: 0;
    font-size: 12px;
    color: var(--st-text-dim);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}
.st-modal-root .st-m-field-image .st-m-btn {
    flex: 0 0 auto;
    width: auto;
    white-space: nowrap;
}

@container (max-width: 440px) {
    .st-modal-root .st-m-field-slider,
    .st-modal-root .st-m-field-dropdown,
    .st-modal-root .st-m-field-text {
        grid-template-columns: 1fr;
        align-items: start;
        gap: 6px;
    }
    .st-modal-root .st-m-field-slider .st-m-field-control,
    .st-modal-root .st-m-field-dropdown .st-m-field-control,
    .st-modal-root .st-m-field-text .st-m-field-control {
        width: 100%;
        max-width: 100%;
        justify-content: stretch;
    }
}

.st-modal-root .st-m-color {
    width: 28px;
    height: 28px;
    border: 2px solid rgba(255, 255, 255, 0.18);
    border-radius: var(--st-radius-sm);
    padding: 0;
    cursor: pointer;
    background: transparent;
    appearance: none;
    -webkit-appearance: none;
    transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), border-color 0.2s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-color::-webkit-color-swatch-wrapper { padding: 0; }
.st-modal-root .st-m-color::-webkit-color-swatch { border: none; border-radius: 4px; }
.st-modal-root .st-m-color:hover {
    border-color: rgba(255, 255, 255, 0.34);
    transform: translateY(-1px);
}
.st-modal-root .st-m-color.st-m-color-cover {
    border-color: var(--st-accent);
}
.st-modal-root .st-m-cover-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    flex: 0 0 28px;
    padding: 0;
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: var(--st-radius-sm);
    background: transparent;
    color: var(--st-text-dim);
    cursor: pointer;
    transition: color 0.18s cubic-bezier(0.16, 1, 0.3, 1), background 0.18s cubic-bezier(0.16, 1, 0.3, 1), border-color 0.18s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-cover-btn:hover,
.st-modal-root .st-m-cover-btn:focus-visible {
    color: var(--st-text);
    background: rgba(255, 255, 255, 0.06);
}
.st-modal-root .st-m-cover-btn.st-m-cover-btn-on {
    color: var(--st-accent);
    background: var(--st-accent-soft);
    border-color: transparent;
}
.st-modal-root .st-m-cover-panel {
    grid-column: 1 / -1;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    border-radius: var(--st-radius-sm);
    border: 1px solid rgba(255, 255, 255, 0.05);
    background: rgba(255, 255, 255, 0.03);
}
.st-modal-root .st-m-cover-panel[hidden],
.st-modal-root .st-m-cover-result[hidden] {
    display: none;
}
.st-modal-root .st-m-cover-sources {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
}
.st-modal-root .st-m-cover-source {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px 4px 5px;
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: 999px;
    background: transparent;
    color: var(--st-text-dim);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition: color 0.18s cubic-bezier(0.16, 1, 0.3, 1), background 0.18s cubic-bezier(0.16, 1, 0.3, 1), border-color 0.18s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-cover-source:hover {
    color: var(--st-text);
}
.st-modal-root .st-m-cover-source.st-m-cover-source-on {
    color: var(--st-text);
    border-color: var(--st-accent);
    background: var(--st-accent-soft);
}
.st-modal-root .st-m-cover-swatch {
    width: 14px;
    height: 14px;
    flex: 0 0 14px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.12);
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.22);
}
.st-modal-root .st-m-cover-result {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-left: auto;
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
    color: var(--st-text-dim);
}
.st-modal-root .st-m-cover-slider {
    display: grid;
    grid-template-columns: 76px minmax(0, 1fr) 46px;
    align-items: center;
    gap: 10px;
}
.st-modal-root .st-m-cover-slider-label {
    font-size: 12px;
    color: var(--st-text-dim);
}
.st-modal-root .st-m-cover-slider .st-m-slider-value {
    text-align: right;
}
.st-modal-root .st-m-cover-note {
    font-size: 11px;
    line-height: 1.4;
    color: var(--st-text-dim);
}

.st-modal-root .st-m-slider-wrap {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-width: 0;
}
.st-modal-root .st-m-slider {
    -webkit-appearance: none;
    appearance: none;
    width: 100%;
    min-width: 0;
    flex: 1 1 112px;
    height: 4px;
    border-radius: 2px;
    background: rgba(255, 255, 255, 0.18);
    cursor: pointer;
    outline: none;
    transition: background 0.2s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-slider::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--st-accent);
    cursor: pointer;
    transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.2s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-slider:hover::-webkit-slider-thumb {
    box-shadow: 0 0 0 5px var(--st-accent-soft);
    transform: scale(1.08);
}
.st-modal-root .st-m-slider-value {
    font-family: 'JetBrains Mono', 'Consolas', monospace;
    font-size: 11px;
    color: var(--st-text-dim);
    flex: 0 0 48px;
    min-width: 48px;
    text-align: right;
    overflow: hidden;
    text-overflow: clip;
}

.st-modal-root .st-m-select,
.st-modal-root .st-m-text {
    background: rgba(0, 0, 0, 0.3);
    border: 1px solid var(--st-border);
    color: var(--st-text);
    padding: 6px 9px;
    border-radius: var(--st-radius-sm);
    font-size: 13px;
    width: 100%;
    min-width: 0;
    max-width: 100%;
    outline: none;
    overflow: hidden;
    text-overflow: ellipsis;
    transition: border-color 0.2s cubic-bezier(0.16, 1, 0.3, 1), background 0.2s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-select:focus,
.st-modal-root .st-m-text:focus {
    border-color: var(--st-accent);
    background: rgba(0, 0, 0, 0.45);
}

.st-modal-root .st-m-btn {
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid var(--st-border);
    color: var(--st-text);
    padding: 7px 11px;
    border-radius: var(--st-radius-sm);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    min-height: 32px;
    transition: background 0.2s cubic-bezier(0.16, 1, 0.3, 1), transform 0.16s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s cubic-bezier(0.16, 1, 0.3, 1), border-color 0.2s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-btn:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.12);
    transform: translateY(-1px);
}
.st-modal-root .st-m-btn:active:not(:disabled) {
    transform: translateY(0) scale(0.98);
}
.st-modal-root .st-m-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
}
.st-modal-root .st-m-btn-primary {
    background: var(--st-accent);
    color: var(--st-accent-ink);
    border-color: var(--st-accent);
}
.st-modal-root .st-m-btn-primary:hover:not(:disabled) {
    background: var(--st-ui-accent-hover, #1ed760);
}
.st-modal-root .st-m-btn-danger {
    background: rgba(231, 76, 60, 0.12);
    border-color: rgba(231, 76, 60, 0.4);
    color: #f08272;
}
.st-modal-root .st-m-btn-danger:hover:not(:disabled) {
    background: rgba(231, 76, 60, 0.22);
}

.st-modal-root .st-m-btn-update {
    border-color: rgba(96, 165, 250, 0.45);
    color: #bfdbfe;
    background: rgba(96, 165, 250, 0.12);
}
.st-modal-root .st-m-btn-update:hover:not(:disabled) {
    background: rgba(96, 165, 250, 0.22);
}
.st-modal-root .st-m-update-confirm {
    display: flex;
    flex-direction: column;
    gap: 7px;
    width: 100%;
}
.st-modal-root .st-m-update-confirm-text {
    font-size: 11.5px;
    color: var(--st-text-dim);
    line-height: 1.35;
}
.st-modal-root .st-m-update-confirm-actions {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
}
.st-modal-root .st-m-update-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding: 8px 12px;
    border: 1px solid var(--st-ui-accent-line, rgba(96, 165, 250, 0.35));
    background: var(--st-accent-soft);
    border-radius: var(--st-radius);
}
.st-modal-root .st-m-update-banner-text {
    font-size: 12px;
    font-weight: 600;
    min-width: 0;
    overflow-wrap: anywhere;
}
.st-modal-root .st-m-update-banner-actions {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
}
.st-modal-root .st-m-save-preset {
    margin-top: 4px;
}
.st-modal-root .st-m-save-row {
    display: grid;
    grid-template-columns: minmax(140px, 1fr) minmax(160px, 1.2fr) auto;
    gap: 8px;
}
.st-modal-root .st-m-save-row .st-m-text {
    min-width: 0;
}

.st-modal-root .st-sk {
    position: relative;
    overflow: hidden;
    background: rgba(255, 255, 255, 0.05);
}
.st-modal-root .st-sk::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.08), transparent);
    transform: translateX(-100%);
    animation: st-shimmer 1.25s ease-in-out infinite;
}
.st-modal-root .st-sk-line {
    height: 11px;
    border-radius: 4px;
    margin: 7px 0;
}
@keyframes st-shimmer {
    100% { transform: translateX(100%); }
}
.st-modal-root .st-m-chip {
    background: transparent;
    border: 1px solid var(--st-border);
    color: var(--st-text-dim);
    padding: 6px 12px;
    border-radius: var(--st-radius-sm);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition: color 0.2s cubic-bezier(0.16, 1, 0.3, 1), background 0.2s cubic-bezier(0.16, 1, 0.3, 1), border-color 0.2s cubic-bezier(0.16, 1, 0.3, 1), transform 0.18s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-chip:hover {
    color: var(--st-text);
    background: rgba(255, 255, 255, 0.05);
    transform: translateY(-1px);
}
.st-modal-root .st-m-chip.active {
    background: var(--st-accent-soft);
    border-color: var(--st-accent);
    color: var(--st-accent);
}

.st-modal-root .st-m-field.st-m-vq {
    display: block;
    padding: 0;
    border-top: none;
}
.st-modal-root .st-m-vq-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px;
    min-height: 38px;
    padding: 8px 0;
    border-top: 1px solid rgba(255, 255, 255, 0.04);
}
.st-modal-root .st-m-vq-body > .st-m-vq-row:first-child {
    border-top: none;
    padding-top: 2px;
}
.st-modal-root .st-m-vq-text {
    min-width: 0;
    flex: 1 1 220px;
    display: flex;
    flex-direction: column;
    gap: 3px;
}
.st-modal-root .st-m-vq-status {
    font-size: 13px;
    font-weight: 600;
    color: var(--st-text);
}
.st-modal-root .st-m-vq-sub {
    font-size: 12px;
    line-height: 1.45;
    color: var(--st-text-dim);
}
.st-modal-root .st-m-vq-sub.st-m-cc-error {
    color: #ff6b6b;
}
.st-modal-root .st-m-vq-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}
.st-modal-root .st-m-vq-error {
    font-size: 12px;
    line-height: 1.45;
    color: #f08272;
    flex: 1 1 220px;
}
.st-modal-root .st-m-vq-link {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
    padding: 4px 0 8px;
}
.st-modal-root .st-m-vq-code {
    font-family: ui-monospace, 'Cascadia Code', Consolas, monospace;
    font-size: 34px;
    font-weight: 800;
    letter-spacing: 0.14em;
    line-height: 1;
    padding: 14px 20px;
    border-radius: var(--st-radius-sm);
    background: rgba(255, 255, 255, 0.06);
    border: 1px dashed var(--st-border);
    color: var(--st-text);
    user-select: all;
    max-width: 100%;
    box-sizing: border-box;
    overflow-wrap: anywhere;
}
.st-modal-root .st-m-vq-spinner {
    display: inline-block;
    width: 12px;
    height: 12px;
    border: 2px solid rgba(255, 255, 255, 0.2);
    border-top-color: var(--st-accent);
    border-radius: 50%;
    vertical-align: -2px;
    animation: st-m-vq-spin 0.8s linear infinite;
}
@keyframes st-m-vq-spin {
    to { transform: rotate(360deg); }
}
.st-modal-root .st-m-vq-account {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    flex: 1 1 220px;
}
.st-modal-root .st-m-vq-avatar {
    width: 32px;
    height: 32px;
    flex: 0 0 32px;
    border-radius: 50%;
    object-fit: cover;
    background: rgba(255, 255, 255, 0.1);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 13px;
    font-weight: 700;
    color: var(--st-text);
}
.st-modal-root .st-m-vq-badge {
    display: inline-block;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    padding: 2px 8px;
    border-radius: 999px;
    vertical-align: 1px;
}
.st-modal-root .st-m-vq-badge-premium {
    background: linear-gradient(135deg, #f5c542, #e0892b);
    color: #1a1200;
}
.st-modal-root .st-m-vq-badge-free {
    background: rgba(255, 255, 255, 0.1);
    color: var(--st-text-dim);
}
.st-modal-root .st-m-vq-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}
.st-modal-root .st-m-vl .st-m-vq-row > .st-m-select {
    min-width: 230px;
}
.st-modal-root .st-m-vl-list {
    display: flex;
    flex-direction: column;
    gap: 3px;
    max-height: 212px;
    overflow-y: auto;
    padding: 0 0 8px;
}
.st-modal-root .st-m-vl-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 5px 6px 5px 10px;
    border-radius: var(--st-radius-sm);
    background: rgba(255, 255, 255, 0.035);
}
.st-modal-root .st-m-vl-name {
    min-width: 0;
    font-size: 12.5px;
    color: var(--st-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}
.st-modal-root .st-m-vl-artist {
    color: var(--st-text-dim);
}
.st-modal-root .st-m-vl-remove {
    flex: 0 0 auto;
    padding: 3px 9px;
    border-radius: 999px;
    border: 1px solid var(--st-border);
    background: transparent;
    color: var(--st-text-dim);
    font: inherit;
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
}
.st-modal-root .st-m-vl-remove:hover,
.st-modal-root .st-m-vl-remove:focus-visible {
    color: #f08272;
    border-color: rgba(231, 76, 60, 0.4);
    background: rgba(231, 76, 60, 0.12);
}
.st-modal-root .st-m-vq-row > .st-m-select {
    width: auto;
    min-width: 150px;
    flex: 0 0 auto;
}
.st-modal-root .st-m-vq-chip.locked {
    opacity: 0.45;
    cursor: not-allowed;
}
.st-modal-root .st-m-vq-chip.locked:hover {
    transform: none;
    background: transparent;
    color: var(--st-text-dim);
}
@media (prefers-reduced-motion: reduce) {
    .st-modal-root .st-m-vq-spinner {
        animation: none;
    }
}

.st-modal-root .st-m-lib {
    gap: 0;
}

.st-modal-root .st-m-lib-browse,
.st-modal-root .st-m-lib-detail {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
}
.st-modal-root .st-m-lib-browse[hidden],
.st-modal-root .st-m-lib-detail[hidden] {
    display: none;
}

.st-modal-root .st-m-lib-toolbar {
    position: sticky;
    top: -18px;
    z-index: 6;
    display: grid;
    grid-template-columns: minmax(180px, 1fr) auto;
    gap: 10px;
    align-items: center;
    padding: 10px 0;
    background: transparent;
    -webkit-backdrop-filter: blur(16px) saturate(1.3);
    backdrop-filter: blur(16px) saturate(1.3);
}
.st-modal-root .st-m-lib-searchbar {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
    padding: 9px 12px;
    border: 1px solid var(--st-border);
    border-radius: 999px;
    background: rgba(0, 0, 0, 0.32);
    transition: border-color 0.2s cubic-bezier(0.16, 1, 0.3, 1), background 0.2s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-lib-searchbar:focus-within {
    border-color: var(--st-accent);
    background: rgba(0, 0, 0, 0.45);
}
.st-modal-root .st-m-lib-search-icon {
    display: inline-flex;
    color: var(--st-text-dim);
    flex: 0 0 auto;
}
.st-modal-root .st-m-lib-search {
    flex: 1;
    min-width: 0;
    border: none;
    background: transparent;
    color: var(--st-text);
    font-size: 13px;
    outline: none;
}
.st-modal-root .st-m-lib-search::placeholder {
    color: var(--st-text-dim);
}
.st-modal-root .st-m-lib-search-clear {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    flex: 0 0 auto;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.1);
    color: var(--st-text-dim);
    cursor: pointer;
    transition: background 0.18s ease, color 0.18s ease;
}
.st-modal-root .st-m-lib-search-clear:hover {
    background: rgba(255, 255, 255, 0.2);
    color: var(--st-text);
}
.st-modal-root .st-m-lib-search-clear[hidden] {
    display: none;
}
.st-modal-root .st-m-lib-sort {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
}

.st-modal-root .st-m-lib-summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    min-height: 20px;
    font-size: 11.5px;
    color: var(--st-text-dim);
}
.st-modal-root .st-m-lib-summary-left {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}
.st-modal-root .st-m-lib-count {
    letter-spacing: 0.01em;
}
.st-modal-root .st-m-lib-filter {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 3px 5px 3px 10px;
    border: 1px solid var(--st-accent);
    border-radius: 999px;
    background: var(--st-accent-soft);
    color: var(--st-accent);
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
}
.st-modal-root .st-m-lib-filter-x {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 15px;
    height: 15px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.12);
}
.st-modal-root .st-m-lib-filter:hover .st-m-lib-filter-x {
    background: rgba(255, 255, 255, 0.24);
}

.st-modal-root .st-m-lib-status {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 46px 18px;
    border: 1px dashed var(--st-border);
    border-radius: var(--st-radius);
    text-align: center;
}
.st-modal-root .st-m-lib-status[hidden] {
    display: none;
}
.st-modal-root .st-m-lib-status-title {
    font-size: 14px;
    font-weight: 700;
    color: var(--st-text);
}
.st-modal-root .st-m-lib-status-hint {
    font-size: 12.5px;
    color: var(--st-text-dim);
    max-width: 42ch;
    line-height: 1.5;
}
.st-modal-root .st-m-lib-status .st-m-btn {
    margin-top: 4px;
}

.st-modal-root .st-m-lib-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(234px, 1fr));
    gap: 14px;
}
.st-modal-root .st-m-lib-card {
    position: relative;
    display: flex;
    flex-direction: column;
    min-width: 0;
    background: var(--st-bg-elev);
    border: 1px solid var(--st-border);
    border-radius: var(--st-radius);
    overflow: hidden;
    cursor: pointer;
    outline: none;
    transition: border-color 0.22s cubic-bezier(0.16, 1, 0.3, 1), transform 0.22s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.22s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-lib-card:hover,
.st-modal-root .st-m-lib-card:focus-visible {
    border-color: rgba(255, 255, 255, 0.22);
    transform: translateY(-3px);
    box-shadow: 0 14px 32px rgba(0, 0, 0, 0.42);
}
.st-modal-root .st-m-lib-card:focus-visible {
    border-color: var(--st-accent);
}
.st-modal-root .st-m-lib-card-live {
    border-color: var(--st-accent);
    box-shadow: 0 0 0 1px var(--st-accent);
}
.st-modal-root .st-m-lib-card-edit,
.st-modal-root .st-m-lib-card-live.st-m-lib-card-edit {
    border-color: rgba(250, 204, 21, 0.55);
    box-shadow: 0 0 0 1px rgba(250, 204, 21, 0.4);
}

.st-modal-root .st-m-lib-shell {
    position: relative;
    overflow: hidden;
    border-bottom: 1px solid var(--st-border);
}
.st-modal-root .st-m-lib-preview {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 4px;
    height: 118px;
    padding: 12px 14px;
    overflow: hidden;
    background: linear-gradient(145deg, rgba(0, 0, 0, 0.55), rgba(8, 8, 10, 0.95));
}
.st-modal-root .st-m-lib-preview .st-prv-line {
    font-size: clamp(10px, calc(12.5px * var(--st-prv-scale, 1)), 19px);
    font-weight: 700;
    white-space: nowrap;
    overflow: hidden;
    -webkit-mask-image: linear-gradient(90deg, #000 84%, transparent 100%);
    mask-image: linear-gradient(90deg, #000 84%, transparent 100%);
}
.st-modal-root .st-m-lib-scrim {
    position: absolute;
    inset: auto 0 0 0;
    height: 46px;
    pointer-events: none;
    background: linear-gradient(180deg, transparent, rgba(0, 0, 0, 0.35));
}
.st-modal-root .st-m-lib-marks {
    position: absolute;
    top: 8px;
    left: 9px;
    display: flex;
    gap: 5px;
    flex-wrap: wrap;
    pointer-events: none;
}
.st-modal-root .st-m-lib-marks-inline {
    position: static;
    pointer-events: auto;
}
.st-modal-root .st-m-lib-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 8px;
    border-radius: 999px;
    font-size: 9.5px;
    font-weight: 800;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    -webkit-backdrop-filter: blur(8px);
    backdrop-filter: blur(8px);
}
.st-modal-root .st-m-lib-badge > span {
    display: inline-flex;
    align-items: center;
}
.st-modal-root .st-m-lib-badge-featured {
    background: var(--st-accent);
    color: var(--st-accent-ink);
}
.st-modal-root .st-m-lib-badge-saved {
    background: rgba(0, 0, 0, 0.55);
    color: #fff;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.22);
}
.st-modal-root .st-m-lib-badge-update {
    background: #93c5fd;
    color: #0b1b2e;
}
.st-modal-root .st-m-lib-badge-edit {
    background: #fde047;
    color: #2a2100;
}
.st-modal-root .st-m-lib-badge-season {
    background: rgba(255, 138, 31, 0.95);
    color: #1f1000;
}
.st-modal-root .st-m-lib-open {
    position: absolute;
    right: 9px;
    bottom: 8px;
    padding: 3px 9px;
    border-radius: 999px;
    background: rgba(0, 0, 0, 0.62);
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.18);
    -webkit-backdrop-filter: blur(8px);
    backdrop-filter: blur(8px);
    color: #fff;
    font-size: 10.5px;
    font-weight: 700;
    opacity: 0;
    transform: translateY(4px);
    pointer-events: none;
    transition: opacity 0.2s ease, transform 0.2s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-lib-card:hover .st-m-lib-open,
.st-modal-root .st-m-lib-card:focus-visible .st-m-lib-open {
    opacity: 1;
    transform: none;
}

.st-modal-root .st-m-lib-body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 11px 13px 12px;
    flex: 1 1 auto;
    min-width: 0;
}
.st-modal-root .st-m-lib-head {
    min-width: 0;
}
.st-modal-root .st-m-lib-name {
    font-weight: 700;
    font-size: 13.5px;
    line-height: 1.25;
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow-wrap: anywhere;
}
.st-modal-root .st-m-lib-author {
    font-size: 11.5px;
    color: var(--st-text-dim);
    margin-top: 3px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.st-modal-root .st-m-lib-desc {
    margin: 0;
    font-size: 12px;
    color: var(--st-text-dim);
    line-height: 1.45;
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow-wrap: anywhere;
}
.st-modal-root .st-m-lib-desc-empty {
    opacity: 0.6;
    font-style: italic;
}
.st-modal-root .st-m-lib-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    margin-top: auto;
}
.st-modal-root .st-m-lib-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 8px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.06);
    color: var(--st-text-dim);
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
}
.st-modal-root .st-m-lib-pill-warn {
    background: rgba(250, 204, 21, 0.14);
    color: #fde047;
}
.st-modal-root .st-m-lib-pill-icon {
    display: inline-flex;
    align-items: center;
    opacity: 0.8;
}
.st-modal-root .st-m-lib-actions {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
}
.st-modal-root .st-m-lib-actions .st-m-btn {
    flex: 1 1 auto;
}

.st-modal-root .st-m-lib-pagination {
    display: flex;
    gap: 12px;
    align-items: center;
    justify-content: center;
    padding: 10px 0 2px;
}
.st-modal-root .st-m-lib-pagination[hidden] {
    display: none;
}
.st-modal-root .st-m-lib-page-info {
    font-size: 12px;
    color: var(--st-text-dim);
    min-width: 108px;
    text-align: center;
}

.st-modal-root .st-m-lib-sheet {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
    max-width: 920px;
}
.st-modal-root .st-m-lib-back {
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 6px 12px 6px 9px;
    border: 1px solid var(--st-border);
    border-radius: 999px;
    background: transparent;
    color: var(--st-text-dim);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition: color 0.18s ease, background 0.18s ease, border-color 0.18s ease, transform 0.18s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-lib-back:hover {
    color: var(--st-text);
    background: var(--st-bg-elev);
    border-color: rgba(255, 255, 255, 0.18);
}
.st-modal-root .st-m-lib-back:hover .st-m-lib-back-icon {
    transform: translateX(-2px);
}
.st-modal-root .st-m-lib-back-icon {
    display: inline-flex;
    transition: transform 0.18s cubic-bezier(0.16, 1, 0.3, 1);
}

.st-modal-root .st-m-lib-hero {
    display: grid;
    grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
    gap: 18px;
    align-items: stretch;
}
.st-modal-root .st-m-lib-hero-stage {
    border: 1px solid var(--st-border);
    border-radius: var(--st-radius);
    overflow: hidden;
    min-height: 196px;
    display: flex;
}
.st-modal-root .st-m-lib-hero-preview {
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 7px;
    padding: 22px 24px;
    overflow: hidden;
    background: linear-gradient(145deg, rgba(0, 0, 0, 0.55), rgba(8, 8, 10, 0.95));
}
.st-modal-root .st-m-lib-hero-preview .st-prv-line {
    font-size: clamp(13px, calc(17px * var(--st-prv-scale, 1)), 30px);
    font-weight: 700;
    overflow-wrap: anywhere;
}
.st-modal-root .st-m-lib-hero-info {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    padding: 2px 0;
}
.st-modal-root .st-m-lib-hero-title {
    display: flex;
    align-items: center;
    gap: 9px;
    flex-wrap: wrap;
    min-width: 0;
}
.st-modal-root .st-m-lib-hero-name {
    margin: 0;
    font-size: 21px;
    font-weight: 800;
    line-height: 1.15;
    letter-spacing: -0.01em;
    overflow-wrap: anywhere;
}
.st-modal-root .st-m-lib-hero-author {
    font-size: 13px;
    color: var(--st-text-dim);
    margin-top: -4px;
}
.st-modal-root .st-m-lib-hero-actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    margin-top: auto;
}
.st-modal-root .st-m-lib-cta,
.st-modal-root .st-m-lib-hero-actions .st-m-btn {
    min-height: 38px;
    padding: 9px 20px;
    font-size: 13px;
}
.st-modal-root .st-m-lib-hero-actions .st-m-btn-danger {
    margin-left: auto;
}

.st-modal-root .st-m-lib-block {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 15px 16px;
    border: 1px solid var(--st-border);
    border-radius: var(--st-radius);
    background: var(--st-bg-elev);
    min-width: 0;
}
.st-modal-root .st-m-lib-block-title {
    display: flex;
    align-items: baseline;
    gap: 9px;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--st-text-dim);
}
.st-modal-root .st-m-lib-block-count {
    letter-spacing: 0.02em;
    text-transform: none;
    font-weight: 600;
    color: var(--st-accent);
}
.st-modal-root .st-m-lib-about {
    margin: 0;
    font-size: 13px;
    line-height: 1.6;
    color: var(--st-text);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}
.st-modal-root .st-m-lib-about.st-m-lib-desc-empty {
    color: var(--st-text-dim);
}
.st-modal-root .st-m-lib-note {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--st-text-dim);
    font-style: italic;
    opacity: 0.85;
}
.st-modal-root .st-m-lib-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}
.st-modal-root .st-m-lib-tag {
    padding: 4px 10px;
    border: 1px solid var(--st-border);
    border-radius: 999px;
    background: transparent;
    color: var(--st-text-dim);
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    transition: color 0.18s ease, background 0.18s ease, border-color 0.18s ease;
}
.st-modal-root .st-m-lib-tag:hover {
    color: var(--st-accent);
    border-color: var(--st-accent);
    background: var(--st-accent-soft);
}

.st-modal-root .st-m-lib-chg {
    border: 1px solid var(--st-border);
    border-radius: var(--st-radius-sm);
    background: rgba(0, 0, 0, 0.18);
    overflow: hidden;
}
.st-modal-root .st-m-lib-chg + .st-m-lib-chg {
    margin-top: 6px;
}
.st-modal-root .st-m-lib-chg-head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 9px 12px;
    cursor: pointer;
    list-style: none;
    font-size: 12.5px;
    font-weight: 700;
    user-select: none;
}
.st-modal-root .st-m-lib-chg-head::-webkit-details-marker {
    display: none;
}
.st-modal-root .st-m-lib-chg-head::before {
    content: '';
    width: 6px;
    height: 6px;
    flex: 0 0 auto;
    border-right: 1.6px solid var(--st-text-dim);
    border-bottom: 1.6px solid var(--st-text-dim);
    transform: rotate(-45deg);
    transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1);
}
.st-modal-root .st-m-lib-chg[open] .st-m-lib-chg-head::before {
    transform: rotate(45deg);
}
.st-modal-root .st-m-lib-chg-head:hover {
    background: rgba(255, 255, 255, 0.04);
}
.st-modal-root .st-m-lib-chg-name {
    flex: 1 1 auto;
    min-width: 0;
}
.st-modal-root .st-m-lib-chg-count {
    font-size: 11px;
    font-weight: 700;
    color: var(--st-text-dim);
    background: rgba(255, 255, 255, 0.07);
    border-radius: 999px;
    padding: 1px 8px;
}
.st-modal-root .st-m-lib-chg-list {
    border-top: 1px solid var(--st-border);
}
.st-modal-root .st-m-lib-chg-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, auto);
    align-items: center;
    gap: 12px;
    padding: 8px 12px;
}
.st-modal-root .st-m-lib-chg-row + .st-m-lib-chg-row {
    border-top: 1px solid rgba(255, 255, 255, 0.04);
}
.st-modal-root .st-m-lib-chg-label {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
    font-size: 12.5px;
}
.st-modal-root .st-m-lib-chg-where {
    font-size: 10.5px;
    color: var(--st-text-dim);
    opacity: 0.75;
}
.st-modal-root .st-m-lib-chg-row .st-m-rv-diff {
    justify-content: flex-end;
}
.st-modal-root .st-m-lib-chg-row .st-m-rv-value {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 11.5px;
    color: var(--st-text-dim);
    white-space: nowrap;
}
.st-modal-root .st-m-lib-chg-row .st-m-rv-value:last-child {
    color: var(--st-text);
    font-weight: 600;
}
.st-modal-root .st-m-lib-chg-row .st-m-rv-swatch {
    width: 13px;
    height: 13px;
    border-radius: 4px;
    flex: 0 0 auto;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.22);
}
.st-modal-root .st-m-lib-chg-row .st-m-rv-arrow {
    width: 12px;
    height: 1px;
    flex: 0 0 auto;
    background: var(--st-text-dim);
    opacity: 0.5;
}

.st-modal-root .st-m-lib-skeleton {
    pointer-events: none;
    cursor: default;
}
.st-modal-root .st-m-lib-skeleton:hover {
    transform: none;
    box-shadow: none;
    border-color: var(--st-border);
}

@media (max-width: 1040px) {
    .st-modal-root .st-m-lib-hero {
        grid-template-columns: minmax(0, 1fr);
    }
    .st-modal-root .st-m-lib-hero-stage {
        min-height: 168px;
    }
}

.st-modal-root .st-m-about-hero {
    display: flex;
    align-items: baseline;
    gap: 10px;
}
.st-modal-root .st-m-about-title {
    font-size: 18px;
    font-weight: 800;
}
.st-modal-root .st-m-about-version {
    font-family: 'JetBrains Mono', 'Consolas', monospace;
    font-size: 12px;
    color: var(--st-accent);
    background: var(--st-accent-soft);
    padding: 2px 8px;
    border-radius: 4px;
}
.st-modal-root .st-m-about-hash {
    font-family: 'JetBrains Mono', 'Consolas', monospace;
    font-size: 11px;
    color: var(--st-text-dim);
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid var(--st-border);
    padding: 2px 7px;
    border-radius: 4px;
    user-select: all;
}
.st-modal-root .st-m-about-text {
    font-size: 13px;
    color: var(--st-text-dim);
    line-height: 1.5;
}
.st-modal-root .st-m-about-actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    align-items: center;
}
.st-modal-root .st-m-toggle-row {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    font-size: 13px;
    margin-left: auto;
}
.st-modal-root .st-m-about-links {
    display: flex;
    gap: 14px;
    flex-wrap: wrap;
}
.st-modal-root .st-m-about-links a {
    color: var(--st-accent);
    text-decoration: none;
    font-size: 13px;
    font-weight: 600;
}
.st-modal-root .st-m-about-links a:hover {
    text-decoration: underline;
}

@keyframes st-tab-in {
    from {
        opacity: 0;
        transform: translateY(6px);
    }
    to {
        opacity: 1;
        transform: translateY(0);
    }
}

@media (max-width: 760px) {
    .st-modal-root {
        grid-template-columns: 1fr;
        grid-template-rows: auto minmax(0, 1fr);
    }
    .st-modal-root .st-m-side {
        flex-direction: row;
        flex-wrap: wrap;
        align-items: center;
        padding: 12px;
        border-right: 0;
        border-bottom: 1px solid var(--st-border);
        overflow: visible;
    }
    .st-modal-root .st-m-side-nav {
        flex-direction: row;
        flex-wrap: wrap;
        flex-basis: 100%;
    }
    .st-modal-root .st-m-side-label,
    .st-modal-root .st-m-side-item-label,
    .st-modal-root .st-m-side-search-label,
    .st-modal-root .st-m-side-search kbd,
    .st-modal-root .st-m-enabled-sub { display: none; }
    .st-modal-root .st-m-cz-nav { flex-direction: row; flex-wrap: wrap; }
    .st-modal-root .st-m-side-item { width: auto; }
    .st-modal-root .st-m-side-item.active::before { display: none; }
    .st-modal-root .st-m-side-search { width: auto; }
    .st-modal-root .st-m-topbar { padding: 14px 12px; flex-wrap: wrap; }
    .st-modal-root .st-m-review-label { display: none; }
    .st-modal-root .st-m-tab-host { padding: 14px 12px 20px; }
    .st-m-rv-row { grid-template-columns: 1fr; }

    .st-modal-root .st-m-lib-toolbar,
    .st-modal-root .st-m-save-row {
        grid-template-columns: 1fr;
    }

    .st-modal-root .st-m-field-reset {
        visibility: visible;
        opacity: 0;
    }
    .st-modal-root .st-m-field-reset-on {
        opacity: 0.6;
    }

    .st-modal-root .st-m-field {
        grid-template-columns: 1fr;
        align-items: start;
        gap: 5px;
    }

    .st-modal-root .st-m-field-color,
    .st-modal-root .st-m-field-toggle {
        grid-template-columns: minmax(0, 1fr) max-content;
        align-items: center;
    }

    .st-modal-root .st-m-field-control {
        justify-content: stretch;
    }

    .st-modal-root .st-m-about-actions,
    .st-modal-root .st-m-lib-actions {
        align-items: stretch;
    }

    .st-modal-root .st-m-btn,
    .st-modal-root .st-m-about-actions .st-m-toggle-row {
        width: 100%;
        justify-content: center;
    }
}

@media (prefers-reduced-motion: reduce) {
    .st-modal-root .st-m-tab-content {
        animation: none;
    }

    .st-modal-root *,
    .st-modal-root *::before,
    .st-modal-root *::after {
        transition-duration: 0.01ms !important;
        animation-duration: 0.01ms !important;
        animation-iteration-count: 1 !important;
    }
}
`;
