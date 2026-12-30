import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import lighthouse from 'lighthouse';
import desktop from 'lighthouse/core/config/desktop-config.js';
import { launch } from 'chrome-launcher';
import { presets, routes, themes, routeName, withBrowser, withPreview } from './preview.mjs';
import config from '../site.config.mjs';

const { values } = parseArgs({
  options: {
    only: { type: 'string' },
    route: { type: 'string', default: '/' },
    preset: { type: 'string', default: 'desktop' },
  },
});
const { route, preset } = values;
assert.ok([...routes, '/lab/lake/'].includes(route), 'Unknown route');
assert.ok(Object.hasOwn(presets, preset), 'Choose desktop or mobile');
const parts = values.only ? [values.only] : ['axe', 'layout', 'scripts'];
assert.ok(
  parts.every((p) => ['axe', 'layout', 'scripts', 'lighthouse'].includes(p)),
  'Unknown audit',
);
await mkdir('reports', { recursive: true });
const name = routeName(route) + '-' + preset;
async function report(type, value) {
  await writeFile('reports/' + type + '-' + name + '.json', JSON.stringify(value, null, 2) + '\n');
}
async function assertMotion(page, label, pressed, playing, systemReduces = false) {
  const button = page.getByRole('button', { name: label, exact: true });
  await button.waitFor();
  assert.ok(await button.locator(pressed ? '.play-mark' : '.pause-mark').isVisible());
  assert.equal(await button.locator(pressed ? '.pause-mark' : '.play-mark').isVisible(), false);
  assert.equal(await button.getAttribute('title'), label);
  assert.equal(await page.locator('html').getAttribute('data-still'), pressed || systemReduces ? '' : null);
  await page.getByRole('button', { name: playing ? 'Pause film' : 'Play film', exact: true }).waitFor();
  await page.locator('#film[data-tier="stills"]').waitFor();
  const input = page.locator('#film-time');
  const start = await input.inputValue();
  if (playing) {
    await page.waitForFunction((value) => document.querySelector('#film-time').value !== value, start);
  } else {
    await page.waitForTimeout(150);
    assert.equal(await input.inputValue(), start);
  }
}

if (parts.includes('lighthouse')) {
  assert.notEqual(route, '/404', 'Choose an indexable route');
  await withPreview(async (origin) => {
    const chrome = await launch({
      chromePath: chromium.executablePath(),
      chromeFlags: ['--headless','--use-angle=swiftshader','--enable-unsafe-swiftshader', '--disable-dev-shm-usage', '--no-sandbox'],
    });
    try {
      const gates = { performance: 90, accessibility: 95, 'best-practices': 95, seo: 95 };
      const { lhr } = await lighthouse(
        origin + route,
        {
          port: chrome.port,
          hostname: '127.0.0.1',
          logLevel: 'error',
          onlyCategories: Object.keys(gates),
          output: 'json',
        },
        preset === 'desktop' ? desktop : undefined,
      );
      await report('lighthouse', lhr);
      assert.ok(!lhr.runtimeError, lhr.runtimeError?.message);
      const scores = Object.fromEntries(
        Object.keys(gates).map((k) => [k, Math.round(100 * lhr.categories[k].score)]),
      );
      console.log(name, scores);
      if (route.startsWith('/lab/')) {
        const cls = lhr.audits['cumulative-layout-shift'].numericValue;
        assert.ok(cls <= 0.1, name + ' cumulative layout shift: ' + cls);
      }
      for (const k of Object.keys(gates)) assert.ok(scores[k] >= gates[k], k + ' below target');
    } finally {
      chrome.kill();
    }
  });
} else
  await withBrowser(
    async (origin, browser) => {
      for (const theme of themes) {
        const ctx = await browser.newContext({ viewport: presets[preset], colorScheme: theme });
        try {
          const page = await ctx.newPage(),
            errors = [];
          page.on('pageerror', (e) => errors.push(e.message));
          page.on('console', (m) => {
            if (m.type() === 'error' && !m.text().includes('404 (Not Found)'))
              errors.push(m.text());
          });
          page.on('response', (r) => {
            if (r.status() >= 400 && !(route === '/404' && r.request().isNavigationRequest()))
              errors.push(r.status() + ' ' + r.url());
          });
          await page.addInitScript(() =>
            document.addEventListener('securitypolicyviolation', (e) =>
              console.error(e.violatedDirective + ' ' + e.blockedURI),
            ),
          );
          const response = await page.goto(origin + route);
          if (route !== '/404') assert.equal(response.status(), 200);
          assert.match(response.headers()['content-security-policy'] ?? '', /script-src 'self'/);
          await page.locator('main h1').waitFor();
          await page.evaluate(() => document.fonts.ready);
          if (parts.includes('axe')) {
            const axe = () => new AxeBuilder({ page })
              .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']);
            const { violations } = await axe().analyze();
            if (violations.length) await report('axe-' + theme, violations);
            assert.deepEqual(
              violations.map((v) => v.id),
              [],
              name + ' ' + theme,
            );
            if (route === '/' && preset === 'mobile') {
              const summary = page.locator('.profile summary').first();
              await summary.scrollIntoViewIfNeeded();
              assert.ok((await summary.boundingBox()).height >= 24, 'Profile disclosure target');
              const review = page.locator('#source-review');
              for (const position of ['start', 'center', 'end']) {
                await review.evaluate((section, block) => section.scrollIntoView({ block, behavior: 'instant' }), position);
                const { violations } = await axe().include('#source-review').analyze();
                if (violations.length) await report('axe-' + theme, violations);
                assert.deepEqual(violations.map(v => v.id), [], name + ' ' + theme + ' source review ' + position);
              }
              await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
            }
          }
          if (route === '/facts/' && parts.includes('layout')) {
            const cold = await browser.newPage({ viewport: presets[preset], colorScheme: theme });
            try {
              await cold.goto(origin + route, { waitUntil: 'domcontentloaded' });
              await cold.keyboard.press('End');
              await cold.waitForFunction(() => scrollY > 0);
              // Let the browser finish the key scroll and any layout it triggers.
              await cold.evaluate(() => new Promise(resolve => {
                document.addEventListener('scrollend', resolve, { once: true });
                setTimeout(resolve, 250);
              }));
              await cold.evaluate(() => document.fonts.ready);
              const gap = await cold.evaluate(() => document.querySelector('footer').getBoundingClientRect().bottom - innerHeight);
              assert.ok(Math.abs(gap) <= 2, 'First End left a footer gap of ' + gap + ' px');
            } finally {
              await cold.close();
            }
          }
          if (parts.includes('layout'))
            for (const [width, height] of preset === 'desktop'
              ? [
                  [768, 900],
                  [1280, 600],
                ]
              : [
                  [320, 695],
                  [375, 844],
                  [667, 375],
                ]) {
              await page.setViewportSize({ width, height });
              if (route === '/') {
                const geometry = await page.evaluate(() => {
                  const bounds = (selector) =>
                    document.querySelector(selector).getBoundingClientRect();
                  const screen = bounds('.film-art'),
                    copy = bounds('.film-copy'),
                    controls = bounds('.transport');
                  return {
                    fills:
                      screen.width === innerWidth &&
                      screen.height === innerHeight &&
                      screen.left === 0,
                    fits: copy.top >= bounds('.mast').bottom - 1 && copy.bottom <= controls.top + 1,
                    targets: [
                      ...document.querySelectorAll('.transport :is(button,input,a,summary)'),
                    ].filter(el=>el.checkVisibility()).every((el) => {
                      const r = el.getBoundingClientRect();
                      return r.width >= 44 && r.height >= 44;
                    }),
                  };
                });
                assert.deepEqual(
                  geometry,
                  { fills: true, fits: true, targets: true },
                  width + ' × ' + height,
                );
              }
              if (route === '/facts/') {
                const cells = await page.locator('#fact-1 > *').evaluateAll(nodes =>
                  nodes.map(el => ({ y: el.getBoundingClientRect().top, w: el.getBoundingClientRect().width })));
                if (width <= 600) {
                  assert.ok(cells[0].y < cells[1].y && cells[1].y < cells[2].y);
                  assert.ok(cells.every(cell => cell.w === cells[0].w));
                } else assert.ok(cells.every(cell => cell.y === cells[0].y));
              }
              if (route === '/about/') {
                const image = page.locator('.about-relief img');
                await image.scrollIntoViewIfNeeded();
                assert.ok(await image.evaluate(async img => { await img.decode(); return img.naturalWidth > 0; }));
                if (width >= 1120) {
                  const copy = await page.locator('.about-copy').boundingBox();
                  const figure = await page.locator('.about-relief').boundingBox();
                  assert.ok(figure.x >= copy.x + copy.width);
                }
              }
              assert.ok(
                await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
                route + ' overflows at ' + width,
              );
            }
          if (parts.includes('scripts')) {
            await page.locator('#theme-toggle').click();
            assert.ok(await page.locator('html').getAttribute('data-theme'));
            if (route === '/') {
              await page.evaluate((key) => localStorage.removeItem(key), config.slug + '-theme');
              await page.addInitScript(() => {
                window.addEventListener('pageshow', (event) => {
                  document.documentElement.toggleAttribute('data-restored', event.persisted);
                });
              });
              const on = 'Pause page motion and film';
              const paused = 'Resume page motion and film';
              const motion = page.locator('#still-toggle');
              for (const width of [320, 390]) {
                await page.setViewportSize({ width, height: 695 });
                await page.goto(origin + '/?film=stills');
                await motion.waitFor();
                const box = await motion.boundingBox();
                assert.ok(box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= width);
                const theme = page.locator('#theme-toggle');
                await theme.focus();
                await page.keyboard.press('Tab');
                assert.ok(await motion.evaluate((button) => {
                  const style = getComputedStyle(button);
                  return button === document.activeElement && button.matches(':focus-visible') &&
                    style.outlineStyle === 'solid' && parseFloat(style.outlineWidth) >= 2 &&
                    style.borderRadius === '50%';
                }));
                await page.keyboard.press('Space');
                await assertMotion(page, paused, true, false);
                await page.keyboard.press('Enter');
                await assertMotion(page, on, false, true);
              }
              for (const reducedMotion of ['no-preference', 'reduce']) {
                await page.emulateMedia({ reducedMotion });
                await page.goto(origin + '/?film=stills');
                const systemReduces = reducedMotion === 'reduce';
                await assertMotion(page, on, false, true, systemReduces);
                await motion.click();
                await assertMotion(page, paused, true, false);
                await page.getByRole('button', { name: 'Play film', exact: true }).click();
                await assertMotion(page, paused, true, true, systemReduces);
                assert.equal(await page.evaluate(key => localStorage.getItem(key), config.slug + '-still'), '1');
                await page.reload();
                await assertMotion(page, paused, true, false);
                await page.goto(origin + '/about/');
                await page.goBack({ waitUntil: 'commit' });
                await assertMotion(page, paused, true, false);
                await motion.click();
                await assertMotion(page, on, false, true, systemReduces);
                await page.goto(origin + '/about/');
                await motion.click();
                await page.goBack({ waitUntil: 'commit' });
                await page.locator('html[data-restored]').waitFor();
                await assertMotion(page, paused, true, false);
                await motion.click();
                await assertMotion(page, on, false, true, systemReduces);
              }
              await page.evaluate((key) => localStorage.removeItem(key), config.slug + '-still');
              await page.reload();
              await assertMotion(page, on, false, true, true);
              await page.getByRole('button', { name: 'Pause film' }).click();
              await assertMotion(page, on, false, false, true);
              const summary = page.locator('.transcript summary');
              const screenHeight = await page.locator('#film').evaluate((el) => el.offsetHeight);
              await summary.focus();
              await page.keyboard.press('Enter');
              assert.ok(await page.locator('.transcript[open] .reading').isVisible());
              assert.equal(
                await page.locator('#film').evaluate((el) => el.offsetHeight),
                screenHeight,
              );
              await page.keyboard.press('Escape');
              assert.equal(await page.locator('.transcript[open]').count(), 0);
              assert.ok(await summary.evaluate((el) => el === document.activeElement));
              const input = page.locator('#film-time');
              await page.reload();
              await assertMotion(page, on, false, false, true);
              await page.goto(origin + '/about/');
              await page.goBack({ waitUntil: 'commit' });
              await assertMotion(page, on, false, false, true);
              await motion.click();
              await assertMotion(page, paused, true, false);
              await motion.click();
              await assertMotion(page, on, false, false, true);
              await page.locator('#film').focus();
              await page.keyboard.press('k');
              await page.waitForFunction(
                () => Number(document.querySelector('#film-time').value) > 0,
              );
              await page.keyboard.press('Space');
              await page.waitForFunction(() => window.__film);
              const chapter = config.film.chapters.at(-1);
              await page.evaluate((t) => window.__film.seek(t), chapter.start);
              assert.match(
                await input.getAttribute('aria-valuetext'),
                new RegExp(chapter.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
              );
              const img = page.locator('.film-stills img[data-chapter="'+(config.film.chapters.length-1)+'"]');
              assert.ok(
                await img.evaluate(async (i) => {
                  await i.decode();
                  return i.naturalWidth > 0;
                }),
              );
              await page.emulateMedia({ reducedMotion: 'no-preference' });
              await page.goto(origin + '/?film=1');
              await page.waitForFunction(() => window.__film);
              assert.equal(await page.locator('#film').getAttribute('data-tier'), 'scene');
              await page.evaluate(() =>
                document
                  .querySelector('.film-art canvas')
                  .getContext('webgl2')
                  .getExtension('WEBGL_lose_context')
                  .loseContext(),
              );
              await page.waitForFunction(
                () => document.querySelector('#film').dataset.tier === 'stills',
              );
              await page.evaluate(() => window.__film.seek(0));
            }
            const plain = await browser.newContext({ javaScriptEnabled: false });
            try {
              const p = await plain.newPage();
              await p.goto(origin + route);
              assert.ok(await p.locator('main h1').textContent());
              assert.equal(await p.locator('#still-toggle').isVisible(), false);
              if (route === '/facts/') {
                const facts = JSON.parse(await readFile(new URL('../src/data/facts.json', import.meta.url)));
                const rows = await p.locator('.register tbody tr').evaluateAll(nodes => nodes.map(row => ({
                  id: row.id,
                  links: [...row.querySelectorAll('.sources a')].map(link => link.getAttribute('href')),
                })));
                assert.deepEqual(rows, facts.map(fact => ({
                  id: 'fact-' + fact.id,
                  links: fact.sources.map(source => source.url),
                })));
              }
              if (route === '/') {
                assert.equal(await p.locator('#take').isVisible(), false);
                await p.locator('.transcript summary').click();
                assert.equal(await p.locator('.transcript section').count(), config.film.chapters.length);
                const links = p.getByRole('navigation', { name: 'Film question transcripts' }).getByRole('link');
                assert.equal(await links.count(), 3);
                for (const link of await links.all()) {
                  const target = await link.getAttribute('href');
                  await link.click();
                  assert.equal(new URL(p.url()).hash, target);
                  const transcript = p.locator(target);
                  assert.ok(await transcript.isVisible());
                  assert.equal(await transcript.locator('h3').innerText(), await link.innerText());
                  assert.match(await transcript.innerText(), /Cosine distance \d\.\d{3} · Similarity \d\.\d{3}(?!\d)/);
                }
                await p.getByRole('link', { name: 'Try the lake question' }).click();
                assert.equal(new URL(p.url()).pathname, '/lab/lake/');
                assert.match(await p.locator('#decision').innerText(), /False acceptance/);
                assert.equal(await p.locator('#ranked li').count(), 3);
              }
            } finally {
              await plain.close();
            }
          }
          assert.deepEqual(errors, [], name + ' ' + theme);
        } finally {
          await ctx.close();
        }
      }
      console.log('Passed', name, parts.join(', '), 'in both themes');
    },
    ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    parts.includes('scripts') ? { ignoreDefaultArgs: ['--disable-back-forward-cache'] } : undefined,
  );
