const join = (...parts) => parts.map(s => String(s || '').trim()).filter(Boolean).join(' ');

// Keep a voice turn open through short thinking pauses and recognition-task restarts.
class VoiceTurnBuffer {
  constructor(onTurn, pauseMs = 4500) {
    this.onTurn = onTurn;
    this.pauseMs = pauseMs;
    this.accepted = '';
    this.segment = '';
    this.pending = '';
    this.timer = null;
  }

  partial(text) {
    this.segment = String(text || '').trim();
    if (this.segment) this.schedule(join(this.accepted, this.segment));
  }

  final(text) {
    const finalText = String(text || '').trim();
    if (finalText) this.accepted = join(this.accepted, finalText);
    this.segment = '';
    if (this.accepted) this.schedule(this.accepted);
  }

  schedule(text) {
    this.pending = text;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), this.pauseMs);
  }

  flush() {
    const text = this.pending;
    this.clear();
    if (text) this.onTurn(text);
  }

  clear() {
    clearTimeout(this.timer);
    this.timer = null;
    this.accepted = '';
    this.segment = '';
    this.pending = '';
  }
}

module.exports = { VoiceTurnBuffer };
