import * as THREE from 'three';

// UV del modello di Blender: pannello nel numero intero, proiezione locale nella frazione.
// L'ultimo attributo disponibile contiene pelle lineare e variante, anche dopo il riordino per distanza.
export function supporterMaterial(faces: THREE.Texture | null, near: boolean) {
  const mat = new THREE.MeshLambertMaterial();
  mat.customProgramCacheKey = () => 'supporters-' + (faces ? 'face' : near ? 'coat' : 'far');
  mat.onBeforeCompile = shader => {
    const shared = 'varying vec4 vLook; varying vec3 vPanel; varying float vFront;\n';
    shader.vertexShader = shared + 'attribute vec4 fanLook;\n' + shader.vertexShader.replace('#include <project_vertex>', `
      vPanel = vec3(fract(uv.x), uv.y, floor(uv.x));
      vFront = normal.x;
      vLook = fanLook;
      float seed = fanLook.w;
      if ((vPanel.z == 8. && seed > .29) || (vPanel.z == 6. && fract(seed*7.) > .38)) {
        transformed = vec3(0.,.57,0.);
      }
      if (vPanel.z == 7. && seed > .36 && uv.y < .23) {
        float curl = .5 + .5*sin(position.z*235.+seed*21.);
        transformed += normal * smoothstep(.0,.13,.23-uv.y) * (.002 + curl*.0035);
      }
      #include <project_vertex>`);
    if (faces) shader.uniforms.portraits = { value: faces };
    shader.fragmentShader = shared + (faces ? 'uniform sampler2D portraits;\n' : '') + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      float seed = vLook.w, panel = floor(vPanel.z+.5), x = vPanel.x-.5, y = vPanel.y;
      vec3 ink = vec3(.016,.020,.031), ivory = vec3(.72,.66,.55);
      vec3 club = diffuseColor.rgb, skin = vLook.rgb;
      float coat = fract(seed*3.71);
      vec3 trim = dot(club,vec3(.3,.55,.15)) > .23 ? ink : ivory;
      vec3 cloth = coat < .34 ? ink*1.5 : club;
      if (panel == 1. || (panel == 3. && y < .951)) {
        cloth = mix(vec3(.019,.024,.038),vec3(.105,.142,.19),fract(seed*11.)) * (.5+.5*y);
      } else if (panel == 2.) {
        cloth = y < .035 || seed < .21 ? ivory : ink;
      } else if (panel <= 4.) {
        float ax = abs(x);
        if (panel == 4. && coat > .83 && ax > .32) cloth = skin;
        else {
          if (coat > .52 && coat < .75 && fract(seed*7.) >= .38 && panel == 3. && ax < .052) cloth = trim;
          if (coat < .52) {
            float seam = fract(y*12.+.8*ax);
            cloth *= .72+.28*smoothstep(.0,.23,seam);
            if (panel == 3. && ax < .007 && vFront > .0) cloth = vec3(.29);
          }
          if (panel == 4. && (ax > .566 || abs(ax-.30)<.014)) cloth = trim;
          if (panel == 3. && vFront > .0) {
            if (distance(vec2(x,y),vec2(.085,1.31)) < .023) cloth = trim;
            if (fract(seed*7.) < .60 && y > 1.12+.09*seed && abs(ax-.059-.012*sin(y*13.))<.025)
              cloth = fract(y*7.) > .38 ? club*.6 : mix(club,trim,.68);
          }
          cloth *= .74+.26*smoothstep(.84,1.3,y);
        }
      } else if (panel == 5.) {
        cloth = skin;
      } else if (panel == 6.) {
        cloth = fract(x*13.) > .5 ? trim : club;
      } else if (panel == 7.) {
        cloth = skin;
        ${faces ? `
        float tile = floor(seed*4.);
        vec3 face = texture2D(portraits,(vec2(mod(tile,2.),floor(tile*.5))+vPanel.xy)*.5).rgb;
        float value = dot(face,vec3(.29,.57,.14));
        float base = tile < 1. ? .099 : tile < 2. ? .082 : tile < 3. ? .14 : .24;
        cloth *= mix(1., clamp(value/base,.13,1.8),smoothstep(.23,.71,vFront)*smoothstep(.0,.18,y)*(1.-smoothstep(.77,.90,y)));
        ` : ''}
        float hair = .16 + .53*(1.-smoothstep(-.68,.90,vFront)) + .045*smoothstep(.15,.28,abs(x)) + .013*sin(x*29.+seed);
        hair += .006*sin(175.*x+seed*65.)+.005*sin(290.*x)+.037*fract(seed*6.)+.023*sin(14.*x+seed*37.);
        hair += .105*smoothstep(.22,.31,abs(x))*smoothstep(.0,.32,vFront);
        if ((seed > .36 || seed < .29) && y < hair) {
          vec3 strands = seed > .9 ? vec3(.29,.255,.21) : seed > .78 ? vec3(.16,.075,.025) : vec3(.034,.019,.012);
          cloth = mix(cloth,strands*(.89+.07*sin(x*176.+y*29.+sin(x*42.+y*53.))),smoothstep(.0,.03,hair-y));
        }
      } else cloth = seed < .14 || seed > .23 ? ink : club;
      diffuseColor.rgb = cloth * (.72 + .28*fract(seed*23.));
      totalEmissiveRadiance += cloth * (panel == 7. || panel == 5. ? .20 : .075);
    `);
  };
  return mat;
}

// Gambe comuni. Per busto e testa si compattano solo gli spettatori nell'inquadratura.
// La distanza di passaggio dipende dallo zoom e varia leggermente da posto a posto.
export function seatBatches(scene: THREE.Scene, meshes: THREE.InstancedMesh[], matrices: THREE.InstancedBufferAttribute,
  state: THREE.InstancedBufferAttribute, looks: THREE.InstancedBufferAttribute) {
  const [legs, far, coat, head] = meshes;
  legs.instanceMatrix = matrices;
  const batch = (parts: THREE.InstancedMesh[]) => {
    const matrix = parts[0].instanceMatrix, color = legs.instanceColor!.clone() as THREE.InstancedBufferAttribute;
    const pose = state.clone(), look = looks.clone();
    for (const mesh of parts) {
      mesh.instanceMatrix = matrix;
      mesh.instanceColor = color;
      mesh.geometry.setAttribute('fanState', pose);
      mesh.geometry.setAttribute('fanLook', look);
    }
    let count = 0;
    return {
      add(i: number) {
        matrix.copyAt(count, matrices, i);
        pose.copyAt(count, state, i);
        look.copyAt(count, looks, i);
        color.copyAt(count++, legs.instanceColor!, i);
      },
      finish() {
        for (const mesh of parts) mesh.count = count;
        for (const attr of [matrix, pose, look, color]) attr.needsUpdate = true;
        count = 0;
      },
    };
  };
  const low = batch([far]), high = batch([coat, head]);
  const frustum = new THREE.Frustum(), vp = new THREE.Matrix4(), sphere = new THREE.Sphere(undefined, 1.22);
  const previous = scene.onBeforeRender;
  scene.onBeforeRender = function(renderer, world, camera, ...rest) {
    previous.call(this, renderer, world, camera, ...rest);
    frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const zoom = Math.abs(camera.projectionMatrix.elements[5]);
    for (let i = 0; i < state.count; i++) {
      sphere.center.fromArray(matrices.array, i*16+12);
      sphere.center.y += .8;
      if (!frustum.intersectsSphere(sphere)) continue;
      const limit = (3.75 + looks.getW(i)*1.12)*zoom;
      (sphere.center.distanceToSquared(camera.position) < limit*limit ? high : low).add(i);
    }
    low.finish();
    high.finish();
  };
}
