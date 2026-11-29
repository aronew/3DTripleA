// Pure binding helpers: device split, labels, conflict detection, rebind application.

export const isPadCode = (c) => typeof c === 'string' && c.startsWith('Pad');
export const isMouseCode = (c) => typeof c === 'string' && c.startsWith('Mouse');

/** Actions grouped for the controls screen. Movement on pad is the left stick (not remappable). */
export const ACTION_LABELS = {
  up: 'Move Up', down: 'Move Down', left: 'Move Left', right: 'Move Right',
  attack: 'Light Attack', heavy: 'Heavy Attack', special: 'Special', ranged: 'Sidearm', dash: 'Dash',
  interact: 'Interact', swap: 'Swap Weapon', heal: 'Ember Flask', inventory: 'Inventory', map: 'Map', pause: 'Pause',
};
export const PAD_FIXED = new Set(['up', 'down', 'left', 'right']); // left stick

/** Standard-mapping pad button glyph data: generic names + shape/position, no brand logos. */
export const PAD_BUTTONS = {
  0: { label: 'A', kind: 'face', pos: 'bottom', name: 'South button' },
  1: { label: 'B', kind: 'face', pos: 'right', name: 'East button' },
  2: { label: 'X', kind: 'face', pos: 'left', name: 'West button' },
  3: { label: 'Y', kind: 'face', pos: 'top', name: 'North button' },
  4: { label: 'LB', kind: 'bumper', name: 'Left bumper' },
  5: { label: 'RB', kind: 'bumper', name: 'Right bumper' },
  6: { label: 'LT', kind: 'trigger', name: 'Left trigger' },
  7: { label: 'RT', kind: 'trigger', name: 'Right trigger' },
  8: { label: 'VIEW', kind: 'menu', name: 'View button' },
  9: { label: 'MENU', kind: 'menu', name: 'Menu button' },
  10: { label: 'L3', kind: 'stick', name: 'Left stick press' },
  11: { label: 'R3', kind: 'stick', name: 'Right stick press' },
  12: { label: '↑', kind: 'dpad', pos: 'top', name: 'D-pad up' },
  13: { label: '↓', kind: 'dpad', pos: 'bottom', name: 'D-pad down' },
  14: { label: '←', kind: 'dpad', pos: 'left', name: 'D-pad left' },
  15: { label: '→', kind: 'dpad', pos: 'right', name: 'D-pad right' },
};
export function padIndex(code) { const m = /^Pad\d+:(\d+)$/.exec(code || ''); return m ? +m[1] : -1; }
export function padInfo(code) { return PAD_BUTTONS[padIndex(code)] || { label: '?', kind: 'face', name: code }; }

const KEY_NAMES = { Space: 'Space', Escape: 'Esc', Tab: 'Tab', Enter: 'Enter', ShiftLeft: 'L Shift', ShiftRight: 'R Shift', ControlLeft: 'L Ctrl', ControlRight: 'R Ctrl', AltLeft: 'L Alt', AltRight: 'R Alt', Backspace: 'Bksp', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Mouse0: 'LMB', Mouse1: 'MMB', Mouse2: 'RMB', Mouse3: 'M4', Mouse4: 'M5', CapsLock: 'Caps', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\' };
/** Short human label for a KeyboardEvent.code / Mouse / Pad code. */
export function keyLabel(code) {
  if (!code) return '—';
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  if (isPadCode(code)) return padInfo(code).label;
  let m;
  if ((m = /^Key([A-Z])$/.exec(code))) return m[1];
  if ((m = /^Digit(\d)$/.exec(code))) return m[1];
  if ((m = /^Numpad(.+)$/.exec(code))) return 'Num ' + m[1];
  if (/^F\d+$/.test(code)) return code;
  return code;
}

/** Split an action's codes by device. */
export function codesFor(bindings, action, device) {
  const list = bindings[action] || [];
  return device === 'pad' ? list.filter(isPadCode) : list.filter((c) => !isPadCode(c));
}

/**
 * Find codes bound to more than one action. Returns [{code, actions:[...]}].
 * `allowed` lists pairs of actions that may legitimately share (e.g. menu buttons).
 */
export function findConflicts(bindings, allowed = []) {
  const byCode = new Map();
  for (const [action, codes] of Object.entries(bindings || {})) for (const c of codes || []) {
    if (!byCode.has(c)) byCode.set(c, []);
    byCode.get(c).push(action);
  }
  const ok = (acts) => allowed.some((pair) => acts.length === 2 && pair.includes(acts[0]) && pair.includes(acts[1]));
  const out = [];
  for (const [code, actions] of byCode) if (actions.length > 1 && !ok(actions)) out.push({ code, actions });
  return out;
}

/** Actions conflicting with assigning `code` to `action`. */
export function conflictsFor(bindings, action, code) {
  return Object.entries(bindings || {}).filter(([a, codes]) => a !== action && (codes || []).includes(code)).map(([a]) => a);
}

/**
 * Return a new bindings object with `code` set as the primary binding of `action` for the code's device.
 * mode 'swap': conflicting actions receive the action's previous code for that device (if any).
 * mode 'steal': the code is removed from conflicting actions.
 * The secondary keyboard binding (index 1 for kbm, e.g. arrow keys) is kept.
 */
export function applyRebind(bindings, action, code, mode = 'swap') {
  const out = {};
  for (const [a, c] of Object.entries(bindings)) out[a] = [...(c || [])];
  const pad = isPadCode(code);
  const same = (c) => isPadCode(c) === pad;
  const prev = out[action].find(same) ?? null;
  if (prev === code) return out;
  for (const a of conflictsFor(out, action, code)) {
    out[a] = out[a].filter((c) => c !== code);
    if (mode === 'swap' && prev && !out[a].includes(prev)) {
      const idx = bindings[a].indexOf(code);
      out[a].splice(Math.min(idx < 0 ? out[a].length : idx, out[a].length), 0, prev);
    }
  }
  const list = out[action];
  const i = list.findIndex(same);
  if (i >= 0) list[i] = code; else list.push(code);
  out[action] = list.filter((c, k) => list.indexOf(c) === k);
  return out;
}

/** Codes that cannot be bound (reserved for UI). */
export const RESERVED = new Set(['Escape', 'Pad0:9']);
