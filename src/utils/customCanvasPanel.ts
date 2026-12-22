import {
    CanvasEntry,
    canvasTrack,
    clearCustomCanvases,
    customCanvasFor,
    customCanvases,
    customCanvasesEnabled,
    customCanvasPreferred,
    onCustomCanvasChange,
    removeCustomCanvas,
    setCustomCanvas,
    setCustomCanvasesEnabled,
    setCustomCanvasPreferred,
} from './customCanvas';

export interface CustomCanvasPanel {
    root: HTMLElement;
    sync: () => void;
}

const CONFIRM_MS = 3500;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function button(label: string, variant: '' | 'primary' | 'danger', onClick: () => void): HTMLButtonElement {
    const b = el('button', `st-m-btn${variant ? ` st-m-btn-${variant}` : ''}`, label);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
}

function row(...children: (HTMLElement | null)[]): HTMLElement {
    const r = el('div', 'st-m-vq-row');
    children.forEach(c => {
        if (c) r.appendChild(c);
    });
    return r;
}

function textBlock(title: string, sub?: string): HTMLElement {
    const box = el('div', 'st-m-vq-text');
    box.appendChild(el('div', 'st-m-vq-status', title));
    if (sub) box.appendChild(el('div', 'st-m-vq-sub', sub));
    return box;
}

function actions(...buttons: HTMLElement[]): HTMLElement {
    const box = el('div', 'st-m-vq-actions');
    buttons.forEach(b => box.appendChild(b));
    return box;
}

function toggle(label: string, checked: boolean, onChange: (next: boolean) => void): HTMLElement {
    const wrap = el('label', 'st-m-toggle');
    const input = el('input');
    input.type = 'checkbox';
    input.checked = checked;
    input.setAttribute('aria-label', label);
    input.addEventListener('change', () => onChange(input.checked));
    wrap.append(input, el('span', 'st-m-toggle-slider'));
    return wrap;
}

function sizeText(bytes: number): string {
    if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function entryLabel(entry: { id: string; title: string; artist: string }): string {
    const title = entry.title || `Track ${entry.id}`;
    return entry.artist ? `${title} · ${entry.artist}` : title;
}

function clearButton(onConfirm: () => void): HTMLButtonElement {
    let armed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const b = button('Remove all', '', () => {
        if (!armed) {
            armed = true;
            b.textContent = 'Click again to remove all';
            b.classList.add('st-m-btn-danger');
            timer = setTimeout(() => {
                armed = false;
                b.textContent = 'Remove all';
                b.classList.remove('st-m-btn-danger');
            }, CONFIRM_MS);
            return;
        }
        if (timer) clearTimeout(timer);
        onConfirm();
    });
    return b;
}

export function buildCustomCanvasPanel(): CustomCanvasPanel {
    const root = el('div', 'st-m-field st-m-vq st-m-vl');
    const body = el('div', 'st-m-vq-body');
    root.appendChild(body);
    const picker = el('input');
    picker.type = 'file';
    picker.accept = 'video/mp4,video/webm,video/quicktime,video/*,image/png,image/jpeg,image/gif,image/webp,image/avif';
    picker.style.display = 'none';
    root.appendChild(picker);

    let shownTrack = '';
    let busy = false;
    let message: { text: string; error: boolean } | null = null;
    let pickFor: { id: string; title: string; artist: string } | null = null;

    picker.addEventListener('change', () => {
        const file = picker.files?.[0];
        const track = pickFor;
        picker.value = '';
        pickFor = null;
        if (!file || !track) return;
        busy = true;
        message = { text: `Saving ${file.name}…`, error: false };
        render();
        setCustomCanvas(track, file)
            .then(() => {
                message = { text: `Saved for ${entryLabel(track)}.`, error: false };
            })
            .catch((e: Error) => {
                message = { text: e?.message || 'Couldn’t save that file.', error: true };
            })
            .finally(() => {
                busy = false;
                render();
            });
    });

    const choose = (track: { id: string; title: string; artist: string }) => {
        if (busy) return;
        pickFor = track;
        picker.click();
    };

    const renderCurrent = () => {
        const track = canvasTrack();
        if (!track) {
            body.appendChild(row(textBlock('Now playing: nothing that can hold a canvas', 'Play a Spotify song to give it one.')));
            return;
        }
        const entry = customCanvasFor(track.id);
        const label = entryLabel(track);
        let status: string;
        const buttons: HTMLElement[] = [];
        if (entry) {
            status = `${entry.kind === 'video' ? 'Video' : 'Image'}: ${entry.name} (${sizeText(entry.size)}).`;
            if (track.spotifyCanvas && !customCanvasPreferred()) status += ' Spotify’s own Canvas plays instead, because of the setting below.';
            buttons.push(button('Replace', '', () => choose(track)));
            buttons.push(button('Remove', 'danger', () => removeCustomCanvas(track.id)));
        } else {
            status = track.spotifyCanvas ? 'Has a Spotify Canvas. Add your own to replace it.' : 'No canvas yet.';
            buttons.push(button('Choose a video or image…', 'primary', () => choose(track)));
        }
        buttons.forEach(b => ((b as HTMLButtonElement).disabled = busy));
        const text = textBlock(`Now playing: ${label}`, status);
        text.title = label;
        body.appendChild(row(text, actions(...buttons)));
    };

    const renderList = (entries: CanvasEntry[]) => {
        const total = entries.reduce((n, e) => n + e.size, 0);
        body.appendChild(row(
            textBlock(`Songs with a canvas (${entries.length})`, entries.length ? `${sizeText(total)} on this device.` : 'None yet.'),
            entries.length > 1 ? actions(clearButton(() => clearCustomCanvases())) : null,
        ));
        if (!entries.length) return;
        const list = el('div', 'st-m-vl-list');
        list.setAttribute('role', 'list');
        entries.forEach(entry => {
            const item = el('div', 'st-m-vl-item');
            item.setAttribute('role', 'listitem');
            const name = el('div', 'st-m-vl-name');
            name.appendChild(el('span', 'st-m-vl-title', entry.title || `Track ${entry.id}`));
            name.appendChild(el('span', 'st-m-vl-artist', ` · ${entry.artist ? `${entry.artist} · ` : ''}${entry.kind}, ${sizeText(entry.size)}`));
            name.title = `${entryLabel(entry)} (${entry.name})`;
            const remove = el('button', 'st-m-vl-remove', 'Remove');
            remove.type = 'button';
            remove.setAttribute('aria-label', `Remove the canvas for ${entry.title || entry.id}`);
            remove.addEventListener('click', () => removeCustomCanvas(entry.id));
            item.append(name, remove);
            list.appendChild(item);
        });
        body.appendChild(list);
    };

    const render = () => {
        body.innerHTML = '';
        shownTrack = canvasTrack()?.id || '';
        body.appendChild(row(
            textBlock('Show custom canvases', 'Plays your own looping video or picture behind the player, the way Spotify Canvas does. Videos need WebM (VP9 or VP8) or AV1, since Spotify can’t play H.264. Animated GIF and WebP work too. Saved on this device only and never shared with themes or the marketplace.'),
            toggle('Show custom canvases', customCanvasesEnabled(), setCustomCanvasesEnabled),
        ));
        body.appendChild(row(
            textBlock('Use instead of Spotify Canvas', 'Off keeps Spotify’s Canvas on songs that have one.'),
            toggle('Use instead of Spotify Canvas', customCanvasPreferred(), setCustomCanvasPreferred),
        ));
        renderCurrent();
        if (message) {
            const note = el('div', `st-m-vq-sub${message.error ? ' st-m-cc-error' : ''}`, message.text);
            note.setAttribute('role', message.error ? 'alert' : 'status');
            body.appendChild(note);
        }
        renderList(customCanvases());
    };

    let unsubscribe: (() => void) | null = null;
    let ticker: ReturnType<typeof setInterval> | null = null;
    let mounted = false;
    const dispose = () => {
        unsubscribe?.();
        unsubscribe = null;
        if (ticker) {
            clearInterval(ticker);
            ticker = null;
        }
    };

    unsubscribe = onCustomCanvasChange(() => {
        if (mounted && !root.isConnected) {
            dispose();
            return;
        }
        if (!busy) render();
    });
    ticker = setInterval(() => {
        if (!root.isConnected) {
            if (mounted) dispose();
            return;
        }
        mounted = true;
        if (!busy && (canvasTrack()?.id || '') !== shownTrack) {
            message = null;
            render();
        }
    }, 1000);

    render();
    return { root, sync: render };
}
