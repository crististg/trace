import type { BendConfig } from "metal-fx";

export const metalFlow = {
  speed: 0.55,
  repetition: 3.4,
  distortion: 0.22,
  softness: 0.07,
};

const liquidBend: BendConfig = {
  enabled: true,
  applyTo: "all",
  strength: 0.9,
  fadeInMs: 200,
  fadeOutMs: 350,
  smoothMs: 140,
  reach: 28,
  blob: 14,
  liquidBlob: 11,
  maxDisp: 8,
  gain: 0.7,
  pressGain: 0.55,
  pullGain: 0.49,
  press: 4,
  liquid: 8,
  liquidReach: 10,
  liquidStiffness: 53,
  liquidDamping: 9,
  stiffness: 260,
  damping: 13,
  mass: 1,
  follow: 0.32,
  mapRes: 2,
  smooth: 0.25,
};

export function liquidBendConfig() {
  return liquidBend;
}
