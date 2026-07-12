// Sydney Opera House — stylised low-poly model.
//
// Module contract: see docs/architecture.md / js/landmarks/index.js.
//   export function createOperaHouse() -> THREE.Group
//   units = metres, y=0 is quay level, +x = east, -z = north.
//   Podium long axis runs along z; tall shells toward -z (north),
//   monumental steps at +z (south). Footprint centred on the origin.
import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Shared materials
// ---------------------------------------------------------------------------

function makeMaterials() {
  const granite = new THREE.MeshStandardMaterial({
    color: 0xd9c3ab,
    roughness: 0.92,
    metalness: 0.02,
  });

  const graniteDark = new THREE.MeshStandardMaterial({
    color: 0xc7ac8f,
    roughness: 0.95,
    metalness: 0.02,
  });

  // Just-off-white glossy tile material (no grey tint). DoubleSide as a
  // safety net so the shells never render dark from any angle even if a
  // normal ends up flipped.
  const shellOuter = new THREE.MeshStandardMaterial({
    color: 0xf7f3ec,
    roughness: 0.35,
    metalness: 0.04,
    side: THREE.DoubleSide,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });

  // Interior face of the shells, visible through the mouths.
  const shellInner = new THREE.MeshStandardMaterial({
    color: 0xf3ede1,
    roughness: 0.55,
    metalness: 0.02,
    side: THREE.DoubleSide,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });

  // Bright white rim strips along the cut edges of each shell so the edges
  // read as crisp tiled ribs, never dark seams.
  const rim = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.45,
    metalness: 0.03,
    side: THREE.DoubleSide,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });

  // Bronze tinted glass closing the shell mouths: dark but reflective, so
  // by day it picks up sky instead of reading as a flat brown wall (or, at
  // the other extreme, a void).
  const glass = new THREE.MeshStandardMaterial({
    color: 0x5a442e,
    roughness: 0.18,
    metalness: 0.55,
    side: THREE.DoubleSide,
    emissive: 0x3a1c08,
    emissiveIntensity: 0,
  });

  const bronze = new THREE.MeshStandardMaterial({
    color: 0x4a3222,
    roughness: 0.5,
    metalness: 0.6,
  });

  return { granite, graniteDark, shellOuter, shellInner, rim, glass, bronze };
}

// ---------------------------------------------------------------------------
// Shell construction
// ---------------------------------------------------------------------------
//
// Each sail is a pointed vault swept along a rising ridge — Utzon's shells
// are all cut from one sphere, and what reads from any distance is (a) the
// creased ridge line peaking right at the mouth and (b) the forward lean of
// that peak over the glass below it.
//
// Parametrisation: u in [~0,1] runs south tail -> north mouth. At station u:
//   half-width  w(u) = baseWidth/2 * u^0.7
//   ridge height h(u) = archHeight * u^1.5      (peak AT the mouth)
//   z(u, y)     = -length*u - lean*(y/H)^1.6    (top overhangs the base)
// The cross-section is a gothic arch: two circular arcs meeting at the
// apex with a crease, so the ridge reads as a chevron, not a dome. The two
// halves are separate vertex patches (no shared apex vertices), which keeps
// the crease sharp through computeVertexNormals().
//
// The wall has real thickness: an inner surface offset inward along the arc
// normal, and the mouth is closed by a rim strip joining outer to inner —
// rendered in its own bright-white material so the cut edge reads as a
// crisp tiled rib, not a dark seam.
//
// Geometry groups: 0 = outer surface, 1 = inner surface, 2 = mouth rim.

const U_MIN = 0.04; // avoid a fully degenerate point row at the tail tip

function sailWidth(baseWidth, u) {
  return Math.max(0.5 * baseWidth * Math.pow(u, 0.7), 0.4);
}

function sailHeight(archHeight, u) {
  return Math.max(archHeight * Math.pow(u, 1.5), 0.2);
}

// Point on the gothic-arch cross-section. side = ±1 (east/west half),
// v in [0,1] runs base -> apex. Returns the point and the outward arc
// normal in the cross-section plane.
function gothicPoint(w, h, side, v) {
  const k = (h * h - w * w) / (2 * w); // arc centre offset (gothic for h>w)
  const R = w + k;
  const th1 = Math.atan2(h, -k);
  const th = Math.PI + (th1 - Math.PI) * v;
  const x = -(k + R * Math.cos(th));
  const y = R * Math.sin(th);
  return { x: side * x, y, nx: side * -Math.cos(th), ny: Math.sin(th) };
}

function buildSailGeometry({
  archHeight,
  length,
  baseWidth,
  thickness,
  lean = archHeight * 0.18,
  segU = 16,
  segV = 10,
}) {
  const positions = [];
  const idxOuter = [];
  const idxInner = [];
  const idxRim = [];

  const push = (x, y, z) => {
    positions.push(x, y, z);
    return positions.length / 3 - 1;
  };
  const quad = (idx, a, b, c, d) => idx.push(a, d, b, b, d, c); // a→b along u

  // Build each half (west, east) as its own patch so the ridge crease and
  // the rim edge both keep sharp normals.
  for (const side of [-1, 1]) {
    const outer = [];
    const inner = [];
    for (let iu = 0; iu <= segU; iu++) {
      const u = U_MIN + (1 - U_MIN) * (iu / segU);
      const w = sailWidth(baseWidth, u);
      const h = sailHeight(archHeight, u);
      const rowO = [];
      const rowI = [];
      for (let iv = 0; iv <= segV; iv++) {
        const v = iv / segV;
        const p = gothicPoint(w, h, side, v);
        const z = -length * u - lean * Math.pow(Math.max(p.y, 0) / archHeight, 1.6);
        rowO.push(new THREE.Vector3(p.x, p.y, z));
        // Inner surface: offset inward along the arc normal; at the apex the
        // two halves' normals lean apart, so force a straight-down offset
        // there to keep the halves meeting at one inner ridge.
        const ix = iv === segV ? 0 : p.x - thickness * p.nx;
        const iy = iv === segV ? p.y - thickness : Math.max(p.y - thickness * p.ny, 0);
        rowI.push(new THREE.Vector3(ix, iy, z));
      }
      outer.push(rowO);
      inner.push(rowI);
    }

    const oi = outer.map((row) => row.map((p) => push(p.x, p.y, p.z)));
    const ii = inner.map((row) => row.map((p) => push(p.x, p.y, p.z)));
    // Duplicate mouth rows for the rim strip (own vertices → sharp edge).
    const rimO = outer[segU].map((p) => push(p.x, p.y, p.z));
    const rimI = inner[segU].map((p) => push(p.x, p.y, p.z));

    for (let iu = 0; iu < segU; iu++) {
      for (let iv = 0; iv < segV; iv++) {
        // Winding flips with side so the outer face always points outward.
        if (side > 0) {
          quad(idxOuter, oi[iu][iv], oi[iu + 1][iv], oi[iu + 1][iv + 1], oi[iu][iv + 1]);
          quad(idxInner, ii[iu][iv + 1], ii[iu + 1][iv + 1], ii[iu + 1][iv], ii[iu][iv]);
        } else {
          quad(idxOuter, oi[iu][iv + 1], oi[iu + 1][iv + 1], oi[iu + 1][iv], oi[iu][iv]);
          quad(idxInner, ii[iu][iv], ii[iu + 1][iv], ii[iu + 1][iv + 1], ii[iu][iv + 1]);
        }
      }
    }
    for (let iv = 0; iv < segV; iv++) {
      if (side > 0) {
        quad(idxRim, rimO[iv], rimI[iv], rimI[iv + 1], rimO[iv + 1]);
      } else {
        quad(idxRim, rimI[iv], rimO[iv], rimO[iv + 1], rimI[iv + 1]);
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex([...idxOuter, ...idxInner, ...idxRim]);
  geom.addGroup(0, idxOuter.length, 0);
  geom.addGroup(idxOuter.length, idxInner.length, 1);
  geom.addGroup(idxOuter.length + idxInner.length, idxRim.length, 2);
  geom.computeVertexNormals();
  return geom;
}

// Mirror a sail in z (mouth opens south instead of north) for the louvre
// shells, re-winding triangles and recomputing normals. Group ranges are
// unchanged by the in-place flip.
function mirrorSailZ(geom) {
  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, -pos.getZ(i));
  pos.needsUpdate = true;
  const arr = geom.getIndex().array;
  for (let i = 0; i < arr.length; i += 3) {
    const t = arr[i + 1];
    arr[i + 1] = arr[i + 2];
    arr[i + 2] = t;
  }
  geom.getIndex().needsUpdate = true;
  geom.computeVertexNormals();
  return geom;
}

// Glass wall closing a mouth: a gothic arch matching the shell
// cross-section, tucked just behind the rim.
function buildGlassGeometry(halfWidth, height, segs = 12) {
  const shape = new THREE.Shape();
  shape.moveTo(-halfWidth, 0);
  for (const side of [-1, 1]) {
    // west base -> apex, then apex -> east base
    for (let i = 1; i <= segs; i++) {
      const v = side < 0 ? i / segs : 1 - i / segs;
      const p = gothicPoint(halfWidth, height, side, v);
      shape.lineTo(p.x, p.y);
    }
  }
  shape.closePath();
  return new THREE.ShapeGeometry(shape, 4);
}

// One complete sail: volumetric shell (outer/inner/rim materials) plus its
// glass mouth wall. `mirrored` flips it to open south (foyer shells).
function makeSail(mats, { archHeight, length, baseWidth, thickness, lean, mirrored = false }) {
  const group = new THREE.Group();

  let geom = buildSailGeometry({ archHeight, length, baseWidth, thickness, lean });
  if (mirrored) geom = mirrorSailZ(geom);
  const shell = new THREE.Mesh(geom, [mats.shellOuter, mats.shellInner, mats.rim]);
  shell.castShadow = true;
  shell.receiveShadow = true;
  group.add(shell);

  // Glass close behind the mouth base (deep recesses read as black caves
  // from afar); the leaning ridge overhangs it, which is the real look.
  const uG = 0.96;
  const gW = Math.max(sailWidth(baseWidth, uG) * 0.94 - thickness * 0.5, 1);
  const gH = Math.max(sailHeight(archHeight, uG) * 0.94 - thickness * 0.5, 1);
  const glass = new THREE.Mesh(buildGlassGeometry(gW, gH), mats.glass);
  const gZ = length * uG * (mirrored ? 1 : -1);
  if (!mirrored) glass.rotation.y = Math.PI; // face north
  glass.position.set(0, 0.05, gZ);
  glass.castShadow = true;
  glass.receiveShadow = true;
  group.add(glass);

  return group;
}

// ---------------------------------------------------------------------------
// Podium
// ---------------------------------------------------------------------------

function buildPodium(mats) {
  const group = new THREE.Group();
  const lenZ = 185;
  const widX = 120;
  const podiumH = 12;

  const deck = new THREE.Mesh(
    new THREE.BoxGeometry(widX, podiumH, lenZ),
    mats.granite
  );
  deck.position.y = podiumH / 2;
  deck.castShadow = true;
  deck.receiveShadow = true;
  group.add(deck);

  // Monumental staircase sweeping up from the south (+z) end. Modelled as a
  // stack of shrinking, rising box treads spanning most of the podium width.
  const stairDepth = 46;
  const stairSteps = 18;
  const stairWid = widX * 0.94;
  for (let i = 0; i < stairSteps; i++) {
    const t = i / (stairSteps - 1);
    const stepH = podiumH / stairSteps;
    const stepW = stairWid * (1 - t * 0.12);
    const stepDepth = stairDepth / stairSteps;
    const step = new THREE.Mesh(
      new THREE.BoxGeometry(stepW, stepH, stepDepth),
      mats.graniteDark
    );
    step.position.set(
      0,
      stepH * (i + 0.5),
      lenZ / 2 + stairDepth / 2 - stepDepth * (i + 0.5)
    );
    step.castShadow = true;
    step.receiveShadow = true;
    group.add(step);
  }

  // Stepped terraces along the east/west long sides.
  const terraceTiers = 3;
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < terraceTiers; i++) {
      const tierH = podiumH / (terraceTiers + 1);
      const tierDepth = 6 - i * 1.4;
      const terrace = new THREE.Mesh(
        new THREE.BoxGeometry(tierDepth * 2, tierH, lenZ * 0.72),
        mats.graniteDark
      );
      const xEdge = (widX / 2 - tierDepth) * side;
      terrace.position.set(xEdge, podiumH - tierH * (i + 0.5), -lenZ * 0.06);
      terrace.castShadow = true;
      terrace.receiveShadow = true;
      group.add(terrace);
    }
  }

  return group;
}

// ---------------------------------------------------------------------------
// A shell cluster: nested ascending chevron sails opening north, plus a
// small counter-facing foyer shell over the southern end (the pair of
// shells above the monumental steps on the real building).
// ---------------------------------------------------------------------------

function buildShellCluster({
  mats,
  peakHeight, // tallest shell height above podium
  clusterLength, // south-north footprint
  clusterWidth,
  shellCount = 3,
  foyerShell = true,
}) {
  const group = new THREE.Group();
  const CL = clusterLength;
  const CW = clusterWidth;

  for (let i = 0; i < shellCount; i++) {
    const t = shellCount > 1 ? i / (shellCount - 1) : 1;
    const archHeight = peakHeight * (0.48 + 0.52 * t);
    const length = CL * (0.42 + 0.38 * t);
    const baseWidth = CW * (0.7 + 0.3 * t);
    const thickness = Math.min(0.9 + 0.6 * t, archHeight * 0.06);

    const sail = makeSail(mats, { archHeight, length, baseWidth, thickness });
    // Mouth positions cascade north: +0.1 CL for the smallest shell down to
    // -0.5 CL (cluster north edge) for the tallest. Geometry spans
    // z in [-length, 0] from its southern tip.
    const mouthZ = CL * (0.1 - 0.6 * t);
    const tipZ = mouthZ + length;
    const x = (i - (shellCount - 1) / 2) * CW * 0.04;
    sail.position.set(x, 0, tipZ);
    group.add(sail);
  }

  // Foyer shell: a low sail at the southern end of the cluster opening
  // south over the steps, ridge leaning back over its own glass.
  if (foyerShell) {
    const length = CL * 0.24;
    const sail = makeSail(mats, {
      archHeight: peakHeight * 0.34,
      length,
      baseWidth: CW * 0.74,
      thickness: 0.8,
      mirrored: true,
    });
    // Mirrored geometry spans z in [0, +length] with the mouth at +length;
    // its tail tucks under the smallest north-facing shell.
    const mouthZ = CL * 0.42;
    sail.position.set(0, 0, mouthZ - length);
    group.add(sail);
  }

  return group;
}

// ---------------------------------------------------------------------------
// Public factory
// ---------------------------------------------------------------------------

export function createOperaHouse() {
  const group = new THREE.Group();
  group.name = 'operaHouse';

  const mats = makeMaterials();

  const podium = buildPodium(mats);
  group.add(podium);

  const podiumTopY = 12;
  const podiumLenZ = 185;

  // Concert Hall — west (-x), taller, peak 55 m above podium (67 m total).
  const concertHall = buildShellCluster({
    mats,
    peakHeight: 55,
    clusterLength: podiumLenZ * 0.62,
    clusterWidth: 52,
    shellCount: 3,
  });
  concertHall.position.set(-30, podiumTopY, -8);
  group.add(concertHall);

  // Opera Theatre — east (+x), slightly smaller, peak 49 m above podium.
  const operaTheatre = buildShellCluster({
    mats,
    peakHeight: 49,
    clusterLength: podiumLenZ * 0.56,
    clusterWidth: 46,
    shellCount: 3,
  });
  operaTheatre.position.set(32, podiumTopY, -4);
  group.add(operaTheatre);

  // Bennelong Restaurant — small third cluster, south-west of the main pair.
  const bennelong = buildShellCluster({
    mats,
    peakHeight: 15,
    clusterLength: 34,
    clusterWidth: 26,
    shellCount: 2,
    foyerShell: false,
  });
  bennelong.position.set(-46, podiumTopY, 58);
  group.add(bennelong);

  // Minimal bronze colonnade hint along the southern forecourt.
  const colonnade = new THREE.Mesh(
    new THREE.BoxGeometry(110, 3, 4),
    mats.bronze
  );
  colonnade.position.set(0, podiumTopY + 1.5, 80);
  colonnade.castShadow = true;
  colonnade.receiveShadow = true;
  group.add(colonnade);

  // --- Night lighting -------------------------------------------------------
  const glassMats = [mats.glass];
  const shellMats = [mats.shellOuter, mats.shellInner, mats.rim];

  // Vivid easter egg 🎨 — drag the slider into 21:00–23:00 and the sails run
  // a slow colour wash (the outer and inner shells offset in hue, like the
  // festival projections). update() only records the clock; setNight() runs
  // after it each frame (landmarks/index.js order) and paints accordingly.
  let vividT = 0;
  let hour = 13;
  group.userData.update = (dt, dayCycle) => {
    vividT += dt;
    if (dayCycle) hour = dayCycle.hour;
  };

  group.userData.setNight = (f) => {
    const k = THREE.MathUtils.clamp(f, 0, 1);
    for (const m of glassMats) {
      m.emissive.setHex(0xffb060);
      m.emissiveIntensity = k * 1.4;
    }
    const vivid = Math.max(0, Math.min((hour - 21) * 4, (23 - hour) * 4, 1));
    if (vivid > 0) {
      const hue = (vividT * 0.022) % 1;
      mats.shellOuter.emissive.setHSL(hue, 0.85, 0.5);
      mats.shellOuter.emissiveIntensity = k * 0.18 * (1 - vivid) + 1.0 * vivid;
      mats.shellInner.emissive.setHSL((hue + 0.22) % 1, 0.85, 0.45);
      mats.shellInner.emissiveIntensity = k * 0.18 * (1 - vivid) + 0.8 * vivid;
      mats.rim.emissive.setHSL((hue + 0.1) % 1, 0.7, 0.4);
      mats.rim.emissiveIntensity = k * 0.18 * (1 - vivid) + 0.6 * vivid;
    } else {
      for (const m of shellMats) {
        m.emissive.setHex(0x3a5a7a);
        m.emissiveIntensity = k * 0.18;
      }
    }
  };
  group.userData.setNight(0);

  return group;
}
