// Riff Score's icon and logo: a guitar-neck R whose leg is a strip of piano keys,
// and an S that is a keyboard too, edged in coral. In the wordmark the R's leg
// swoops down and rises again as the stem of the i; in the icon it runs into the S.
//
//   node tools/brand.mjs [dir]
//
// writes icons/icon.svg, icons/logo.svg and icons/logo-ink.svg, plus
// icon-full.svg, icon-maskable.svg and logo-light.svg into [dir] (default: a temp
// folder), and og.svg, the 1200×630 share image (logo, tagline and icon). The PNG
// icons and og.png are renders of those at their exact sizes (docs/TECHNICAL.md,
// section 15).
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
// The leg runs down, along the baseline and up again as the i's stem (x = I_STEM, up to y = 236).
const I_STEM = 388;
const LEG_LOGO = `M200 250 C226 316 246 384 300 398 C352 410 ${I_STEM} 392 ${I_STEM} 336 L${I_STEM} 236`;
const S_LOGO = 'M420 165 C412 150 395 138 370 135 C330 130 280 165 290 215 C300 262 380 262 400 305 C420 350 395 400 330 400 C300 400 275 390 262 372';
const FRETS = [180, 214, 246, 276, 304, 330, 354, 376];

// Each part takes an id prefix so masks stay unique in one file.
const neck = (id, ink) => `<mask id="${id}f" maskUnits="userSpaceOnUse" x="0" y="0" width="512" height="512"><rect width="512" height="512" fill="#fff"/>${FRETS.map((y) => `<path d="M128 ${y} H172" stroke="#000" stroke-width="4"/>`).join('')}</mask>
<g class="${ink}" mask="url(#${id}f)"><path d="M130 150 H170 V404 H130 Z"/><path d="M128 152 L120 90 Q150 78 180 90 L172 152 Z"/><circle cx="110" cy="104" r="8"/><circle cx="110" cy="126" r="8"/><circle cx="110" cy="148" r="8"/><circle cx="190" cy="104" r="8"/><circle cx="190" cy="126" r="8"/><circle cx="190" cy="148" r="8"/></g>`;
// Piano keys along a path: an edge, white keys, dividers, and black keys grouped 2 + 3.
const keys = (d, edge, white, black, inner = 34, outer = inner === 40 ? 40 : 46) => `<g fill="none"><path d="${d}" class="${edge}" stroke-width="${outer}"/><path d="${d}" class="${white}" stroke-width="${inner}"/>
<path d="${d}" class="${black}" stroke-width="${inner}" stroke-dasharray="1.8 12.7"/><path d="${d}" class="${black}" stroke-width="${Math.round(inner * 0.45)}" stroke-dasharray="8 6.5 8 21 8 6.5 8 6.5 8 21" stroke-dashoffset="91"/></g>`;
const bowl = (ink) => `<path d="${BOWL}" fill="none" class="${ink}" stroke-width="40" stroke-linejoin="round"/>`;

// Colour schemes as classes: fill for shapes, stroke for strokes.
const css = (c) => `<style>${Object.entries(c).map(([k, v]) => `.${k}{fill:${v};stroke:${v}}`).join('')}.t{stroke:none}</style>`;
const DARK = { ink: '#f3efe8', key: '#f3efe8', kb: '#1d1b19', st: '#ef6a50' };
const LIGHT = { ink: '#1d1b19', key: '#ffffff', kb: '#1d1b19', st: '#d6452f' };
// Strokes on <g fill="none"> keep fill none; shapes ignore stroke where width is 0.
const fixFill = '<style>g[fill=none] path,path[fill=none]{fill:none}circle,ellipse,rect,.t path{stroke:none}</style>';

// The mark on the 512 grid (icon composition), centred with scale k.
const mark = (id, k = 0.84) => `<g transform="translate(256 256) scale(${k}) translate(-271 -249)">
${keys(S_ICON, 'st', 'key', 'kb', 40, 52)}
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
// The i is only its dot: the keyboard leg is its stem.
const iDot = `<path transform="translate(334.0 ${BASE}) scale(${S})" d="${G.glyphs.i.d.split('Z')[1]}Z"/>`;
const iff = text('iff', 334), ff = text('ff', 334 + G.glyphs.i.adv * S + LS), sdx = iff.end + 32 - 220, core = text('core', 462 + sdx - 13);
const word = (id) => `${keys(LEG_LOGO, 'edge', 'key', 'kb')}${bowl('ink')}${neck(id, 'ink')}
<g class="ink t">${iDot}${ff.out}${core.out}</g>
<g transform="translate(${sdx.toFixed(1)} -18)">${keys(S_LOGO, 'st', 'key', 'kb', 40, 52)}</g>`;
const VB = `96 70 ${Math.ceil(core.end - 96 + 4)} 372`;
writeFileSync(join(ROOT, 'icons/logo-ink.svg'), svg(VB, word('l'), css({ ...LIGHT, edge: '#1d1b19' })));
writeFileSync(join(OUT, 'logo-light.svg'), svg(VB, word('l'), css({ ...DARK, edge: '#f3efe8' })));
writeFileSync(join(ROOT, 'icons/logo.svg'), svg(VB, word('l'), css({ ...LIGHT, edge: '#1d1b19' }).replace('</style>', `@media (prefers-color-scheme: dark){${Object.entries({ ...DARK, edge: '#f3efe8', kb: '#1d1b19' }).map(([k, v]) => `.${k}{fill:${v};stroke:${v}}`).join('')}}</style>`)));
// The share image: logo, tagline and icon on #f6f4ef (each SVG embedded whole, so their styles stay apart).
const b64 = (f) => readFileSync(join(ROOT, f)).toString('base64');
writeFileSync(join(OUT, 'og.svg'), `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630" viewBox="0 0 1200 630">
<rect width="1200" height="630" fill="#f6f4ef"/>
<image x="82" y="150" width="562" height="132" xlink:href="data:image/svg+xml;base64,${b64('icons/logo-ink.svg')}"/>
<image x="810" y="165" width="300" height="300" xlink:href="data:image/svg+xml;base64,${b64('icons/icon.svg')}"/>
<g font-family="Helvetica Neue, Helvetica, Arial, sans-serif" fill="#1d1b19">
<text x="90" y="366" font-size="38" font-weight="700">Record a riff.</text>
<text x="90" y="416" font-size="38" font-weight="700">Get chords, sheet music &amp; tabs.</text>
<text x="90" y="470" font-size="20" fill="#6d6a64">Free · in your browser · backing tracks to jam along</text>
</g></svg>`);
console.log(`icons/*.svg written; full-bleed and maskable icon sources and og.svg in ${OUT}. Logo viewBox ${VB}`);
