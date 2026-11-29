// Input-device-aware glyphs. Keyboard keys render as keycaps; pad buttons as generic styled shapes (no brand logos).
import { h } from './dom.js';
import { keyLabel, isPadCode, isMouseCode, padInfo } from './logic/bindings.js';

/** UI (menu) intents → fixed codes per device. */
export const INTENT_CODES = {
  confirm: { kbm: 'Enter', pad: 'Pad0:0' },
  back: { kbm: 'Escape', pad: 'Pad0:1' },
  alt: { kbm: 'KeyX', pad: 'Pad0:2' },
  alt2: { kbm: 'KeyC', pad: 'Pad0:3' },
  tabPrev: { kbm: 'KeyQ', pad: 'Pad0:4' },
  tabNext: { kbm: 'KeyE', pad: 'Pad0:5' },
};

export function glyphForCode(code) {
  if (!code) return h('span', { class: 'glyph' }, '—');
  if (isPadCode(code)) {
    const p = padInfo(code);
    return h('span', { class: `glyph pad-${p.kind}`, 'data-pos': p.pos || null, title: p.name, 'aria-label': p.name }, p.kind === 'dpad' ? '' : p.label);
  }
  return h('span', { class: 'glyph' + (isMouseCode(code) ? ' mouse' : ''), 'aria-label': keyLabel(code) }, keyLabel(code));
}

export function deviceOf(ctx) { return ctx.input?.device === 'pad' ? 'pad' : 'kbm'; }

/** Glyph for a gameplay action (uses current bindings) or a UI intent. */
export function glyphFor(ctx, actionOrIntent, device = deviceOf(ctx)) {
  const ic = INTENT_CODES[actionOrIntent];
  if (ic) return glyphForCode(ic[device]);
  const codes = ctx.input?.bindings?.[actionOrIntent] || [];
  const code = device === 'pad' ? codes.find(isPadCode) : codes.find((c) => !isPadCode(c));
  return glyphForCode(code || codes[0]);
}

/** Resolve a `ui:prompt` key field: action name, raw code, or plain label. */
export function glyphForPromptKey(ctx, key) {
  if (!key) return glyphFor(ctx, 'interact');
  if (ctx.input?.bindings?.[key] || INTENT_CODES[key]) return glyphFor(ctx, key);
  if (/^(Key|Digit|Mouse|Pad|Arrow|Space|Enter|Escape|Tab|Shift)/.test(key)) return glyphForCode(key);
  return h('span', { class: 'glyph' }, key);
}
