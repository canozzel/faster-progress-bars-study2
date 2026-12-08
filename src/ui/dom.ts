type Attrs = Record<string, string | number | boolean | null | undefined | ((e: Event) => void)>;
type Child = Node | string | null | undefined | false;

/** Tiny hyperscript helper: h('button', { class: 'x', onclick: fn }, 'Label'). */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, ''), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k === 'style') el.setAttribute('style', String(v));
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

/** Plain text with clickable https/mailto-style links; everything else stays text (no HTML injection). */
function linkified(text: string): Child[] {
  const parts = text.split(/(https:\/\/[^\s)]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g);
  return parts.map((p, i) => {
    if (i % 2 === 0) return p;
    const href = p.startsWith('https://') ? p : `mailto:${p}`;
    return h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, p);
  });
}

/** Participant texts: lines starting with "## " become headings, "- " bullet items, others paragraphs. */
export function richText(lines: string[]): Node[] {
  const out: Node[] = [];
  let list: HTMLUListElement | null = null;
  for (const line of lines) {
    if (line.startsWith('- ')) {
      list ??= h('ul', {});
      list.append(h('li', {}, ...linkified(line.slice(2))));
      continue;
    }
    if (list) out.push(list);
    list = null;
    out.push(line.startsWith('## ') ? h('h2', {}, line.slice(3)) : h('p', {}, ...linkified(line)));
  }
  if (list) out.push(list);
  return out;
}

export function mount(root: HTMLElement, ...nodes: Node[]) {
  root.replaceChildren(...nodes);
  const focusable = root.querySelector<HTMLElement>('[autofocus]');
  focusable?.focus();
}

export function download(name: string, data: Uint8Array | string, type: string) {
  const blob = new Blob([data as BlobPart], { type });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const fmt = (v: number | null | undefined, d = 1) => (v === null || v === undefined ? '—' : v.toFixed(d));
