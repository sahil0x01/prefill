import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const read = (name) => readFileSync(new URL('public/' + name, root), 'utf8');

function classList() {
  const set = new Set();
  return {
    contains: (c) => set.has(c),
    toggle: (c, on) => {
      const value = on ?? !set.has(c);
      if (value) set.add(c); else set.delete(c);
      return value;
    },
  };
}

function runTour() {
  const clock = { textContent: '' };
  const progress = { style: { width: '' } };
  const toggle = { classList: classList(), attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener() {} };
  const label = { textContent: '' };
  const listeners = new Map();
  const video = {
    paused: true,
    currentTime: 0,
    duration: 120,
    src: '',
    seekable: { length: 1, end: () => 120 },
    closest: () => ({}),
    querySelector: () => ({ src: '/media/unified-hero.mp4' }),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    fire(type) { for (const fn of listeners.get(type) ?? []) fn(); },
    play() { this.paused = false; return Promise.resolve(); },
    pause() { this.paused = true; },
    load() {},
  };
  const chapters = [['home', 0], ['notes', 20], ['books', 100]].map(([chapter, start]) => {
    const el = { dataset: { chapter, start: String(start) }, classList: classList(), attrs: {}, clicks: [], setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(type, fn) { if (type === 'click') this.clicks.push(fn); } };
    return el;
  });
  const ids = { 'tour-video': video, 'tour-clock': clock, 'tour-progress': progress, 'tour-toggle': toggle, 'tour-toggle-label': label };
  const document = {
    documentElement: { classList: classList() },
    getElementById: (id) => ids[id] ?? null,
    querySelector: () => null,
    querySelectorAll: (sel) => (sel === '.chapter' ? chapters : []),
  };
  const context = vm.createContext({
    document,
    window: {},
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    setTimeout,
    clearTimeout,
    Blob,
    URL,
    fetch: () => Promise.reject(new Error('unexpected fetch')),
  });
  vm.runInContext(read('app-tour.js').replace('export function', 'function'), context);
  context.setupTour({ video, chapters, railItems: [], reduceMotion: false });
  return { video, clock, progress, toggle, label, chapters };
}

test('the tour clock shows elapsed time and full duration from metadata', () => {
  const tour = runTour();
  assert.equal(tour.clock.textContent, '0:00 / 2:00');
  assert.equal(tour.progress.style.width, '0%');

  tour.video.currentTime = 15;
  tour.video.fire('timeupdate');
  assert.equal(tour.clock.textContent, '0:15 / 2:00');
  assert.equal(tour.progress.style.width, '12.5%');
});

test('the tour clock stays correct through pause, chapter jumps and looping', () => {
  const tour = runTour();
  tour.video.currentTime = 15;
  tour.video.fire('timeupdate');
  tour.video.paused = true;
  tour.video.fire('pause');
  assert.equal(tour.clock.textContent, '0:15 / 2:00');

  tour.chapters[1].clicks[0]();
  assert.equal(tour.clock.textContent, '0:20 / 2:00');
  assert.equal(tour.progress.style.width, `${(20.01 / 120) * 100}%`);

  tour.video.currentTime = 0;
  tour.video.fire('timeupdate');
  assert.equal(tour.clock.textContent, '0:00 / 2:00');
});

test('index.html renders the clock beside the demo controls', () => {
  const html = read('index.html');
  assert.match(html, /<div class="tour__controls">[\s\S]*?id="tour-clock"[\s\S]*?id="tour-toggle"/);
});

test('uses actual duration even when the video is replaced', () => {
  const tour = runTour();
  tour.video.duration = 90;
  tour.video.currentTime = 45;
  tour.video.fire('durationchange');
  assert.equal(tour.clock.textContent, '0:45 / 1:30');
  assert.equal(tour.progress.style.width, '50%');
});

test('late chapters remain active until the closing card', () => {
  const tour = runTour();
  tour.chapters[2].clicks[0]();
  assert.equal(tour.chapters[2].attrs['aria-pressed'], 'true');
  assert.equal(tour.clock.textContent, '1:40 / 2:00');
  tour.video.currentTime = 118;
  tour.video.fire('timeupdate');
  assert.equal(tour.chapters[0].attrs['aria-pressed'], 'true');
});
