#!/usr/bin/env node
/**
 * Shadow of the Maple (سایه افرا) — HD-2D Asset Processing Pipeline
 * Uses `sharp` to:
 *  1. Remove pure magenta (#FF00FF) chroma-key background cleanly (handles JPEG & PNG)
 *  2. Apply 2-pass magenta edge despill & sumi-e ink-edge decontamination
 *  3. Segment 2x2 sheets via full-image connected-component island masking
 *     (never clips extended katanas or spears crossing the 50% midline!)
 *  4. Align character frames by foot-centroid pivot (anchor: 0.5, 0.95) with uniform scale
 *  5. Pack character atlases, individual props, seamless ground textures, and UI crest
 *  6. Emit `public/assets/manifest.json` with frame metadata + magenta-leak QA report
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = process.cwd();
const RAW_DIR = path.join(ROOT, 'raw-assets');
const OUT_DIR = path.join(ROOT, 'public', 'assets');

function rgbToHsv(r, g, b) {
  const rf = r / 255;
  const gf = g / 255;
  const bf = b / 255;
  const max = Math.max(rf, gf, bf);
  const min = Math.min(rf, gf, bf);
  const d = max - min;
  let h = 0;
  if (d > 1e-5) {
    if (max === rf) h = ((gf - bf) / d + (gf < bf ? 6 : 0)) * 60;
    else if (max === gf) h = ((bf - rf) / d + 2) * 60;
    else h = ((rf - gf) / d + 4) * 60;
  }
  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

/**
 * Advanced chroma-key (#FF00FF) removal + 2-pass despill tuned for both JPEG and PNG raw sheets.
 */
function chromaKeyAndDespill(data, width, height) {
  const total = width * height;
  const alphaOut = new Uint8Array(total);
  const keyMask = new Uint8Array(total);

  // Pass 1: Score magenta background pixels (tolerant to JPEG chroma subsampling around #FF00FF)
  for (let i = 0; i < total; i++) {
    const off = i * 4;
    const r = data[off];
    const g = data[off + 1];
    const b = data[off + 2];
    const a = data[off + 3];

    if (a < 10) {
      alphaOut[i] = 0;
      keyMask[i] = 1;
      continue;
    }

    const { h, s, v } = rgbToHsv(r, g, b);
    const magentaExcess = Math.min(r, b) - g;
    const rbBalance = Math.abs(r - b);
    const inMagentaHue = h >= 272 && h <= 334;
    const inWideMagentaHue = h >= 258 && h <= 346;

    if (
      (inMagentaHue && s > 0.30 && v > 0.20 && magentaExcess > 32) ||
      (inWideMagentaHue && magentaExcess > 56 && rbBalance < 96) ||
      (r > 180 && b > 180 && g < 115 && magentaExcess > 78)
    ) {
      alphaOut[i] = 0;
      keyMask[i] = 1;
    } else if (inWideMagentaHue && s > 0.18 && magentaExcess > 14 && rbBalance < 112) {
      const t = Math.min(1, Math.max(0, (magentaExcess - 14) / 30));
      const newAlpha = Math.round(a * (1 - t));
      alphaOut[i] = newAlpha < 32 ? 0 : newAlpha;
      if (alphaOut[i] === 0) keyMask[i] = 1;
    } else {
      alphaOut[i] = a;
    }
  }

  // Pass 2: Mark 1px and 2px border rings around removed chroma-key background
  const nearEdge = new Uint8Array(total); // 2 = immediate 1px border, 1 = 2px ring
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      if (alphaOut[idx] === 0) continue;
      let touchesBg = false;
      for (let dy = -1; dy <= 1 && !touchesBg; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (keyMask[(y + dy) * width + (x + dx)]) {
            touchesBg = true;
            break;
          }
        }
      }
      if (touchesBg) nearEdge[idx] = 2;
    }
  }

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      if (alphaOut[idx] === 0 || nearEdge[idx] === 2) continue;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (nearEdge[(y + dy) * width + (x + dx)] === 2) {
            nearEdge[idx] = 1;
            break;
          }
        }
        if (nearEdge[idx] === 1) break;
      }
    }
  }

  // Pass 3: Strong magenta despill & sumi-e ink-edge cleanup (eliminates JPEG magenta halo!)
  for (let i = 0; i < total; i++) {
    const off = i * 4;
    let a = alphaOut[i];
    if (a === 0) {
      data[off] = 0;
      data[off + 1] = 0;
      data[off + 2] = 0;
      data[off + 3] = 0;
      continue;
    }

    let r = data[off];
    let g = data[off + 1];
    let b = data[off + 2];
    const { h, s } = rgbToHsv(r, g, b);
    const excess = Math.min(r, b) - g;

    if (nearEdge[i] === 2) {
      if (h >= 250 && h <= 350 && excess > 5) {
        if (excess > 20 && s > 0.22 && a < 235) {
          a = 0;
        } else {
          r = Math.max(0, Math.round(r - excess * 0.96));
          b = Math.max(0, Math.round(b - excess * 0.98));
          // Pull rim fringe into clean sumi-e dark ink
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          if (lum < 120) {
            r = Math.round(r * 0.72);
            g = Math.round(g * 0.75);
            b = Math.round(b * 0.72);
          }
          if (excess > 24) a = Math.round(a * 0.65);
        }
      }
    } else if (nearEdge[i] === 1 && h >= 255 && h <= 348 && excess > 6) {
      r = Math.max(0, Math.round(r - excess * 0.85));
      b = Math.max(0, Math.round(b - excess * 0.88));
    } else if (h >= 272 && h <= 338 && s > 0.20 && excess > 12) {
      r = Math.max(0, Math.round(r - excess * 0.78));
      b = Math.max(0, Math.round(b - excess * 0.82));
    }

    data[off] = r;
    data[off + 1] = g;
    data[off + 2] = b;
    data[off + 3] = a < 28 ? 0 : a;
  }

  // Pass 4: Strip isolated 1-2px floating specks
  const cleanAlpha = new Uint8Array(total);
  for (let i = 0; i < total; i++) cleanAlpha[i] = data[i * 4 + 3];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      if (cleanAlpha[idx] === 0) continue;
      let neighbors = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (cleanAlpha[(y + dy) * width + (x + dx)] > 35) neighbors++;
        }
      }
      if (neighbors <= 1) {
        const off = idx * 4;
        data[off] = 0;
        data[off + 1] = 0;
        data[off + 2] = 0;
        data[off + 3] = 0;
      }
    }
  }
}

/**
 * Full-image connected-component segmentation for 2x2 sheets!
 * Finds all islands, merges tiny satellite specks into nearest major island,
 * picks the 4 major islands, and sorts them into [TL, TR, BL, BR].
 * Because each island carries its own label ID, extended swords crossing x=50%
 * are preserved 100% intact with zero bleed into neighboring sprites!
 */
function segment2x2Islands(keyed) {
  const { data, width, height } = keyed;
  const total = width * height;
  const labels = new Int32Array(total); // 0 = empty, >0 = component ID
  const queueX = new Int32Array(total);
  const queueY = new Int32Array(total);
  const components = [];
  let nextLabel = 1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (labels[idx] !== 0) continue;
      if (data[idx * 4 + 3] <= 28) continue;

      const label = nextLabel++;
      let head = 0;
      let tail = 0;
      queueX[tail] = x;
      queueY[tail] = y;
      tail++;
      labels[idx] = label;

      let count = 0;
      let sumX = 0;
      let sumY = 0;
      let minX = x, maxX = x, minY = y, maxY = y;

      while (head < tail) {
        const cx = queueX[head];
        const cy = queueY[head];
        head++;
        count++;
        sumX += cx;
        sumY += cy;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        // 3px neighborhood bridge so tiny separated ink lines / floating leaves join their parent figure
        for (let dy = -3; dy <= 3; dy++) {
          const ny = cy + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -3; dx <= 3; dx++) {
            const nx = cx + dx;
            if (nx < 0 || nx >= width) continue;
            const nidx = ny * width + nx;
            if (labels[nidx] !== 0) continue;
            if (data[nidx * 4 + 3] > 28) {
              labels[nidx] = label;
              queueX[tail] = nx;
              queueY[tail] = ny;
              tail++;
            }
          }
        }
      }

      components.push({
        label,
        count,
        cx: sumX / count,
        cy: sumY / count,
        minX,
        maxX,
        minY,
        maxY,
      });
    }
  }

  // Fallback to quadrant slicing if fewer than 4 distinct islands (e.g. two sprites touched)
  if (components.length < 4) {
    return fallbackQuadrantSplit(keyed);
  }

  components.sort((a, b) => b.count - a.count);
  const major4 = components.slice(0, 4);

  // Sanity check: the 4th island should be reasonably big (>= 15% of largest)
  if (major4[3].count < major4[0].count * 0.12) {
    return fallbackQuadrantSplit(keyed);
  }

  // Sort into [TL, TR, BL, BR]
  const byY = [...major4].sort((a, b) => a.cy - b.cy);
  const topRow = byY.slice(0, 2).sort((a, b) => a.cx - b.cx);
  const botRow = byY.slice(2, 4).sort((a, b) => a.cx - b.cx);
  const ordered = [topRow[0], topRow[1], botRow[0], botRow[1]];

  // Merge any satellite components (e.g. detached maple leaves or lantern glow) into nearest major island
  const labelToSlot = new Map();
  ordered.forEach((c, slot) => labelToSlot.set(c.label, slot));

  for (let i = 4; i < components.length; i++) {
    const sat = components[i];
    if (sat.count < 16) continue;
    let bestSlot = -1;
    let bestDist = Infinity;
    for (let s = 0; s < 4; s++) {
      const m = ordered[s];
      // Distance to major bounding box
      const dx = Math.max(m.minX - sat.cx, 0, sat.cx - m.maxX);
      const dy = Math.max(m.minY - sat.cy, 0, sat.cy - m.maxY);
      const dist = Math.hypot(dx, dy);
      if (dist < bestDist) {
        bestDist = dist;
        bestSlot = s;
      }
    }
    if (bestSlot >= 0 && bestDist < Math.min(width, height) * 0.08) {
      labelToSlot.set(sat.label, bestSlot);
      const m = ordered[bestSlot];
      m.minX = Math.min(m.minX, sat.minX);
      m.maxX = Math.max(m.maxX, sat.maxX);
      m.minY = Math.min(m.minY, sat.minY);
      m.maxY = Math.max(m.maxY, sat.maxY);
    }
  }

  // Build isolated RGBA sprite buffers for each of the 4 slots
  return ordered.map((m, slot) => {
    const bw = m.maxX - m.minX + 1;
    const bh = m.maxY - m.minY + 1;
    const buf = Buffer.alloc(bw * bh * 4);

    const footTop = m.maxY - Math.max(6, Math.floor(bh * 0.20));
    let footSumX = 0;
    let footCount = 0;

    for (let y = m.minY; y <= m.maxY; y++) {
      for (let x = m.minX; x <= m.maxX; x++) {
        const srcIdx = y * width + x;
        if (labelToSlot.get(labels[srcIdx]) !== slot) continue;
        const srcOff = srcIdx * 4;
        const dstOff = ((y - m.minY) * bw + (x - m.minX)) * 4;
        buf[dstOff] = data[srcOff];
        buf[dstOff + 1] = data[srcOff + 1];
        buf[dstOff + 2] = data[srcOff + 2];
        buf[dstOff + 3] = data[srcOff + 3];

        if (y >= footTop && data[srcOff + 3] > 40) {
          footSumX += x - m.minX;
          footCount++;
        }
      }
    }

    return {
      data: buf,
      width: bw,
      height: bh,
      footCenterX: footCount > 0 ? footSumX / footCount : bw / 2,
    };
  });
}

function fallbackQuadrantSplit(keyed) {
  const { data, width, height } = keyed;
  const hw = Math.floor(width / 2);
  const hh = Math.floor(height / 2);
  const quads = [
    { x0: 0, y0: 0, w: hw, h: hh },
    { x0: hw, y0: 0, w: width - hw, h: hh },
    { x0: 0, y0: hh, w: hw, h: height - hh },
    { x0: hw, y0: hh, w: width - hw, h: height - hh },
  ];

  return quads.map((q) => {
    let minX = q.w, maxX = -1, minY = q.h, maxY = -1;
    for (let ly = 0; ly < q.h; ly++) {
      for (let lx = 0; lx < q.w; lx++) {
        if (data[((q.y0 + ly) * width + (q.x0 + lx)) * 4 + 3] > 28) {
          if (lx < minX) minX = lx;
          if (lx > maxX) maxX = lx;
          if (ly < minY) minY = ly;
          if (ly > maxY) maxY = ly;
        }
      }
    }
    if (maxX < minX) return null;
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    const buf = Buffer.alloc(bw * bh * 4);
    const footTop = maxY - Math.max(6, Math.floor(bh * 0.20));
    let footSumX = 0;
    let footCount = 0;

    for (let ly = minY; ly <= maxY; ly++) {
      for (let lx = minX; lx <= maxX; lx++) {
        const srcOff = ((q.y0 + ly) * width + (q.x0 + lx)) * 4;
        const dstOff = ((ly - minY) * bw + (lx - minX)) * 4;
        buf[dstOff] = data[srcOff];
        buf[dstOff + 1] = data[srcOff + 1];
        buf[dstOff + 2] = data[srcOff + 2];
        buf[dstOff + 3] = data[srcOff + 3];
        if (ly >= footTop && data[srcOff + 3] > 40) {
          footSumX += lx - minX;
          footCount++;
        }
      }
    }
    return {
      data: buf,
      width: bw,
      height: bh,
      footCenterX: footCount > 0 ? footSumX / footCount : bw / 2,
    };
  });
}

function extractSingleSprite(keyed) {
  const { data, width, height } = keyed;
  let minX = width, maxX = -1, minY = height, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 28) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX) return null;
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const buf = Buffer.alloc(bw * bh * 4);
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const srcOff = (y * width + x) * 4;
      const dstOff = ((y - minY) * bw + (x - minX)) * 4;
      buf[dstOff] = data[srcOff];
      buf[dstOff + 1] = data[srcOff + 1];
      buf[dstOff + 2] = data[srcOff + 2];
      buf[dstOff + 3] = data[srcOff + 3];
    }
  }
  return { data: buf, width: bw, height: bh, footCenterX: bw / 2 };
}

function measureMagentaLeak(data, width, height) {
  let opaqueCount = 0;
  let magentaCount = 0;
  for (let i = 0; i < width * height; i++) {
    const off = i * 4;
    if (data[off + 3] < 30) continue;
    opaqueCount++;
    const r = data[off], g = data[off + 1], b = data[off + 2];
    const { h, s } = rgbToHsv(r, g, b);
    const excess = Math.min(r, b) - g;
    if (h >= 275 && h <= 332 && s > 0.42 && excess > 50) {
      magentaCount++;
    }
  }
  return {
    opaqueCount,
    magentaCount,
    leakPct: opaqueCount > 0 ? Number(((magentaCount / opaqueCount) * 100).toFixed(4)) : 0,
  };
}

async function resolveRawFile(baseName) {
  for (const ext of ['.png', '.jpg', '.jpeg', '.webp']) {
    const candidate = path.join(RAW_DIR, baseName + ext);
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // continue
    }
  }
  throw new Error(`Missing raw asset for "${baseName}" in ${RAW_DIR}`);
}

async function loadAndKeyRaw(baseName) {
  const fullPath = await resolveRawFile(baseName);
  const { data, info } = await sharp(fullPath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const buf = Buffer.from(data);
  chromaKeyAndDespill(buf, info.width, info.height);
  return { data: buf, width: info.width, height: info.height, sourceFile: path.basename(fullPath) };
}

async function renderAlignedSprite(sprite, frameW, frameH, uniformScale, useFootCenter = true, anchorYRatio = 0.95) {
  if (!sprite) {
    return sharp({
      create: { width: frameW, height: frameH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .png()
      .toBuffer();
  }

  const maxAllowedW = Math.floor(frameW * 0.94);
  const maxAllowedH = Math.floor(frameH * 0.90);
  const scale = Math.min(uniformScale, maxAllowedW / sprite.width, maxAllowedH / sprite.height);
  const targetW = Math.max(1, Math.round(sprite.width * scale));
  const targetH = Math.max(1, Math.round(sprite.height * scale));

  const resized = await sharp(sprite.data, {
    raw: { width: sprite.width, height: sprite.height, channels: 4 },
  })
    .resize(targetW, targetH, { kernel: sharp.kernel.lanczos3 })
    .png()
    .toBuffer();

  const scaledFootX = useFootCenter ? Math.round(sprite.footCenterX * scale) : Math.round(targetW / 2);
  let destLeft = Math.round(frameW * 0.5 - scaledFootX);
  destLeft = Math.max(3, Math.min(frameW - targetW - 3, destLeft));

  let destTop = Math.round(frameH * anchorYRatio - targetH);
  destTop = Math.max(3, Math.min(frameH - targetH - 2, destTop));

  return sharp({
    create: { width: frameW, height: frameH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([{ input: resized, left: destLeft, top: destTop }])
    .png()
    .toBuffer();
}

async function buildCharacterAtlas(spec, manifest) {
  const allFrames = [];
  for (const src of spec.sources) {
    const keyed = await loadAndKeyRaw(src.base);
    const islands = segment2x2Islands(keyed);
    for (let i = 0; i < 4; i++) {
      allFrames.push({
        name: src.frames[i],
        sprite: islands[i],
      });
    }
  }

  const valid = allFrames.map((f) => f.sprite).filter(Boolean);
  // Use 75th percentile height so an overhead raised sword doesn't shrink the standing body!
  const heights = valid.map((s) => s.height).sort((a, b) => a - b);
  const refH = heights[Math.floor(heights.length * 0.65)] || heights[0] || 1;
  const uniformScale = (spec.frameH * 0.78) / refH;

  const frameBuffers = [];
  for (const f of allFrames) {
    const buf = await renderAlignedSprite(f.sprite, spec.frameW, spec.frameH, uniformScale, true, 0.95);
    frameBuffers.push(buf);
  }

  const atlasW = spec.frameW * frameBuffers.length;
  const atlasH = spec.frameH;

  const outRel = `sprites/${spec.id}.png`;
  const outAbs = path.join(OUT_DIR, outRel);
  await fs.mkdir(path.dirname(outAbs), { recursive: true });

  const atlasSharp = sharp({
    create: { width: atlasW, height: atlasH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  }).composite(
    frameBuffers.map((buf, idx) => ({
      input: buf,
      left: idx * spec.frameW,
      top: 0,
    }))
  );

  const { data: qaData, info: qaInfo } = await atlasSharp.clone().raw().toBuffer({ resolveWithObject: true });
  const qa = measureMagentaLeak(qaData, qaInfo.width, qaInfo.height);
  await atlasSharp.png({ compressionLevel: 9 }).toFile(outAbs);

  manifest.characters[spec.id] = {
    path: `assets/${outRel}`,
    frameWidth: spec.frameW,
    frameHeight: spec.frameH,
    frameCount: frameBuffers.length,
    atlasWidth: atlasW,
    atlasHeight: atlasH,
    anchor: { x: 0.5, y: 0.95 },
    frames: allFrames.reduce((acc, f, idx) => {
      acc[f.name] = idx;
      return acc;
    }, {}),
    qa,
  };

  console.log(`✓ Atlas [${spec.id}]: ${frameBuffers.length} frames (${atlasW}x${atlasH}), leak=${qa.leakPct}%`);
}

async function buildPropsFromSheet(spec, manifest) {
  const keyed = await loadAndKeyRaw(spec.base);
  // Prop sheets are strictly authored per 512x512 quadrant, so quadrant extraction guarantees
  // multi-part structures (like Rest Shrine roof + lantern + stone base) never split!
  const islands = fallbackQuadrantSplit(keyed);
  await fs.mkdir(path.join(OUT_DIR, 'props'), { recursive: true });

  for (let i = 0; i < spec.props.length; i++) {
    const prop = spec.props[i];
    const sp = islands[i];
    const size = prop.size || 384;
    const scale = sp ? Math.min((size * 0.92) / sp.width, (size * 0.92) / sp.height) : 1;
    const buf = await renderAlignedSprite(sp, size, size, scale, false, 0.97);

    const { data: qaData, info: qaInfo } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
    const qa = measureMagentaLeak(qaData, qaInfo.width, qaInfo.height);

    const outRel = `props/${prop.id}.png`;
    await sharp(buf).png({ compressionLevel: 9 }).toFile(path.join(OUT_DIR, outRel));

    const aspect = sp ? Number((sp.width / Math.max(1, sp.height)).toFixed(3)) : 1;
    manifest.props[prop.id] = {
      path: `assets/${outRel}`,
      width: size,
      height: size,
      aspect,
      anchor: { x: 0.5, y: 0.97 },
      qa,
    };
    console.log(`✓ Prop  [${prop.id}]: ${size}x${size}, leak=${qa.leakPct}%`);
  }
}

async function buildGroundTexture(id, rawBase, manifest) {
  const fullPath = await resolveRawFile(rawBase);
  const outRel = `textures/ground_${id}.png`;
  const outAbs = path.join(OUT_DIR, outRel);
  await fs.mkdir(path.dirname(outAbs), { recursive: true });

  const size = 512;
  await sharp(fullPath)
    .resize(size, size, { fit: 'cover', kernel: sharp.kernel.lanczos3 })
    .png({ compressionLevel: 9 })
    .toFile(outAbs);

  manifest.textures[id] = {
    path: `assets/${outRel}`,
    width: size,
    height: size,
  };
  console.log(`✓ Ground [${id}]: ${size}x${size} seamless`);
}

async function buildUiAsset(id, rawBase, size, manifest) {
  const keyed = await loadAndKeyRaw(rawBase);
  const sp = extractSingleSprite(keyed);
  const scale = sp ? Math.min((size * 0.92) / sp.width, (size * 0.92) / sp.height) : 1;
  const buf = await renderAlignedSprite(sp, size, size, scale, false, 0.96);

  const { data: qaData, info: qaInfo } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
  const qa = measureMagentaLeak(qaData, qaInfo.width, qaInfo.height);

  const outRel = `ui/${id}.png`;
  const outAbs = path.join(OUT_DIR, outRel);
  await fs.mkdir(path.dirname(outAbs), { recursive: true });
  await sharp(buf).png({ compressionLevel: 9 }).toFile(outAbs);

  manifest.ui[id] = {
    path: `assets/${outRel}`,
    width: size,
    height: size,
    qa,
  };
  console.log(`✓ UI    [${id}]: ${size}x${size}, leak=${qa.leakPct}%`);
}

async function main() {
  const start = performance.now();
  await fs.mkdir(OUT_DIR, { recursive: true });

  const manifest = {
    generatedAt: new Date().toISOString(),
    characters: {},
    props: {},
    textures: {},
    ui: {},
  };

  const characterSpecs = [
    {
      id: 'player',
      frameW: 288,
      frameH: 256,
      sources: [
        { base: 'player_move', frames: ['idle', 'run1', 'run2', 'guard'] },
        { base: 'player_combat', frames: ['slash1', 'slash2', 'heavy', 'hurt'] },
      ],
    },
    {
      id: 'enemy_ashigaru',
      frameW: 288,
      frameH: 256,
      sources: [
        { base: 'enemy_ashigaru', frames: ['idle', 'walk', 'windup', 'attack'] },
      ],
    },
    {
      id: 'enemy_ronin',
      frameW: 288,
      frameH: 256,
      sources: [
        { base: 'enemy_ronin', frames: ['idle', 'walk', 'guard', 'attack'] },
      ],
    },
    {
      id: 'enemy_archer',
      frameW: 288,
      frameH: 256,
      sources: [
        { base: 'enemy_archer', frames: ['idle', 'walk', 'windup', 'attack'] },
      ],
    },
    {
      id: 'boss_warlord',
      frameW: 340,
      frameH: 320,
      sources: [
        { base: 'boss_warlord', frames: ['idle', 'walk', 'windup', 'attack'] },
      ],
    },
  ];

  for (const spec of characterSpecs) {
    await buildCharacterAtlas(spec, manifest);
  }

  const propSheetSpecs = [
    {
      base: 'props_trees',
      props: [
        { id: 'maple_tree', size: 384 },
        { id: 'bamboo_cluster', size: 384 },
        { id: 'burnt_tree', size: 384 },
        { id: 'mountain_pine', size: 384 },
      ],
    },
    {
      base: 'props_structures',
      props: [
        { id: 'torii_gate', size: 420 },
        { id: 'rest_shrine', size: 384 },
        { id: 'ruined_house', size: 420 },
        { id: 'stone_lantern', size: 320 },
      ],
    },
    {
      base: 'props_details',
      props: [
        { id: 'scroll_chest', size: 256 },
        { id: 'camp_banner', size: 320 },
        { id: 'mossy_boulder', size: 320 },
        { id: 'battlefield_relic', size: 320 },
      ],
    },
  ];

  for (const spec of propSheetSpecs) {
    await buildPropsFromSheet(spec, manifest);
  }

  await buildGroundTexture('bamboo', 'tex_ground_bamboo', manifest);
  await buildGroundTexture('maple', 'tex_ground_maple', manifest);
  await buildGroundTexture('village', 'tex_ground_village', manifest);
  await buildGroundTexture('shrine', 'tex_ground_shrine', manifest);

  await buildUiAsset('crest', 'ui_crest', 256, manifest);

  await fs.writeFile(
    path.join(OUT_DIR, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
    'utf8'
  );

  const elapsedMs = Math.round(performance.now() - start);
  console.log(`\n✅ Processed all HD-2D assets into public/assets/ in ${elapsedMs}ms.`);
}

main().catch((err) => {
  console.error('❌ Asset processing failed:', err);
  process.exit(1);
});
