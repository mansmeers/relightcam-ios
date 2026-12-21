// Camera for dome captures: getUserMedia at the highest resolution the browser offers, then focus,
// exposure and white balance locked through MediaStreamTrack constraints (Image Capture extensions).
// What can be locked depends on the browser and device; `lockReport()` says what actually happened.
// Chrome on Android exposes most controls; Windows webcams vary per driver.

export class Camera {
  constructor(video) {
    this.video = video;
    this.stream = null;
    this.track = null;
    this.locked = null; // report of the last lock
  }

  static async listDevices() {
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === 'videoinput');
  }

  async start(deviceId) {
    this.stop();
    const video = {
      width: { ideal: 4096 }, height: { ideal: 4096 },
      ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }),
    };
    this.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
    this.track = this.stream.getVideoTracks()[0];
    this.video.srcObject = this.stream;
    await this.video.play();
    this.locked = null;
    return this.track.getSettings();
  }

  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = this.track = null;
  }

  get capabilities() { return this.track?.getCapabilities?.() ?? {}; }
  get settings() { return this.track?.getSettings?.() ?? {}; }

  /** Tries to apply one constraint set; returns true when the browser accepted it. */
  async tryApply(c) {
    try { await this.track.applyConstraints({ advanced: [c] }); return true; } catch { return false; }
  }

  /**
   * Locks focus, exposure and white balance at their current values. Returns a report
   * { focus, exposure, whiteBalance } with 'locked' | 'unsupported' | 'failed' per control.
   */
  async lock() {
    const caps = this.capabilities;
    const s = this.settings;
    const report = {};
    const modes = (m) => (Array.isArray(m) ? m : []);

    if (modes(caps.focusMode).includes('manual')) {
      const c = { focusMode: 'manual' };
      if (s.focusDistance !== undefined) c.focusDistance = s.focusDistance;
      report.focus = (await this.tryApply(c)) ? 'locked' : 'failed';
    } else if (modes(caps.focusMode).includes('single-shot')) {
      report.focus = (await this.tryApply({ focusMode: 'single-shot' })) ? 'locked' : 'failed';
    } else report.focus = 'unsupported';

    if (modes(caps.exposureMode).includes('manual')) {
      const c = { exposureMode: 'manual' };
      if (s.exposureTime !== undefined) c.exposureTime = s.exposureTime;
      if (s.iso !== undefined && caps.iso) c.iso = s.iso;
      report.exposure = (await this.tryApply(c)) ? 'locked' : 'failed';
    } else report.exposure = 'unsupported';

    if (modes(caps.whiteBalanceMode).includes('manual')) {
      const c = { whiteBalanceMode: 'manual' };
      if (s.colorTemperature !== undefined) c.colorTemperature = s.colorTemperature;
      report.whiteBalance = (await this.tryApply(c)) ? 'locked' : 'failed';
    } else report.whiteBalance = 'unsupported';

    this.locked = report;
    return report;
  }

  async unlock() {
    const caps = this.capabilities;
    const has = (k, v) => Array.isArray(caps[k]) && caps[k].includes(v);
    const c = {};
    if (has('focusMode', 'continuous')) c.focusMode = 'continuous';
    if (has('exposureMode', 'continuous')) c.exposureMode = 'continuous';
    if (has('whiteBalanceMode', 'continuous')) c.whiteBalanceMode = 'continuous';
    await this.tryApply(c);
    this.locked = null;
  }

  /** Exposure time in ms when the browser reports it (exposureTime is in 100 µs units). */
  get exposureMS() {
    const t = this.settings.exposureTime;
    return typeof t === 'number' ? t / 10 : null;
  }

  /**
   * Resolves true once a frame whose exposure started after this call is shown, so the whole frame is
   * lit by the current LED. Uses requestVideoFrameCallback's captureTime when the browser gives it,
   * otherwise the third new frame. False after `timeoutMS`.
   */
  waitFreshFrame(timeoutMS = 3000) {
    const v = this.video;
    const t0 = performance.now();
    const exp = this.exposureMS ?? 0;
    return new Promise((resolve) => {
      if (!('requestVideoFrameCallback' in v)) {
        setTimeout(() => resolve(true), 150 + exp);
        return;
      }
      let frames = 0;
      const timer = setTimeout(() => resolve(false), timeoutMS);
      const cb = (_now, meta) => {
        frames += 1;
        const ok = meta.captureTime !== undefined ? meta.captureTime - exp >= t0 : frames >= 3;
        if (ok) { clearTimeout(timer); resolve(true); } else v.requestVideoFrameCallback(cb);
      };
      v.requestVideoFrameCallback(cb);
    });
  }

  /** The current video frame as a JPEG Blob at the stream's full resolution. */
  async grabJPEG(quality = 0.95) {
    const v = this.video;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    return new Promise((r) => c.toBlob(r, 'image/jpeg', quality));
  }
}
