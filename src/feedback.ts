export class Feedback {
  private audio: AudioContext | null = null;
  private wakeLock: WakeLockSentinel | null = null;
  private keepAwakeWanted = false;
  private wakeLockRequested = false;

  constructor(public soundOn: boolean) {}

  // Safari only starts audio and the screen wake lock after a tap. Tapping the camera icon to start scanning is enough.
  startOnFirstTap() {
    const start = () => {
      this.unlockAudio();
      this.keepScreenAwake();
    };
    document.addEventListener('touchend', start, { capture: true, passive: true });
    document.addEventListener('click', start, true);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.keepAwakeWanted) this.keepScreenAwake();
    });
  }

  get screenKeptAwake() {
    return !!this.wakeLock && !this.wakeLock.released;
  }

  added() {
    this.beep(1046, 0.09);
  }

  batchDone() {
    this.beep(784, 0.12);
    this.beep(1175, 0.22, 0.15);
  }

  warning() {
    this.beep(330, 0.2);
  }

  error() {
    this.beep(196, 0.35);
  }

  toggleSound() {
    this.soundOn = !this.soundOn;
    if (this.soundOn) {
      this.unlockAudio();
      this.added();
    }
  }

  private unlockAudio() {
    try {
      this.audio ??= new AudioContext();
      if (this.audio.state === 'suspended') void this.audio.resume();
    } catch {
      this.audio = null;
    }
  }

  private async keepScreenAwake() {
    if (!('wakeLock' in navigator) || this.screenKeptAwake || this.wakeLockRequested) return;
    this.keepAwakeWanted = true;
    this.wakeLockRequested = true;
    try {
      this.wakeLock = await navigator.wakeLock.request('screen');
    } catch {
      this.wakeLock = null;
    } finally {
      this.wakeLockRequested = false;
    }
  }

  private beep(frequency: number, seconds: number, delay = 0) {
    const audio = this.audio;
    if (!this.soundOn || !audio || audio.state !== 'running') return;
    const start = audio.currentTime + delay;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.25, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + seconds + 0.05);
  }
}
