// Minimal DOM builder helpers (no framework).
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) for (const k in attrs) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'vars') for (const n in v) el.style.setProperty(n, v[n]);
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}
function append(el, children) {
  for (const c of children) {
    if (c == null || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}
export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
export function svgEl(markup, cls = '') { const t = document.createElement('template'); t.innerHTML = markup.trim(); const s = t.content.firstChild; if (cls) s.setAttribute('class', cls); return s; }
/** Set text only if changed (avoids layout churn in per-frame HUD updates). */
export function setText(el, s) { s = String(s); if (el.textContent !== s) el.textContent = s; }
export function toggleClass(el, c, on) { if (el.classList.contains(c) !== !!on) el.classList.toggle(c, !!on); }
