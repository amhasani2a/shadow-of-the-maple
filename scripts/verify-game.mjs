#!/usr/bin/env node
/**
 * Automated Visual, Gameplay, Console & FPS Verification Harness
 * Connects `playwright-core` to the already-installed system Chrome (zero binary download).
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const URL = process.env.GAME_URL || 'http://127.0.0.1:4173/';
const OUT_DIR = path.join(process.cwd(), 'test-screenshots');

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

async function findBrowserExe() {
  for (const p of CHROME_CANDIDATES) {
    try {
      await fs.access(p);
      return p;
    } catch {
      // continue
    }
  }
  throw new Error('Could not locate installed Chrome/Edge executable.');
}

async function analyzeScreenshot(filePath) {
  const { data, info } = await sharp(filePath).raw().toBuffer({ resolveWithObject: true });
  const total = info.width * info.height;
  let sumLum = 0;
  let magentaPixels = 0;

  for (let i = 0; i < total; i++) {
    const off = i * info.channels;
    const r = data[off], g = data[off + 1], b = data[off + 2];
    sumLum += 0.299 * r + 0.587 * g + 0.114 * b;
    // Detect any stray bright chroma-key magenta pixels (#FF00FF leak!)
    if (r > 200 && b > 200 && g < 70 && Math.abs(r - b) < 45) {
      magentaPixels++;
    }
  }

  return {
    meanLum: Number((sumLum / total).toFixed(1)),
    magentaPixels,
  };
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const executablePath = await findBrowserExe();
  console.log(`Using system browser: ${executablePath}`);

  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: [
      '--use-gl=angle',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
    ],
  });

  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  const failedUrls = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) {
      failedUrls.push(`${res.status()} ${res.url()}`);
    }
  });

  await page.goto(URL, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.__GAME__), { timeout: 15000 });
  await page.waitForTimeout(1000);

  // 1. Title Screen
  const shots = [];
  const snap = async (name) => {
    const p = path.join(OUT_DIR, name);
    await page.screenshot({ path: p });
    const qa = await analyzeScreenshot(p);
    shots.push({ name, ...qa });
    console.log(`📸 ${name} — meanLum=${qa.meanLum}, magentaLeakPx=${qa.magentaPixels}`);
  };

  await snap('01_title_screen.png');

  // 2. Enter Gameplay (Bamboo Grove)
  await page.click('#btn-start-new');
  await page.waitForTimeout(900);
  await snap('02_gameplay_bamboo.png');

  // 3. Test Lock-On, Kunai, Movement, Attack Combo, Guard/Parry, Dodge, Stance Switch near first Ashigaru!
  await page.evaluate(() => window.__GAME__.teleport(-47.5, 44));
  await page.waitForTimeout(450);
  await page.keyboard.press('KeyQ'); // Lock-On!
  await page.waitForTimeout(160);
  await page.keyboard.press('KeyG'); // Throw Shinobi Kunai!
  await page.waitForTimeout(180);

  // Move right/up toward enemy & slash
  await page.keyboard.down('KeyD');
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(360);
  await page.keyboard.up('KeyD');
  await page.keyboard.up('KeyW');

  await page.keyboard.press('KeyJ');
  await page.waitForTimeout(140);
  await snap('03_combat_action.png');

  // Exercise full combat inputs (combo, heavy, parry, dodge, stance)
  await page.keyboard.press('KeyJ');
  await page.waitForTimeout(180);
  await page.keyboard.press('KeyK');
  await page.waitForTimeout(260);
  await page.keyboard.press('KeyL');
  await page.waitForTimeout(160);
  await page.keyboard.press('Space');
  await page.waitForTimeout(260);
  await page.keyboard.press('Tab');
  await page.waitForTimeout(200);

  // Measure live FPS over 1.2s of active rendering
  const stateStart = await page.evaluate(() => window.__GAME__.getState());
  await page.waitForTimeout(1200);
  const stateEnd = await page.evaluate(() => window.__GAME__.getState());
  const measuredFps = Math.round((stateEnd.frames - stateStart.frames) / 1.2);

  // 4. Crimson Maple Battlefield
  await page.evaluate(() => window.__GAME__.teleport(-68, -72));
  await page.waitForTimeout(650);
  await snap('04_biome_maple.png');

  // 5. War-Torn Village & Enemy Camp (3D Minka Cottages!)
  await page.evaluate(() => window.__GAME__.teleport(78, 38));
  await page.waitForTimeout(650);
  await snap('05_biome_village.png');

  // 6. Previously Misplaced Maple-Shrine Bridge (now centered at x=12.90, z=-64 over the river!)
  await page.evaluate(() => window.__GAME__.teleport(12.9, -64));
  await page.waitForTimeout(650);
  await snap('08_bridge_maple_shrine.png');

  // 7. World Map (accurate meandering curved river!) + English Bilingual Switch
  await page.keyboard.press('KeyM');
  await page.waitForTimeout(450);
  await page.evaluate(() => window.__GAME__.toggleLang());
  await page.waitForTimeout(450);
  await snap('07_world_map_en.png');
  await page.keyboard.press('KeyM');
  await page.waitForTimeout(250);

  // 8. Mountain Shrine & Warlord Boss Keep Arena (3D Lord Kurogane!)
  await page.evaluate(() => window.__GAME__.teleport(107, -105));
  await page.waitForTimeout(650);
  await snap('06_boss_arena.png');

  // 9. Cinematic Execution Kanji Stamp preview
  await page.evaluate(() => window.__GAME__.triggerExecutionTest());
  await page.waitForTimeout(180);
  await snap('09_execution_cinema.png');

  await browser.close();

  console.log('\n=== VERIFICATION SUMMARY ===');
  console.log(`Reported Loop FPS: ${stateEnd.fps} | Measured 1.2s FPS: ${measuredFps}`);
  console.log(`Active Chunks: ${stateEnd.activeChunks} | SpatialHash Obstacles: ${stateEnd.obstacles}`);
  console.log(`Player Stance after Tab: ${stateEnd.player.stance} | Alive Enemies: ${stateEnd.aliveEnemies}`);
  console.log(`Console/Page Errors: ${errors.length}`);
  if (failedUrls.length > 0) {
    console.error('Failed HTTP URLs:');
    for (const u of failedUrls) console.error('  -', u);
  }
  if (errors.length > 0) {
    for (const e of errors) console.error('  -', e);
    process.exitCode = 1;
  }

  const totalMagenta = shots.reduce((s, x) => s + x.magentaPixels, 0);
  console.log(`Total Magenta Leak Pixels across 7 views: ${totalMagenta}`);
  if (totalMagenta > 50) {
    console.error('❌ Detected magenta chroma-key leak!');
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});
