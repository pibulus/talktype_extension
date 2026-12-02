// Page-side batch transcription client.
// Decodes and downsamples recorded audio to 16kHz mono WAV (AudioContext is
// unavailable in service workers), then sends base64 to background.js where
// the active provider and API key live.

(function () {
  if (window.GeminiApiService) return;

  const DIRECT_AUDIO_MIME_TYPES = new Set([
    'audio/wav',
    'audio/mp3',
    'audio/mpeg',
    'audio/aiff',
    'audio/aac',
    'audio/ogg',
    'audio/flac'
  ]);

  class GeminiApiService {
    constructor() {
      this.style = 'standard';
    }

    setStyle(style) {
      this.style = typeof style === 'string' && style ? style : 'standard';
    }

    // Returns { text, inserted } when returnMeta is true, or plain text string.
    async transcribeAudio(audioBlob, { engine, host = '', insertTabId = null, returnMeta = false } = {}) {
      const preparedAudio = await this._prepareAudio(audioBlob);
      const base64Data = await this._blobToBase64Raw(preparedAudio.blob);

      if (base64Data.length > 19 * 1024 * 1024) {
        throw new Error('Recording too large to send in one request. Try a shorter take.');
      }

      const payload = {
        action: 'transcribeAudio',
        audioBase64: base64Data,
        mimeType: preparedAudio.mimeType,
        style: this.style,
        host
      };
      if (engine) payload.engine = engine;
      if (Number.isInteger(insertTabId)) payload.insertTabId = insertTabId;

      let response;
      try {
        response = await chrome.runtime.sendMessage(payload);
      } catch (e) {
        throw new Error('TalkType could not reach its background worker. Try reloading the tab.');
      }

      if (!response) {
        throw new Error('TalkType could not reach its background worker. Try reloading the extension.');
      }
      if (response.error) {
        throw new Error(response.error);
      }

      return returnMeta ? { text: response.text || '', inserted: Boolean(response.inserted) } : response.text;
    }

    _blobToBase64Raw(blob) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result || '').split(',')[1] || '');
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    }

    _normalizeAudioMimeType(mimeType = '') {
      const [baseType] = mimeType.toLowerCase().split(';');
      return baseType || 'audio/wav';
    }

    async _prepareAudio(audioBlob) {
      const mimeType = this._normalizeAudioMimeType(audioBlob.type);
      if (DIRECT_AUDIO_MIME_TYPES.has(mimeType)) {
        return { blob: audioBlob, mimeType };
      }

      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) {
        throw new Error('This browser cannot convert recorded audio.');
      }

      const audioContext = new AudioContextClass();
      try {
        let audioBuffer;
        try {
          audioBuffer = await audioContext.decodeAudioData(await audioBlob.arrayBuffer());
        } catch (decodeErr) {
          throw new Error('Recording was too short. Hold a beat longer and try again.');
        }
        const speechBuffer = await this._downsampleForSpeech(audioBuffer);
        return {
          blob: this._audioBufferToWavBlob(speechBuffer),
          mimeType: 'audio/wav'
        };
      } finally {
        if (audioContext.close) await audioContext.close();
      }
    }

    async _downsampleForSpeech(audioBuffer) {
      const targetRate = 16000;
      if (audioBuffer.numberOfChannels === 1 && audioBuffer.sampleRate <= targetRate) {
        return audioBuffer;
      }

      const OfflineContextClass = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!OfflineContextClass) return audioBuffer;

      const length = Math.max(1, Math.ceil(audioBuffer.duration * targetRate));
      const offlineContext = new OfflineContextClass(1, length, targetRate);
      const source = offlineContext.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(offlineContext.destination);
      source.start(0);
      return offlineContext.startRendering();
    }

    _audioBufferToWavBlob(audioBuffer) {
      const numChannels = audioBuffer.numberOfChannels;
      const sampleRate = audioBuffer.sampleRate;
      const bytesPerSample = 2;
      const blockAlign = numChannels * bytesPerSample;
      const dataSize = audioBuffer.length * blockAlign;
      const buffer = new ArrayBuffer(44 + dataSize);
      const view = new DataView(buffer);

      this._writeAscii(view, 0, 'RIFF');
      view.setUint32(4, 36 + dataSize, true);
      this._writeAscii(view, 8, 'WAVE');
      this._writeAscii(view, 12, 'fmt ');
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, numChannels, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * blockAlign, true);
      view.setUint16(32, blockAlign, true);
      view.setUint16(34, bytesPerSample * 8, true);
      this._writeAscii(view, 36, 'data');
      view.setUint32(40, dataSize, true);

      const channelData = Array.from({ length: numChannels }, (_, ch) => audioBuffer.getChannelData(ch));
      let offset = 44;
      for (let i = 0; i < audioBuffer.length; i += 1) {
        for (let ch = 0; ch < numChannels; ch += 1) {
          const sample = Math.max(-1, Math.min(1, channelData[ch][i]));
          view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
          offset += bytesPerSample;
        }
      }

      return new Blob([buffer], { type: 'audio/wav' });
    }

    _writeAscii(view, offset, text) {
      for (let i = 0; i < text.length; i += 1) {
        view.setUint8(offset + i, text.charCodeAt(i));
      }
    }
  }

  window.GeminiApiService = GeminiApiService;
})();
