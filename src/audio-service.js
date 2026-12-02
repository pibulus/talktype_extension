// Audio recording service (Chrome MV3, minimum Chrome 116).

(function () {
  if (window.AudioRecordingService) return;

  class AudioRecordingService {
    constructor() {
      this.mediaRecorder = null;
      this.audioChunks = [];
      this.stream = null;
      this.recordingMimeType = '';
      this.stopPromise = null;
      this.isStarting = false;
      this.cancelled = false;
    }

    isRecordingSupported() {
      return Boolean(
        navigator.mediaDevices &&
          typeof navigator.mediaDevices.getUserMedia === 'function' &&
          typeof MediaRecorder !== 'undefined'
      );
    }

    getPreferredMimeType() {
      if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return '';
      return (
        ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find(
          (mimeType) => MediaRecorder.isTypeSupported(mimeType)
        ) || ''
      );
    }

    // Extension popups cannot display Chrome's native mic prompt: attempting
    // getUserMedia when state !== 'granted' fails immediately with NotAllowedError.
    // Checking navigator.permissions first lets us open permission-fix.html on
    // every OS (including macOS) without caching stale flags in storage.sync.
    async ensurePopupMicPermission() {
      if (navigator.permissions?.query) {
        try {
          const status = await navigator.permissions.query({ name: 'microphone' });
          if (status.state === 'granted') return true;
        } catch (e) {
          // Fall through to opening the helper window if getUserMedia rejects.
        }
      }
      chrome.runtime.sendMessage({ action: 'requestMicrophonePermission' }).catch(() => {});
      return false;
    }

    stopStreamTracks() {
      if (!this.stream) return;
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }

    // If Esc / Done fires while getUserMedia is awaiting the permission prompt,
    // mark cancelled so startRecording() tears down the stream immediately.
    cancelStart() {
      if (this.isStarting) {
        this.cancelled = true;
      }
    }

    // Resolves true when recording started, false if cancelled mid-prompt.
    async startRecording({ isPopup = false } = {}) {
      if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
        throw new Error('Recording is already in progress');
      }
      if (this.isStarting) {
        throw new Error('Recording is already starting');
      }

      this.isStarting = true;
      this.cancelled = false;
      this.stopPromise = null;
      this.recordingMimeType = '';

      try {
        if (isPopup) {
          const allowed = await this.ensurePopupMicPermission();
          if (!allowed) {
            const err = new Error(
              'Allow the microphone in the window that just opened, then hit Start talking again.'
            );
            err.name = 'NeedsPermission';
            throw err;
          }
        }

        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        } catch (mediaError) {
          if (
            isPopup &&
            (mediaError.name === 'NotAllowedError' || mediaError.name === 'PermissionDeniedError')
          ) {
            chrome.runtime.sendMessage({ action: 'requestMicrophonePermission' }).catch(() => {});
            const err = new Error(
              'Allow the microphone in the window that just opened, then hit Start talking again.'
            );
            err.name = 'NeedsPermission';
            throw err;
          }
          // Preserve error.name (NotAllowedError vs NotFoundError) for accurate UI copy.
          throw mediaError;
        }

        if (this.cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return false;
        }

        this.stream = stream;
        const preferredMimeType = this.getPreferredMimeType();
        try {
          this.mediaRecorder = preferredMimeType
            ? new MediaRecorder(this.stream, { mimeType: preferredMimeType })
            : new MediaRecorder(this.stream);
          this.recordingMimeType = this.mediaRecorder.mimeType || preferredMimeType || '';
        } catch (recorderError) {
          this.stopStreamTracks();
          throw new Error('Could not create audio recorder. Chrome or Edge is required.');
        }

        this.audioChunks = [];
        this.mediaRecorder.addEventListener('dataavailable', (event) => {
          if (event.data && event.data.size > 0) {
            this.audioChunks.push(event.data);
          }
        });

        try {
          this.mediaRecorder.start();
        } catch (startError) {
          this.stopStreamTracks();
          this.mediaRecorder = null;
          throw new Error('Failed to start recording: ' + startError.message);
        }

        return true;
      } finally {
        this.isStarting = false;
      }
    }

    stopRecording() {
      if (this.stopPromise) return this.stopPromise;
      if (!this.mediaRecorder) {
        return Promise.reject(new Error('No active recording'));
      }

      const recorder = this.mediaRecorder;
      const mimeType =
        this.recordingMimeType ||
        recorder.mimeType ||
        this.audioChunks[0]?.type ||
        'audio/webm';

      this.stopPromise = new Promise((resolve, reject) => {
        let settled = false;

        const cleanup = () => {
          this.stopStreamTracks();
          this.mediaRecorder = null;
          this.audioChunks = [];
          this.recordingMimeType = '';
        };

        const settle = (handler, value) => {
          if (settled) return;
          settled = true;
          cleanup();
          handler(value);
        };

        const resolveWithBlob = () => {
          const audioBlob = new Blob(this.audioChunks, { type: mimeType });
          if (!audioBlob.size) {
            settle(reject, new Error('No audio captured'));
            return;
          }
          settle(resolve, audioBlob);
        };

        recorder.addEventListener('stop', resolveWithBlob, { once: true });
        recorder.addEventListener(
          'error',
          (event) => settle(reject, event.error || new Error('Recording failed')),
          { once: true }
        );

        try {
          if (recorder.state === 'inactive') {
            resolveWithBlob();
            return;
          }
          recorder.stop();
        } catch (error) {
          settle(reject, error);
        }
      });

      return this.stopPromise.finally(() => {
        this.stopPromise = null;
      });
    }
  }

  window.AudioRecordingService = AudioRecordingService;
})();
