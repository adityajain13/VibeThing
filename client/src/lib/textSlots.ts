/**
 * Every piece of text you can restyle, grouped by the widget it lives in,
 * plus each widget's show/hide options. Shared with the desktop app (it
 * imports this file directly), so keep it free of client-only imports.
 *
 * Styles become CSS variables on :root:
 *   --t-<group>-s          master size multiplier for the whole group
 *   --t-<group>-<slot>-s   size multiplier for one element
 *   --t-<group>-<slot>-w   font weight for one element
 * and the widget CSS uses calc(<base>px * master * slot) / var(weight, base).
 */

export interface TextSlot {
  key: string
  label: string
  /** px at 100% and the design's weight */
  size: number
  weight: number
}

export interface TextGroup {
  id: string
  label: string
  icon: string
  /** widget id on screens, if this group is a widget */
  widget?: string
  slots: TextSlot[]
  options?: { key: string; label: string; default?: boolean }[]
  /** numeric settings shown as sliders (percent unless unit says otherwise) */
  sliders?: { key: string; label: string; min: number; max: number; step?: number; default: number; unit?: string }[]
  /** pick-one settings shown as segmented buttons */
  choices?: { key: string; label: string; options: { value: string; label: string }[]; default: string }[]
  /** colours: one of the named ones below or a hex value */
  colours?: { key: string; label: string; named: { value: string; label: string }[]; default: string }[]
}

export const TEXT_GROUPS: TextGroup[] = [
  {
    id: 'statusbar',
    label: 'Status bar',
    icon: 'horizontal_rule',
    slots: [
      { key: 'time', label: 'Time', size: 22, weight: 700 },
      { key: 'date', label: 'Date', size: 17, weight: 500 },
      { key: 'page', label: 'Screen names', size: 15, weight: 600 }
    ],
    options: [
      { key: 'showDate', label: 'Date' },
      { key: 'showPages', label: 'Screen names' }
    ]
  },
  {
    id: 'player',
    label: 'Now playing',
    icon: 'album',
    widget: 'player',
    slots: [
      { key: 'title', label: 'Track title', size: 23, weight: 800 },
      { key: 'artist', label: 'Artist', size: 17, weight: 500 },
      { key: 'lyric', label: 'Lyric line', size: 16, weight: 600 },
      { key: 'times', label: 'Elapsed / total time', size: 14, weight: 600 }
    ]
  },
  {
    id: 'fullscreen',
    label: 'Fullscreen player',
    icon: 'fullscreen',
    slots: [
      { key: 'title', label: 'Track title', size: 38, weight: 800 },
      { key: 'artist', label: 'Artist', size: 22, weight: 600 },
      { key: 'album', label: 'Album', size: 17, weight: 500 },
      { key: 'times', label: 'Elapsed / total time', size: 14, weight: 600 },
      { key: 'tabs', label: 'View tabs', size: 17, weight: 700 },
      { key: 'queueTitle', label: 'Up next: track', size: 19, weight: 700 },
      { key: 'queueArtist', label: 'Up next: artist', size: 15, weight: 500 },
      { key: 'miniTitle', label: 'Mini player: track', size: 17, weight: 700 },
      { key: 'miniArtist', label: 'Mini player: artist', size: 14, weight: 500 },
      { key: 'clock', label: 'Time', size: 20, weight: 700 },
      { key: 'notifTitle', label: 'Notification: sender', size: 16, weight: 800 },
      { key: 'notifBody', label: 'Notification: message', size: 15, weight: 500 }
    ],
    options: [
      { key: 'showArtist', label: 'Artist' },
      { key: 'showAlbum', label: 'Album name' },
      { key: 'showProgress', label: 'Progress bar' },
      { key: 'showTimes', label: 'Elapsed / total time' },
      { key: 'showControls', label: 'Playback buttons' },
      { key: 'showSkip', label: 'Previous / next' },
      { key: 'showShuffleRepeat', label: 'Shuffle and repeat' },
      { key: 'showLike', label: 'Like button' },
      { key: 'showBackground', label: 'Blurred cover background' },
      { key: 'showTime', label: 'Time in the corner', default: false },
      { key: 'showNotifications', label: 'Notifications in the header', default: false }
    ],
    sliders: [
      { key: 'notifSeconds', label: 'Show each message for (seconds)', min: 3, max: 30, step: 1, default: 8, unit: 's' }
    ],
    choices: [
      {
        key: 'layout',
        label: 'Layout',
        default: 'beside',
        options: [
          { value: 'beside', label: 'Cover beside' },
          { value: 'above', label: 'Cover on top' }
        ]
      },
      {
        key: 'notifStyle',
        label: 'Notifications',
        default: 'unread',
        options: [
          { value: 'unread', label: 'Unread pill' },
          { value: 'popup', label: 'Each message' }
        ]
      },
      {
        key: 'times',
        label: 'Elapsed / total time',
        default: 'beside',
        options: [
          { value: 'beside', label: 'Beside the bar' },
          { value: 'below', label: 'Below the bar' }
        ]
      }
    ]
  },
  {
    id: 'unread',
    label: 'Unread pill',
    icon: 'mark_chat_unread',
    slots: [
      { key: 'count', label: 'Number', size: 18, weight: 800 },
      { key: 'names', label: 'Names', size: 18, weight: 700 }
    ],
    options: [
      { key: 'showCount', label: 'Number' },
      { key: 'showNames', label: 'Names' },
      { key: 'scroll', label: 'Scroll long lists' }
    ],
    sliders: [
      { key: 'glass', label: 'Glass strength', min: 0, max: 100, default: 13 },
      { key: 'width', label: 'Widest it can get', min: 20, max: 100, default: 100 },
      { key: 'speed', label: 'Scroll speed', min: 25, max: 300, step: 25, default: 100 }
    ],
    choices: [
      {
        key: 'place',
        label: 'Place',
        default: 'top',
        options: [
          { value: 'top', label: 'Top' },
          { value: 'bottom', label: 'Bottom' }
        ]
      },
      {
        key: 'align',
        label: 'Side',
        default: 'center',
        options: [
          { value: 'left', label: 'Left' },
          { value: 'center', label: 'Middle' },
          { value: 'right', label: 'Right' }
        ]
      }
    ],
    colours: [
      {
        key: 'circle',
        label: 'Number circle',
        default: 'glass',
        named: [
          { value: 'glass', label: 'Glass' },
          { value: 'accent', label: 'Accent' }
        ]
      },
      {
        key: 'number',
        label: 'Number',
        default: 'auto',
        named: [
          { value: 'auto', label: 'Automatic' },
          { value: 'accent', label: 'Accent' }
        ]
      },
      {
        key: 'text',
        label: 'Names',
        default: 'white',
        named: [
          { value: 'white', label: 'White' },
          { value: 'accent', label: 'Accent' }
        ]
      },
      {
        key: 'tint',
        label: 'Glass colour',
        default: 'clear',
        named: [
          { value: 'clear', label: 'Clear' },
          { value: 'accent', label: 'Accent' }
        ]
      }
    ]
  },
  {
    id: 'lyrics',
    label: 'Lyrics',
    icon: 'lyrics',
    slots: [{ key: 'line', label: 'Lyric lines', size: 34, weight: 750 }]
  },
  {
    id: 'clock',
    label: 'Clock',
    icon: 'schedule',
    widget: 'clock',
    slots: [
      { key: 'time', label: 'Time', size: 84, weight: 800 },
      { key: 'date', label: 'Date', size: 21, weight: 600 }
    ],
    options: [{ key: 'showDate', label: 'Date' }]
  },
  {
    id: 'weather',
    label: 'Weather',
    icon: 'wb_sunny',
    widget: 'weather',
    slots: [
      { key: 'temp', label: 'Temperature', size: 52, weight: 800 },
      { key: 'condition', label: 'Condition', size: 16, weight: 600 },
      { key: 'place', label: 'Location', size: 17, weight: 700 },
      { key: 'details', label: 'High / low, rain, feels like', size: 15, weight: 600 },
      { key: 'hourTemp', label: 'Hourly temperatures', size: 16, weight: 700 },
      { key: 'hourTime', label: 'Hourly times', size: 13, weight: 700 }
    ],
    options: [
      { key: 'showCondition', label: 'Condition' },
      { key: 'showPlace', label: 'Location name' },
      { key: 'showDetails', label: 'High / low, rain, feels like' },
      { key: 'showHourly', label: 'Hourly forecast' }
    ]
  },
  {
    id: 'calendar',
    label: 'Calendar',
    icon: 'event',
    widget: 'calendar',
    slots: [
      { key: 'day', label: 'Day headings', size: 15, weight: 800 },
      { key: 'title', label: 'Event names', size: 18, weight: 700 },
      { key: 'location', label: 'Locations', size: 14, weight: 500 },
      { key: 'time', label: 'Times', size: 15, weight: 700 }
    ],
    options: [
      { key: 'showLocation', label: 'Event locations' },
      { key: 'showTime', label: 'Event times' },
      { key: 'showDayLabels', label: 'Day headings' },
      { key: 'showColor', label: 'Calendar colour bar' },
      { key: 'showCountdown', label: 'Countdown ("in 25 min")', default: false },
      { key: 'tapDetails', label: 'Tap an event for details', default: false }
    ]
  },
  {
    id: 'system',
    label: 'PC stats',
    icon: 'memory',
    widget: 'system',
    slots: [
      { key: 'cpu', label: 'CPU %', size: 58, weight: 800 },
      { key: 'label', label: 'Labels', size: 15, weight: 700 },
      { key: 'sub', label: 'Temperatures', size: 15, weight: 600 },
      { key: 'net', label: 'Network speed', size: 15, weight: 700 }
    ],
    options: [
      { key: 'showGraph', label: 'CPU graph' },
      { key: 'showGpu', label: 'GPU' },
      { key: 'showNetwork', label: 'Network speed' }
    ]
  },
  {
    id: 'mixer',
    label: 'Volume mixer',
    icon: 'volume_up',
    widget: 'mixer',
    slots: [
      { key: 'heading', label: 'Heading', size: 17, weight: 800 },
      { key: 'app', label: 'App names and levels', size: 15, weight: 700 }
    ]
  },
  {
    id: 'apps',
    label: 'App shortcuts',
    icon: 'apps',
    widget: 'apps',
    slots: [{ key: 'name', label: 'App names', size: 13, weight: 600 }],
    options: [{ key: 'showNames', label: 'Names under icons', default: false }],
    sliders: [
      { key: 'iconSize', label: 'Icon size', min: 50, max: 180, default: 100 },
      { key: 'spacing', label: 'Spacing', min: 40, max: 250, default: 100 }
    ],
    choices: [
      {
        key: 'shape',
        label: 'Icon shape',
        default: 'original',
        options: [
          { value: 'original', label: 'Original' },
          { value: 'rounded', label: 'Rounded' },
          { value: 'circle', label: 'Circle' }
        ]
      }
    ]
  },
  {
    id: 'timer',
    label: 'Timer',
    icon: 'timer',
    widget: 'timer',
    slots: [
      { key: 'digits', label: 'Time', size: 64, weight: 800 },
      { key: 'label', label: 'Buttons and labels', size: 14, weight: 700 }
    ]
  },
  {
    id: 'macros',
    label: 'Macros',
    icon: 'bolt',
    widget: 'macros',
    slots: [{ key: 'name', label: 'Macro names', size: 14, weight: 700 }],
    options: [{ key: 'showNames', label: 'Names under icons' }]
  }
]

export const WEIGHTS = [
  { value: 300, label: 'Light' },
  { value: 400, label: 'Regular' },
  { value: 500, label: 'Medium' },
  { value: 600, label: 'Semibold' },
  { value: 700, label: 'Bold' },
  { value: 800, label: 'Extra bold' }
]

export type TextStyles = Record<string, { size?: number; weight?: number }>
export type WidgetOptions = Record<string, Record<string, boolean | number | string>>

/** CSS variables for a set of text styles (size in %, weight numeric) */
export function textStyleVars(text: TextStyles | undefined, playerScale = 100) {
  const vars: Record<string, string> = {}
  for (const g of TEXT_GROUPS) {
    const master = g.id === 'player' ? text?.player?.size ?? playerScale : text?.[g.id]?.size
    if (master !== undefined && master !== 100) vars[`--t-${g.id}-s`] = String(master / 100)
    for (const s of g.slots) {
      const st = text?.[`${g.id}.${s.key}`]
      if (st?.size !== undefined && st.size !== 100) vars[`--t-${g.id}-${s.key}-s`] = String(st.size / 100)
      if (st?.weight !== undefined && st.weight !== s.weight) vars[`--t-${g.id}-${s.key}-w`] = String(st.weight)
    }
  }
  return vars
}

export function optionValue(options: WidgetOptions | undefined, group: string, key: string) {
  const v = options?.[group]?.[key]
  if (typeof v === 'boolean') return v
  return TEXT_GROUPS.find(g => g.id === group)?.options?.find(o => o.key === key)?.default ?? true
}

export function sliderValue(options: WidgetOptions | undefined, group: string, key: string) {
  const v = options?.[group]?.[key]
  if (typeof v === 'number') return v
  return TEXT_GROUPS.find(g => g.id === group)?.sliders?.find(o => o.key === key)?.default ?? 100
}

export function choiceValue(options: WidgetOptions | undefined, group: string, key: string) {
  const v = options?.[group]?.[key]
  const c = TEXT_GROUPS.find(g => g.id === group)?.choices?.find(o => o.key === key)
  if (typeof v === 'string' && c?.options.some(o => o.value === v)) return v
  return c?.default ?? ''
}

const HEX = /^#[0-9a-f]{6}$/i

/** A named colour's name, or a hex value */
export function colourValue(options: WidgetOptions | undefined, group: string, key: string) {
  const v = options?.[group]?.[key]
  const c = TEXT_GROUPS.find(g => g.id === group)?.colours?.find(o => o.key === key)
  if (typeof v === 'string' && (HEX.test(v) || c?.named.some(o => o.value === v))) return v
  return c?.default ?? ''
}

/** "r, g, b" of a hex colour, for rgba() */
export function rgbOf(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  return `${n >> 16}, ${(n >> 8) & 255}, ${n & 255}`
}

/** Black or white, whichever reads better on the colour */
export function inkOn(hex: string) {
  const [r, g, b] = rgbOf(hex).split(', ').map(Number)
  return (r * 299 + g * 587 + b * 114) / 1000 > 140 ? '#000000' : '#ffffff'
}
