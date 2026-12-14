class SpeechCoach extends EventTarget {
  constructor() {
    super();
    this.supported = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
    this.enabled = true;
    this.rate = 1;
    this.pitch = 1;
    this.voice = null;
    this.voices = [];
    this.speaking = false;
    this.lastText = '';
    this._hideTimer = null;
    if (this.supported) {
      this._loadVoices();
      window.speechSynthesis.addEventListener?.('voiceschanged', () => this._loadVoices());
    }
  }

  _loadVoices() {
    try {
      this.voices = window.speechSynthesis.getVoices() || [];
    } catch {
      this.voices = [];
    }
    if (this.voices.length) this.voice = this._pickVoice();
  }

  _pickVoice() {
    const preferredNames = [
      'Google UK English Female',
      'Google US English',
      'Microsoft Aria',
      'Microsoft Jenny',
      'Samantha',
      'Karen',
      'Daniel',
      'Serena',
    ];
    for (const name of preferredNames) {
      const match = this.voices.find((v) => v.name.includes(name));
      if (match) return match;
    }
    return (
      this.voices.find((v) => /^en[-_]US/i.test(v.lang)) ||
      this.voices.find((v) => /^en[-_]GB/i.test(v.lang)) ||
      this.voices.find((v) => /^en/i.test(v.lang)) ||
      this.voices[0] ||
      null
    );
  }

  applySettings({ enabled, rate } = {}) {
    if (typeof enabled === 'boolean') this.enabled = enabled;
    if (typeof rate === 'number') this.rate = Math.min(2, Math.max(0.6, rate));
  }

  /**
   * Speak a cue. Interrupting by default keeps workout cues tight.
   * Captions are still shown when voice is disabled so the app stays accessible.
   */
  speak(text, { interrupt = true, rate = null, pitch = null } = {}) {
    const message = String(text || '').trim();
    if (!message) return;
    this.lastText = message;
    this._showCaption(message);
    if (!this.supported) return;
    if (!this.enabled) return;
    if (interrupt) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* noop */
      }
    }
    const utterance = new SpeechSynthesisUtterance(message);
    utterance.lang = this.voice?.lang || 'en-US';
    if (this.voice) utterance.voice = this.voice;
    utterance.rate = rate ?? this.rate;
    utterance.pitch = pitch ?? this.pitch;
    utterance.volume = 1;
    utterance.onstart = () => {
      this.speaking = true;
      this.dispatchEvent(new CustomEvent('start'));
    };
    utterance.onend = () => {
      this.speaking = false;
      this.dispatchEvent(new CustomEvent('end'));
    };
    utterance.onerror = () => {
      this.speaking = false;
      this.dispatchEvent(new CustomEvent('end'));
    };
    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      this.speaking = false;
    }
  }

  _showCaption(text) {
    const captions = document.querySelectorAll('[data-speech-caption]');
    captions.forEach((el) => {
      el.textContent = text;
      el.classList.add('is-live');
    });
    clearTimeout(this._hideTimer);
    this._hideTimer = setTimeout(() => {
      if (this.speaking) return;
      captions.forEach((el) => el.classList.remove('is-live'));
    }, 6000);
  }

  stop() {
    if (!this.supported) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* noop */
    }
    this.speaking = false;
    document.querySelectorAll('[data-speech-caption]').forEach((el) => el.classList.remove('is-live'));
  }

  test() {
    const wasEnabled = this.enabled;
    this.enabled = true;
    this.speak('Voice coach ready. Let us move.', { interrupt: true });
    this.enabled = wasEnabled;
  }
}

export const speech = new SpeechCoach();
