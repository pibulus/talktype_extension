// Live transcription session (content-script side).
// Captures mic audio with MediaRecorder and streams 250ms chunks over a Port
// to background.js, which owns the Deepgram WebSocket and API key.

(function () {
  if (window.TalkTypeLiveSession) return;

  const CHUNK_MS = 250;
  const STOP_GRACE_MS = 2500;

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || '').split(',')[1] || '');
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  class TalkTypeLiveSession {
    constructor({ onInterim, onFinal, onError } = {}) {
      this.onInterim = onInterim || (() => {});
      this.onFinal = onFinal || (() => {});
      this.onError = onError || (() => {});
      this.port = null;
      this.stream = null;
      this.recorder = null;
      this.active = false;
      this.starting = false;
      this.stopping = false;
      this.cancelled = false;
      this._closedResolve = null;
      this._errored = false;
    }

    async start() {
      this.starting = true;
      try {
        return await this._startInner();
      } catch (err) {
        this._teardown();
        throw err;
      } finally {
        this.starting = false;
      }
    }

    async _startInner() {
      // Request mic BEFORE opening the background Port so a denied prompt
      // never leaks an idle Port or wakes a WebSocket.
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });

      if (this.cancelled) {
        this._teardown();
        return false;
      }

      this.port = chrome.runtime.connect({ name: 'talktype-live' });

      this.port.onMessage.addListener((msg) => {
        if (msg.type === 'interim') {
          this.onInterim(msg.text);
        } else if (msg.type === 'final') {
          this.onFinal(msg.text);
        } else if (msg.type === 'error') {
          this._errored = true;
          this.onError(msg.message);
        } else if (msg.type === 'closed') {
          if (this._closedResolve) {
            this._closedResolve();
          } else if (this.active && !this.stopping && !this._errored) {
            this._errored = true;
            this.onError('Live connection dropped. Check your Deepgram key or network.');
          }
        }
      });

      this.port.onDisconnect.addListener(() => {
        if (this._closedResolve) {
          this._closedResolve();
        } else if (this.active && !this.stopping && !this._errored) {
          this._errored = true;
          this.onError('Live connection closed unexpectedly.');
        }
      });

      const preferredMimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'].find(
        (type) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(type)
      );
      this.recorder = preferredMimeType
        ? new MediaRecorder(this.stream, { mimeType: preferredMimeType })
        : new MediaRecorder(this.stream);

      this.recorder.addEventListener('dataavailable', async (event) => {
        if (!event.data || !event.data.size || !this.port) return;
        try {
          const chunk = await blobToBase64(event.data);
          this.port?.postMessage({ type: 'audio', chunk });
        } catch (e) {
          // Drop single bad chunk gracefully.
        }
      });

      this.port.postMessage({ type: 'start' });
      this.recorder.start(CHUNK_MS);
      this.active = true;
      return true;
    }

    async stop() {
      if (this.starting) {
        this.cancelled = true;
        return;
      }
      if (!this.active) return;
      this.active = false;
      this.stopping = true;

      await this._stopRecorder();

      const closed = new Promise((resolve) => {
        this._closedResolve = resolve;
      });
      this.port?.postMessage({ type: 'stop' });

      await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, STOP_GRACE_MS))]);
      this._teardown();
    }

    cancel() {
      if (this.starting) {
        this.cancelled = true;
        return;
      }
      this.active = false;
      this.stopping = true;
      this.onFinal = () => {};
      this.onInterim = () => {};
      try {
        if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop();
      } catch (e) {
        // Already stopped.
      }
      try {
        this.port?.postMessage({ type: 'cancel' });
      } catch (e) {
        // Port already gone.
      }
      this._teardown();
    }

    _stopRecorder() {
      return new Promise((resolve) => {
        if (!this.recorder || this.recorder.state === 'inactive') {
          resolve();
          return;
        }
        this.recorder.addEventListener('stop', () => setTimeout(resolve, 150), { once: true });
        try {
          this.recorder.stop();
        } catch (e) {
          resolve();
        }
      });
    }

    _teardown() {
      if (this.stream) {
        this.stream.getTracks().forEach((track) => track.stop());
        this.stream = null;
      }
      this.recorder = null;
      if (this.port) {
        try {
          this.port.disconnect();
        } catch (e) {
          // Already gone.
        }
        this.port = null;
      }
      this._closedResolve = null;
    }
  }

  window.TalkTypeLiveSession = TalkTypeLiveSession;
})();
