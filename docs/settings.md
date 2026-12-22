# Settings reference

[← Docs index](README.md)

Every setting below lives in the **Customize** tab of the settings modal, grouped the same way. Sub-settings appear only once their parent toggle is on.

## Line colors

| Setting | What it does |
|---|---|
| Restyle lyrics | Off keeps Spicy Lyrics' own lyric look. Changing any lyric setting turns it back on. Off in the Default preset. |
| Active line | Color of the line currently being sung. Replaced by the gradient when gradient text is on. |
| Already sung | Color of lines that have passed. |
| Not yet sung | Color of upcoming lines. |
| Active / Sung / Unsung line opacity | Independent transparency for each of the three states. |

## Gradient

| Setting | What it does |
|---|---|
| Gradient text | Fills the active line with a two-color gradient instead of a flat color. |
| Sung colour | The part of the active line already sung. |
| Upcoming colour | The part still to come. |
| Sweep direction | Follow Spicy Lyrics, Horizontal, Vertical, or Diagonal. Horizontal and diagonal flip automatically for RTL lyrics. |

## Typography

| Setting | What it does |
|---|---|
| Font | 28 bundled options, or `Custom…` to type any CSS font stack. |
| Use it outside the lyrics | Also sets the font on the song title, artists, times, Up Next, the Lyrics / Queue switch, load stats, the loading label and the queue. Credits always follow the font. |
| Weight | Light 300 through Black 900. |
| Active line weight | Optionally make the line being sung heavier than the rest. |
| Capitalisation | As written, UPPERCASE, lowercase, or Title Case. |
| Text size | 0.25x – 2.0x. |
| Letter spacing | -0.1em – 0.3em. |
| Line spacing | 1.0 – 2.5. |

## Glow

| Setting | What it does |
|---|---|
| Line glow | Soft halo around every lyric line. |
| Active line colour / strength | Glow for the current line, up to 15px. |
| Other lines colour / strength | Glow for everything else. |
| Pulse the active line | The active line's glow breathes in and out, at an adjustable speed. |
| Active word glow | Lights up only the word being sung right now — color and strength up to 30px. |
| Text shadow | Hard drop shadow with color, opacity, blur, and X/Y offset. Useful over bright backgrounds. |

## Focus

| Setting | What it does |
|---|---|
| Blur other lines | Softens everything except the active line, 0 – 8px. |
| Keep upcoming lines sharp | How many lines ahead stay readable through the blur. |
| Ramp blur with distance | Nearby lines blur gently, distant ones blur fully. |
| Fade words as they pass | Blurs and fades each word of the active line once it's been sung. |
| Fade whole words, not syllables | On syllable-synced lyrics, waits until a word's last syllable is sung before fading it, instead of fading each syllable as it passes. |
| Limit visible lines | Hides everything outside a window around the active line — set how many sung and upcoming lines stay visible. Unsynced lyrics always stay fully visible. |
| Caption mode | Replaces the scrolling lyrics wall with captions over the background, one to three lines at a time. Pick the position, edge distance, entrance (fade, dash, rise, drop, zoom, focus blur, typewriter) and its speed, a shade behind the captions, and whether fullscreen hides the Now Playing bar. Unsynced lyrics keep the normal view. While a background music video plays, a captions button in the top bar switches between captions and the lyrics wall for video songs on this device. Captions keep clear of Spicy Lyrics view controls and the Up Next card. |

## Motion

| Setting | What it does |
|---|---|
| Flat colour mode | Turns off the sweeping karaoke fill; every line uses one solid color. |
| Word animation | None, **Pop** (scale and duration), or **Wave** (height and speed). |
| Active line zoom | 0.95x – 1.12x. |
| Zoom in on arrival | Animates each line up to its zoom level as it becomes active, from an adjustable starting scale. |
| Overall animation speed | Scales every lyric transition. Higher is snappier. |

## Background

| Setting | What it does |
|---|---|
| Background tint | Color wash over the album-art background, with adjustable strength. |
| Custom background image | Replaces Spicy Lyrics' own background (album colors, artist header, or animated art) with a picture you upload. Music videos still play over it when one is available. |
| Image | Choose, replace, or remove the picture. Anything larger than 4K is scaled down; GIFs are kept as-is. It's saved on this device only, so exports and shared themes don't carry it. |
| Fit / Focus point | Fill, fit, stretch, or tile — and which part stays in view when the image is cropped. |
| Blur / Dimming | Soften and darken the image so lyrics stay readable. |

## Custom canvases

Give any song your own looping video or picture. It plays behind the player the way Spotify Canvas does, with the same faded edge, docked player and soft glow across the page. Canvases are saved on this device only. They aren't part of any theme, so exports, shared themes and the marketplace never carry them.

| Setting | What it does |
|---|---|
| Show custom canvases | Turns your canvases on or off everywhere, without deleting them. |
| Use instead of Spotify Canvas | On by default. Your canvas replaces Spotify's on songs that have one. Off keeps Spotify's Canvas there and shows yours only on songs without one. |
| Now playing | Choose, replace or remove the canvas for the song that's playing. Videos must be WebM (VP9 or VP8) or AV1, up to 80 MB, because Spotify can't play H.264 or HEVC. Images (PNG, JPG, GIF, WebP, AVIF) up to 25 MB work too, and animated GIF and WebP keep moving. |
| Songs with a canvas | Every song you've given a canvas, with its size. Remove them one at a time, or all at once. |

A music video from Spicy Themes still takes priority over a custom canvas while it plays. Like Spotify Canvas, the canvas shows only while the Now Playing bar is open, and not in compact or card views.

## Music video

Videos play in **Video** mode, which you reach by clicking the palette button in the lyrics controls (Off → Theme → Video) when the track has one.

| Setting | What it does |
|---|---|
| Switch to video automatically | Plays the music video whenever the track has one, without clicking the button. Applies to every theme. |
| Video dimming | Darkens the video so lyrics stay readable. |
| Video backdrop | Replace covers Spicy Lyrics' background; Blend mixes the video with it or your custom image. |
| Video strength | How much of the video shows through in Blend. |
| Also in compact player / fullscreen compact | Extends videos to the compact layouts. |
| Blur style / Blur style strength | The look of the blurred copy around a fitted or staged video: Gaussian, Frosted glass, Pixelated or Focus. Saved with the theme. Needs the built-in player. |
| Songs that play videos | Block single songs so their video never plays, or switch to "Only songs on my allowed list". The video button beside the palette button adds the current song. Stays on your device, not in the theme. |

## Animated background

| Setting | What it does |
|---|---|
| Animated background | Draws a live, music-reactive WebGL scene behind the lyrics. Music videos still play over it. |
| Style | Ridgelines, Silk, Halo, Pulse, Dots, Aurora, Nebula, Orbs, Horizon, Wormhole or Hyperspace. Hover a style in the list for a short description. |
| Colours | Two custom colours, the current album art's palette (fades between tracks), or a rainbow spectrum — plus optional hue cycling. |
| Backdrop | Solid colour replaces Spicy Lyrics' background; Blend draws just the light on top of it or your custom image. |
| Hide during Spotify Canvas | On by default. Fades the scene out while Spicy Lyrics plays a Spotify Canvas. Turn it off to keep the scene drawn over the Canvas. |
| Speed / Music reactivity / Motion while paused | How fast it moves, how strongly it follows loudness, beats and spectrum, and whether it keeps drifting (or freezes and stops redrawing) when paused. |
| Reacts to | Bass and highs, Bass only, or Highs only — which part of the track drives the scene. Hidden when Music reactivity is 0. |
| Density / Thickness / Wave height | Number of lines, rings, curtains or orbs; their weight or size; and how tall the peaks get. |
| Rotation / Perspective / Mirror spectrum / Solid ridges | Shown for the styles that use them: tilt the scene, set its depth or horizon, put the bass in the middle, and let each ridge hide the lines behind it. |
| Glow / Brightness / Opacity / Vignette / Film grain / Blur | Finishing controls for the look. |
| Render quality / Frame rate | Half, three-quarter or full resolution, and 30 fps, 60 fps or the display's rate — lower settings save GPU and battery. |

## Now Playing bar

| Setting | What it does |
|---|---|
| Restyle the player | Master toggle for everything below. |
| Album art roundness | 0 – 50%. |
| Progress bar thickness | 0.5x – 5x. |
| Custom progress colour | Overrides the accent on the progress and volume bars. |
| Animate control buttons | Adds motion to the transport controls. |
| Hide shuffle / repeat / like | Strips buttons you don't use. |
| Hide the cursor when idle | In fullscreen and cinema view the pointer disappears after a few seconds without mouse movement. On by default, and applies to every theme. |
| Hide the Now Playing bar | Slides the cover, title and controls away in fullscreen and cinema view so the lyrics get the whole screen. Also a button in the fullscreen controls. Applies to every theme. |

## Equalizer

| Setting | What it does |
|---|---|
| Song title equalizer | Audio-reactive bars beside the song title in the Now Playing bar. |
| Style | Thirteen styles, grouped by feel the same way word animations are — **Classic**: Equalizer, Dot Wave, Waveform, Ladder. **Energetic**: Bounce, Glitch, Pulse Dot. **Smooth**: Signal, Breathe, Sway. **Dimensional**: Orbit, Spectrum Ring, Helix. |
| Position | Both sides, left only, or right only. |
| Colour / Size / Speed | Color, 0.4x – 2.5x scale, 0.3x – 3x speed. |

## Visualizer AROUND the cover

| Setting | What it does |
|---|---|
| Visualizer AROUND the cover | Audio-reactive bars that wrap around the album cover and slowly rotate. Off keeps the normal look. Works alongside the song title equalizer. |
| Colours | From the cover edges gives each bar the colour of the artwork next to it, or pick one colour. |
| Rotation speed | -2x to 2x. Negative spins the other way, 0 holds it still. |
| Bar length / Bar density | 0.3x – 1.5x length, and how tightly the bars are packed. |

## Translation

Requires [Spicy Lyric Translator](https://github.com/7xeh/SpicyLyricTranslator) — see [Translator support](translator.md).

| Setting | What it does |
|---|---|
| Style translated lines | Master toggle for SLT styling. |
| Font | Match the lyrics font or pick a different one — handy for scripts the main font doesn't cover. |
| Text size / Opacity | Scale and transparency for the translation line. |
| Highlight start / end | Gradient colors for the translation's karaoke fill. |
| Custom base colour | Override the translation's base text color. |
| Custom glow colour | Give the translation its own glow. |

## Miscellaneous

Check for updates, reset to default, export, and import live at the bottom of the in-page settings section and in the modal's **About** page. The modal's **Changes** button lists everything you've changed and can revert it.

---

See also: [Presets](presets.md) · [Performance](performance.md)
