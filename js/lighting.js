// Sky, sun/moon and ambient light driven by a time-of-day value (hours 0-24).
import * as THREE from 'three';

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpColor(out, a, b, t) {
  return out.copy(a).lerp(b, t);
}

// Key colour stops through the day.
const STOPS = [
  // hour, sky zenith, sky horizon, sun colour, sun intensity, ambient
  { h: 0.0,  sky: 0x040a18, hor: 0x0a1626, sun: 0x223355, i: 0.05, amb: 0.10 },
  { h: 5.0,  sky: 0x0a1830, hor: 0x25304a, sun: 0x445577, i: 0.08, amb: 0.12 },
  { h: 6.5,  sky: 0x33547e, hor: 0xe8956d, sun: 0xffb070, i: 0.55, amb: 0.30 },
  { h: 8.0,  sky: 0x5f97cf, hor: 0xc9dcea, sun: 0xffe0b0, i: 1.00, amb: 0.55 },
  { h: 13.0, sky: 0x4a90d9, hor: 0xbcd8ec, sun: 0xfff4e0, i: 1.25, amb: 0.65 },
  { h: 17.5, sky: 0x4d84bd, hor: 0xd9c9a8, sun: 0xffd9a0, i: 0.95, amb: 0.55 },
  { h: 19.0, sky: 0x2b3c66, hor: 0xf08c5a, sun: 0xff9050, i: 0.45, amb: 0.30 },
  { h: 20.5, sky: 0x0d1830, hor: 0x2a3550, sun: 0x334466, i: 0.10, amb: 0.14 },
  { h: 24.0, sky: 0x040a18, hor: 0x0a1626, sun: 0x223355, i: 0.05, amb: 0.10 },
];

// Pre-build THREE.Color objects once.
for (const s of STOPS) {
  s.skyC = new THREE.Color(s.sky);
  s.horC = new THREE.Color(s.hor);
  s.sunC = new THREE.Color(s.sun);
}

function sample(hour) {
  let a = STOPS[0];
  let b = STOPS[STOPS.length - 1];
  for (let i = 0; i < STOPS.length - 1; i++) {
    if (hour >= STOPS[i].h && hour <= STOPS[i + 1].h) {
      a = STOPS[i];
      b = STOPS[i + 1];
      break;
    }
  }
  const t = b.h === a.h ? 0 : (hour - a.h) / (b.h - a.h);
  return { a, b, t };
}

export class DayCycle {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.hour = 13;

    this.sun = new THREE.DirectionalLight(0xfff4e0, 1.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const s = 4000; // shadow frustum half-size around the focus area
    Object.assign(this.sun.shadow.camera, {
      left: -s, right: s, top: s, bottom: -s, near: 100, far: 30000,
    });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.bias = -0.0004;
    scene.add(this.sun);
    scene.add(this.sun.target);

    this.hemi = new THREE.HemisphereLight(0xbcd8ec, 0x3a4a3a, 0.6);
    scene.add(this.hemi);

    this.moon = new THREE.DirectionalLight(0x8899cc, 0.0);
    scene.add(this.moon);

    this.skyColor = new THREE.Color();
    this.horizonColor = new THREE.Color();
    scene.fog = new THREE.Fog(0xbcd8ec, 9000, 42000);

    // Gradient sky dome (zenith → horizon) instead of a flat clear colour.
    this.skyUniforms = {
      uZenith: { value: new THREE.Color(0x4a90d9) },
      uHorizon: { value: new THREE.Color(0xbcd8ec) },
    };
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */ `
        varying float vY;
        void main() {
          vY = normalize(position).y;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        varying float vY;
        void main() {
          float t = pow(1.0 - clamp(vY, 0.0, 1.0), 2.2);
          gl_FragColor = vec4(mix(uZenith, uHorizon, t), 1.0);
        }
      `,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(90000, 32, 16), skyMat);
    dome.name = 'sky';
    scene.add(dome);

    this.setHour(this.hour);
  }

  // 0 = midnight … 24. Sun path: rises east (+x), sets west, passing north
  // (-z) because Sydney is in the southern hemisphere.
  setHour(hour) {
    this.hour = hour;
    const { a, b, t } = sample(hour);

    lerpColor(this.skyColor, a.skyC, b.skyC, t);
    lerpColor(this.horizonColor, a.horC, b.horC, t);
    lerpColor(this.sun.color, a.sunC, b.sunC, t);
    this.sun.intensity = lerp(a.i, b.i, t);
    this.hemi.intensity = lerp(a.amb, b.amb, t);
    this.hemi.color.copy(this.horizonColor);

    const dayFrac = (hour - 6) / 12; // 0 at 6am, 1 at 6pm
    const alt = Math.sin(Math.PI * THREE.MathUtils.clamp(dayFrac, 0.02, 0.98));
    const az = Math.PI * dayFrac; // east → north → west
    const R = 20000;
    this.sun.position.set(
      Math.cos(az) * R * Math.cos(alt * 1.2),
      Math.max(400, Math.sin(alt * 1.35) * R * 0.7),
      -Math.sin(az) * R * 0.55 * Math.cos(alt * 1.2)
    );
    const night = hour < 5.5 || hour > 19.5;
    this.moon.intensity = night ? 0.22 : 0;
    this.moon.position.set(-6000, 9000, 4000);
    this.sun.castShadow = !night;

    this.skyUniforms.uZenith.value.copy(this.skyColor);
    this.skyUniforms.uHorizon.value.copy(this.horizonColor);
    this.scene.fog.color.copy(this.horizonColor);
    this.scene.environmentIntensity = 0.12 + 0.5 * Math.min(1, this.sun.intensity);
    // Night air is clearer in the render (city lights carry further).
    this.scene.fog.near = night ? 12000 : 9000;
    this.scene.fog.far = night ? 60000 : 42000;
  }

  get isNight() {
    return this.hour < 6.0 || this.hour > 19.0;
  }

  // 0 by day, 1 at night, smooth ramp through dusk/dawn — used to fade
  // window/street lights in.
  get nightFactor() {
    const h = this.hour;
    if (h >= 7 && h <= 17.5) return 0;
    if (h < 5 || h > 20) return 1;
    if (h < 7) return (7 - h) / 2; // dawn ramp 5→7
    return (h - 17.5) / 2.5; // dusk ramp 17:30→20
  }
}
