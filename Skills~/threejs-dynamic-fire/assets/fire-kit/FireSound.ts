import * as THREE from 'three';

const RATE = 24000;

/** The breath of a fire and its crackle, made in code. Each loops without a seam. */
export function synthesizeFire(crackle: boolean): Float32Array<ArrayBuffer> {
  const n = (crackle ? 11 : 7) * RATE;
  const wave = new Float32Array(n);
  let seed = crackle ? 121 : 203;
  const unit = (): number => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed & 0xffffff) / 16777216;
  };
  const noise = (): number => unit() * 2 - 1;
  if (crackle) {
    for (let k = 0; k < 184; k++) {
      const at = Math.floor(unit() * n);
      let amp = 0.035 + 0.5 * unit() ** 4;
      const damp = 0.989 + 0.008 * noise();
      const step = 0.21 + 0.16 * noise();
      for (let j = 0; j < 1050; j++) {
        const i = (at + j) % n;
        wave[i] = (wave[i] ?? 0) + amp * (0.79 * noise() + 0.47 * Math.sin(step * j));
        amp *= damp;
      }
    }
  } else {
    let bass = 0, middle = 0, low = 0, deep = 0, swell = 0, gust = 0;
    for (let i = 0; i < n; i++) {
      middle += (noise() - middle) * 0.21;
      bass += (middle - bass) * 0.067;
      low += (bass - low) * 0.039;
      deep += (low - deep) * 0.014;
      swell += (noise() - swell) * 0.0012;
      gust += (swell - gust) * 0.00092;
      const air = THREE.MathUtils.clamp(0.93 + 24 * gust, 0.38, 1.54);
      wave[i] = (1.94 * (low - deep) + 0.49 * bass + 0.12 * middle) * air * Math.min(1, Math.min(i, n - 1 - i) / 750);
    }
  }
  for (let i = 0; i < n; i++) wave[i] = THREE.MathUtils.clamp(wave[i] ?? 0, -0.96, 0.96);
  return wave;
}

const loops = new WeakMap<BaseAudioContext, [AudioBuffer, AudioBuffer]>();

function buffers(context: BaseAudioContext): [AudioBuffer, AudioBuffer] {
  let pair = loops.get(context);
  if (!pair) {
    pair = [false, true].map((crackle) => {
      const wave = synthesizeFire(crackle);
      const buffer = context.createBuffer(1, wave.length, RATE);
      buffer.copyToChannel(wave, 0);
      return buffer;
    }) as [AudioBuffer, AudioBuffer];
    loops.set(context, pair);
  }
  return pair;
}

/** Two positional loops that follow the flame. Browsers keep them silent until the first user gesture. */
export class FireSound {
  readonly group = new THREE.Group();
  private readonly air: THREE.PositionalAudio;
  private readonly pops: THREE.PositionalAudio;
  private level = 0;

  constructor(listener: THREE.AudioListener, variation: number) {
    const [air, pops] = buffers(listener.context);
    const voice = (buffer: AudioBuffer, pitch: number): THREE.PositionalAudio => {
      const audio = new THREE.PositionalAudio(listener);
      audio.setBuffer(buffer);
      audio.setLoop(true);
      audio.setPlaybackRate(pitch);
      audio.setVolume(0);
      audio.offset = (variation * 1.007) % buffer.duration;
      audio.play();
      this.group.add(audio);
      return audio;
    };
    this.air = voice(air, 0.91 + 0.06 * (variation % 4));
    this.pops = voice(pops, 0.95 + 0.07 * (variation % 3));
    this.group.name = 'Dynamic Fire sound';
  }

  update(at: THREE.Vector3, height: number, heat: number, volume: number, crackle: number, swell: number, dt: number): void {
    this.group.position.copy(at);
    this.level += THREE.MathUtils.clamp(heat - this.level, -7 * dt, 7 * dt);
    for (const voice of [this.air, this.pops]) {
      voice.setRefDistance(THREE.MathUtils.clamp(height * 0.76, 0.5, 3.2));
      voice.setMaxDistance(Math.max(7, height * 9));
    }
    this.air.setVolume(volume * this.level * swell);
    this.pops.setVolume(Math.min(1, volume * this.level * crackle * 1.41));
  }

  dispose(): void {
    for (const voice of [this.air, this.pops]) {
      if (voice.isPlaying) voice.stop();
      voice.disconnect();
    }
    this.group.removeFromParent();
  }
}
