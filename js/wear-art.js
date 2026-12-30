/* Artwork for the "what to wear" page: friendly clothes in Waldi's palette (200 × 200). */

const INK = '#17324A';

const face = (x, y, { ink = INK, blush = '#F09A7C', s = 1 } = {}) => `
  <g transform="translate(${x} ${y}) scale(${s})">
    <circle cx="-13" cy="0" r="3.4" fill="${ink}"/><circle cx="13" cy="0" r="3.4" fill="${ink}"/>
    <circle cx="-11.9" cy="-1.2" r="1.1" fill="#fff"/><circle cx="14.1" cy="-1.2" r="1.1" fill="#fff"/>
    <path d="M-5 4.5q5 5.5 10 0" fill="none" stroke="${ink}" stroke-width="2.4" stroke-linecap="round"/>
    <ellipse cx="-21" cy="6" rx="4.8" ry="3" fill="${blush}" opacity=".75"/><ellipse cx="21" cy="6" rx="4.8" ry="3" fill="${blush}" opacity=".75"/>
  </g>`;

/* Shared long-sleeve silhouette: sleeves hang a little away from the body. */
const SLEEVE_L = 'M62 52C44 58 35 74 30 98L21 143q-2 9 7 11l11 2q8 1 10-7l15-52Z';
const SLEEVE_R = 'M138 52c18 6 27 22 32 46l9 45q2 9-7 11l-11 2q-8 1-10-7l-15-52Z';
const BODY = 'M76 44C66 46 60 50 57 57L55 160q0 9 9 9h72q9 0 9-9L143 57c-3-7-9-11-19-13-6 9-42 9-48 0Z';

const ribs = (x1, x2, y1, y2, step, color) => {
  let d = '';
  for (let x = x1; x <= x2; x += step) d += `M${x} ${y1}V${y2}`;
  return `<path d="${d}" stroke="${color}" stroke-width="1.8" stroke-linecap="round" opacity=".55"/>`;
};

const cuffs = (color) => `
  <path d="M21 141l28 6-2 7q-2 4-7 3l-13-3q-8-2-7-8Z" fill="${color}"/>
  <path d="M179 141l-28 6 2 7q2 4 7 3l13-3q8-2 7-8Z" fill="${color}"/>`;

const zigzag = (y, color) => {
  let d = `M57 ${y}`;
  for (let x = 57, up = true; x < 142; x += 8.6, up = !up) d += `l8.6 ${up ? -8 : 8}`;
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="3.6" stroke-linejoin="round" stroke-linecap="round"/>`;
};

const dots = (y, color) => {
  let out = '';
  for (let x = 64; x <= 136; x += 12) out += `<circle cx="${x}" cy="${y}" r="2.6" fill="${color}"/>`;
  return out;
};

const ART = {
  tee: `
    <path d="M74 46 42 60q-7 3-9 10l-7 24q-2 7 5 9l17 5q6 2 8-4l3-9v64q0 9 9 9h64q9 0 9-9V95l3 9q2 6 8 4l17-5q7-2 5-9l-7-24q-2-7-9-10l-32-14c-7 11-45 11-52 0Z" fill="#8CC0DC"/>
    <path d="M74 46c7 11 45 11 52 0l6 3c-8 17-56 17-64 0Z" fill="#FBF3E2"/>
    <path d="M59 148h82M59 157h82" stroke="#FBF3E2" stroke-width="4" opacity=".85"/>
    <path d="M59 95V80M141 95V80" stroke="#6BA4C4" stroke-width="2.6" stroke-linecap="round"/>
    ${face(100, 104)}`,

  sweater: `
    <path d="${SLEEVE_L}" fill="#C65F35"/><path d="${SLEEVE_R}" fill="#C65F35"/>
    <path d="M28 108l27 7M172 108l-27 7" stroke="#F6D79B" stroke-width="5" stroke-linecap="round"/>
    ${cuffs('#A84A26')}
    <path d="${BODY}" fill="#D9703F"/>
    ${zigzag(80, '#FBF3E2')}${dots(90, '#F4B63F')}
    ${zigzag(144, '#FBF3E2')}
    <path d="M55 154h90v6q0 9-9 9H64q-9 0-9-9Z" fill="#A84A26"/>${ribs(63, 138, 158, 165, 7.5, '#F0A27C')}
    <path d="M72 46q2-11 9-12h38q7 1 9 12c-6 13-50 13-56 0Z" fill="#A84A26"/>
    <path d="M81 39c5 7 33 7 38 0" fill="none" stroke="#7F3519" stroke-width="3.4" stroke-linecap="round"/>
    ${face(100, 114, { blush: '#FFC39B' })}`,

  jacket: `
    <path d="${SLEEVE_L}" fill="#3F7196"/><path d="${SLEEVE_R}" fill="#3F7196"/>
    ${cuffs('#F4B63F')}
    <path d="${BODY}" fill="#4F86AE"/>
    <path d="M55 154h90v6q0 9-9 9H64q-9 0-9-9Z" fill="#F4B63F"/>${ribs(63, 138, 158, 165, 7.5, '#C98A1E')}
    <path d="M100 52v116" stroke="#FBF3E2" stroke-width="5"/><path d="M100 54v112" stroke="${INK}" stroke-width="2" stroke-dasharray="3 3"/>
    <path d="M84 40h32l-4 14-12 7-12-7Z" fill="#2B5575"/>
    <path d="M78 38q-10 4-9 14l18 18 13-16ZM122 38q10 4 9 14l-18 18-13-16Z" fill="#F4B63F"/>
    <path d="M66 134l17-6M134 134l-17-6" stroke="#2B5575" stroke-width="4.4" stroke-linecap="round"/>
    <circle cx="100" cy="76" r="4.4" fill="#F4B63F" stroke="${INK}" stroke-width="1.6"/>
    ${face(100, 104)}`,

  puffer: `
    <path d="M66 52C64 24 80 14 100 14s36 10 34 38Z" fill="#2E6B5A"/>
    <path d="M66 54C62 22 80 11 100 11s38 11 34 43" fill="none" stroke="#FBF3E2" stroke-width="10" stroke-linecap="round" stroke-dasharray="1 9"/>
    <path d="M66 54C62 22 80 11 100 11s38 11 34 43" fill="none" stroke="#FBF3E2" stroke-width="6" stroke-linecap="round"/>
    <path d="M78 50c-1-17 8-25 22-25s23 8 22 25Z" fill="#1F4C40"/>
    <path d="M60 52C40 56 30 74 25 98l-8 40q-2 12 10 14l12 2q10 1 12-8l13-46ZM140 52c20 4 30 22 35 46l8 40q2 12-10 14l-12 2q-10 1-12-8l-13-46Z" fill="#3B8570"/>
    <path d="M34 78q14 0 26 10M27 104q14 0 28 8M21 128q14 0 29 7M166 78q-14 0-26 10M173 104q-14 0-28 8M179 128q-14 0-29 7" fill="none" stroke="#2A6555" stroke-width="3.4" stroke-linecap="round"/>
    <path d="M72 46h56q14 2 16 13 5 9 1 18 6 11 1 22 6 11 1 22 6 11 1 22 5 11-1 20-2 8-10 8H63q-8 0-10-8-6-9-1-20-5-11 1-22-5-11 1-22-5-11 1-22-4-9 1-18 2-11 16-13Z" fill="#4A9A82"/>
    <path d="M56 77q44 9 89 0M55 99q45 9 91 0M55 121q45 9 92 0M55 143q45 9 93 0" fill="none" stroke="#2F7562" stroke-width="3.4" stroke-linecap="round"/>
    <path d="M100 50v120" stroke="#F4B63F" stroke-width="4.4"/>
    <path d="M72 46h56l-6 13q-22 8-44 0Z" fill="#2E6B5A"/>
    ${face(100, 110, { blush: '#F6B69B' })}`,

  raincoat: `
    <path d="M64 56C58 24 78 10 100 10s42 14 36 46Z" fill="#E3A02C"/>
    <path d="M76 54c-3-20 8-31 24-31s27 11 24 31Z" fill="#9C6614"/>
    <path d="${SLEEVE_L}" fill="#E9A931"/><path d="${SLEEVE_R}" fill="#E9A931"/>
    <path d="M22 138l28 6M178 138l-28 6" stroke="#FBF3E2" stroke-width="5"/>
    <path d="M74 46c-10 2-15 6-18 13l-8 103q0 9 9 9h86q9 0 9-9l-8-103c-3-7-8-11-18-13-9 10-43 10-52 0Z" fill="#F6BE4A"/>
    <path d="M49 152h102" stroke="#FBF3E2" stroke-width="5"/>
    <path d="M100 55v115" stroke="#D08E1F" stroke-width="2.8"/>
    <g fill="#3F7196"><rect x="92" y="68" width="16" height="6.5" rx="3.2"/><rect x="92" y="130" width="16" height="6.5" rx="3.2"/></g>
    <path d="M61 124h23v12q0 5-5 5H65q-5 0-5-5ZM116 124h23l1 12q0 5-5 5h-14q-5 0-5-5Z" fill="#E3A02C"/>
    <path d="M86 55l-3 18M114 55l3 18" stroke="#FBF3E2" stroke-width="3" stroke-linecap="round"/>
    <circle cx="83" cy="75" r="3.4" fill="#C65F35"/><circle cx="117" cy="75" r="3.4" fill="#C65F35"/>
    ${face(100, 100)}
    <g fill="#5CA4CF"><path d="M27 34q8 10 0 15-8-5 0-15Z"/><path d="M172 24q8 10 0 15-8-5 0-15Z"/><path d="M160 52q6 8 0 12-6-4 0-12Z"/></g>`,

  umbrella: `
    <path d="M100 96v64q0 15 14 15t14-14" fill="none" stroke="#8A4A2A" stroke-width="8" stroke-linecap="round"/>
    <path d="M100 26v-9" stroke="#8A4A2A" stroke-width="6" stroke-linecap="round"/>
    <path d="M100 24c46 0 77 32 80 78-9-10-24-10-33 0-9-10-22-11-47-11s-38 1-47 11c-9-10-24-10-33 0 3-46 34-78 80-78Z" fill="#D9703F"/>
    <path d="M100 24c-28 14-45 42-47 78 9-10 30-12 47-12s38 2 47 12c-2-36-19-64-47-78Z" fill="#FBE6C4"/>
    <path d="M53 102c2-36 19-64 47-78 28 14 45 42 47 78" fill="none" stroke="#C65F35" stroke-width="2.4"/>
    ${face(100, 69)}
    <g fill="#5CA4CF"><path d="M38 124q8 10 0 15-8-5 0-15Z"/><path d="M66 142q7 9 0 14-7-5 0-14Z"/><path d="M160 122q8 10 0 15-8-5 0-15Z"/></g>`,
};

export function garmentSvg(key) {
  return `<svg viewBox="0 0 200 184" aria-hidden="true" focusable="false">${ART[key] || ART.tee}</svg>`;
}
