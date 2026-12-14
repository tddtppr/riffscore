// Riff Score's icon and logo: a guitar-neck R whose leg is a strip of piano keys,
// running into an S drawn as a five-line staff.
//
//   node tools/brand.mjs [dir]
//
// writes icons/icon.svg, icons/logo.svg and icons/logo-ink.svg, plus
// icon-full.svg, icon-maskable.svg and logo-light.svg into [dir] (default: a temp
// folder). The PNG icons and og.png are screenshots of those, made at their exact
// sizes in a browser (docs/TECHNICAL.md, section 15).
//
// tools/brand-glyphs.json holds the outlines of "iff" and "core" from Fraunces
// SemiBold (opsz 72, SOFT 0, WONK 0; SIL Open Font License), so the logo needs no
// font. 2000 units per em; y points down.
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const ROOT = new URL('..', import.meta.url).pathname;
const OUT = process.argv[2] || mkdtempSync(join(tmpdir(), 'riffscore-brand-'));
mkdirSync(OUT, { recursive: true });
const G = JSON.parse(readFileSync(join(ROOT, 'tools/brand-glyphs.json'), 'utf8'));
const BOWL = 'M150 122 H232 A64 64 0 0 1 232 250 H150';
const LEG_ICON = 'M200 250 C240 330 270 400 332 400';
const S_ICON = 'M330 400 C395 400 420 350 400 305 C380 262 300 262 290 215 C280 165 330 130 370 135 C395 138 412 150 420 165';
const LEG_LOGO = 'M200 250 C230 320 250 380 268 400';
const S_LOGO = 'M420 165 C412 150 395 138 370 135 C330 130 280 165 290 215 C300 262 380 262 400 305 C420 350 395 400 330 400 C300 400 275 390 262 372';
const FRETS = [180, 214, 246, 276, 304, 330, 354, 376];

// Each part takes an id prefix so masks stay unique in one file.
const neck = (id, ink) => `<mask id="${id}f" maskUnits="userSpaceOnUse" x="0" y="0" width="512" height="512"><rect width="512" height="512" fill="#fff"/>${FRETS.map((y) => `<path d="M128 ${y} H172" stroke="#000" stroke-width="4"/>`).join('')}</mask>
<g class="${ink}" mask="url(#${id}f)"><path d="M130 150 H170 V404 H130 Z"/><path d="M128 152 L120 90 Q150 78 180 90 L172 152 Z"/><circle cx="110" cy="104" r="8"/><circle cx="110" cy="126" r="8"/><circle cx="110" cy="148" r="8"/><circle cx="190" cy="104" r="8"/><circle cx="190" cy="126" r="8"/><circle cx="190" cy="148" r="8"/></g>`;
// Piano keys along a path: an edge, white keys, dividers, and black keys grouped 2 + 3.
const keys = (d, edge, white, black, inner = 34) => `<g fill="none"><path d="${d}" class="${edge}" stroke-width="${inner === 40 ? 40 : 46}"/><path d="${d}" class="${white}" stroke-width="${inner}"/>
<path d="${d}" class="${black}" stroke-width="${inner}" stroke-dasharray="1.8 12.7"/><path d="${d}" class="${black}" stroke-width="${Math.round(inner * 0.45)}" stroke-dasharray="8 6.5 8 21 8 6.5 8 6.5 8 21" stroke-dashoffset="91"/></g>`;
const staff = (id, d, color, heads, [x, y, w, h], heady = [[336, 142], [398, 330]]) => `<mask id="${id}s" maskUnits="userSpaceOnUse" x="${x}" y="${y}" width="${w}" height="${h}">${[78, 64, 46, 32, 14].map((sw, i) => `<path d="${d}" fill="none" stroke="${i % 2 ? '#000' : '#fff'}" stroke-width="${sw}"/>`).join('')}</mask>
<rect x="${x}" y="${y}" width="${w}" height="${h}" class="${color}" mask="url(#${id}s)"/>${heady.map(([cx, cy]) => `<ellipse cx="${cx}" cy="${cy}" rx="17" ry="13" transform="rotate(-22 ${cx} ${cy})" class="${heads}"/>`).join('')}`;
const bowl = (ink) => `<path d="${BOWL}" fill="none" class="${ink}" stroke-width="40" stroke-linejoin="round"/>`;

// Colour schemes as classes: fill for shapes, stroke for strokes.
const css = (c) => `<style>${Object.entries(c).map(([k, v]) => `.${k}{fill:${v};stroke:${v}}`).join('')}.t{stroke:none}</style>`;
const DARK = { ink: '#f3efe8', key: '#f3efe8', kb: '#1d1b19', st: '#ef6a50' };
const LIGHT = { ink: '#1d1b19', key: '#ffffff', kb: '#1d1b19', st: '#d6452f' };
// Strokes on <g fill="none"> keep fill none; shapes ignore stroke where width is 0.
const fixFill = '<style>g[fill=none] path,path[fill=none]{fill:none}circle,ellipse,rect,.t path{stroke:none}</style>';

// The mark on the 512 grid (icon composition), centred with scale k.
const mark = (id, k = 0.84) => `<g transform="translate(256 256) scale(${k}) translate(-271 -249)">
${staff(id, S_ICON, 'st', 'ink', [240, 80, 240, 360])}
${keys(LEG_ICON, 'key', 'key', 'kb', 40)}${bowl('ink')}${neck(id, 'ink')}</g>`;
const svg = (vb, body, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${extra}${fixFill}${body}</svg>`;
writeFileSync(join(ROOT, 'icons/icon.svg'), svg('0 0 512 512', `<rect width="512" height="512" rx="112" fill="#1d1b19"/>${mark('a')}`, css(DARK)));
writeFileSync(join(OUT, 'icon-full.svg'), svg('0 0 512 512', `<rect width="512" height="512" fill="#1d1b19"/>${mark('a')}`, css(DARK)));
writeFileSync(join(OUT, 'icon-maskable.svg'), svg('0 0 512 512', `<rect width="512" height="512" fill="#1d1b19"/>${mark('a', 0.62)}`, css(DARK)));

// Wordmark: R, "iff", S, "core" on one baseline (y = 404).
const S = 0.191, BASE = 404, LS = -6.4;
const text = (str, x0) => {
  let x = x0, out = '';
  for (const ch of str) { out += `<path transform="translate(${x.toFixed(1)} ${BASE}) scale(${S})" d="${G.glyphs[ch].d}"/>`; x += G.glyphs[ch].adv * S + LS; }
  return { out, end: x - LS };
};
const iff = text('iff', 334), sdx = iff.end + 32 - 220, core = text('core', 462 + sdx - 13);
const word = (id) => `${keys(LEG_LOGO, 'edge', 'key', 'kb')}${bowl('ink')}${neck(id, 'ink')}
<g class="ink t">${iff.out}${core.out}</g>
<g transform="translate(${sdx.toFixed(1)} -18)">${staff(id, S_LOGO, 'st', 'ink', [200, 80, 280, 380])}</g>`;
const VB = `96 70 ${Math.ceil(core.end - 96 + 4)} 372`;
writeFileSync(join(ROOT, 'icons/logo-ink.svg'), svg(VB, word('l'), css({ ...LIGHT, edge: '#1d1b19' })));
writeFileSync(join(OUT, 'logo-light.svg'), svg(VB, word('l'), css({ ...DARK, edge: '#f3efe8' })));
writeFileSync(join(ROOT, 'icons/logo.svg'), svg(VB, word('l'), css({ ...LIGHT, edge: '#1d1b19' }).replace('</style>', `@media (prefers-color-scheme: dark){${Object.entries({ ...DARK, edge: '#f3efe8', kb: '#1d1b19' }).map(([k, v]) => `.${k}{fill:${v};stroke:${v}}`).join('')}}</style>`)));
console.log(`icons/*.svg written; full-bleed and maskable icon sources in ${OUT}. Logo viewBox ${VB}`);
