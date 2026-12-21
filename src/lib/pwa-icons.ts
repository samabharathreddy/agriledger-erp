/**
 * PWA icon generation at build time.
 *
 * The AgriLedger sprout mark is rasterised here (pure JS + node:zlib PNG
 * encoder) and written to dist/client/icons by a Vite plugin, instead of
 * committing binary PNGs — the GitHub connector used to push this repo only
 * carries UTF-8 files, so committed PNGs would never reach the deployed
 * site and the manifest icons would 404 (not installable).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import type { Plugin } from "vite";

export const PWA_ICONS = [
  { name: "icon-192.png", size: 192, maskable: false },
  { name: "icon-512.png", size: 512, maskable: false },
  { name: "icon-maskable-512.png", size: 512, maskable: true },
  { name: "apple-touch-icon.png", size: 180, maskable: true },
  { name: "favicon-64.png", size: 64, maskable: false },
] as const;

type Rgba = [number, number, number, number];
const CREAM: Rgba = [250, 243, 231, 255];
const LEAF_GREEN: Rgba = [126, 211, 154, 255];
const TERRACOTTA: Rgba = [200, 90, 50, 255];
const BG_TOP: Rgba = [11, 61, 35, 255];
const BG_BOTTOM: Rgba = [15, 90, 49, 255];

function leafContains(
  x: number,
  y: number,
  baseX: number,
  baseY: number,
  length: number,
  width: number,
  angleDeg: number,
): { inside: boolean; vein: boolean } {
  const a = (angleDeg * Math.PI) / 180;
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  const dx = x - baseX;
  const dy = y - baseY;
  const u = dx * ux + dy * uy;
  const v = -dx * uy + dy * ux;
  const t = u / length;
  if (t < 0 || t > 1) return { inside: false, vein: false };
  const half = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.72)), 1.15) * (width / 2);
  return { inside: Math.abs(v) <= half, vein: Math.abs(v) < 0.004 && t < 0.92 };
}

/** Colour of the mark at normalised (x, y) in [0,1]². */
function sample(x: number, y: number, maskable: boolean): Rgba {
  const scale = maskable ? 0.78 : 1;
  // Background: deep-green gradient, rounded corners unless maskable.
  if (!maskable) {
    const r = 0.22;
    const cx = Math.min(Math.max(x, r), 1 - r);
    const cy = Math.min(Math.max(y, r), 1 - r);
    if (Math.hypot(x - cx, y - cy) > r) return [0, 0, 0, 0];
  }
  let colour: Rgba = [
    Math.round(BG_TOP[0] + (BG_BOTTOM[0] - BG_TOP[0]) * y),
    Math.round(BG_TOP[1] + (BG_BOTTOM[1] - BG_TOP[1]) * y),
    Math.round(BG_TOP[2] + (BG_BOTTOM[2] - BG_TOP[2]) * y),
    255,
  ];

  const w = 0.62 * scale;
  const h = 0.62 * scale;
  const y0 = 0.5 - h / 2;

  // Stem: cream capsule from the soil up to the leaves.
  const stemTop = y0 + h * 0.4;
  const stemBottom = y0 + h * 0.92;
  const stemY = Math.min(Math.max(y, stemTop), stemBottom);
  if (Math.hypot(x - 0.5, y - stemY) <= 0.0225 * scale) colour = CREAM;

  // Two leaves from one base point.
  const baseY = y0 + h * 0.48;
  const left = leafContains(x, y, 0.5, baseY, h * 0.56, w * 0.4, -122);
  const right = leafContains(x, y, 0.5, baseY, h * 0.62, w * 0.44, -58);
  if (left.inside) colour = LEAF_GREEN;
  if (right.inside) colour = CREAM;
  if ((left.inside && left.vein) || (right.inside && right.vein)) {
    colour = [
      Math.round(colour[0] * 0.72),
      Math.round(colour[1] * 0.78),
      Math.round(colour[2] * 0.74),
      255,
    ];
  }

  // Soil: terracotta arc under the stem.
  const rx = w * 0.34;
  const ry = rx * 0.55;
  const dx = x - 0.5;
  const dy = y - stemBottom;
  const q = Math.hypot(dx / rx, dy / ry);
  if (dy > -0.02 && Math.abs(q - 1) * Math.min(rx, ry) <= 0.025 * scale) {
    colour = TERRACOTTA;
  }
  return colour;
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/** Render one icon PNG (2× supersampled for smooth edges). */
export function renderPwaIcon(size: number, maskable: boolean): Buffer {
  const ss = 2;
  const raw = Buffer.alloc(size * (1 + size * 4));
  for (let py = 0; py < size; py++) {
    const row = py * (1 + size * 4);
    raw[row] = 0; // filter: none
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const [cr, cg, cb, ca] = sample(
            (px + (sx + 0.5) / ss) / size,
            (py + (sy + 0.5) / ss) / size,
            maskable,
          );
          // Premultiply so transparent corners don't bleed dark fringes.
          r += (cr * ca) / 255;
          g += (cg * ca) / 255;
          b += (cb * ca) / 255;
          a += ca;
        }
      }
      const n = ss * ss;
      const alpha = a / n;
      const i = row + 1 + px * 4;
      raw[i] = alpha > 0 ? Math.round(r / n / (alpha / 255)) : 0;
      raw[i + 1] = alpha > 0 ? Math.round(g / n / (alpha / 255)) : 0;
      raw[i + 2] = alpha > 0 ? Math.round(b / n / (alpha / 255)) : 0;
      raw[i + 3] = Math.round(alpha);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type: RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/**
 * Vite plugin: writes the manifest icons into the client build output and
 * serves them in dev, so /icons/*.png always exists without binary commits.
 */
export function pwaIconsPlugin(): Plugin {
  let outDir = "";
  const cache = new Map<string, Buffer>();
  const iconBuffer = (name: string): Buffer | undefined => {
    const spec = PWA_ICONS.find((icon) => icon.name === name);
    if (!spec) return undefined;
    if (!cache.has(name)) cache.set(name, renderPwaIcon(spec.size, spec.maskable));
    return cache.get(name);
  };
  return {
    name: "agriledger-pwa-icons",
    configResolved(config) {
      outDir = config.build.outDir;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const match = req.url?.match(/^\/icons\/([\w.-]+\.png)$/);
        const buffer = match ? iconBuffer(match[1]) : undefined;
        if (!buffer) return next();
        res.setHeader("Content-Type", "image/png");
        res.end(buffer);
      });
    },
    generateBundle(options) {
      // Client build only (the SSR pass writes to dist/server).
      const dir = options.dir ?? outDir;
      if (!/(^|[\\/])client$/.test(dir)) return;
      for (const icon of PWA_ICONS) {
        const buffer = iconBuffer(icon.name);
        if (buffer) {
          this.emitFile({ type: "asset", fileName: `icons/${icon.name}`, source: buffer });
        }
      }
    },
    closeBundle() {
      // Belt and braces if emitFile assets were moved: ensure files exist.
      if (!/(^|[\\/])client$/.test(outDir)) return;
      const dir = join(outDir, "icons");
      mkdirSync(dir, { recursive: true });
      for (const icon of PWA_ICONS) {
        const buffer = iconBuffer(icon.name);
        if (buffer) writeFileSync(join(dir, icon.name), buffer);
      }
    },
  };
}
