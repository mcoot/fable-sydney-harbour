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

  // Amber/bronze tinted glass closing the shell mouths. Kept warm and mid
  // toned rather than near-black so the mouths don't read as voids by day.
  const glass = new THREE.MeshStandardMaterial({
    color: 0x8a6a45,
    roughness: 0.3,
    metalness: 0.25,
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
// Each sail is a volumetric, wind-filled canopy: an elliptical-arch
// cross-section (near-hemispherical — wide and low — at the southern tail,
// growing tall toward the north) swept along a rising ridge. The ridge
// climbs with a 1-cos ease: a long low tail sweeping up steeply to the peak
// right at the northern mouth, which is the iconic silhouette. The mouth is
// the full open elliptical arch at the north end.
//
// Parametrisation: u in [~0,1] runs south tail -> north mouth. At station u:
//   half-width  w(u) = baseWidth/2 * u^0.45   (fattens quickly off the tail)
//   arch height h(u) = archHeight * (1 - cos(u*pi/2))
//   cross-section: a = v*pi/2 for v in [-1,1]; point (w*sin a, h*cos a).
// The wall has real thickness: an inner surface offset inward along the
// cross-section ellipse normal, and the mouth is closed by a rim strip
// joining outer to inner — rendered in its own bright-white material so the
// cut edge reads as a crisp rib, not a dark seam.
//
// Geometry groups: 0 = outer surface, 1 = inner surface, 2 = mouth rim.
// Vertices are never shared across groups, so computeVertexNormals() keeps
// each patch smooth without bleeding across the sharp rim edge.

const U_MIN = 0.01; // avoid a fully degenerate point row at the tail tip

function sailWidth(baseWidth, u) {
  return 0.5 * baseWidth * Math.pow(u, 0.45);
}

function sailHeight(archHeight, u) {
  return archHeight * (1 - Math.cos((u * Math.PI) / 2));
}

function buildSailGeometry({
  archHeight,
  length,
  baseWidth,
  thickness,
  segU = 18,
  segV = 16,
}) {
  const outerGrid = [];
  const innerGrid = [];

  for (let iu = 0; iu <= segU; iu++) {
    const u = U_MIN + (1 - U_MIN) * (iu / segU);
    const w = sailWidth(baseWidth, u);
    const h = sailHeight(archHeight, u);
    const z = -length * u;
    const rowO = [];
    const rowI = [];
    for (let iv = 0; iv <= segV; iv++) {
      const a = (iv / segV) * Math.PI - Math.PI / 2; // -pi/2 (west) .. +pi/2
      const x = w * Math.sin(a);
      const y = h * Math.cos(a);
      rowO.push(new THREE.Vector3(x, y, z));
      // Inward offset along the 2D ellipse normal in the cross-section plane.
      const nx = Math.sin(a) / Math.max(w, 1e-3);
      const ny = Math.cos(a) / Math.max(h, 1e-3);
      const nl = Math.hypot(nx, ny) || 1;
      rowI.push(
        new THREE.Vector3(
          x - (thickness * nx) / nl,
          Math.max(y - (thickness * ny) / nl, 0),
          z
        )
      );
    }
    outerGrid.push(rowO);
    innerGrid.push(rowI);
  }

  const positions = [];
  function pushGrid(grid) {
    const idx = [];
    for (const row of grid) {
      const rowIdx = [];
      for (const p of row) {
        positions.push(p.x, p.y, p.z);
        rowIdx.push(positions.length / 3 - 1);
      }
      idx.push(rowIdx);
    }
    return idx;
  }

  const oi = pushGrid(outerGrid);
  const ii = pushGrid(innerGrid);
  // Duplicate the mouth rows so the rim strip gets its own vertices (and
  // therefore its own normals, keeping the rim edge sharp).
  const rimO = [];
  const rimI = [];
  for (let iv = 0; iv <= segV; iv++) {
    const po = outerGrid[segU][iv];
    positions.push(po.x, po.y, po.z);
    rimO.push(positions.length / 3 - 1);
    const pi = innerGrid[segU][iv];
    positions.push(pi.x, pi.y, pi.z);
    rimI.push(positions.length / 3 - 1);
  }

  // Winding: with T_u pointing north/up along the sweep and T_a pointing
  // east along the cross-section, the outward normal is T_a x T_u, so the
  // outer surface quads are wound (a, d, b), (b, d, c).
  const idxOuter = [];
  const idxInner = [];
  const idxRim = [];
  for (let iu = 0; iu < segU; iu++) {
    for (let iv = 0; iv < segV; iv++) {
      const a = oi[iu][iv];
      const b = oi[iu + 1][iv];
      const c = oi[iu + 1][iv + 1];
      const d = oi[iu][iv + 1];
      idxOuter.push(a, d, b, b, d, c);
      const a2 = ii[iu][iv];
      const b2 = ii[iu + 1][iv];
      const c2 = ii[iu + 1][iv + 1];
      const d2 = ii[iu][iv + 1];
      idxInner.push(a2, b2, d2, d2, b2, c2);
    }
  }
  // Mouth rim strip: faces north (-z).
  for (let iv = 0; iv < segV; iv++) {
    const oA = rimO[iv];
    const oB = rimO[iv + 1];
    const iA = rimI[iv];
    const iB = rimI[iv + 1];
    idxRim.push(oA, oB, iB, oA, iB, iA);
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

// Amber glass wall closing a mouth: an elliptical arch matching the shell
// cross-section, recessed under the rim.
function buildGlassGeometry(halfWidth, height) {
  const shape = new THREE.Shape();
  shape.moveTo(-halfWidth, 0);
  shape.absellipse(0, 0, halfWidth, height, Math.PI, 0, true);
  shape.closePath();
  return new THREE.ShapeGeometry(shape, 10);
}

// One complete sail: volumetric shell (outer/inner/rim materials) plus its
// recessed glass mouth. `mirrored` flips it to open south (louvre shells).
function makeSail(mats, { archHeight, length, baseWidth, thickness, mirrored = false }) {
  const group = new THREE.Group();

  let geom = buildSailGeometry({ archHeight, length, baseWidth, thickness });
  if (mirrored) geom = mirrorSailZ(geom);
  const shell = new THREE.Mesh(geom, [mats.shellOuter, mats.shellInner, mats.rim]);
  shell.castShadow = true;
  shell.receiveShadow = true;
  group.add(shell);

  // Glass just behind the mouth rim (deep recesses read as black caves from
  // afar), sized just inside the inner surface so it never pokes through.
  const uG = 0.97;
  const gW = Math.max(sailWidth(baseWidth, uG) * 0.95 - thickness * 0.5, 1);
  const gH = Math.max(sailHeight(archHeight, uG) * 0.95 - thickness * 0.5, 1);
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
// A shell cluster: nested ascending sails opening north, plus small louvre
// shells at the north end facing back south.
// ---------------------------------------------------------------------------

function buildShellCluster({
  mats,
  peakHeight, // tallest shell height above podium
  clusterLength, // south-north footprint
  clusterWidth,
  shellCount = 3,
  louvreCount = 1,
}) {
  const group = new THREE.Group();
  const CL = clusterLength;
  const CW = clusterWidth;

  for (let i = 0; i < shellCount; i++) {
    const t = shellCount > 1 ? i / (shellCount - 1) : 1;
    const archHeight = peakHeight * (0.5 + 0.5 * t);
    const length = CL * (0.45 + 0.35 * t);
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

  // Louvre shell(s): small counter-facing shells nested just inside the
  // tallest shell's mouth, filling its lower half — the real louvre walls
  // tuck under the big northern opening rather than standing apart in front.
  for (let j = 0; j < louvreCount; j++) {
    const archHeight = peakHeight * 0.48 * (1 - 0.15 * j);
    const length = CL * 0.2;
    const baseWidth = CW * 0.62;
    const sail = makeSail(mats, {
      archHeight,
      length,
      baseWidth,
      thickness: 0.6,
      mirrored: true,
    });
    // Mirrored geometry spans z in [0, +length] with the mouth at +length.
    // Mouth sits slightly south of the tallest shell's mouth (-0.5 CL) so
    // the small shell reads as nested inside it, not a separate blob.
    const mouthZ = -CL * 0.46;
    const x = louvreCount > 1 ? (j - (louvreCount - 1) / 2) * CW * 0.3 : 0;
    sail.position.set(x, 0, mouthZ - length);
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
    louvreCount: 2,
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
    louvreCount: 1,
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
    louvreCount: 0,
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

  group.userData.setNight = (f) => {
    const k = THREE.MathUtils.clamp(f, 0, 1);
    for (const m of glassMats) {
      m.emissive.setHex(0xffb060);
      m.emissiveIntensity = k * 1.4;
    }
    for (const m of shellMats) {
      m.emissive.setHex(0x3a5a7a);
      m.emissiveIntensity = k * 0.18;
    }
  };
  group.userData.setNight(0);

  return group;
}
