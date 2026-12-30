# Design: VibeThing desktop app

VibeThing's desktop app follows the Atlas look shared with Atlas Finances and Fanfiction Archive: dark, quiet,
number-first, one green and one red. VibeThing has its own accent, fern, within that look. The tokens live in
`src/renderer/src/index.css` under `:root`. Nothing else in `src/renderer` may hard-code a colour;
`tests/style.test.ts` fails when it does.

The CarThing's own screens (the client in `client/`) have a user-chosen theme and accent. They are not covered here.

## Tokens

- Page and surfaces: `--ink` #0f1110 page, `--surface` #171a18 cards, `--field` #222624 inside inputs, `--line` #262a27
  card edges and hover tint, `--field-edge` #3d443f outline of anything pressable or typed in.
- Text: `--text` #ecebe6 values and titles, `--muted` #a9aca5 labels and notes, `--faint` #8f928b fine print.
- Fern: `--fern` #5fa85a primary fill and focus ring, `--fern-light` #9fd19a green text and success,
  `--fern-deep` #172516 current selection fill, `--fern-edge` #2f5a2c its outline.
- Red: `--warn` #e06c75 danger fill and error edges, `--warn-light` #f0959c red as text, `--panel-warn` #1f1617 and
  `--edge-warn` #4a2a2e error panel, `--muted-warn` #b89c9f muted text on it.
- Tints use `color-mix(in srgb, var(--fern) 40%, transparent)` or similar. `color-scheme: dark` is set on `:root`.

## Rules

- **Type.** Inter (`@fontsource-variable/inter`) as `'Inter Variable', system-ui, sans-serif`. Titles 600, body 400,
  buttons 500. Times, percentages and versions use `tabular-nums`. Nothing is smaller than 12px.
- **Primary.** One per view or card: `--fern` fill, `--ink` text and icons, 8px radius. Mark it `data-type="primary"`.
- **Secondary.** Everything else: transparent, 1px `--field-edge` outline, `--text`. Hover adds a `--line` tint.
- **Danger.** A confirm button is a `--warn` fill with `--ink` text (`data-type="danger"`). An inline delete is
  `--warn-light` text with no fill.
- **Sizes.** Standalone buttons and inputs are 44px tall in Setup and Settings, 40px in the dense Customize tabs.
  Chips and icon buttons are 36px.
- **States.** Hover never fades a whole button. Disabled is 40% opacity with `not-allowed`. A press scales to 0.98.
- **Current selection** (active tab, selected segment, chosen provider, selected screen): `--fern-deep` fill,
  `--fern-edge` outline, `--fern-light` text. An active tab adds a `--fern` underline.
- **Switch.** On is `--fern` with an `--ink` knob. Off is `--field` with a `--field-edge` outline and a `--muted` knob.
- **Surfaces.** Cards are `--surface` with a 1px `--line` edge, 16px radius and 20px padding. Inputs are `--field` with
  a `--field-edge` outline that turns `--fern` on focus. No shadows, gradients or glass.
- **Modal backdrop.** A plain `rgba(0, 0, 0, 0.6)`, no blur.
- **Colour meaning.** Red only for errors and deletes. No orange or yellow: informational notes are `--muted` with an
  info icon. Success is `--fern-light`.
- **Focus.** `:focus-visible` is a 2px `--fern` outline with a 2px offset.
- **Motion.** Presses and short transitions only. Under `prefers-reduced-motion`, animations and transitions drop to 1ms.
- **Text.** No em dashes. Use a comma, a colon or a full stop.
- **Window.** 900x670. Nothing may overlap or clip. The titlebar icon buttons float over the top right.

## Exceptions

- Pure black inside the device mock-up and the CarThing theme preview in Customize.
- User-pickable colours saved to the config and sent to the CarThing: the accent swatches in Appearance, the macro
  colours and the calendar colours. Listed in `tests/style.test.ts`.
