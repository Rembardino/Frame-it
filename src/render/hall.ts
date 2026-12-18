/**
 * Palazzetto al coperto per basket, pallavolo e boxe: pareti imbottite, soffitto con travi e fari appesi, striscioni.
 * Le misure vengono dalle tribune (stage.ts: standsAndSeats), quindi la sala le abbraccia su tutti i lati.
 * Origine = pavimento dell'impianto (il gruppo `venue` in stage.ts sta già alla quota giusta).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG, SPORT } from '../config';
import { propObject, withProps } from './props';
import sponsorsURL from '../assets/stadium/wall-sponsors.webp?url';
import bannersURL from '../assets/stadium/banners.webp?url';

/** Immagini generate (src/assets/stadium): caricate una volta; finché non arrivano restano i disegni di ripiego. */
const load = (url: string) => new Promise<HTMLImageElement>((resolve) => {
  const img = new Image(); img.onload = () => resolve(img); img.onerror = () => resolve(img); img.src = url;
});
const art = { sponsors: load(sponsorsURL), banners: load(bannersURL) };
/** Sponsor: foglio 2×8 di pannelli 6:1. Quattro per sport (pallavolo, boxe...) più quattro neutri per riempire. */
const SPONSOR_FIRST = { basket: 0, pallavolo: 4, boxe: 8 } as const;

/** Tinte per sport: parete, fascia imbottita, accento (strisce, striscioni). */
const THEME = {
  basket: { wall: '#1b2540', pad: '#2a1f35', accent: '#ff8a2b', lamp: 0xfff1d8, beams: false },
  pallavolo: { wall: '#183a4d', pad: '#1f6f86', accent: '#ffd23f', lamp: 0xf4f9ff, beams: false },
  boxe: { wall: '#1a2236', pad: '#2a1519', accent: '#d8403f', lamp: 0xffe9c8, beams: true },
} as const;

/** Parete a pannelli: fascia imbottita in basso, nervature, striscia colorata a mezza altezza. Si ripete ogni 8 m. */
function wallTexture(theme: (typeof THEME)[keyof typeof THEME]) {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = theme.wall; g.fillRect(0, 0, 1024, 512);
  for (let x = 0; x < 1024; x += 64) {
    g.fillStyle = 'rgba(255,255,255,0.045)'; g.fillRect(x, 0, 6, 512);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + 6, 0, 4, 512);
  }
  const pad = g.createLinearGradient(0, 320, 0, 512);
  pad.addColorStop(0, theme.pad); pad.addColorStop(1, '#05070b');
  g.fillStyle = pad; g.fillRect(0, 320, 1024, 192);
  for (let x = 0; x < 1024; x += 128) { g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x, 320, 4, 192); }
  g.fillStyle = theme.accent; g.fillRect(0, 304, 1024, 14);
  g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(0, 318, 1024, 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping; tex.anisotropy = 4;
  // Pannelli sponsor sulla fascia imbottita: due ogni 8 m, 3,6 m × 0,6 m (il canvas è 128 px/m in larga e 64 px/m in alto).
  void art.sponsors.then((img) => {
    if (!img.naturalWidth) return;
    const first = SPONSOR_FIRST[SPORT as keyof typeof SPONSOR_FIRST];
    [0, 1].forEach((k) => {
      const cell = first + k * 2 + (k ? 1 : 0), sx = (cell % 2) * 768, sy = Math.floor(cell / 2) * 128;
      g.drawImage(img, sx, sy, 768, 128, 40 + k * 512, 372, 460, 77);
    });
    tex.needsUpdate = true;
  });
  return tex;
}

/** Striscione da torneo: telo scuro, scudo, stelle e un numero d'anno inventato. */
function bannerTexture(accent: string, seed: number) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 512;
  const g = c.getContext('2d')!;
  g.scale(2, 2);
  g.fillStyle = '#10141f'; g.fillRect(0, 0, 128, 256);
  g.fillStyle = accent; g.fillRect(0, 0, 128, 14); g.fillRect(0, 242, 128, 14);
  g.beginPath(); g.moveTo(24, 52); g.lineTo(104, 52); g.lineTo(104, 128); g.quadraticCurveTo(64, 188, 24, 128); g.closePath();
  g.fillStyle = accent; g.fill();
  g.fillStyle = '#10141f'; g.font = 'italic bold 54px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('FI', 64, 106);
  g.fillStyle = '#f2efe6'; g.font = 'bold 34px Arial'; g.fillText(String(2008 + (seed * 3) % 17), 64, 210);
  g.fillStyle = accent; g.font = '20px Arial';
  g.fillText('★ ★ ★', 64, 30 + 0);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  // Striscioni generati: 6 teli 256×512 affiancati (due per sport). Quando arrivano coprono il disegno di ripiego.
  void art.banners.then((img) => {
    if (!img.naturalWidth) return;
    const cell = SPONSOR_FIRST[SPORT as keyof typeof SPONSOR_FIRST] / 2 + (seed % 2);
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 256, 512); g.drawImage(img, cell * 256, 0, 256, 512, 0, 0, 256, 512);
    tex.needsUpdate = true;
  });
  return tex;
}

export function hall(screenTop: number, glow: THREE.Texture, scoreboard: THREE.Texture) {
  const theme = THEME[SPORT as keyof typeof THEME];
  const { length: L, width: W } = CONFIG.pitch;
  const { rowsFar, rowsEnd } = CONFIG.crowd;
  // Muri subito dietro le tribune (muro di fondo + corridoio), il lato camera più indietro della camera stessa.
  const X = L / 2 + 6 + rowsEnd * 0.9 + 2.2;
  const zFar = W / 2 + 6 + rowsFar * 0.9 + 2.2;
  const zNear = Math.max(CONFIG.camera.position.z + 9, W / 2 + 12);
  const H = Math.max(12, screenTop + 2);
  const group = new THREE.Group();
  const cz = (zNear - zFar) / 2, depth = zNear + zFar;

  // Pareti.
  const wall = (width: number, x: number, z: number, rotY: number) => {
    const tex = wallTexture(theme); tex.repeat.set(width / 8, 1);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(width, 8).translate(0, 4, 0), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
    // La texture copre i primi 8 m; sopra, il resto della parete continua in tinta unita.
    const top = new THREE.Mesh(new THREE.PlaneGeometry(width, Math.max(0.1, H - 8)).translate(0, 8 + (H - 8) / 2, 0), new THREE.MeshStandardMaterial({ color: theme.wall, roughness: 1 }));
    m.add(top);
    m.position.set(x, 0, z); m.rotation.y = rotY;
    return m;
  };
  group.add(wall(2 * X, 0, -zFar, 0), wall(2 * X, 0, zNear, Math.PI), wall(depth, -X, cz, Math.PI / 2), wall(depth, X, cz, -Math.PI / 2));

  // Soffitto e travi (reticolo di acciaio scuro).
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(2 * X, depth).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x151a24, roughness: 1, emissive: 0x06080c }));
  ceiling.position.set(0, H, cz);
  group.add(ceiling);
  const steel = new THREE.MeshStandardMaterial({ color: 0x2b323d, roughness: 0.5, metalness: 0.6 });
  const beams: THREE.BufferGeometry[] = [];
  for (let x = -X + 4; x < X; x += 8) beams.push(new THREE.BoxGeometry(0.45, 0.6, depth).translate(x, H - 0.3, cz));
  for (let z = -zFar + 4; z < zNear; z += 8) beams.push(new THREE.BoxGeometry(2 * X, 0.45, 0.45).translate(0, H - 0.75, z));
  const rig = theme.beams ? new THREE.Group() : group;
  if (rig !== group) group.add(rig);
  rig.add(new THREE.Mesh(mergeGeometries(beams)!, steel));
  beams.forEach((b) => b.dispose());

  // Fari appesi sopra il campo: due file (basket, pallavolo) o un anello quadrato sopra il ring.
  const lampMat = new THREE.MeshBasicMaterial({ color: theme.lamp });
  const rigY = theme.beams ? Math.min(H - 1.5, 8.2) : H - 2.2;
  const rigs: { from: THREE.Vector3; to: THREE.Vector3 }[] = [];
  if (theme.beams) {
    const r = 4.5;
    rigs.push({ from: new THREE.Vector3(-r, rigY, -r), to: new THREE.Vector3(r, rigY, -r) }, { from: new THREE.Vector3(r, rigY, -r), to: new THREE.Vector3(r, rigY, r) },
      { from: new THREE.Vector3(r, rigY, r), to: new THREE.Vector3(-r, rigY, r) }, { from: new THREE.Vector3(-r, rigY, r), to: new THREE.Vector3(-r, rigY, -r) });
  } else {
    for (const x of [-L * 0.28, L * 0.28]) rigs.push({ from: new THREE.Vector3(x, rigY, -W / 2 - 1), to: new THREE.Vector3(x, rigY, W / 2 + 1) });
  }
  const bars: THREE.BufferGeometry[] = [], lamps: THREE.BufferGeometry[] = [], hangers: THREE.BufferGeometry[] = [];
  for (const { from, to } of rigs) {
    const len = from.distanceTo(to), mid = from.clone().add(to).multiplyScalar(0.5), alongX = Math.abs(to.x - from.x) > Math.abs(to.z - from.z);
    bars.push(new THREE.BoxGeometry(alongX ? len : 0.3, 0.3, alongX ? 0.3 : len).translate(mid.x, rigY, mid.z));
    const n = Math.max(3, Math.round(len / 1.6));
    for (let i = 0; i <= n; i++) {
      const p = from.clone().lerp(to, i / n);
      lamps.push(new THREE.BoxGeometry(0.7, 0.14, 0.7).translate(p.x, rigY - 0.24, p.z));
    }
    for (const t of [0.1, 0.9]) { const p = from.clone().lerp(to, t); hangers.push(new THREE.CylinderGeometry(0.04, 0.04, H - rigY, 6).translate(p.x, (H + rigY) / 2, p.z)); }
  }
  rig.add(new THREE.Mesh(mergeGeometries(bars)!, steel), new THREE.Mesh(mergeGeometries(hangers)!, steel), new THREE.Mesh(mergeGeometries(lamps)!, lampMat));
  [...bars, ...hangers, ...lamps].forEach((g) => g.dispose());
  // Alone dei fari principali: pochi sprite additivi, non uno per lampada.
  const haloMat = new THREE.SpriteMaterial({ map: glow, color: theme.lamp, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55, fog: false });
  for (const { from, to } of rigs) for (const t of theme.beams ? [0.5] : [0.15, 0.5, 0.85]) {
    const s = new THREE.Sprite(haloMat); s.position.copy(from).lerp(to, t).setY(rigY - 0.35); s.scale.setScalar(theme.beams ? 5 : 4.2); rig.add(s);
  }
  // Un solo velo per fascio, trasparente sulle tangenti e alla base.
  let update;
  if (theme.beams) {
    const cone = new THREE.CylinderGeometry(.13, 1.65, 1, 24, 1, true).translate(0, -.5, 0);
    const haze = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide,
      vertexShader: `
        varying vec2 fade;
        void main() {
          vec4 p = modelViewMatrix * vec4(position,1.);
          fade = vec2(dot(normalize(normalMatrix * normal),normalize(p.xyz)),uv.y);
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: `
        varying vec2 fade;
        void main() {
          gl_FragColor = vec4(.58,.73,1.,.48 * pow(clamp(fade.x,0.,1.),4.) * fade.y);
        }`,
    });
    const dust = [];
    for (const { from } of rigs) {
      const beam = new THREE.Mesh(cone, haze);
      beam.position.copy(from).setY(rigY - .33);
      const dir = new THREE.Vector3(from.x * .27, .7, from.z * .27).sub(beam.position);
      beam.scale.y = dir.length();
      beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.normalize());
      rig.add(beam);
      for (let i = 0; i < 80; i++) {
        const t = (i * .618 % 1) * .8 + .15;
        dust.push(from.x * (1 - .73*t) + t*Math.sin(13*i), rigY - .33 - 7*t, from.z * (1 - .73*t) + t*Math.cos(23*i));
      }
    }
    const motes = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(dust,3)),
      new THREE.PointsMaterial({ size: .026, color: 0xfff0cc, opacity: .31, transparent: true, depthWrite: false }));
    rig.add(motes);
    update = (camera: THREE.Camera, time: number) => {
      rig.visible = camera.position.y < rigY - 1.4;
      motes.position.set(.13*Math.sin(time*.7), .23*Math.cos(time*.44), .15*Math.sin(time*.4));
    };
  }

  // Striscioni appesi sui lati lunghi e sul fondo, davanti alle pareti.
  const banner = new THREE.PlaneGeometry(2, 4);
  const place = (i: number, x: number, z: number, rotY: number) => {
    const map = bannerTexture(theme.accent, i);
    const m = new THREE.Mesh(banner, theme.beams
      ? new THREE.MeshBasicMaterial({ map, color: 0x929099 })
      : new THREE.MeshStandardMaterial({ map, roughness: .95, side: THREE.DoubleSide }));
    if (theme.beams) m.scale.set(1.17, 1.26, 1);
    m.position.set(x, theme.beams ? 6.35 : H - 3.2, z); m.rotation.y = rotY; group.add(m);
  };
  let n = 0;
  for (let x = -X + 8; x < X - 4; x += 9) place(n++, x, -zFar + 0.35, 0);
  for (const side of [-1, 1]) for (let z = -zFar + 9; z < zNear - 8; z += 10) place(n++, side * (X - 0.35), z, side > 0 ? -Math.PI / 2 : Math.PI / 2);

  // Oggetti di Blender (scripts/blender/arena.py): tabellone a quattro facce appeso sopra il campo, tunnel dei giocatori e uscite
  // nei cantoni liberi fra le tribune e le pareti di testa, dove la camera li vede ruotando.
  withProps('arena', (props) => {
    const put = (name: string, x: number, y: number, z: number, rotY: number) => {
      const o = propObject(props[name]); o.position.set(x, y, z); o.rotation.y = rotY; group.add(o); return o;
    };
    if (!theme.beams) {
      put('jumbotron', 0, H - 0.3, 0, 0);
      const face = new THREE.PlaneGeometry(3.7, 2.1);
      for (let i = 0; i < 4; i++) {
        const screen = new THREE.Mesh(face, new THREE.MeshBasicMaterial({ map: scoreboard }));
        screen.rotation.y = i * Math.PI / 2; screen.position.set(Math.sin(i * Math.PI / 2) * 1.97, H - 0.3 - 1.35, Math.cos(i * Math.PI / 2) * 1.97);
        group.add(screen);
      }
    }
    const far = -(W / 2 + 2.5 + zFar) / 2, near = (W / 2 + 2.5 + zNear) / 2;
    for (const side of [-1, 1]) {
      const rot = side > 0 ? -Math.PI / 2 : Math.PI / 2, wallX = side * (X - 0.05);
      const tunnel = put('tunnel', wallX, 0, far, rot);
      if (theme.beams) {
        tunnel.position.set(side*7.35, 0, 7.1);
        tunnel.rotation.y = -side*2.35;
        const mouth = document.createElement('canvas');
        mouth.width = 512; mouth.height = 384;
        const ink = mouth.getContext('2d')!;
        ink.fillStyle = '#09091a'; ink.fillRect(0,0,512,384);
        ink.strokeStyle = side > 0 ? '#497ffc' : '#f23353';
        for (let i=0; i<6; i++) {
          const d = .76**i;
          ink.globalAlpha = d; ink.lineWidth = 6*d;
          ink.strokeRect(256-225*d, 215-155*d, 450*d, 310*d);
        }
        ink.globalAlpha = 1; ink.fillStyle = '#ffdb91';
        ink.font = 'italic 900 34px Arial'; ink.textAlign = 'center'; ink.fillText('FRAME IT',256,38);
        const map = new THREE.CanvasTexture(mouth); map.colorSpace = THREE.SRGBColorSpace;
        const arch = new THREE.Mesh(new THREE.PlaneGeometry(3.43,3.11),new THREE.MeshBasicMaterial({map}));
        arch.position.set(0,1.555,.48); tunnel.add(arch);
        const spill = new THREE.Mesh(new THREE.PlaneGeometry(6,4), new THREE.MeshBasicMaterial({ map: glow, color: side > 0 ? 0x528aff : 0xf03e44,
          blending: THREE.AdditiveBlending, opacity: .84, depthWrite: false, transparent: true }));
        spill.position.set(0,.64,.59); tunnel.add(spill);
      }
      if (!theme.beams) put('exit_door', wallX, 0, near, rot);
    }
    if (!theme.beams) {
      put('exit_door', -X * 0.5, 0, zNear - 0.05, Math.PI); put('exit_door', X * 0.5, 0, zNear - 0.05, Math.PI);
    }
  });
  return { group, height: H, update };
}
