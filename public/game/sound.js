// Rams Drive: music and sound effects. Everything is made in the browser from simple waves and noise,
// so there are no sound files to load and nothing here is anybody else's recording or tune.
// A phone only lets sound start after a tap, so unlock() is called from the first button press.

let ac = null, master = null, musicBus = null, musicLow = null, sfxBus = null, noiseBuf = null, crowd = null;
let on = true, timer = 0, nextAt = 0, stepNo = 0, playing = false;
try { on = localStorage.getItem("rams-drive-sound") !== "off"; } catch {}

export const soundOn = () => on;
export function setSound(v) {
  on = !!v;
  try { localStorage.setItem("rams-drive-sound", on ? "on" : "off"); } catch {}
  if (master) master.gain.setTargetAtTime(on ? 1 : 0, ac.currentTime, 0.03);
}

export function unlock() {
  if (!ac) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try { ac = new AC(); } catch { return false; }
    // On an iPhone this lets the game be heard even when the ring switch is on silent, like other games.
    try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch {}
    master = ac.createGain(); master.gain.value = on ? 1 : 0;
    const squash = ac.createDynamicsCompressor();
    master.connect(squash); squash.connect(ac.destination);
    musicBus = ac.createGain(); musicBus.gain.value = 0.5;
    musicLow = ac.createBiquadFilter(); musicLow.type = "lowpass"; musicLow.frequency.value = 900;
    musicBus.connect(musicLow); musicLow.connect(master);
    sfxBus = ac.createGain(); sfxBus.gain.value = 0.9; sfxBus.connect(master);
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    document.addEventListener("visibilitychange", () => { if (!ac) return; if (document.hidden) ac.suspend(); else if (playing || crowd) ac.resume(); });
  }
  if (ac.state === "suspended") ac.resume().catch(() => {});
  return true;
}

// ---- Building blocks ----
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
// One note: a wave that starts at f (and may slide to f2), with a quick attack and a fade.
function tone(bus, { f, f2 = 0, at = 0, dur = 0.15, vol = 0.2, type = "square", attack = 0.005, vib = 0 }) {
  const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  if (vib) { const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = vib; lg.gain.value = f * 0.012; l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + dur + 0.05); }
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.setValueAtTime(vol, t + Math.max(attack, dur * 0.6)); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.03);
}
// A burst of hiss through a filter: whooshes, claps, cheers.
function noise(bus, { at = 0, dur = 0.2, vol = 0.2, f = 1200, f2 = 0, q = 1, kind = "bandpass", attack = 0.005 }) {
  const t = ac.currentTime + at, s = ac.createBufferSource(), flt = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noiseBuf; s.loop = true;
  flt.type = kind; flt.Q.value = q; flt.frequency.setValueAtTime(f, t);
  if (f2) flt.frequency.exponentialRampToValueAtTime(f2, t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  s.connect(flt); flt.connect(g); g.connect(bus); s.start(t, Math.random()); s.stop(t + dur + 0.03);
}
const notes = (bus, list, step, opt = {}) => list.forEach((m, i) => { if (m) tone(bus, { f: hz(m), at: i * step, dur: step * 1.6, ...opt }); });
const cheer = (vol = 0.22, dur = 1.8) => { noise(sfxBus, { dur, vol, f: 900, f2: 1900, q: 0.5, attack: 0.25 }); noise(sfxBus, { dur: dur * 0.8, vol: vol * 0.5, f: 2600, q: 0.8, attack: 0.4 }); };
const groan = () => noise(sfxBus, { dur: 0.9, vol: 0.12, f: 700, f2: 320, q: 0.7, attack: 0.15 });
function whistle(long) {
  const dur = long ? 0.55 : 0.2;
  tone(sfxBus, { f: 2350, dur, vol: 0.1, type: "sine", vib: 34 }); tone(sfxBus, { f: 2420, dur, vol: 0.07, type: "sine", vib: 34 });
  noise(sfxBus, { dur, vol: 0.03, f: 2400, q: 6 });
}

// ---- Sound effects, by name ----
const SFX = {
  tap: () => tone(sfxBus, { f: 660, dur: 0.05, vol: 0.08, type: "triangle" }),
  pick: () => { tone(sfxBus, { f: 520, dur: 0.06, vol: 0.09, type: "triangle" }); tone(sfxBus, { f: 780, at: 0.06, dur: 0.09, vol: 0.09, type: "triangle" }); },
  hike: () => { tone(sfxBus, { f: 190, f2: 150, dur: 0.09, vol: 0.2, type: "sawtooth" }); tone(sfxBus, { f: 260, f2: 200, at: 0.13, dur: 0.12, vol: 0.22, type: "sawtooth" }); },
  throw: () => noise(sfxBus, { dur: 0.3, vol: 0.2, f: 500, f2: 2600, q: 1.5 }),
  catch: () => { noise(sfxBus, { dur: 0.07, vol: 0.3, f: 1400, q: 0.8 }); tone(sfxBus, { f: 300, f2: 180, dur: 0.1, vol: 0.2, type: "triangle" }); tone(sfxBus, { f: 880, at: 0.05, dur: 0.1, vol: 0.08 }); },
  incomplete: () => { tone(sfxBus, { f: 200, f2: 90, dur: 0.25, vol: 0.2, type: "triangle" }); noise(sfxBus, { dur: 0.12, vol: 0.12, f: 400, q: 0.7 }); groan(); },
  int: () => { notes(sfxBus, [76, 72, 68, 63], 0.09, { vol: 0.14, type: "sawtooth" }); groan(); },
  pick6: () => { notes(sfxBus, [67, 72, 76, 84], 0.07, { vol: 0.13 }); cheer(0.16, 1.2); },
  flag: () => { noise(sfxBus, { dur: 0.16, vol: 0.3, f: 3000, f2: 900, q: 0.9 }); tone(sfxBus, { f: 500, f2: 1100, at: 0.04, dur: 0.12, vol: 0.12 }); },
  out: () => { tone(sfxBus, { f: 330, dur: 0.08, vol: 0.12, type: "triangle" }); tone(sfxBus, { f: 250, at: 0.09, dur: 0.14, vol: 0.12, type: "triangle" }); },
  whistle: () => whistle(false),
  whistleLong: () => whistle(true),
  td: () => { notes(sfxBus, [72, 76, 79, 84, 0, 79, 84], 0.085, { vol: 0.15 }); notes(sfxBus, [48, 0, 55, 60], 0.17, { vol: 0.16, type: "triangle" }); cheer(0.26, 2.4); },
  good: () => { notes(sfxBus, [79, 84, 88], 0.08, { vol: 0.13 }); cheer(0.14, 1.1); },
  nogood: () => notes(sfxBus, [64, 60], 0.14, { vol: 0.12, type: "triangle" }),
  first: () => notes(sfxBus, [72, 79], 0.09, { vol: 0.12, type: "triangle" }),
  tick: () => tone(sfxBus, { f: 1200, dur: 0.04, vol: 0.09, type: "square" }),
  // Special moves.
  fire: () => { noise(sfxBus, { dur: 0.7, vol: 0.28, f: 300, f2: 2400, q: 0.6, kind: "lowpass" }); tone(sfxBus, { f: 110, f2: 660, dur: 0.5, vol: 0.14, type: "sawtooth" }); },
  fireOn: () => { noise(sfxBus, { dur: 0.3, vol: 0.14, f: 500, f2: 1600, q: 0.7 }); tone(sfxBus, { f: 330, f2: 660, dur: 0.2, vol: 0.09, type: "sawtooth" }); },
  pump: () => { tone(sfxBus, { f: 880, dur: 0.06, vol: 0.13 }); tone(sfxBus, { f: 880, at: 0.11, dur: 0.06, vol: 0.13 }); noise(sfxBus, { at: 0.02, dur: 0.12, vol: 0.1, f: 1800, q: 2 }); },
  turbo: () => { tone(sfxBus, { f: 220, f2: 1760, dur: 0.45, vol: 0.13, type: "sawtooth" }); noise(sfxBus, { dur: 0.5, vol: 0.14, f: 800, f2: 5000, q: 1.2 }); },
  dash: () => { tone(sfxBus, { f: 1400, f2: 300, dur: 0.22, vol: 0.14 }); noise(sfxBus, { dur: 0.25, vol: 0.16, f: 4000, f2: 900, q: 1.4 }); },
  freeze: () => { notes(sfxBus, [96, 91, 88, 84, 79], 0.05, { vol: 0.09, type: "sine" }); noise(sfxBus, { dur: 0.5, vol: 0.08, f: 6000, q: 3, kind: "highpass" }); },
  read: () => { tone(sfxBus, { f: 988, dur: 0.1, vol: 0.12, type: "sine" }); tone(sfxBus, { f: 1480, at: 0.12, dur: 0.25, vol: 0.12, type: "sine", vib: 9 }); },
  win: () => { notes(sfxBus, [72, 72, 72, 76, 79, 76, 79, 84], 0.13, { vol: 0.15 }); notes(sfxBus, [48, 55, 52, 55, 48, 55, 60, 60], 0.13, { vol: 0.15, type: "triangle" }); cheer(0.24, 3); },
  loss: () => notes(sfxBus, [67, 65, 63, 60, 0, 55], 0.2, { vol: 0.13, type: "triangle" }),
  tie: () => notes(sfxBus, [67, 72, 67, 72], 0.16, { vol: 0.12, type: "triangle" }),
};
export function sfx(name) {
  if (!ac || !on || ac.state !== "running" || !SFX[name]) return;
  try { SFX[name](); } catch {}
}

// ---- Music: a 16-bar loop, written for this game ----
// Each bar is 16 steps. Lead: [step, note, steps long]. Notes are MIDI numbers (69 is the A above middle C).
const BPM = 124, STEP = 60 / BPM / 4;
const CHORDS = [
  [57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62], [57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62],
  [53, 57, 60], [55, 59, 62], [52, 55, 59], [57, 60, 64], [53, 57, 60], [55, 59, 62], [48, 52, 55], [52, 56, 59],
];
const LEAD = [
  [[0, 76, 2], [2, 81, 2], [4, 84, 3], [7, 83, 1], [8, 81, 2], [10, 76, 2], [12, 81, 4]],
  [[0, 77, 2], [2, 81, 2], [4, 84, 3], [7, 81, 1], [8, 79, 2], [10, 77, 2], [12, 81, 4]],
  [[0, 79, 2], [2, 84, 2], [4, 88, 3], [7, 86, 1], [8, 84, 2], [10, 79, 2], [12, 76, 4]],
  [[0, 74, 2], [2, 79, 2], [4, 83, 3], [7, 86, 1], [8, 83, 2], [10, 79, 2], [12, 83, 2], [14, 86, 2]],
  [[0, 76, 2], [2, 81, 2], [4, 84, 3], [7, 83, 1], [8, 81, 2], [10, 84, 2], [12, 88, 4]],
  [[0, 77, 2], [2, 81, 2], [4, 84, 3], [7, 86, 1], [8, 84, 2], [10, 81, 2], [12, 77, 4]],
  [[0, 79, 2], [2, 84, 2], [4, 88, 3], [7, 86, 1], [8, 84, 2], [10, 79, 2], [12, 84, 4]],
  [[0, 79, 2], [2, 83, 2], [4, 86, 4], [8, 88, 6]],
  [[0, 84, 4], [4, 81, 2], [6, 77, 2], [8, 81, 4], [12, 84, 4]],
  [[0, 86, 4], [4, 83, 2], [6, 79, 2], [8, 83, 4], [12, 86, 4]],
  [[0, 88, 3], [3, 86, 3], [6, 83, 2], [8, 79, 4], [12, 83, 2], [14, 79, 2]],
  [[0, 81, 6], [6, 76, 2], [8, 81, 2], [10, 83, 2], [12, 84, 4]],
  [[0, 77, 2], [2, 81, 2], [4, 84, 4], [8, 89, 4], [12, 88, 2], [14, 84, 2]],
  [[0, 86, 4], [4, 91, 4], [8, 89, 2], [10, 86, 2], [12, 83, 4]],
  [[0, 88, 2], [2, 91, 2], [4, 88, 2], [6, 84, 2], [8, 79, 2], [10, 84, 2], [12, 88, 4]],
  [[0, 83, 2], [2, 88, 2], [4, 80, 4], [8, 83, 2], [10, 88, 2], [12, 92, 4]],
];
const KICK = "x.....x.x.....x.", SNARE = "....x.......x..x", HAT = "x.x.x.x.x.x.x.xx";

function musicStep(n, t) {
  const at = t - ac.currentTime, bar = Math.floor(n / 16) % 16, s = n % 16, chord = CHORDS[bar];
  // Bass on the eighth notes, jumping an octave.
  if (s % 2 === 0) tone(musicBus, { f: hz(chord[0] - 12 + (s % 8 === 4 || s === 14 ? 12 : 0)), at, dur: STEP * 1.7, vol: 0.2, type: "triangle" });
  // A quiet broken chord underneath.
  tone(musicBus, { f: hz(chord[[0, 1, 2, 1][s % 4]] + 12), at, dur: STEP * 0.9, vol: 0.035 });
  for (const [st, m, len] of LEAD[bar]) if (st === s) tone(musicBus, { f: hz(m - 12), at, dur: STEP * len * 0.95, vol: 0.085, vib: len > 3 ? 6 : 0 });
  if (KICK[s] === "x") tone(musicBus, { f: 150, f2: 45, at, dur: 0.12, vol: 0.3, type: "sine" });
  if (SNARE[s] === "x") noise(musicBus, { at, dur: 0.11, vol: 0.13, f: 1900, q: 0.6 });
  if (HAT[s] === "x") noise(musicBus, { at, dur: 0.03, vol: 0.035, f: 8000, q: 1, kind: "highpass" });
}
function pump() {
  if (!playing || !ac) return;
  if (nextAt < ac.currentTime) nextAt = ac.currentTime + 0.05; // after the page was in the background
  while (nextAt < ac.currentTime + 0.25) { musicStep(stepNo++, nextAt); nextAt += STEP; }
}
export function musicStart() {
  if (!ac || playing) return;
  playing = true; stepNo = 0; nextAt = ac.currentTime + 0.08;
  musicBus.gain.cancelScheduledValues(ac.currentTime); musicBus.gain.setValueAtTime(0.5, ac.currentTime);
  timer = setInterval(pump, 60); pump();
  // The crowd: a low murmur the whole game.
  if (!crowd) {
    const s = ac.createBufferSource(), flt = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noiseBuf; s.loop = true; flt.type = "bandpass"; flt.frequency.value = 700; flt.Q.value = 0.4; g.gain.value = 0.022;
    s.connect(flt); flt.connect(g); g.connect(sfxBus); s.start();
    crowd = { s, g };
  }
}
export function musicStop() {
  if (!ac) return;
  playing = false; clearInterval(timer);
  musicBus.gain.setTargetAtTime(0, ac.currentTime, 0.08);
  if (crowd) { try { crowd.s.stop(ac.currentTime + 0.3); } catch {} crowd.g.gain.setTargetAtTime(0, ac.currentTime, 0.08); crowd = null; }
}
// While you pick routes the music drops back, as if heard from the huddle. During the play it opens up.
export function musicMood(live) {
  if (!ac) return;
  musicLow.frequency.setTargetAtTime(live ? 9000 : 900, ac.currentTime, 0.12);
  musicBus.gain.setTargetAtTime(playing ? (live ? 0.5 : 0.36) : 0, ac.currentTime, 0.12);
}
