let audioCtx: AudioContext | null = null;
let sfxEnabled = true;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined' || !sfxEnabled) return null;
  if (!audioCtx) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function setSfxEnabled(enabled: boolean): void {
  sfxEnabled = enabled;
}

export function isSfxEnabled(): boolean {
  return sfxEnabled;
}

/**
 * Tactile 1970s Bakelite mechanical switch click
 */
export function playMechanicalClick(direction: 'on' | 'off' = 'on'): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;

  // Soft, warm damped Bakelite switch thump (no sharp high-frequency spike)
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  const startFreq = direction === 'on' ? 380 : 280;
  const endFreq = direction === 'on' ? 140 : 105;
  osc.frequency.setValueAtTime(startFreq, now);
  osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.022);

  gain.gain.setValueAtTime(0.045, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.028);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.03);
}

/**
 * Warm 1970s brass desk bell chime for Raise Hand & Breakout Recall
 */
export function playDeskBell(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const partials = [
    { freq: 880, amp: 0.075, decay: 0.65 },
    { freq: 1320, amp: 0.03, decay: 0.45 },
  ];

  for (const part of partials) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(part.freq, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(part.amp, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + part.decay);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + part.decay + 0.02);
  }
}

/**
 * Gentle two-tone lecture hall entrance note when a member joins
 */
export function playEntranceChime(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const notes = [
    { freq: 587.33, offset: 0 },
    { freq: 783.99, offset: 0.09 },
  ];

  for (const note of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(note.freq, now + note.offset);

    gain.gain.setValueAtTime(0.001, now + note.offset);
    gain.gain.linearRampToValueAtTime(0.075, now + note.offset + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + note.offset + 0.35);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + note.offset);
    osc.stop(now + note.offset + 0.38);
  }
}

/**
 * Soft, pleasant two-note notification chime for incoming chat or private messages
 */
export function playMessageChime(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const notes = [
    { freq: 659.25, offset: 0 },
    { freq: 880, offset: 0.08 },
  ];

  for (const note of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(note.freq, now + note.offset);

    gain.gain.setValueAtTime(0.001, now + note.offset);
    gain.gain.linearRampToValueAtTime(0.055, now + note.offset + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + note.offset + 0.24);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + note.offset);
    osc.stop(now + note.offset + 0.26);
  }
}
