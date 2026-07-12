// The harbour / ocean. One large plane at y=0 with a lightweight animated
// shader — terrain drops below it wherever there is water, so the coastline
// comes from the terrain, not this mesh.
import * as THREE from 'three';
import { extentLocal } from './geo.js';

export function createWater() {
  const ext = extentLocal();
  const pad = 30000; // run past the modelled extent so the horizon is ocean
  const w = ext.maxX - ext.minX + pad * 2;
  const h = ext.maxZ - ext.minZ + pad * 2;

  const geo = new THREE.PlaneGeometry(w, h, 1, 1);
  const uniforms = {
    uTime: { value: 0 },
    uDayColor: { value: new THREE.Color(0x1d5f8a) },
    uNightColor: { value: new THREE.Color(0x0b1a2c) },
    uNight: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.5, 0.8, -0.3) },
    uSunColor: { value: new THREE.Color(0xfff4e0) },
    uFogColor: { value: new THREE.Color(0xbcd8ec) },
    uFogNear: { value: 9000 },
    uFogFar: { value: 42000 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uDayColor;
      uniform vec3 uNightColor;
      uniform float uNight;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      varying vec3 vWorld;

      // Cheap layered ripple normal.
      vec3 waveNormal(vec2 p, float t) {
        float n1 = sin(p.x * 0.045 + t * 1.1) * cos(p.y * 0.038 - t * 0.9);
        float n2 = sin(p.x * 0.013 - t * 0.5 + p.y * 0.017);
        float n3 = sin((p.x + p.y) * 0.09 + t * 1.7);
        float dx = n1 * 0.35 + n2 * 0.5 + n3 * 0.15;
        float dz = cos(p.y * 0.041 + t) * 0.4 + n2 * 0.4;
        return normalize(vec3(dx * 0.22, 1.0, dz * 0.22));
      }

      void main() {
        vec3 base = mix(uDayColor, uNightColor, uNight);
        float dist = distance(cameraPosition, vWorld);
        // Ripples are ~140 m features: once a pixel covers that, the
        // sin-field aliases into diagonal moire stripes. Flatten the normal
        // toward calm water with distance so the far ocean stays clean.
        float ripple = 1.0 - smoothstep(2500.0, 10000.0, dist);
        vec3 n = normalize(mix(vec3(0.0, 1.0, 0.0), waveNormal(vWorld.xz, uTime), ripple));
        vec3 viewDir = normalize(cameraPosition - vWorld);
        vec3 sunDir = normalize(uSunDir);

        // Specular sun glitter (fades with the ripples; a flat far ocean
        // would otherwise show one giant mirror highlight).
        vec3 halfV = normalize(viewDir + sunDir);
        float spec = pow(max(dot(n, halfV), 0.0), 140.0) * (1.0 - uNight * 0.55) * (0.15 + 0.85 * ripple);

        // Fresnel-ish brightening at grazing angles.
        float fres = pow(1.0 - max(dot(viewDir, vec3(0.0, 1.0, 0.0)), 0.0), 3.0);
        vec3 col = base + fres * mix(vec3(0.10, 0.16, 0.20), vec3(0.02, 0.03, 0.06), uNight);
        col += uSunColor * spec * 0.9;

        // Subtle ripple shading.
        col *= 0.92 + 0.08 * max(dot(n, sunDir), 0.0);

        float fog = smoothstep(uFogNear, uFogFar, dist);
        col = mix(col, uFogColor, fog);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set((ext.minX + ext.maxX) / 2, 0, (ext.minZ + ext.maxZ) / 2);
  mesh.receiveShadow = false;
  mesh.name = 'water';

  mesh.userData.update = (dt, dayCycle, scene) => {
    uniforms.uTime.value += dt;
    uniforms.uNight.value = dayCycle.nightFactor;
    uniforms.uSunDir.value.copy(dayCycle.sun.position).normalize();
    uniforms.uSunColor.value.copy(dayCycle.sun.color).multiplyScalar(dayCycle.sun.intensity);
    uniforms.uFogColor.value.copy(scene.fog.color);
    uniforms.uFogNear.value = scene.fog.near;
    uniforms.uFogFar.value = scene.fog.far;
  };

  return mesh;
}
