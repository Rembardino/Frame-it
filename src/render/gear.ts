/**
 * Sportswear cut in Blender out of the athlete model (scripts/blender/gear.py, src/assets/characters/gear-tee.glb, gear-polo.glb): each piece is skinned
 * to the same skeleton, so it is bound to the character's own bones and bends with them.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SPORT } from '../config';
import type { Actor } from '../sim/match';
import type { TeamKit } from '../teams';
import { staffLook } from './staff';

const WHITE = 0xf1f0ea, BLACK = 0x1b1d22;
export interface Outfit {
  /** Basketball vest: the T-shirt is replaced by one without sleeves, with bare shoulders. */
  tank: boolean;
  /** Small pieces merged into one mesh: [name in the gear file, colour]. */
  pieces: [string, number][];
}

/** What a player of this sport wears on top of the T-shirt and shorts model; null = nothing. */
export function outfitFor(actor: Actor, kit: TeamKit): Outfit | null {
  // Allenatori: i capi del loro tipo (render/staff.ts).
  const staff = staffLook(actor);
  if (staff) return { tank: false, pieces: staff.pieces };
  // Arbitri di basket e pallavolo: fischietto al collo (il tennis ha il giudice di sedia, la boxe l'arbitro senza fischietto).
  if (actor.role === 'ref') return SPORT === 'basket' || SPORT === 'pallavolo' ? { tank: false, pieces: [['Lanyard', BLACK], ['Whistle', 0xc9ced6]] } : null;
  if (['coach', 'fan', 'steward', 'spectator'].includes(actor.role)) return null;
  const id = actor.id, soles: [string, number] = ['Soles', WHITE];
  if (SPORT === 'basket') return { tank: true, pieces: [['Socks_Crew', kit.socks], soles,
    ...(id % 3 === 0 ? [['Sleeve_Arm', id % 2 ? WHITE : BLACK] as [string, number]] : []), ...(id % 4 === 1 ? [['Band_Wrist', kit.accent] as [string, number]] : []),
    // Qualcuno porta la fascia sulla fronte, nel colore della squadra.
    ...(id % 5 === 2 ? [['Headband', kit.accent === kit.shirt ? WHITE : kit.accent] as [string, number]] : [])] };
  if (SPORT === 'pallavolo') return { tank: false, pieces: [['Pads_Knee', id % 3 === 0 ? BLACK : WHITE], ['Socks_Crew', kit.socks], soles,
    // Il capitano ha la fascia al braccio; ogni tanto qualcuno la fascia tra i capelli.
    ...(id % 6 === 0 ? [['Armband', kit.accent] as [string, number]] : []), ...(id % 4 === 1 ? [['Headband', WHITE] as [string, number]] : [])] };
  if (SPORT === 'tennis') return { tank: false, pieces: [['Band_Wrist', WHITE], ['Socks_Crew', WHITE], soles, ...(id % 2 === 0 ? [['Headband', WHITE] as [string, number]] : [])] };
  if (SPORT === 'ciclismo') return { tank: false, pieces: [['Socks_Crew', WHITE], soles] };
  if (SPORT === 'vela') return { tank: false, pieces: [soles] };
  return null;
}

const merged = new Map<string, THREE.BufferGeometry>();
/** The small pieces as one geometry with a colour per vertex: one more draw call per player, not one per piece. */
export function gearGeometry(gear: THREE.Group, pieces: [string, number][]) {
  const key = pieces.map(([name, colour]) => `${name}:${colour.toString(16)}`).join('|');
  let geometry = merged.get(key);
  if (!geometry) {
    const parts = pieces.flatMap(([name, colour]) => {
      const source = (gear.getObjectByName(name) as THREE.SkinnedMesh | undefined)?.geometry;
      if (!source) return [];
      const part = new THREE.BufferGeometry(), c = new THREE.Color(colour);
      for (const attribute of ['position', 'normal', 'skinIndex', 'skinWeight']) part.setAttribute(attribute, source.getAttribute(attribute));
      part.setIndex(source.index);
      const count = source.getAttribute('position').count, colours = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) c.toArray(colours, i * 3);
      part.setAttribute('color', new THREE.BufferAttribute(colours, 3));
      return [part];
    });
    geometry = mergeGeometries(parts) ?? new THREE.BufferGeometry();
    merged.set(key, geometry);
  }
  return geometry;
}

/**
 * Binds meshes of the gear file to a character cloned from the same model. The two files may put the skeleton in different spaces
 * (units, axes): the rest pose of a bone both share (the hips) gives the transform between them.
 */
export function gearBinder(model: THREE.Group, gear: THREE.Group) {
  let body: THREE.SkinnedMesh | undefined, source: THREE.SkinnedMesh | undefined;
  model.traverse(o => { if ((o as THREE.SkinnedMesh).isSkinnedMesh && /Body/.test(o.name)) body ??= o as THREE.SkinnedMesh; });
  gear.traverse(o => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) source ??= o as THREE.SkinnedMesh; });
  if (!body || !source) return null;
  const bones = new Map<string, THREE.Bone>();
  model.traverse(o => { if ((o as THREE.Bone).isBone) bones.set(o.name, o as THREE.Bone); });
  const reference = body, template = source;
  // The hips, or the first bone both skins share (the polo's body is not skinned to the hips).
  const shared = ['Hips', 'Spine', 'Spine1', 'Spine2'].find(n => [reference, template].every(m => m.skeleton.bones.some(b => b.name === n)));
  const inverse = (mesh: THREE.SkinnedMesh) => mesh.skeleton.boneInverses[mesh.skeleton.bones.findIndex(b => b.name === shared)];
  if (!shared || template.skeleton.bones.some(b => !bones.has(b.name))) return null;
  const toModel = inverse(reference).clone().invert().multiply(inverse(template)), toGear = toModel.clone().invert();
  const skeleton = new THREE.Skeleton(template.skeleton.bones.map(b => bones.get(b.name)!), template.skeleton.boneInverses.map(m => m.clone().multiply(toGear)));
  return (name: string, geometry?: THREE.BufferGeometry, material: THREE.Material = new THREE.MeshStandardMaterial({ roughness: .85 })) => {
    const piece = gear.getObjectByName(name) as THREE.SkinnedMesh | undefined;
    if (!geometry && !piece?.isSkinnedMesh) return undefined;
    const mesh = new THREE.SkinnedMesh(geometry ?? piece!.geometry, material);
    mesh.name = name;
    mesh.position.copy(reference.position); mesh.quaternion.copy(reference.quaternion); mesh.scale.copy(reference.scale);
    reference.parent!.add(mesh);
    mesh.bind(skeleton, toModel.clone().multiply(template.bindMatrix));
    return mesh;
  };
}
