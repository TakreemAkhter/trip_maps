// Tiny opt-in RPG SFX synthesizer using Web Audio API (muted by default)
let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;
    audioCtx = new AudioCtor();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq: number, endFreq: number, duration: number, volume = 0.04, type: OscillatorType = 'square') {
  const ctx = getCtx();
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(endFreq, ctx.currentTime + duration);
  gain.gain.setValueAtTime(volume, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + duration);
}

export function playSfx(kind: 'hover' | 'select' | 'open' | 'compare', enabled: boolean) {
  if (!enabled) return;
  switch (kind) {
    case 'hover':
      playTone(620, 740, 0.04, 0.018);
      break;
    case 'select':
      playTone(520, 880, 0.08, 0.032);
      break;
    case 'open':
      playTone(440, 660, 0.09, 0.028, 'triangle');
      break;
    case 'compare':
      playTone(580, 990, 0.11, 0.03);
      break;
  }
}
