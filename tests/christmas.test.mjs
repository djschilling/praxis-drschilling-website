import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

class Element extends EventTarget {
  hidden = true;
  children = [];
  attributes = {};
  style = {};
  setAttribute(name, value) { this.attributes[name] = value; }
  append(child) { this.children.push(child); child.parent = this; }
  remove() { this.parent.children = this.parent.children.filter((child) => child !== this); }
  click() { this.dispatchEvent(new Event('click')); }
  querySelector() { return this.hint ??= new Element(); }
}

test('Christmas hat follows Advent and Epiphany in Berlin, independent of the build date', () => {
  for (const page of ['', 'impressum/', 'datenschutz/']) {
    const html = readFileSync(new URL(`../dist/${page}index.html`, import.meta.url), 'utf8');
    const script = html.match(/<script\b[^>]*data-christmas-script[^>]*>([\s\S]*?)<\/script>/)?.[1];
    assert.ok(script, `Christmas behaviour on /${page}`);
    for (const [instant, visible] of [
      ['2026-11-28T22:59:59Z', false],
      ['2026-11-28T23:00:00Z', true], // First Advent: November 29 in Berlin.
      ['2026-12-26T12:00:00Z', true],
      ['2027-01-06T22:59:59Z', true],
      ['2027-01-06T23:00:00Z', false],
      ['2027-07-01T12:00:00Z', false],
      ['2022-11-26T23:00:00Z', true], // Christmas falls on a Sunday.
      ['2023-12-01T23:00:00Z', false], // Latest possible first Advent: December 3.
      ['2023-12-02T23:00:00Z', true]
    ]) {
      const hat = new Element();
      class Clock extends Date {
        constructor(...args) { super(...(args.length ? args : [instant])); }
      }
      runInNewContext(script, {
        Date: Clock,
        URLSearchParams,
        setTimeout() {}, clearTimeout() {},
        document: { querySelector: () => hat, addEventListener() {} },
        window: { location: { search: '' }, matchMedia: () => ({ matches: false, addEventListener() {} }) }
      });
      assert.equal(!hat.hidden, visible, `${page} at ${instant}`);
    }
  }
});

test('christmas=1 simulates Advent with snow only after clicking, respecting reduced motion', () => {
  const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  const script = html.match(/<script\b[^>]*data-christmas-script[^>]*>([\s\S]*?)<\/script>/)[1];
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : ['2026-07-01T12:00:00Z'])); }
  }
  for (const [search, reduced, visible] of [
    ['?christmas=1', false, true],
    ['?other=value&christmas=1', false, true],
    ['?christmas=1', true, true],
    ['?christmas=0', false, false],
    ['?christmas', false, false],
    ['', false, false]
  ]) {
    const hat = new Element();
    const body = new Element();
    const document = Object.assign(new EventTarget(), {
      body, querySelector: () => hat, createElement: () => new Element()
    });
    runInNewContext(script, {
      Date: Clock, URLSearchParams, document,
      setTimeout() {}, clearTimeout() {},
      window: {
        location: { search },
        matchMedia: () => ({ matches: reduced, addEventListener() {} })
      }
    });
    assert.equal(!hat.hidden, visible, search);
    assert.equal(body.children.length, 0, 'Snow never starts automatically');
    if (visible) {
      assert.equal(hat.attributes['aria-pressed'], 'false');
      hat.click();
      assert.equal(body.children.length > 0, !reduced, 'Click starts snow unless motion is reduced');
    }
    if (visible && !reduced) {
      assert.equal(hat.attributes['aria-pressed'], 'true');
      hat.click();
      assert.equal(body.children.length, 0, 'Preview snow can be stopped by clicking');
      hat.click();
      document.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
      assert.equal(body.children.length, 0, 'Preview snow can be stopped with Escape');
      assert.equal(hat.attributes['aria-pressed'], 'false');
    }
  }
});

test('snow hint appears once per session, expires, and is suppressed after an early hat click', () => {
  const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  const script = html.match(/<script\b[^>]*data-christmas-script[^>]*>([\s\S]*?)<\/script>/)[1];
  const storage = new Map();
  const visit = ({ reduced = false, blocked = false, noticeBottom } = {}) => {
    const hat = new Element();
    hat.getBoundingClientRect = () => ({ bottom: 48 });
    const body = new Element();
    const timers = new Map();
    let now = 0;
    let nextId = 0;
    const document = Object.assign(new EventTarget(), {
      body,
      querySelector: (selector) => selector === '.christmas-hat' ? hat :
        noticeBottom === undefined ? null : { getBoundingClientRect: () => ({ bottom: noticeBottom }) },
      createElement: () => new Element()
    });
    runInNewContext(script, {
      URLSearchParams, document,
      sessionStorage: {
        getItem: (key) => { if (blocked) throw Error('Storage blocked'); return storage.get(key); },
        setItem: (key, value) => { if (blocked) throw Error('Storage blocked'); storage.set(key, value); }
      },
      setTimeout: (callback, delay) => { timers.set(++nextId, { at: now + delay, callback }); return nextId; },
      clearTimeout: (id) => timers.delete(id),
      window: {
        location: { search: '?christmas=1' },
        matchMedia: () => ({ matches: reduced, addEventListener() {} })
      }
    });
    return { hat, hint: hat.hint, body, advance: (milliseconds) => {
      const target = now + milliseconds;
      while (timers.size) {
        const [id, timer] = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
        if (timer.at > target) break;
        now = timer.at;
        timers.delete(id);
        timer.callback();
      }
      now = target;
    } };
  };
  const announced = visit({ noticeBottom: 150 });
  announced.advance(3000);
  assert.equal(announced.hint.hidden, true, 'The hint must not cover a practice notice');
  const first = visit({ noticeBottom: -20 });
  first.advance(2999);
  assert.equal(first.hint.hidden, true);
  first.advance(1);
  assert.equal(first.hint.hidden, false);
  assert.equal(first.body.children.length, 0, 'Hint does not start snow');
  first.advance(8000);
  assert.equal(first.hint.hidden, true, 'Hint disappears automatically');
  const next = visit();
  next.advance(3000);
  assert.equal(next.hint.hidden, true, 'No repeat after navigation or reload');

  storage.clear();
  const early = visit();
  early.hat.click();
  early.advance(3000);
  assert.equal(early.hint.hidden, true);
  const afterClick = visit();
  afterClick.advance(3000);
  assert.equal(afterClick.hint.hidden, true, 'No hint after discovering the hat');

  storage.clear();
  const fresh = visit();
  fresh.advance(3000);
  assert.equal(fresh.hint.hidden, false, 'New session can show the hint again');
  fresh.hat.click();
  assert.equal(fresh.hint.hidden, true, 'Click dismisses the hint');
  assert.ok(fresh.body.children.length > 0, 'Click still starts snow');
  for (const options of [{ reduced: true }, { blocked: true }]) {
    storage.clear();
    const page = visit(options);
    page.advance(3000);
    assert.equal(page.hint.hidden, true, JSON.stringify(options));
  }
});
