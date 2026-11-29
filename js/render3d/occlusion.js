import * as THREE from '../vendor/three/three.module.js';

/**
 * Transparência "pontilhada" (padrão de pixels) para prédios e árvores que ficam entre a câmera e o jogador
 * (ou o aliado): em volta do ponto da tela onde ele está, o que está à frente dele perde parte dos pixels,
 * então ele nunca some atrás de uma parede. Fica de fora das sombras (o material de profundidade é outro).
 */
export const occ = {
  holes: { value: [new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)] }, // x, y (px do alvo, origem embaixo), raio, profundidade
  count: { value: 0 },
};

const BAYER = `
float occBayer(vec2 p) {
  int x = int(mod(p.x, 4.0)); int y = int(mod(p.y, 4.0));
  int i = x + y * 4;
  float m[16] = float[16](0.,8.,2.,10., 12.,4.,14.,6., 3.,11.,1.,9., 15.,7.,13.,5.);
  return (m[i] + 0.5) / 16.0;
}`;

export function patchOcclusion(material) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uHoles = occ.holes;
    shader.uniforms.uHoleN = occ.count;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vOccZ;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvOccZ = -mvPosition.z;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vOccZ;\nuniform vec4 uHoles[2];\nuniform int uHoleN;\n${BAYER}`)
      .replace('void main() {', `void main() {
  for (int oi = 0; oi < 2; oi++) {
    if (oi >= uHoleN) break;
    vec4 h = uHoles[oi];
    if (vOccZ < h.w - 8.0) {
      float d = length((gl_FragCoord.xy - h.xy) * vec2(1.0, 1.3));
      float a = clamp((h.z - d) / (h.z * 0.5), 0.0, 1.0) * 0.9;
      if (occBayer(gl_FragCoord.xy) < a) discard;
    }
  }`);
  };
  material.customProgramCacheKey = () => 'occ1';
}
