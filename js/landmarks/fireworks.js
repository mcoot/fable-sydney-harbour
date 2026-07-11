// New Year's Eve on demand 🎆 — drag the time slider into the midnight
// window (23:50–00:15) and the Harbour Bridge puts on its fireworks show:
// shell bursts above the arch and the famous golden waterfall pouring off
// the deck. Easter egg: nothing hints at it; you have to visit midnight.
//
// Registered at the scene origin (the bridge's SE pylon). The whole effect
// is two THREE.Points clouds — bursts and waterfall — with additive
// blending; "fade" is baked into vertex colours (black = invisible).
import * as THREE from 'three';

// Bridge span axis (matches the model heading, 27.5 deg east of north).
const HEADING = (27.5 * Math.PI) / 180;
const AX = Math.sin(HEADING), AZ = -Math.cos(HEADING);
const DECK_Y = 59;

const PALETTE = [
  new THREE.Color(1.0, 0.75, 0.3), // gold
  new THREE.Color(1.0, 0.3, 0.25), // red
  new THREE.Color(0.55, 0.4, 1.0), // violet
  new THREE.Color(0.3, 0.9, 0.8), // teal
  new THREE.Color(1.0, 0.95, 0.8), // white
];

const SHELLS = 10;
const PPS = 70; // particles per shell
const SHELL_LIFE = 2.4;
const WATERFALL_N = 420;
const WATERFALL_LIFE = 4.5;

function makePoints(count, size) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  const mat = new THREE.PointsMaterial({
    size,
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const pts = new THREE.Points(geo, mat);
  // the cloud moves every frame; culling against a stale sphere blanks it
  pts.frustumCulled = false;
  return pts;
}

export function createFireworks() {
  const g = new THREE.Group();
  g.name = 'fireworks';

  const bursts = makePoints(SHELLS * PPS, 7);
  const falls = makePoints(WATERFALL_N, 3.5);
  g.add(bursts, falls);

  // --- shells ---------------------------------------------------------------
  const shells = [];
  for (let i = 0; i < SHELLS; i++) {
    shells.push({
      t: -(i * 0.45 + Math.random()), // staggered first launches
      origin: new THREE.Vector3(),
      color: PALETTE[0],
      vel: new Float32Array(PPS * 3),
    });
  }
  function respawn(s) {
    const along = (Math.random() * 2 - 1) * 210;
    s.origin.set(
      AX * along + (Math.random() - 0.5) * 40,
      DECK_Y + 90 + Math.random() * 130,
      AZ * along + 5 + (Math.random() - 0.5) * 40
    );
    s.color = PALETTE[(Math.random() * PALETTE.length) | 0];
    const speed = 26 + Math.random() * 16;
    for (let k = 0; k < PPS; k++) {
      // uniform-ish sphere burst
      const u = Math.random() * 2 - 1;
      const ph = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const jitter = 0.75 + Math.random() * 0.35;
      s.vel[k * 3] = r * Math.cos(ph) * speed * jitter;
      s.vel[k * 3 + 1] = u * speed * jitter;
      s.vel[k * 3 + 2] = r * Math.sin(ph) * speed * jitter;
    }
    s.t = 0;
  }

  // --- waterfall ------------------------------------------------------------
  // each particle: fixed x/z along the span, own phase; falls from deck
  const fallSeed = new Float32Array(WATERFALL_N * 3);
  for (let k = 0; k < WATERFALL_N; k++) {
    const along = (k / WATERFALL_N) * 2 - 1;
    fallSeed[k * 3] = along * 250; // span position
    fallSeed[k * 3 + 1] = Math.random() * WATERFALL_LIFE; // phase
    fallSeed[k * 3 + 2] = (Math.random() < 0.5 ? -1 : 1) * 11; // deck edge
  }

  let show = 0; // 0..1 fade for the whole display
  let time = 0;
  let ticks = 0; // read by the x-debug `fw` command (see main.js)

  function writeBursts() {
    const pos = bursts.geometry.attributes.position.array;
    const col = bursts.geometry.attributes.color.array;
    for (let i = 0; i < SHELLS; i++) {
      const s = shells[i];
      const alive = s.t >= 0 && s.t < SHELL_LIFE;
      const fade = alive ? Math.pow(1 - s.t / SHELL_LIFE, 1.6) * show : 0;
      for (let k = 0; k < PPS; k++) {
        const o = (i * PPS + k) * 3;
        if (!alive) {
          pos[o + 1] = -100; // park underwater
          col[o] = col[o + 1] = col[o + 2] = 0;
          continue;
        }
        const t = s.t;
        pos[o] = s.origin.x + s.vel[k * 3] * t;
        pos[o + 1] = s.origin.y + s.vel[k * 3 + 1] * t - 9.8 * t * t * 0.5;
        pos[o + 2] = s.origin.z + s.vel[k * 3 + 2] * t;
        const tw = 0.75 + 0.25 * Math.sin(time * 17 + k * 2.3); // twinkle
        col[o] = s.color.r * fade * tw;
        col[o + 1] = s.color.g * fade * tw;
        col[o + 2] = s.color.b * fade * tw;
      }
    }
    bursts.geometry.attributes.position.needsUpdate = true;
    bursts.geometry.attributes.color.needsUpdate = true;
  }

  function writeFalls() {
    const pos = falls.geometry.attributes.position.array;
    const col = falls.geometry.attributes.color.array;
    for (let k = 0; k < WATERFALL_N; k++) {
      const o = k * 3;
      const phase = (fallSeed[o + 1] + time * 0.55) % 1;
      const drop = phase * 52;
      pos[o] = AX * fallSeed[o] - AZ * fallSeed[o + 2];
      pos[o + 1] = DECK_Y - 2 - drop;
      pos[o + 2] = AZ * fallSeed[o] + 5 + AX * fallSeed[o + 2];
      const fade = (1 - phase * 0.85) * show;
      col[o] = 1.0 * fade;
      col[o + 1] = 0.72 * fade;
      col[o + 2] = 0.25 * fade;
    }
    falls.geometry.attributes.position.needsUpdate = true;
    falls.geometry.attributes.color.needsUpdate = true;
  }

  g.userData.dbg = () => ({ ticks, show: show.toFixed(3), time: time.toFixed(1) });
  g.userData.update = (dt, dayCycle) => {
    ticks++;
    const h = dayCycle ? dayCycle.hour : 12;
    const inWindow = h >= 23.833 || h <= 0.25; // 23:50 – 00:15
    show += ((inWindow ? 1 : 0) - show) * Math.min(1, dt * 3);
    const active = show > 0.02;
    g.visible = active;
    if (!active) return;
    time += dt;
    for (const s of shells) {
      s.t += dt;
      if (s.t >= SHELL_LIFE) respawn(s);
    }
    writeBursts();
    writeFalls();
  };

  return g;
}
