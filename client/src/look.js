// The one material every solid thing in the game wears.
import * as THREE from 'three';

export const shared = {
  focus: { value: new THREE.Vector3(0, 0, 1e6) }, // the hero on screen: pixel x, pixel y, view depth
  fadeRadius: { value: 200 }, // pixels
  rim: { value: new THREE.Color(0x3a4048) },
  sky: { value: new THREE.Color(0x6d6f70) }, // what still water gives back
  time: { value: 0 },
};

/**
 * Flat shaded, vertex coloured, with a cold edge light so dark figures never melt into a dark ground.
 * fade: dissolves whatever stands between the camera and the hero.
 */
export function noir(params = {}, { fade = false, rim = 0.5 } = {}) {
  const material = new THREE.MeshLambertMaterial({ flatShading: true, vertexColors: true, side: THREE.DoubleSide, ...params });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uFocus: shared.focus, uFadeRadius: shared.fadeRadius, uRim: shared.rim });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uFocus; uniform float uFadeRadius; uniform vec3 uRim;`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        ${fade ? `if (uFocus.z - vViewPosition.z > 1.5) {
          float gap = distance(gl_FragCoord.xy, uFocus.xy) / uFadeRadius;
          float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          if (grain > smoothstep(0.45, 1.0, gap) + 0.08) discard;
        }` : ''}`)
      .replace('#include <opaque_fragment>', `
        float edge = 1.0 - abs(dot(normalize(vViewPosition), normal));
        outgoingLight += uRim * edge * edge * smoothstep(-0.1, 0.8, normal.y) * ${rim.toFixed(2)};
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `noir-${fade}-${rim}`;
  return material;
}
