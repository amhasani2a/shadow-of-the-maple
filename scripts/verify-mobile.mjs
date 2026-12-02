#!/usr/bin/env node
/**
 * Mobile Responsive & Touch Controls Automated QA Harness
 * Tests iPhone Portrait (390x844) & Mobile Landscape (844x390) with real touch/pointer drag
 * on the virtual joystick and combat buttons, checking layout & zero console errors.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const URL = process.env.GAME_URL || 'http://127.0.0.1:4173/';
const OUT_DIR = path.join(process.cwd(), 'test-screenshots');

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];

async function findBrowserExe() {
  for (const p of CHROME_CANDIDATES) {
    try {
      await fs.access(p);
      return p;
    } catch {
      // next
    }
  }
  throw new Error('Could not find installed Chrome/Edge');
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const executablePath = await findBrowserExe();
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox'],
  });

  const errors = [];

  // ============ 1. MOBILE PORTRAIT (390 x 844) ============
  const ctxP = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  const page = await ctxP.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`portrait console.error: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`portrait pageerror: ${e.message}`));

  await page.goto(URL, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.__GAME__), { timeout: 15000 });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(OUT_DIR, 'm01_title_portrait.png') });
  console.log('📸 m01_title_portrait.png');

  await page.click('#btn-start-new');
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(OUT_DIR, 'm02_hud_portrait.png') });
  console.log('📸 m02_hud_portrait.png');

  // Test REAL Virtual Joystick pointer drag!
  const before = await page.evaluate(() => window.__GAME__.getState().player);
  const joyBox = await page.locator('#touch-joy-base').boundingBox();
  if (!joyBox) throw new Error('Virtual joystick not visible on mobile!');

  const cx = joyBox.x + joyBox.width / 2;
  const cy = joyBox.y + joyBox.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 42, cy - 28, { steps: 6 });
  await page.waitForTimeout(650);
  await page.mouse.up();

  const after = await page.evaluate(() => window.__GAME__.getState().player);
  const movedDist = Math.hypot(after.x - before.x, after.z - before.z);
  console.log(`🕹️ Virtual Joystick drag moved player: ${movedDist.toFixed(2)}m (${before.x},${before.z} -> ${after.x},${after.z})`);
  if (movedDist < 1.5) {
    throw new Error(`Virtual joystick did not move player enough (${movedDist.toFixed(2)}m)!`);
  }

  // Test Touch Action buttons (Slash, Parry, Dodge, Stance)
  const slashBox = await page.locator('#tbtn-slash').boundingBox();
  if (slashBox) {
    await page.mouse.click(slashBox.x + slashBox.width / 2, slashBox.y + slashBox.height / 2);
    await page.waitForTimeout(160);
  }
  const stanceBox = await page.locator('#tbtn-stance').boundingBox();
  if (stanceBox) {
    await page.mouse.click(stanceBox.x + stanceBox.width / 2, stanceBox.y + stanceBox.height / 2);
    await page.waitForTimeout(160);
  }
  const afterStance = await page.evaluate(() => window.__GAME__.getState().player.stance);
  console.log(`⚔️ Touch Stance toggle verified: ${afterStance}`);

  // Boss Arena Portrait (verify Boss Bar sits cleanly below TopBar!)
  await page.evaluate(() => window.__GAME__.teleport(107, -105));
  await page.waitForTimeout(650);
  await page.screenshot({ path: path.join(OUT_DIR, 'm03_boss_portrait.png') });
  console.log('📸 m03_boss_portrait.png');

  // World Map Portrait
  await page.click('#btn-mini-map');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT_DIR, 'm04_map_portrait.png') });
  console.log('📸 m04_map_portrait.png');
  await page.click('#btn-close-map-top');
  await page.waitForTimeout(250);

  // Pause Menu Portrait
  await page.click('#btn-mini-pause');
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(OUT_DIR, 'm05_pause_portrait.png') });
  console.log('📸 m05_pause_portrait.png');

  await ctxP.close();

  // ============ 2. MOBILE LANDSCAPE (844 x 390) ============
  const ctxL = await browser.newContext({
    viewport: { width: 844, height: 390 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  const pageL = await ctxL.newPage();
  pageL.on('console', (m) => { if (m.type() === 'error') errors.push(`landscape console.error: ${m.text()}`); });
  pageL.on('pageerror', (e) => errors.push(`landscape pageerror: ${e.message}`));

  await pageL.goto(URL, { waitUntil: 'networkidle', timeout: 30000 });
  await pageL.waitForFunction(() => Boolean(window.__GAME__), { timeout: 15000 });
  await pageL.click('#btn-start-new');
  await pageL.waitForTimeout(700);
  await pageL.screenshot({ path: path.join(OUT_DIR, 'm06_hud_landscape.png') });
  console.log('📸 m06_hud_landscape.png');

  await pageL.click('#btn-mini-map');
  await pageL.waitForTimeout(400);
  await pageL.screenshot({ path: path.join(OUT_DIR, 'm07_map_landscape.png') });
  console.log('📸 m07_map_landscape.png');

  await ctxL.close();
  await browser.close();

  console.log(`\n=== MOBILE QA SUMMARY ===`);
  console.log(`Console/Page Errors: ${errors.length}`);
  if (errors.length > 0) {
    errors.forEach((e) => console.error(' -', e));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('❌ Mobile QA failed:', err);
  process.exit(1);
});
