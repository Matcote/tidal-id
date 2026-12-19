# tIDl Design System

## Aesthetic Direction

**Sleek tempered-glow minimal.** The interface should feel like a compact music utility with a polished, nocturnal finish: clean type, quiet structure, soft depth, and restrained luminous feedback where the user is interacting.

Avoid: brutalist hard-offset shadows, decorative orbs, bokeh, pastel palettes, oversized marketing composition, nested cards, or UI that feels like a generic SaaS dashboard.

Reach for: dense but calm layouts, clipped track metadata, clear icon controls, soft layered shadows, subtle violet glow on hover/focus/active states, and surfaces with an 8px maximum radius.

## Typography

**Font: Geist Sans.** Geist is bundled locally so every extension surface can render consistently, including the injected content script on arbitrary webpages.

- Source asset: `fonts/Geist-Variable.woff2`
- License: SIL Open Font License via the `geist` package
- Fallback: `ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
- Use variable weights rather than uppercase/letter-spaced styling for hierarchy.

Sizing hierarchy:

- Options title: 28px, weight 720
- Header/logo: 14px, weight 700
- Track titles: 12-13px, weight 620
- Body/meta: 11-13px, weight 440-560
- Picker/state labels: 10-12px, weight 620 when emphasis is needed

Letter spacing should remain `0`.

## Color

The palette is neutral dark with a neon-violet interaction glow and separate semantic colors.

| Token | Value | Usage |
| --- | --- | --- |
| `--bg` | `#060707` | Page and panel base |
| `--surface` | `#0b0d0e` | Panels, cards, pickers |
| `--surface-3` | `#151b1e` | Album art fallback and deeper fills |
| `--border` | `rgba(255,255,255,0.11)` | Default border |
| `--accent` | `#c084ff` | Neon violet interaction accent |
| `--accent-soft` | `rgba(192,132,255,0.14)` | Active backgrounds |
| `--accent-glow` | `rgba(192,132,255,0.22)` | Glow shadows |
| `--text` | `#f7fbfb` | Primary text |
| `--text-2` | `#dce5e5` | Body text |
| `--text-3` | `#9ea9aa` | Secondary text |
| `--text-4` | `#7f8a8c` | Muted text |
| `--text-5` | `#657073` | Tertiary text |
| `--green` | `#33d889` | Success / added |
| `--red` | `#ff4f7b` | Favorite |
| `--amber` | `#ffb84d` | Empty playlist warning |
| `--error` | `#ff7a90` | Error states |

## Layout And Surfaces

### Search Page

One page, shown in a panel on websites or in its own window from the context menu.

- Panel: `400px` wide, responsive down to `calc(100vw - 16px)`, and a fixed `337px` high, so results never shift the layout
- Window: `500px` by `620px`
- Header: 48px, with a scrollable track list below it
- Radius: 8px
- Shadow: layered black depth plus violet glow
- Blur covers the results only while searching again

### Options Page

- Max-width: 480px, centered
- Cards use a single 8px framed surface
- Avoid nested card treatment
- Status, toggle, and message states should remain compact and scannable

## Component Patterns

### Track Rows

- Album art is 40px.
- Hover state pre-reserves the left border to avoid layout shift.
- Row hover changes only the left border, with no transition. Never change or animate the blurred row artwork on hover; it re-rasterizes while scrolling.
- Long titles, artists, and playlist names must clip or wrap safely without overlapping controls.
- Album art uses 4px radius, subtle border, and a hover play overlay.
- Track title and artist links should hover with color/underline only, without text glow or background wash.

### Buttons And Icons

- Icon-only controls need `aria-label` and `title`.
- Keep the existing inline SVG icons unless a dedicated icon library is introduced later.
- Icon action buttons should stay transparent; do not add circular backplates behind favorite or playlist icons.
- Clear command buttons may use text, but stay compact with an 8px radius.
- Focus-visible outlines should be obvious and violet.

### Loading And Playback

- Loading remains the five-bar waveform.
- Bars glow violet and animate without changing surrounding layout.
- Player scrub bars use rounded tracks, violet fill, and tabular time values.

## Files

| File | Owns |
| --- | --- |
| `content.css` | The button and panel frame injected into websites |
| `search/search.css` | Design tokens and the search page: track list, playlist picker, player bar |
| `options/options.css` | Settings page |
| `fonts/Geist-Variable.woff2` | Bundled Geist Sans font |

## Implementation Notes

- Remote font links are avoided because content scripts run on arbitrary pages with arbitrary CSP.
- Only `content.css` meets host page styles. Keep it small, and start each element from `all: initial`.
