// Opens a page in the installed Chrome, headless, with a real GPU-less WebGL2, and reports every console error.
import { chromium } from 'playwright-core';
import { serve } from './serve.mjs';
export const SIZES = { desktop: { width: 1440, height: 900 }, laptop: { width: 1280, height: 720 }, phone: { width: 390, height: 844 } };
export async function open(route = '', { size = 'desktop', slow = 0, reduced = false, pages = false } = {}) {
  const server = await serve(0, { pages }), browser = await chromium.launch({ channel: 'chrome', headless: true, args: [process.env.GPU ? '--use-angle=d3d11' : '--enable-unsafe-swiftshader'] });
  const phone = size === 'phone';
  const context = await browser.newContext({ viewport: SIZES[size] || size, deviceScaleFactor: phone ? 3 : 1, isMobile: phone, hasTouch: phone, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  const page = await context.newPage(), errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.stack || e.message));
  if (slow) { const c = await context.newCDPSession(page); await c.send('Emulation.setCPUThrottlingRate', { rate: slow }); }
  await page.goto(server.url + route);
  return { page, context, errors, url: server.url, close: async () => { await browser.close(); server.close(); } };
}
