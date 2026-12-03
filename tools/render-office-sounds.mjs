import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { chromium } from 'playwright-core';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, '.runtime/office-sounds');
mkdirSync(output, { recursive: true });
process.env.TMP = process.env.TEMP = process.env.TMPDIR = output;

const compiled = await build({
  configFile: false, publicDir: false, logLevel: 'error',
  build: {
    write: false, minify: false,
    lib: { entry: join(root, 'bitbuddies-frontend/src/audio/synth.ts'), name: 'OfficeSounds', formats: ['iife'] },
  },
});
const script = compiled[0].output.find(item => item.type === 'chunk').code;

function wave(samples, rate) {
  const file = Buffer.alloc(44 + samples.length * 2);
  file.write('RIFF', 0);
  file.writeUInt32LE(file.length - 8, 4);
  file.write('WAVEfmt ', 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20); // Linear PCM
  file.writeUInt16LE(1, 22); // Mono
  file.writeUInt32LE(rate, 24);
  file.writeUInt32LE(rate * 2, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write('data', 36);
  file.writeUInt32LE(file.length - 44, 40);
  samples.forEach((value, i) => file.writeInt16LE(Math.round(value * 32767), 44 + i * 2));
  return file;
}

const kinds = ['chime', 'pop', 'keys', 'elevator', 'pingpong', 'table', 'arcade'];
const rate = 48000;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: script });
  const reel = [];
  for (const kind of kinds) {
    const samples = await page.evaluate(async ({ kind, rate }) => {
      const ctx = new OfflineAudioContext(1, rate * 1.3, rate);
      let state = 27;
      const rng = () => ((state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296);
      const noise = window.OfficeSounds.makeNoise(ctx);
      if (!noise) throw new Error('Could not generate the noise buffer.');
      window.OfficeSounds.playVoice(ctx, ctx.destination, kind, .01, { gain: 1, rng, count: 6, noise });
      return Array.from((await ctx.startRendering()).getChannelData(0));
    }, { kind, rate });
    const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
    const last = samples.findLastIndex(value => Math.abs(value) > 1 / 32767);
    assert(peak > .01 && peak < 1 && last < samples.length - rate * .04, kind + ' is silent, clipped or cut off');
    const cue = samples.slice(0, last + 1 + Math.round(.02 * rate));
    writeFileSync(join(output, kind + '.wav'), wave(cue, rate));
    // Repeat very short impacts so their decay is easy to compare in the listening reel.
    const repeats = ['keys', 'elevator'].includes(kind) ? 1 : 2;
    for (let i = 0; i < repeats; i++) reel.push(...cue, ...new Array(Math.round(rate * .20)).fill(0));
    reel.push(...new Array(Math.round(rate * .45)).fill(0));
    console.log(kind, Math.round(1000 * cue.length / rate) + ' ms', (20 * Math.log10(peak)).toFixed(1) + ' dBFS');
  }
  writeFileSync(join(output, 'bitbuddies.wav'), wave(reel, rate));
} finally {
  await browser.close();
}
