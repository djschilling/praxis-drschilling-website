import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const readPage = (path) => readFileSync(new URL(`../dist/${path}index.html`, import.meta.url), 'utf8');

test('all pages enable Web Vitals while retaining tracker privacy restrictions', () => {
  for (const path of ['', 'impressum/', 'datenschutz/']) {
    const html = readPage(path);
    const trackers = html.match(/<script\b[^>]*src="https:\/\/umami\.davidschilling\.de\/script\.js"[^>]*>/g);
    assert.equal(trackers?.length, 1);
    for (const attribute of ['performance', 'do-not-track', 'exclude-search', 'exclude-hash']) {
      assert.ok(trackers[0].includes(`data-${attribute}="true"`), attribute);
    }
    assert.ok(trackers[0].includes('data-domains="mvz-gomaringen.de,www.mvz-gomaringen.de"'));
  }
});

test('contact links use native destinations without Umami interception', () => {
  const html = readPage('');
  assert.doesNotMatch(html, /<[^>]+\sdata-umami-event\b/);
  assert.match(html, /href="tel:\+4970727031"/);
  assert.match(html, /href="tel:112"/);
  assert.match(html, /href="#oeffnungszeiten"/);
  assert.match(html, /id="oeffnungszeiten"/);
  assert.match(html, /<a\b[^>]*href="https:\/\/www.google.de\/maps\/dir\/[^>]*target="_blank"/);
});

test('only practice contact actions are counted, after native click dispatch', () => {
  const html = readPage('');
  const script = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map((match) => match[1]).find((source) => source.includes('kontakt-telefon'));
  assert.ok(script);
  const links = new Map([
    ['a[href="tel:+4970727031"]', new EventTarget()],
    ['a[href="#oeffnungszeiten"]', new EventTarget()],
    ['a[href^="https://www.google.de/maps/"]', new EventTarget()]
  ]);
  const tasks = [];
  const events = [];
  const window = {};
  runInNewContext(script, {
    document: { querySelectorAll(selector) {
      assert.ok(links.has(selector), `Unexpected tracking selector: ${selector}`);
      return [links.get(selector)];
    } },
    window, setTimeout: (task) => tasks.push(task)
  });
  for (const track of [
    undefined,
    () => { throw Error('blocked'); },
    () => Promise.reject(Error('offline')),
    (...args) => { events.push(args); return new Promise(() => {}); }
  ]) {
    window.umami = track && { track };
    for (const link of links.values()) {
      assert.equal(link.dispatchEvent(new Event('click', { cancelable: true })), true);
    }
    assert.deepEqual(events, []);
    assert.equal(tasks.length, links.size);
    for (const task of tasks.splice(0)) task();
  }
  assert.deepEqual(events, [['kontakt-telefon'], ['kontakt-oeffnungszeiten'], ['kontakt-route']]);
});
