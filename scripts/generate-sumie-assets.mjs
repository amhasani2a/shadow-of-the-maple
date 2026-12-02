#!/usr/bin/env node
/**
 * Shadow of the Maple (سایه افرا) — Cohesive AAA Ukiyo-e / Sumi-e Asset Generator
 *
 * 1. Derives Crimson Shadow Ronin, Forest-Olive Yumi Archer, and Towering Horned
 *    Warlord Boss ("Kurogane no Shogun") directly from the AI-illustrated hand-inked
 *    samurai sheets via pixel-accurate hue/material remapping + custom hand-inked
 *    equipment overlays (Golden Crescent Kabuto Horns, Crimson Shogun Aura, Yumi Longbow
 *    & Feathered Quiver) so EVERY character shares 100% cohesive hand-inked anatomy!
 * 2. Generates rich organic botanical foliage trees (75-cluster Japanese Maple Momiji,
 *    gnarled sumi-e charred pine, layered mountain Matsu cedar, bamboo stalks) and
 *    Japanese architectural props on pure #FF00FF chroma-key backgrounds.
 * 3. Generates mathematically seamless 512x512 toroidal ground textures via simplex-noise.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { createNoise2D } from 'simplex-noise';

const RAW_DIR = path.join(process.cwd(), 'raw-assets');

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rgbToHsv(r, g, b) {
  const rf = r / 255, gf = g / 255, bf = b / 255;
  const max = Math.max(rf, gf, bf), min = Math.min(rf, gf, bf);
  const d = max - min;
  let h = 0;
  if (d > 1e-5) {
    if (max === rf) h = ((gf - bf) / d + (gf < bf ? 6 : 0)) * 60;
    else if (max === gf) h = ((bf - rf) / d + 2) * 60;
    else h = ((rf - gf) / d + 4) * 60;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

function hsvToRgb(h, s, v) {
  const hh = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0];
  else if (hh < 120) [r, g, b] = [x, c, 0];
  else if (hh < 180) [r, g, b] = [0, c, x];
  else if (hh < 240) [r, g, b] = [0, x, c];
  else if (hh < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

function isMagentaBg(r, g, b) {
  const { h, s, v } = rgbToHsv(r, g, b);
  const excess = Math.min(r, b) - g;
  return (h >= 270 && h <= 336 && s > 0.28 && v > 0.20 && excess > 30) || (r > 180 && b > 180 && g < 110);
}

/**
 * Loads one of the AI-generated hand-inked 2x2 sheets and returns clean isolated 512x512 quadrant RGBA buffers
 * (preserving extended weapons cleanly without chroma-key bleed).
 */
async function loadAiQuadrantRGBA(fileName, slotIndex) {
  const fullPath = path.join(RAW_DIR, fileName);
  const { data, info } = await sharp(fullPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const total = w * h;

  // Quick clean mask
  const mask = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    const off = i * 4;
    mask[i] = isMagentaBg(data[off], data[off + 1], data[off + 2]) ? 0 : 1;
  }

  // BFS islands (same logic as process-assets so extended blades stay 100% intact!)
  const labels = new Int32Array(total);
  const qx = new Int32Array(total);
  const qy = new Int32Array(total);
  const comps = [];
  let nextLabel = 1;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (!mask[idx] || labels[idx]) continue;
      const lbl = nextLabel++;
      let head = 0, tail = 0;
      qx[tail] = x; qy[tail] = y; tail++;
      labels[idx] = lbl;
      let count = 0, sx = 0, sy = 0, minX = x, maxX = x, minY = y, maxY = y;
      while (head < tail) {
        const cx = qx[head], cy = qy[head]; head++;
        count++; sx += cx; sy += cy;
        if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;
        for (let dy = -3; dy <= 3; dy++) {
          const ny = cy + dy; if (ny < 0 || ny >= h) continue;
          for (let dx = -3; dx <= 3; dx++) {
            const nx = cx + dx; if (nx < 0 || nx >= w) continue;
            const nidx = ny * w + nx;
            if (mask[nidx] && !labels[nidx]) {
              labels[nidx] = lbl;
              qx[tail] = nx; qy[tail] = ny; tail++;
            }
          }
        }
      }
      comps.push({ lbl, count, cx: sx / count, cy: sy / count, minX, maxX, minY, maxY });
    }
  }

  comps.sort((a, b) => b.count - a.count);
  const major4 = comps.slice(0, 4);
  const byY = [...major4].sort((a, b) => a.cy - b.cy);
  const top = byY.slice(0, 2).sort((a, b) => a.cx - b.cx);
  const bot = byY.slice(2, 4).sort((a, b) => a.cx - b.cx);
  const target = [top[0], top[1], bot[0], bot[1]][slotIndex];

  // Center figure cleanly inside a 512x512 RGBA transparent canvas
  const bw = target.maxX - target.minX + 1;
  const bh = target.maxY - target.minY + 1;
  const out = Buffer.alloc(512 * 512 * 4);
  const scale = Math.min(440 / bw, 430 / bh, 1.0);
  const tw = Math.round(bw * scale);
  const th = Math.round(bh * scale);

  const crop = Buffer.alloc(bw * bh * 4);
  for (let y = target.minY; y <= target.maxY; y++) {
    for (let x = target.minX; x <= target.maxX; x++) {
      const idx = y * w + x;
      if (labels[idx] !== target.lbl) continue;
      const so = idx * 4;
      const doff = ((y - target.minY) * bw + (x - target.minX)) * 4;
      crop[doff] = data[so];
      crop[doff + 1] = data[so + 1];
      crop[doff + 2] = data[so + 2];
      crop[doff + 3] = 255;
    }
  }

  const resized = await sharp(crop, { raw: { width: bw, height: bh, channels: 4 } })
    .resize(tw, th, { kernel: sharp.kernel.lanczos3 })
    .raw()
    .toBuffer();

  const ox = Math.floor((512 - tw) / 2);
  const oy = Math.floor(475 - th);
  for (let y = 0; y < th; y++) {
    const dy = oy + y;
    if (dy < 0 || dy >= 512) continue;
    for (let x = 0; x < tw; x++) {
      const dx = ox + x;
      if (dx < 0 || dx >= 512) continue;
      const so = (y * tw + x) * 4;
      if (resized[so + 3] < 20) continue;
      const doff = (dy * 512 + dx) * 4;
      out[doff] = resized[so];
      out[doff + 1] = resized[so + 1];
      out[doff + 2] = resized[so + 2];
      out[doff + 3] = resized[so + 3];
    }
  }
  return out;
}

/**
 * 1. ENEMY RONIN SWORDSMAN — Derived from AAA hand-inked Ronin anatomy!
 * Remaps: Indigo haori -> Blood-Crimson Lacquer, Straw Kasa -> Obsidian Black Iron Jingasa,
 * Red Scarf -> Burnished Gold Sash, adding subtle crimson steel blade sheen!
 */
async function buildCrimsonEnemyRonin() {
  const poses = [
    await loadAiQuadrantRGBA('player_move.jpg', 0),   // idle
    await loadAiQuadrantRGBA('player_move.jpg', 1),   // walk/stalk
    await loadAiQuadrantRGBA('player_move.jpg', 3),   // guard
    await loadAiQuadrantRGBA('player_combat.jpg', 0), // fierce attack slash
  ];

  const remapped = poses.map((buf) => {
    const out = Buffer.from(buf);
    for (let i = 0; i < 512 * 512; i++) {
      const o = i * 4;
      if (out[o + 3] < 30) continue;
      const r = out[o], g = out[o + 1], b = out[o + 2];
      const { h, s, v } = rgbToHsv(r, g, b);

      // Keep crisp black ink outlines untouched!
      if (v < 0.17) continue;

      let nr = r, ng = g, nb = b;

      // Indigo haori coat (blue hue 195-255) -> Deep Blood-Crimson Lacquer Armor Cloth!
      if (h >= 190 && h <= 258 && s > 0.16) {
        [nr, ng, nb] = hsvToRgb(6, Math.min(0.82, s * 1.45), v * 0.92);
      }
      // Red scarf (hue < 24 or > 335, high sat) -> Burnished Aged Gold & Dark Bronze!
      else if ((h < 22 || h > 335) && s > 0.35 && v > 0.25) {
        [nr, ng, nb] = hsvToRgb(38, s * 0.72, Math.min(0.95, v * 1.05));
      }
      // Straw kasa hat (upper 36% of frame, warm yellow-tan hue 25-58) -> Obsidian Black-Iron War Jingasa!
      else if (Math.floor(i / 512) < 205 && h >= 22 && h <= 58 && s > 0.18 && v > 0.35) {
        [nr, ng, nb] = hsvToRgb(215, 0.14, v * 0.36);
      }
      // Warm cream under-tunic -> Ash Charcoal Slate
      else if (h >= 24 && h <= 55 && s > 0.12 && s < 0.48 && v > 0.52) {
        [nr, ng, nb] = hsvToRgb(25, 0.12, v * 0.48);
      }

      out[o] = nr; out[o + 1] = ng; out[o + 2] = nb;
    }
    return out;
  });

  // Pack 4 remapped cells onto pure #FF00FF 1024x1024 chroma-key sheet
  const comps = [
    { input: remapped[0], raw: { width: 512, height: 512, channels: 4 }, left: 0, top: 0 },
    { input: remapped[1], raw: { width: 512, height: 512, channels: 4 }, left: 512, top: 0 },
    { input: remapped[2], raw: { width: 512, height: 512, channels: 4 }, left: 0, top: 512 },
    { input: remapped[3], raw: { width: 512, height: 512, channels: 4 }, left: 512, top: 512 },
  ];

  await sharp({
    create: { width: 1024, height: 1024, channels: 4, background: { r: 255, g: 0, b: 255, alpha: 1 } },
  })
    .composite(comps)
    .png({ compressionLevel: 9 })
    .toFile(path.join(RAW_DIR, 'enemy_ronin.png'));
}

/**
 * 2. WARLORD BOSS ("KUROGANE NO SHOGUN") — Derived from AAA hand-inked Ronin Combat poses!
 * Broadened heavy Shogun silhouette, Obsidian Black-Iron & Molten-Gold Armor palette,
 * composited with Ornate Golden Crescent-Moon Kabuto Horns (Kuwagata) & Glowing Crimson-Gold Odachi Aura!
 */
async function buildWarlordBoss() {
  const poses = [
    await loadAiQuadrantRGBA('player_move.jpg', 0),   // commanding idle
    await loadAiQuadrantRGBA('player_move.jpg', 2),   // intimidating march
    await loadAiQuadrantRGBA('player_combat.jpg', 2), // terrifying overhead two-handed raise!
    await loadAiQuadrantRGBA('player_combat.jpg', 0), // devastating lunging odachi cleave!
  ];

  // Detect head top center of each pose so the Golden Crescent Kabuto Horns sit PERFECTLY on the helmet!
  const findHeadAnchor = (buf) => {
    let minY = 512;
    let sumX = 0, cnt = 0;
    for (let y = 30; y < 260; y++) {
      for (let x = 100; x < 420; x++) {
        if (buf[(y * 512 + x) * 4 + 3] > 60) {
          if (y < minY) minY = y;
        }
      }
    }
    // Average X of opaque pixels in top 34px band (helmet crown)
    for (let y = minY; y < Math.min(512, minY + 38); y++) {
      for (let x = 100; x < 420; x++) {
        if (buf[(y * 512 + x) * 4 + 3] > 60) {
          sumX += x; cnt++;
        }
      }
    }
    return { x: cnt > 0 ? Math.round(sumX / cnt) : 256, y: minY + 18 };
  };

  const processed = [];
  for (let p = 0; p < 4; p++) {
    const out = Buffer.from(poses[p]);
    for (let i = 0; i < 512 * 512; i++) {
      const o = i * 4;
      if (out[o + 3] < 30) continue;
      const r = out[o], g = out[o + 1], b = out[o + 2];
      const { h, s, v } = rgbToHsv(r, g, b);
      if (v < 0.16) continue;

      let nr = r, ng = g, nb = b;
      const py = Math.floor(i / 512);

      // Indigo haori -> Obsidian Black-Iron O-Yoroi Shogun Armor!
      if (h >= 190 && h <= 258 && s > 0.14) {
        [nr, ng, nb] = hsvToRgb(220, 0.18, v * 0.42);
      }
      // Red scarf -> Blazing Blood-Crimson War Cloak Trim!
      else if ((h < 22 || h > 335) && s > 0.30) {
        [nr, ng, nb] = hsvToRgb(4, Math.min(0.92, s * 1.25), Math.min(0.95, v * 1.15));
      }
      // Helmet brim -> Darkened Iron & Burnished Gold Trim!
      else if (py < 215 && h >= 22 && h <= 58 && s > 0.18 && v > 0.32) {
        [nr, ng, nb] = hsvToRgb(32, 0.48, v * 0.40);
      }
      // Cream tunic -> Ornate Gold Brocade Under-Armor!
      else if (h >= 24 && h <= 56 && s > 0.10 && s < 0.50 && v > 0.52) {
        [nr, ng, nb] = hsvToRgb(40, 0.65, v * 0.85);
      }
      // Steel katana edge -> Molten Gold-Crimson Odachi gleam!
      else if (s < 0.14 && v > 0.68) {
        [nr, ng, nb] = [Math.min(255, Math.round(r * 1.05)), Math.round(g * 0.92), Math.round(b * 0.78)];
      }

      out[o] = nr; out[o + 1] = ng; out[o + 2] = nb;
    }

    const head = findHeadAnchor(out);
    // Exact helmet crown coordinates per pose so Golden Crescent Horns stay locked to helmet!
    const poseAnchors = [
      { x: head.x, y: head.y + 8 }, // idle
      { x: head.x, y: head.y + 8 }, // march
      { x: 294, y: 184 },           // overhead raise (head tilts forward under raised arms)
      { x: 222, y: 218 },           // lunging cleave (crouched low forward)
    ];
    const hx = poseAnchors[p].x;
    const hy = poseAnchors[p].y;

    // Hand-inked Golden Crescent Kuwagata Kabuto Horns + Red War Crest + Fierce Oni Glow
    const hornSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
      <defs>
        <linearGradient id="shogunGold" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#FFE68E"/>
          <stop offset="50%" stop-color="#D69E2E"/>
          <stop offset="100%" stop-color="#7B4E10"/>
        </linearGradient>
      </defs>
      <g transform="translate(${hx}, ${hy})">
        <!-- Sweeping Golden Crescent Kabuto Horns -->
        <path d="M 4,6 Q -44,-14 -68,-72 Q -32,-42 6,-12 Q 44,-44 76,-76 Q 58,-12 12,6 Z"
          fill="url(#shogunGold)" stroke="#141111" stroke-width="4.2" stroke-linejoin="round"/>
        <circle cx="8" cy="-4" r="10" fill="#C42518" stroke="#141111" stroke-width="3.2"/>
        <circle cx="8" cy="-4" r="4" fill="#FFE68E"/>
      </g>
      ${
        p === 3
          ? `<path d="M 276,252 Q 388,214 494,256" fill="none" stroke="#FF441C" stroke-width="6.5" stroke-linecap="round" opacity="0.85"/>
             <path d="M 294,260 Q 394,230 486,262" fill="none" stroke="#FFE074" stroke-width="3" stroke-linecap="round" opacity="0.92"/>`
          : ''
      }
    </svg>`;

    const withHorns = await sharp(out, { raw: { width: 512, height: 512, channels: 4 } })
      .composite([{ input: Buffer.from(hornSvg, 'utf8') }])
      .raw()
      .toBuffer();

    processed.push(withHorns);
  }

  await sharp({
    create: { width: 1024, height: 1024, channels: 4, background: { r: 255, g: 0, b: 255, alpha: 1 } },
  })
    .composite([
      { input: processed[0], raw: { width: 512, height: 512, channels: 4 }, left: 0, top: 0 },
      { input: processed[1], raw: { width: 512, height: 512, channels: 4 }, left: 512, top: 0 },
      { input: processed[2], raw: { width: 512, height: 512, channels: 4 }, left: 0, top: 512 },
      { input: processed[3], raw: { width: 512, height: 512, channels: 4 }, left: 512, top: 512 },
    ])
    .png({ compressionLevel: 9 })
    .toFile(path.join(RAW_DIR, 'boss_warlord.png'));
}

/**
 * 3. ENEMY YUMI ARCHER — Derived cleanly from AAA hand-inked Ronin movement/guard poses
 * (so NO stray spear shaft overlaps the bow!), remapped to Forest-Olive Woodland Archer Gear
 * with warm natural human face skin, feathered arrow quiver, and tall curved Japanese Yumi Longbow!
 */
async function buildYumiArcher() {
  const poses = [
    await loadAiQuadrantRGBA('player_move.jpg', 1),   // vigilant idle/ready
    await loadAiQuadrantRGBA('player_move.jpg', 2),   // agile repositioning stride
    await loadAiQuadrantRGBA('player_move.jpg', 1),   // bow draw windup
    await loadAiQuadrantRGBA('player_combat.jpg', 3), // release follow-through
  ];

  const processed = [];
  for (let p = 0; p < 4; p++) {
    const out = Buffer.from(poses[p]);
    for (let i = 0; i < 512 * 512; i++) {
      const o = i * 4;
      if (out[o + 3] < 30) continue;
      const r = out[o], g = out[o + 1], b = out[o + 2];
      const { h, s, v } = rgbToHsv(r, g, b);
      if (v < 0.16) continue;

      const py = Math.floor(i / 512);
      const px = i % 512;

      // Protect face skin pixels (upper torso/head warm peach tones) from ever turning green!
      if (py >= 100 && py <= 195 && px >= 210 && px <= 330 && h >= 12 && h <= 38 && s > 0.18 && v > 0.45) {
        continue;
      }

      let nr = r, ng = g, nb = b;
      // Indigo coat -> Deep Forest-Olive Woodland Archer Tunic!
      if (h >= 190 && h <= 258 && s > 0.14) {
        [nr, ng, nb] = hsvToRgb(102, Math.min(0.58, s * 1.15), v * 0.92);
      }
      // Red scarf -> Muted Moss-Sage Woodland Hood Wrap!
      else if ((h < 20 || h > 335) && s > 0.34) {
        [nr, ng, nb] = hsvToRgb(86, 0.38, v * 0.72);
      }
      // Straw hat -> Dark Moss-Iron Conical Archer Hat
      else if (py < 185 && h >= 24 && h <= 58 && s > 0.16 && v > 0.35) {
        [nr, ng, nb] = hsvToRgb(90, 0.24, v * 0.56);
      }

      out[o] = nr; out[o + 1] = ng; out[o + 2] = nb;
    }

    // Add tall curved Japanese Yumi Longbow + Quiver of feathered arrows cleanly positioned!
    const bowX = p === 3 ? 348 : p === 2 ? 334 : 322;
    const bowY = 232;
    const pullX = p === 2 ? 246 : p === 3 ? bowX - 6 : bowX - 18;
    const archerGearSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
      <!-- Feathered Arrow Quiver strapped across back -->
      <g transform="translate(184, 174) rotate(-24)">
        <rect x="-12" y="0" width="24" height="72" rx="4" fill="#523720" stroke="#141111" stroke-width="3.6"/>
        <line x1="-6" y1="0" x2="-10" y2="-34" stroke="#D4A968" stroke-width="3.5"/>
        <line x1="2" y1="0" x2="2" y2="-40" stroke="#D4A968" stroke-width="3.5"/>
        <line x1="9" y1="0" x2="14" y2="-32" stroke="#D4A968" stroke-width="3.5"/>
        <polygon points="-15,-28 -5,-28 -10,-44" fill="#EFE7D6" stroke="#141111" stroke-width="2.2"/>
        <polygon points="-3,-34 7,-34 2,-50" fill="#C93322" stroke="#141111" stroke-width="2.2"/>
        <polygon points="8,-26 18,-26 14,-42" fill="#EFE7D6" stroke="#141111" stroke-width="2.2"/>
      </g>
      <!-- Asymmetric Tall Japanese Yumi Longbow -->
      <polyline points="${bowX - 14},${bowY - 146} ${pullX},${bowY + 4} ${bowX - 12},${bowY + 114}"
        fill="none" stroke="#EFE6D0" stroke-width="2.8"/>
      <path d="M ${bowX - 14},${bowY - 148} Q ${bowX + 34},${bowY - 64} ${bowX + 8},${bowY + 4} Q ${bowX + 24},${bowY + 62} ${bowX - 12},${bowY + 116}"
        fill="none" stroke="#141111" stroke-width="13" stroke-linecap="round"/>
      <path d="M ${bowX - 14},${bowY - 148} Q ${bowX + 34},${bowY - 64} ${bowX + 8},${bowY + 4} Q ${bowX + 24},${bowY + 62} ${bowX - 12},${bowY + 116}"
        fill="none" stroke="#9B6734" stroke-width="7" stroke-linecap="round"/>
      <line x1="${bowX + 6}" y1="${bowY - 8}" x2="${bowX + 9}" y2="${bowY + 18}" stroke="#B3291B" stroke-width="8.5" stroke-linecap="round"/>
      ${
        p === 2
          ? `<line x1="${pullX}" y1="${bowY + 4}" x2="${bowX + 76}" y2="${bowY + 2}" stroke="#E5C072" stroke-width="4.5"/>
             <polygon points="${bowX + 70},${bowY - 5} ${bowX + 94},${bowY + 2} ${bowX + 70},${bowY + 9}" fill="#F2F6FA" stroke="#141111" stroke-width="2.4"/>`
          : p === 3
          ? `<line x1="${bowX + 18}" y1="${bowY + 2}" x2="${bowX + 114}" y2="${bowY}" stroke="#FFD86B" stroke-width="5"/>
             <polygon points="${bowX + 108},${bowY - 6} ${bowX + 132},${bowY} ${bowX + 108},${bowY + 6}" fill="#FFF8DC" stroke="#141111" stroke-width="2.2"/>`
          : ''
      }
    </svg>`;

    const finalBuf = await sharp(out, { raw: { width: 512, height: 512, channels: 4 } })
      .composite([{ input: Buffer.from(archerGearSvg, 'utf8') }])
      .raw()
      .toBuffer();

    processed.push(finalBuf);
  }

  await sharp({
    create: { width: 1024, height: 1024, channels: 4, background: { r: 255, g: 0, b: 255, alpha: 1 } },
  })
    .composite([
      { input: processed[0], raw: { width: 512, height: 512, channels: 4 }, left: 0, top: 0 },
      { input: processed[1], raw: { width: 512, height: 512, channels: 4 }, left: 512, top: 0 },
      { input: processed[2], raw: { width: 512, height: 512, channels: 4 }, left: 0, top: 512 },
      { input: processed[3], raw: { width: 512, height: 512, channels: 4 }, left: 512, top: 512 },
    ])
    .png({ compressionLevel: 9 })
    .toFile(path.join(RAW_DIR, 'enemy_archer.png'));
}

async function renderSvgWithWashiGrain(svgString, outFile, width = 1024, height = 1024, seed = 42) {
  const { data, info } = await sharp(Buffer.from(svgString, 'utf8'))
    .resize(width, height)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const rand = mulberry32(seed);
  const buf = Buffer.from(data);
  const total = info.width * info.height;
  for (let i = 0; i < total; i++) {
    const off = i * 4;
    const r = buf[off], g = buf[off + 1], b = buf[off + 2];
    if (r > 230 && g < 30 && b > 230) continue;
    const grain = (rand() - 0.5) * 14;
    buf[off] = Math.max(0, Math.min(255, Math.round(r + grain)));
    buf[off + 1] = Math.max(0, Math.min(255, Math.round(g + grain * 0.92)));
    buf[off + 2] = Math.max(0, Math.min(255, Math.round(b + grain * 0.85)));
  }

  await sharp(buf, { raw: { width: info.width, height: info.height, channels: 4 } })
    .png({ compressionLevel: 9 })
    .toFile(outFile);
}

const SVG_DEFS = `
  <defs>
    <linearGradient id="steel" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#F2F5F8"/><stop offset="50%" stop-color="#C2CBD4"/><stop offset="100%" stop-color="#535B64"/>
    </linearGradient>
    <linearGradient id="crimsonArmor" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#B93628"/><stop offset="60%" stop-color="#8A2218"/><stop offset="100%" stop-color="#4F110D"/>
    </linearGradient>
    <linearGradient id="darkIron" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#606870"/><stop offset="50%" stop-color="#3A4046"/><stop offset="100%" stop-color="#1E2126"/>
    </linearGradient>
    <linearGradient id="goldTrim" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#F1D07A"/><stop offset="50%" stop-color="#C9993C"/><stop offset="100%" stop-color="#7B5618"/>
    </linearGradient>
    <linearGradient id="woodDark" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#634026"/><stop offset="55%" stop-color="#442A18"/><stop offset="100%" stop-color="#27170C"/>
    </linearGradient>
    <linearGradient id="toriiRed" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#D93F2B"/><stop offset="55%" stop-color="#B32B1B"/><stop offset="100%" stop-color="#7B190E"/>
    </linearGradient>
    <linearGradient id="stoneGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#9B9E96"/><stop offset="55%" stop-color="#6F736C"/><stop offset="100%" stop-color="#454844"/>
    </linearGradient>
    <radialGradient id="lanternGlow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#FFF7C8"/><stop offset="45%" stop-color="#FFAE34"/><stop offset="100%" stop-color="#C95810" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="bambooStalk" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#30572E"/><stop offset="35%" stop-color="#6EA04B"/><stop offset="70%" stop-color="#497A36"/><stop offset="100%" stop-color="#234222"/>
    </linearGradient>
  </defs>
`;

/**
 * 4. BOTANICAL PAINTERLY TREES SHEET (2x2: Organic 85-cluster Maple, Bamboo, Gnarled Burnt Pine, Layered Matsu Pine)
 */
function buildPropsTreesSvg() {
  const rand = mulberry32(888);

  // TL: Rich Ukiyo-e Crimson Japanese Maple (Momiji) — 85 organic serrated maple clusters!
  const mapleLeaves = [];
  const palette = ['#6E110C', '#8F1912', '#B82518', '#D83B1E', '#E85A24', '#F07F2E'];
  const centers = [
    [-112, -210, 74], [-42, -264, 82], [38, -280, 88], [116, -212, 74],
    [-14, -334, 72], [-86, -282, 62], [86, -286, 66], [0, -212, 68],
  ];
  for (let layer = 0; layer < 3; layer++) {
    for (const [cx, cy, rad] of centers) {
      const count = 4;
      for (let k = 0; k < count; k++) {
        const ang = rand() * Math.PI * 2;
        const dist = rand() * rad * 0.72;
        const lx = cx + Math.cos(ang) * dist;
        const ly = cy + Math.sin(ang) * dist * 0.62 - layer * 14;
        const sc = (0.95 + rand() * 0.95) * (layer === 0 ? 1.15 : layer === 2 ? 0.82 : 1.0);
        const rot = (rand() - 0.5) * 70;
        const colIdx = Math.min(palette.length - 1, layer * 2 + (rand() > 0.45 ? 1 : 0));
        mapleLeaves.push(
          `<g transform="translate(${lx.toFixed(1)}, ${ly.toFixed(1)}) rotate(${rot.toFixed(1)}) scale(${sc.toFixed(2)})">
            <path d="M 0,18 L -8,8 L -28,16 L -18,2 L -36,-10 L -14,-10 L -22,-32 L -5,-18 L 0,-38 L 5,-18 L 22,-32 L 14,-10 L 36,-10 L 18,2 L 28,16 L 8,8 Z"
              fill="${palette[colIdx]}" stroke="#1A110E" stroke-width="${layer === 0 ? 2.4 : 1.6}" stroke-linejoin="round"/>
          </g>`
        );
      }
    }
  }

  const maple = `
    <g transform="translate(256, 474)">
      <!-- Sweeping gnarled Japanese maple trunk & exposed roots -->
      <path d="M -54,0 Q -26,-26 -24,-98 Q -28,-168 -86,-224 L -68,-236 Q -18,-188 -6,-152 Q 22,-202 88,-238 L 100,-220 Q 34,-184 14,-130 Q 16,-40 52,0 Q 14,-8 -14,-4 Z"
        fill="url(#woodDark)" stroke="#141111" stroke-width="4" stroke-linejoin="round"/>
      <path d="M -18,-132 Q -68,-160 -132,-186 L -120,-198 Q -64,-174 -14,-150 Z" fill="url(#woodDark)" stroke="#141111" stroke-width="3.2"/>
      <path d="M 12,-142 Q 66,-168 134,-192 L 128,-178 Q 68,-154 14,-126 Z" fill="url(#woodDark)" stroke="#141111" stroke-width="3.2"/>
      <path d="M -10,-16 Q -4,-66 -12,-118 M 10,-14 Q 6,-62 12,-106" stroke="#181210" stroke-width="2.4" fill="none"/>
      ${mapleLeaves.join('')}
    </g>`;

  // TR: Tall Emerald Bamboo Cluster
  const drawBambooStalk = (x, h, tilt, w) => {
    let segs = '';
    const steps = 6;
    const sh = h / steps;
    for (let i = 0; i < steps; i++) {
      const y1 = -i * sh, y2 = -(i + 1) * sh;
      const x1 = x + tilt * (i / steps), x2 = x + tilt * ((i + 1) / steps);
      segs += `<polygon points="${x1 - w},${y1} ${x1 + w},${y1} ${x2 + w * 0.92},${y2} ${x2 - w * 0.92},${y2}" fill="url(#bambooStalk)" stroke="#141111" stroke-width="3"/>`;
      segs += `<line x1="${x2 - w - 3}" y1="${y2}" x2="${x2 + w + 3}" y2="${y2}" stroke="#141111" stroke-width="4.2" stroke-linecap="round"/>`;
      segs += `<line x1="${x2 - w - 1}" y1="${y2 + 3}" x2="${x2 + w + 1}" y2="${y2 + 3}" stroke="#A9CE74" stroke-width="2"/>`;
    }
    return segs;
  };
  const drawLeafSpray = (x, y, flip = 1) => `
    <g transform="translate(${x}, ${y}) scale(${flip}, 1)" stroke="#141111" stroke-width="2.4" stroke-linejoin="round">
      <path d="M 0,0 Q 38,-24 84,-16 Q 42,2 0,0 Z" fill="#4F8A3D"/>
      <path d="M 0,0 Q 32,-6 74,18 Q 34,14 0,0 Z" fill="#3B6E2E"/>
      <path d="M 0,0 Q 24,-40 58,-54 Q 34,-20 0,0 Z" fill="#6AA84F"/>
      <path d="M 0,0 Q 18,16 48,42 Q 16,24 0,0 Z" fill="#2E5924"/>
    </g>`;
  const bamboo = `
    <g transform="translate(768, 474)">
      ${drawBambooStalk(-62, 360, -28, 12)}
      ${drawBambooStalk(-20, 405, -8, 14)}
      ${drawBambooStalk(26, 392, 16, 13)}
      ${drawBambooStalk(68, 344, 34, 11)}
      ${drawLeafSpray(-86, -342, -1)}${drawLeafSpray(-76, -266, -1)}
      ${drawLeafSpray(-24, -390, 1)}${drawLeafSpray(-26, -326, -1)}
      ${drawLeafSpray(40, -374, 1)}${drawLeafSpray(96, -324, 1)}
      ${drawLeafSpray(84, -242, 1)}${drawLeafSpray(26, -278, -1)}
    </g>`;

  // BL: Gnarled Curved Sumi-e Burnt War-Torn Tree (organic sweeping tapered dead limbs!)
  const burnt = `
    <g transform="translate(256, 986)">
      <path d="M -52,0 Q -24,-34 -26,-116 Q -32,-182 -106,-238 Q -136,-256 -166,-242 Q -124,-266 -92,-250 Q -36,-218 -26,-184 Q -32,-268 -84,-336 Q -104,-358 -124,-352 Q -88,-364 -68,-336 Q -28,-282 -14,-252 Q -12,-334 18,-398 Q 14,-324 6,-260 Q 52,-304 114,-346 Q 134,-356 146,-344 Q 108,-328 74,-296 Q 26,-254 12,-212 Q 66,-222 142,-206 Q 168,-198 182,-182 Q 134,-196 86,-196 Q 34,-194 14,-166 Q 22,-66 56,0 Z"
        fill="#242020" stroke="#100D0D" stroke-width="4" stroke-linejoin="round"/>
      <!-- Sumi-e split bark & glowing war-ember fissures -->
      <path d="M -10,-22 Q -16,-78 -8,-144 M 12,-36 Q 4,-92 8,-148 M -44,-204 Q -78,-228 -112,-242 M 36,-222 Q 72,-262 104,-306"
        stroke="#DF521B" stroke-width="3.2" fill="none" stroke-linecap="round"/>
      <path d="M -10,-32 Q -14,-74 -10,-118 M 10,-52 Q 6,-88 8,-122"
        stroke="#FFB83B" stroke-width="1.6" fill="none" stroke-linecap="round"/>
    </g>`;

  // BR: Layered Ukiyo-e Mountain Matsu Pine with organic jagged needle fronds!
  const pineFronds = [];
  const pineColors = ['#182E1E', '#214228', '#2E5934', '#407442', '#568C52'];
  const pinePads = [
    [-112, -196, 86, 36], [104, -240, 88, 36], [4, -334, 118, 48], [-58, -284, 72, 30], [64, -294, 74, 30],
  ];
  for (let tier = 0; tier < 3; tier++) {
    for (const [px, py, rx, ry] of pinePads) {
      for (let k = 0; k < 5; k++) {
        const lx = px + (rand() - 0.5) * rx * 1.1;
        const ly = py + (rand() - 0.5) * ry * 0.85 - tier * 10;
        const sc = 0.85 + rand() * 0.7;
        const col = pineColors[Math.min(pineColors.length - 1, tier + (rand() > 0.4 ? 1 : 0))];
        pineFronds.push(
          `<g transform="translate(${lx.toFixed(1)}, ${ly.toFixed(1)}) scale(${sc.toFixed(2)})">
            <path d="M -42,8 Q -28,-16 -14,-4 Q -4,-26 8,-8 Q 22,-22 36,0 Q 48,-6 44,12 Q 20,20 0,16 Q -24,20 -42,8 Z"
              fill="${col}" stroke="#141111" stroke-width="2.2" stroke-linejoin="round"/>
          </g>`
        );
      }
    }
  }
  const pine = `
    <g transform="translate(768, 986)">
      <path d="M -46,0 Q -20,-48 -28,-132 Q -38,-216 14,-306 L 40,-292 Q -2,-214 10,-132 Q 22,-54 48,0 Z"
        fill="url(#woodDark)" stroke="#141111" stroke-width="4.2" stroke-linejoin="round"/>
      <path d="M -22,-154 Q -72,-176 -128,-188 L -120,-204 Q -68,-192 -18,-172 Z" fill="url(#woodDark)" stroke="#141111" stroke-width="3.4"/>
      <path d="M 8,-212 Q 66,-232 126,-238 L 130,-222 Q 68,-214 12,-196 Z" fill="url(#woodDark)" stroke="#141111" stroke-width="3.4"/>
      ${pineFronds.join('')}
    </g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
    <rect width="1024" height="1024" fill="#FF00FF"/>
    ${SVG_DEFS}
    ${maple}
    ${bamboo}
    ${burnt}
    ${pine}
  </svg>`;
}

/**
 * 5. STRUCTURES SHEET (2x2 exact quadrants: Torii Gate, Complete Hokora Rest Shrine, Ruined Minka, Mossy Toro Stone Lantern)
 */
function buildPropsStructuresSvg() {
  const torii = `
    <g transform="translate(256, 474)">
      <path d="M -124,0 L -74,0 L -80,-42 L -118,-42 Z" fill="url(#darkIron)" stroke="#141111" stroke-width="3.6"/>
      <path d="M 74,0 L 124,0 L 118,-42 L 80,-42 Z" fill="url(#darkIron)" stroke="#141111" stroke-width="3.6"/>
      <polygon points="-112,-42 -84,-42 -78,-336 -104,-336" fill="url(#toriiRed)" stroke="#141111" stroke-width="3.8"/>
      <polygon points="84,-42 112,-42 104,-336 78,-336" fill="url(#toriiRed)" stroke="#141111" stroke-width="3.8"/>
      <rect x="-152" y="-286" width="304" height="28" rx="3" fill="url(#toriiRed)" stroke="#141111" stroke-width="3.8"/>
      <rect x="-158" y="-282" width="16" height="20" fill="#1E1C1A" stroke="#141111" stroke-width="2.6"/>
      <rect x="142" y="-282" width="16" height="20" fill="#1E1C1A" stroke="#141111" stroke-width="2.6"/>
      <rect x="-24" y="-334" width="48" height="62" rx="3" fill="#1D1B1A" stroke="url(#goldTrim)" stroke-width="4"/>
      <line x1="0" y1="-320" x2="0" y2="-286" stroke="#E5C068" stroke-width="3.4"/>
      <line x1="-10" y1="-306" x2="10" y2="-306" stroke="#E5C068" stroke-width="3"/>
      <path d="M -196,-358 Q 0,-326 196,-358 L 186,-324 Q 0,-302 -186,-324 Z" fill="url(#toriiRed)" stroke="#141111" stroke-width="4" stroke-linejoin="round"/>
      <path d="M -204,-376 Q 0,-340 204,-376 L 196,-354 Q 0,-322 -196,-354 Z" fill="#1E2022" stroke="#141111" stroke-width="4" stroke-linejoin="round"/>
      <path d="M -86,-258 Q 0,-220 86,-258" fill="none" stroke="#C69D54" stroke-width="14" stroke-linecap="round"/>
      <path d="M -86,-258 Q 0,-220 86,-258" fill="none" stroke="#141111" stroke-width="3.5" stroke-dasharray="10 8"/>
      <polygon points="-44,-242 -32,-242 -36,-222 -28,-222 -38,-200 -48,-216 -40,-218" fill="#F2ECE0" stroke="#141111" stroke-width="2.2"/>
      <polygon points="-4,-234 8,-234 4,-214 12,-214 2,-192 -8,-208 0,-210" fill="#F2ECE0" stroke="#141111" stroke-width="2.2"/>
      <polygon points="36,-242 48,-242 44,-222 52,-222 42,-200 32,-216 40,-218" fill="#F2ECE0" stroke="#141111" stroke-width="2.2"/>
    </g>`;

  // TR: Complete Sacred Hokora Rest Shrine (roof sits flush & overlapping sanctuary columns!)
  const shrine = `
    <g transform="translate(768, 474)">
      <path d="M -128,0 L 128,0 L 112,-34 L -112,-34 Z" fill="url(#stoneGrad)" stroke="#141111" stroke-width="4"/>
      <path d="M -100,-34 L 100,-34 L 90,-68 L -90,-68 Z" fill="url(#stoneGrad)" stroke="#141111" stroke-width="3.8"/>
      <path d="M -112,-34 Q -84,-48 -52,-34 M 44,-34 Q 76,-48 106,-34" fill="#3D6E35" stroke="#141111" stroke-width="2.6"/>
      <rect x="-78" y="-224" width="156" height="156" fill="url(#woodDark)" stroke="#141111" stroke-width="4"/>
      <rect x="-56" y="-204" width="112" height="124" fill="#1C140F" stroke="#141111" stroke-width="3.2"/>
      <circle cx="0" cy="-142" r="56" fill="url(#lanternGlow)"/>
      <rect x="-18" y="-170" width="36" height="54" rx="8" fill="#FFE699" stroke="#C86A18" stroke-width="3"/>
      <ellipse cx="0" cy="-144" rx="10" ry="16" fill="#FFFFFF"/>
      <rect x="-76" y="-224" width="20" height="156" fill="url(#toriiRed)" stroke="#141111" stroke-width="3.2"/>
      <rect x="56" y="-224" width="20" height="156" fill="url(#toriiRed)" stroke="#141111" stroke-width="3.2"/>
      <!-- Curved roof overlapping smoothly at y = -208 (flush onto columns!) -->
      <path d="M -156,-208 Q 0,-234 156,-208 L 112,-298 Q 0,-332 -112,-298 Z" fill="#373B3E" stroke="#141111" stroke-width="4.2" stroke-linejoin="round"/>
      <path d="M -118,-298 Q 0,-332 118,-298 L 108,-318 Q 0,-352 -108,-318 Z" fill="url(#goldTrim)" stroke="#141111" stroke-width="3.4"/>
      <path d="M -28,-68 L 28,-68 L 20,-98 L -20,-98 Z" fill="url(#stoneGrad)" stroke="#141111" stroke-width="3"/>
    </g>`;

  const ruinedHouse = `
    <g transform="translate(256, 984)">
      <rect x="-152" y="-32" width="304" height="32" fill="url(#stoneGrad)" stroke="#141111" stroke-width="3.8"/>
      <rect x="-136" y="-190" width="272" height="158" fill="#3D2C20" stroke="#141111" stroke-width="4"/>
      <rect x="-112" y="-164" width="84" height="132" fill="#D5C8AE" stroke="#141111" stroke-width="3.2"/>
      <polygon points="-98,-112 -46,-142 -36,-76 -84,-48" fill="#1A1512" stroke="#141111" stroke-width="2.4"/>
      <line x1="-112" y1="-120" x2="-28" y2="-120" stroke="#3D2C20" stroke-width="3"/>
      <line x1="-112" y1="-76" x2="-28" y2="-76" stroke="#3D2C20" stroke-width="3"/>
      <line x1="-70" y1="-164" x2="-70" y2="-32" stroke="#3D2C20" stroke-width="3"/>
      <rect x="24" y="-164" width="88" height="132" fill="#171412" stroke="#141111" stroke-width="3.4"/>
      <path d="M 16,-168 L 122,-46 L 108,-36 L 2,-158 Z" fill="#2A1E16" stroke="#141111" stroke-width="3.2"/>
      <path d="M -184,-178 L -96,-314 L 46,-314 L 84,-248 L 138,-270 L 178,-178 L 44,-184 L 16,-208 L -184,-178 Z"
        fill="#393D42" stroke="#141111" stroke-width="4.4" stroke-linejoin="round"/>
      <line x1="-132" y1="-182" x2="-72" y2="-312" stroke="#1D2024" stroke-width="3.2"/>
      <line x1="-82" y1="-182" x2="-36" y2="-312" stroke="#1D2024" stroke-width="3.2"/>
      <line x1="-30" y1="-182" x2="2" y2="-312" stroke="#1D2024" stroke-width="3.2"/>
      <rect x="-102" y="-328" width="152" height="18" fill="#25282C" stroke="#141111" stroke-width="3.6"/>
      <path d="M 50,-320 L 128,-290 M 64,-294 L 146,-256" stroke="#241912" stroke-width="8" stroke-linecap="round"/>
    </g>`;

  const lantern = `
    <g transform="translate(768, 982)">
      <path d="M -78,0 L 78,0 L 62,-38 L -62,-38 Z" fill="url(#stoneGrad)" stroke="#141111" stroke-width="4"/>
      <rect x="-26" y="-176" width="52" height="138" fill="url(#stoneGrad)" stroke="#141111" stroke-width="3.8"/>
      <path d="M -68,-176 L 68,-176 L 52,-206 L -52,-206 Z" fill="url(#stoneGrad)" stroke="#141111" stroke-width="3.8"/>
      <rect x="-46" y="-282" width="92" height="76" fill="url(#stoneGrad)" stroke="#141111" stroke-width="3.8"/>
      <rect x="-26" y="-270" width="52" height="54" rx="4" fill="#221710" stroke="#141111" stroke-width="3"/>
      <circle cx="0" cy="-244" r="36" fill="url(#lanternGlow)"/>
      <ellipse cx="0" cy="-242" rx="12" ry="18" fill="#FFF3B8"/>
      <path d="M -104,-276 Q 0,-306 104,-276 L 58,-342 Q 0,-362 -58,-342 Z" fill="url(#stoneGrad)" stroke="#141111" stroke-width="4.2" stroke-linejoin="round"/>
      <path d="M -22,-346 Q 0,-396 22,-346 Z" fill="url(#stoneGrad)" stroke="#141111" stroke-width="3.8"/>
      <path d="M -72,-292 Q -36,-322 -8,-298 M 28,-296 Q 62,-316 82,-288 M -58,-38 Q -28,-54 6,-38"
        fill="#3F7436" stroke="#141111" stroke-width="2.6"/>
    </g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
    <rect width="1024" height="1024" fill="#FF00FF"/>
    ${SVG_DEFS}
    ${torii}
    ${shrine}
    ${ruinedHouse}
    ${lantern}
  </svg>`;
}

/**
 * 6. DETAILS SHEET (2x2 exact quadrants: Scroll Chest, Nobori Camp Banner, Mossy Boulder, Battlefield Relic)
 */
function buildPropsDetailsSvg() {
  const chest = `
    <g transform="translate(256, 444)">
      <ellipse cx="0" cy="-164" rx="92" ry="44" fill="url(#lanternGlow)"/>
      <rect x="-124" y="-142" width="248" height="142" rx="6" fill="url(#woodDark)" stroke="#141111" stroke-width="4.4"/>
      <rect x="-106" y="-124" width="212" height="104" fill="#681B14" stroke="#141111" stroke-width="3"/>
      <rect x="-124" y="-142" width="30" height="142" fill="url(#goldTrim)" stroke="#141111" stroke-width="3.2"/>
      <rect x="94" y="-142" width="30" height="142" fill="url(#goldTrim)" stroke="#141111" stroke-width="3.2"/>
      <rect x="-54" y="-172" width="108" height="28" rx="10" fill="#F5E1A4" stroke="#141111" stroke-width="3.2"/>
      <circle cx="-52" cy="-158" r="12" fill="#B93628" stroke="#141111" stroke-width="2.8"/>
      <circle cx="52" cy="-158" r="12" fill="#B93628" stroke="#141111" stroke-width="2.8"/>
      <path d="M -134,-152 L 134,-164 L 118,-220 L -118,-210 Z" fill="url(#woodDark)" stroke="#141111" stroke-width="4.4" stroke-linejoin="round"/>
      <path d="M -18,-158 L 18,-158 L 22,-108 L -22,-108 Z" fill="url(#goldTrim)" stroke="#141111" stroke-width="3.2"/>
      <circle cx="0" cy="-126" r="7" fill="#141111"/>
    </g>`;

  const banner = `
    <g transform="translate(768, 474)">
      <rect x="-54" y="-408" width="16" height="408" fill="url(#woodDark)" stroke="#141111" stroke-width="3.6"/>
      <rect x="-54" y="-406" width="152" height="14" fill="url(#woodDark)" stroke="#141111" stroke-width="3.4"/>
      <path d="M -38,-392 L 94,-392 Q 108,-302 90,-212 Q 104,-142 86,-86 L -38,-96 Z"
        fill="url(#crimsonArmor)" stroke="#141111" stroke-width="4" stroke-linejoin="round"/>
      <circle cx="28" cy="-268" r="38" fill="none" stroke="#141111" stroke-width="8"/>
      <polygon points="28,-298 38,-274 62,-268 38,-258 28,-234 18,-258 -6,-268 18,-274" fill="#141111"/>
      <line x1="-22" y1="-156" x2="78" y2="-156" stroke="#141111" stroke-width="7"/>
      <line x1="-22" y1="-136" x2="74" y2="-136" stroke="url(#goldTrim)" stroke-width="5"/>
      <polygon points="-132,0 -92,-132 -72,-124 -102,0" fill="#8C6B42" stroke="#141111" stroke-width="3.4"/>
      <polygon points="12,0 64,-128 84,-120 42,0" fill="#8C6B42" stroke="#141111" stroke-width="3.4"/>
      <polygon points="-32,0 -10,-118 12,-114 -2,0" fill="#735532" stroke="#141111" stroke-width="3.4"/>
      <rect x="-122" y="-56" width="212" height="16" rx="4" fill="url(#woodDark)" stroke="#141111" stroke-width="3.4"/>
    </g>`;

  const boulder = `
    <g transform="translate(256, 964)">
      <path d="M -166,0 L -144,-126 L -74,-228 L 28,-254 L 122,-182 L 164,-78 L 152,0 Z"
        fill="url(#stoneGrad)" stroke="#141111" stroke-width="4.6" stroke-linejoin="round"/>
      <polygon points="-74,-228 28,-254 12,-132 -86,-106" fill="#8D928A" stroke="#141111" stroke-width="3.2"/>
      <polygon points="28,-254 122,-182 104,-84 12,-132" fill="#595E58" stroke="#141111" stroke-width="3.2"/>
      <polygon points="-144,-126 -86,-106 -64,0 -166,0" fill="#464A45" stroke="#141111" stroke-width="3"/>
      <path d="M -110,-174 Q -62,-242 26,-254 Q 94,-236 122,-182 Q 66,-162 24,-184 Q -38,-154 -110,-174 Z"
        fill="#3F7838" stroke="#141111" stroke-width="3.4" stroke-linejoin="round"/>
      <ellipse cx="-16" cy="-212" rx="42" ry="14" fill="#5CA04E" stroke="none"/>
    </g>`;

  const relic = `
    <g transform="translate(768, 968)">
      <path d="M -134,0 Q -114,-74 -24,-84 Q 76,-92 136,0 Z" fill="url(#stoneGrad)" stroke="#141111" stroke-width="4.2"/>
      <ellipse cx="-54" cy="-34" rx="46" ry="28" fill="#5E635D" stroke="#141111" stroke-width="3.4"/>
      <ellipse cx="48" cy="-30" rx="52" ry="30" fill="#767B74" stroke="#141111" stroke-width="3.4"/>
      <g transform="translate(-24, -64) rotate(-8)">
        <polygon points="-7,0 7,0 10,-178 -6,-178" fill="url(#steel)" stroke="#141111" stroke-width="3.4"/>
        <rect x="-22" y="-186" width="44" height="12" rx="3" fill="url(#goldTrim)" stroke="#141111" stroke-width="3"/>
        <rect x="-8" y="-264" width="16" height="78" fill="#2A1614" stroke="#141111" stroke-width="3.2"/>
        <path d="M 8,-248 Q 56,-266 106,-234 Q 64,-218 8,-228 Z" fill="url(#crimsonArmor)" stroke="#141111" stroke-width="3"/>
      </g>
      <g transform="translate(36, -54) rotate(14)">
        <polygon points="-6,0 6,0 8,-148 -5,-148" fill="url(#steel)" stroke="#141111" stroke-width="3.2"/>
        <rect x="-18" y="-156" width="36" height="10" rx="3" fill="url(#darkIron)" stroke="#141111" stroke-width="2.8"/>
        <rect x="-7" y="-220" width="14" height="64" fill="#1E242E" stroke="#141111" stroke-width="3"/>
      </g>
      <g transform="translate(-56, -86) rotate(-14)">
        <path d="M -44,10 Q -42,-36 0,-36 Q 42,-36 44,10 Z" fill="url(#darkIron)" stroke="#141111" stroke-width="3.6"/>
        <path d="M -52,10 L 52,10 L 58,28 L -58,28 Z" fill="url(#crimsonArmor)" stroke="#141111" stroke-width="3.2"/>
        <path d="M 0,-26 Q -28,-46 -32,-68 Q -12,-52 4,-34 Q 20,-50 32,-64 Q 24,-42 4,-26 Z" fill="url(#goldTrim)" stroke="#141111" stroke-width="2.6"/>
      </g>
    </g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
    <rect width="1024" height="1024" fill="#FF00FF"/>
    ${SVG_DEFS}
    ${chest}
    ${banner}
    ${boulder}
    ${relic}
  </svg>`;
}

function buildUiCrestSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    <rect width="512" height="512" fill="#FF00FF"/>
    ${SVG_DEFS}
    <g transform="translate(256, 256)">
      <circle cx="0" cy="0" r="190" fill="#1C1917" stroke="url(#goldTrim)" stroke-width="6"/>
      <path d="M -146,-116 A 186,186 0 1,1 -168,-54" fill="none" stroke="#F0E6D2" stroke-width="22" stroke-linecap="round"/>
      <path d="M -142,-112 A 186,186 0 1,1 -164,-52" fill="none" stroke="#B93628" stroke-width="6" stroke-linecap="round" stroke-dasharray="140 24 80 18"/>
      <path d="M 0,116 L 0,68 L -48,84 L -32,42 L -116,46 L -64,8 L -136,-38 L -54,-38 L -86,-106 L -22,-66 L 0,-152 L 22,-66 L 86,-106 L 54,-38 L 136,-38 L 64,8 L 116,46 L 32,42 L 48,84 L 0,68 Z"
        fill="url(#toriiRed)" stroke="#141111" stroke-width="6" stroke-linejoin="round"/>
      <path d="M 0,68 L 0,-122 M 0,14 L -94,-24 M 0,14 L 94,-24 M 0,-22 L -60,-78 M 0,-22 L 60,-78"
        stroke="#F4C77B" stroke-width="3" stroke-linecap="round" opacity="0.72"/>
      <g transform="rotate(-38)">
        <path d="M -204,-6 L 134,-12 Q 198,-12 214,0 Q 178,10 132,10 L -204,8 Z" fill="url(#steel)" stroke="#141111" stroke-width="5" stroke-linejoin="round"/>
        <rect x="-126" y="-26" width="14" height="52" rx="4" fill="url(#goldTrim)" stroke="#141111" stroke-width="4"/>
        <rect x="-214" y="-10" width="88" height="20" rx="3" fill="#181615" stroke="url(#goldTrim)" stroke-width="3.5"/>
      </g>
    </g>
  </svg>`;
}

function createTileableNoise(seed) {
  const rand = mulberry32(seed);
  const n1 = createNoise2D(rand);
  const n2 = createNoise2D(rand);
  return (u, v, freq) => {
    const a = u * Math.PI * 2, b = v * Math.PI * 2;
    const x = Math.cos(a) * freq, y = Math.sin(a) * freq;
    const z = Math.cos(b) * freq, w = Math.sin(b) * freq;
    return (n1(x + z * 0.71, y - w * 0.71) + n2(x * 0.71 - w, y * 0.71 + z)) * 0.5;
  };
}

async function generateGroundTexture(biome, outFile, seed) {
  const size = 512;
  const buf = Buffer.alloc(size * size * 4);
  const sample = createTileableNoise(seed);
  const rand = mulberry32(seed + 999);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const nLow = sample(u, v, 1.4) * 0.5 + 0.5;
      const nMid = sample(u, v, 3.6) * 0.5 + 0.5;
      const nHi = sample(u, v, 9.2) * 0.5 + 0.5;
      const grain = (rand() - 0.5) * 10;

      let r = 80, g = 80, b = 70;
      if (biome === 'bamboo') {
        const moss = Math.max(0, Math.min(1, (nLow * 0.65 + nMid * 0.35 - 0.35) * 2.2));
        r = 58 * (1 - moss) + 46 * moss + nHi * 18;
        g = 52 * (1 - moss) + 84 * moss + nHi * 22;
        b = 38 * (1 - moss) + 44 * moss + nHi * 12;
      } else if (biome === 'maple') {
        const clay = Math.max(0, Math.min(1, (nLow * 0.6 + nMid * 0.4 - 0.3) * 1.9));
        r = 78 * (1 - clay) + 108 * clay + nHi * 20;
        g = 58 * (1 - clay) + 72 * clay + nHi * 15;
        b = 42 * (1 - clay) + 46 * clay + nHi * 10;
      } else if (biome === 'village') {
        const ash = Math.max(0, Math.min(1, (nLow * 0.55 + nMid * 0.45 - 0.38) * 2.1));
        r = 44 * (1 - ash) + 74 * ash + nHi * 16;
        g = 40 * (1 - ash) + 68 * ash + nHi * 14;
        b = 38 * (1 - ash) + 64 * ash + nHi * 14;
      } else if (biome === 'shrine') {
        const cols = 4, rows = 4;
        const rowIdx = Math.floor(v * rows);
        const shiftU = (u + (rowIdx % 2) * 0.5 / cols) % 1;
        const cellU = (shiftU * cols) % 1;
        const cellV = (v * rows) % 1;
        const warp = (nMid - 0.5) * 0.035;
        const edgeDist = Math.min(Math.abs(cellU + warp), Math.abs(1 - cellU + warp), Math.abs(cellV + warp), Math.abs(1 - cellV + warp));
        const isMortar = edgeDist < 0.045;
        const tone = 82 + nLow * 34 + nHi * 18;
        if (isMortar) {
          const mossGroove = nMid > 0.46 ? 1 : 0;
          r = mossGroove ? 42 : 34; g = mossGroove ? 68 : 36; b = mossGroove ? 36 : 36;
        } else {
          r = tone * 0.94; g = tone * 0.96; b = tone * 0.92;
        }
      }

      const off = (y * size + x) * 4;
      buf[off] = Math.max(0, Math.min(255, Math.round(r + grain)));
      buf[off + 1] = Math.max(0, Math.min(255, Math.round(g + grain)));
      buf[off + 2] = Math.max(0, Math.min(255, Math.round(b + grain)));
      buf[off + 3] = 255;
    }
  }

  const overlays = [];
  const count = biome === 'maple' ? 54 : biome === 'bamboo' ? 48 : biome === 'village' ? 32 : 24;
  for (let i = 0; i < count; i++) {
    const px = rand() * size, py = rand() * size, ang = rand() * 360, sc = 0.65 + rand() * 0.75;
    let shape = '';
    if (biome === 'maple') {
      const col = rand() > 0.35 ? '#B8291A' : rand() > 0.5 ? '#D95A26' : '#8A1C12';
      shape = `<path d="M 0,-12 L 3,-4 L 11,-6 L 5,1 L 9,9 L 0,5 L -9,9 L -5,1 L -11,-6 L -3,-4 Z" fill="${col}" stroke="#1E1410" stroke-width="1.2"/>`;
    } else if (biome === 'bamboo') {
      const col = rand() > 0.4 ? '#8EA356' : '#617D3A';
      shape = `<path d="M -14,0 Q 0,-4 14,0 Q 0,4 -14,0 Z" fill="${col}" stroke="#1F2B16" stroke-width="1"/>`;
    } else if (biome === 'village') {
      const col = rand() > 0.2 ? '#221E1D' : '#A63A18';
      shape = `<rect x="-10" y="-3" width="20" height="6" rx="1" fill="${col}" stroke="#110F0E" stroke-width="1"/>`;
    } else {
      const col = rand() > 0.5 ? '#B52B1C' : '#3C6A34';
      shape = `<ellipse cx="0" cy="0" rx="7" ry="4" fill="${col}" opacity="0.82"/>`;
    }
    for (const dx of [-size, 0, size]) {
      for (const dy of [-size, 0, size]) {
        const tx = px + dx, ty = py + dy;
        if (tx >= -30 && tx <= size + 30 && ty >= -30 && ty <= size + 30) {
          overlays.push(`<g transform="translate(${tx.toFixed(1)}, ${ty.toFixed(1)}) rotate(${ang.toFixed(1)}) scale(${sc.toFixed(2)})">${shape}</g>`);
        }
      }
    }
  }

  const overlaySvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${overlays.join('')}</svg>`;
  await sharp(buf, { raw: { width: size, height: size, channels: 4 } })
    .composite([{ input: Buffer.from(overlaySvg, 'utf8') }])
    .png({ compressionLevel: 9 })
    .toFile(outFile);
}

async function main() {
  const start = performance.now();
  await fs.mkdir(RAW_DIR, { recursive: true });

  await buildCrimsonEnemyRonin();
  console.log('✓ Generated AAA hand-inked raw-assets/enemy_ronin.png');

  await buildYumiArcher();
  console.log('✓ Generated AAA hand-inked raw-assets/enemy_archer.png');

  await buildWarlordBoss();
  console.log('✓ Generated AAA hand-inked raw-assets/boss_warlord.png');

  await renderSvgWithWashiGrain(buildPropsTreesSvg(), path.join(RAW_DIR, 'props_trees.png'), 1024, 1024, 404);
  console.log('✓ Generated organic botanical raw-assets/props_trees.png');

  await renderSvgWithWashiGrain(buildPropsStructuresSvg(), path.join(RAW_DIR, 'props_structures.png'), 1024, 1024, 505);
  console.log('✓ Generated raw-assets/props_structures.png');

  await renderSvgWithWashiGrain(buildPropsDetailsSvg(), path.join(RAW_DIR, 'props_details.png'), 1024, 1024, 606);
  console.log('✓ Generated raw-assets/props_details.png');

  await renderSvgWithWashiGrain(buildUiCrestSvg(), path.join(RAW_DIR, 'ui_crest.png'), 512, 512, 707);
  console.log('✓ Generated raw-assets/ui_crest.png');

  await generateGroundTexture('bamboo', path.join(RAW_DIR, 'tex_ground_bamboo.png'), 11);
  await generateGroundTexture('maple', path.join(RAW_DIR, 'tex_ground_maple.png'), 22);
  await generateGroundTexture('village', path.join(RAW_DIR, 'tex_ground_village.png'), 33);
  await generateGroundTexture('shrine', path.join(RAW_DIR, 'tex_ground_shrine.png'), 44);
  console.log('✓ Generated 4 seamless biome ground textures');

  console.log(`\n✅ Cohesive HD-2D asset generation complete in ${Math.round(performance.now() - start)}ms.`);
}

main().catch((err) => {
  console.error('❌ Generation failed:', err);
  process.exit(1);
});
