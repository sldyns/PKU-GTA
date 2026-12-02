// Pick a discrete scene scale from completed presentation intervals. Use a
// smaller step on recovery so motion does not alternate between two scales.
const pixelRatios = [1.5, 1.3, 1.1, .95, .82, .71, .61, .53];
const target = 44;

export class FrameBudget {
  constructor(deviceRatio = 1) {
    this.reset(deviceRatio);
  }
  reset(deviceRatio = this.deviceRatio) {
    this.deviceRatio = Math.min(deviceRatio, pixelRatios[0]);
    this.ratios = [this.deviceRatio, ...pixelRatios.filter(ratio => ratio < this.deviceRatio)];
    this.index = this.ratios.findIndex(ratio => ratio <= .95);
    this.resetTiming();
  }
  resetTiming() {
    this.start = null;
    this.frames = 0;
    this.goodWindows = 0;
    this.settleUntil = 0;
  }
  get scale() {
    return this.ratios[this.index] / this.deviceRatio;
  }
  get detailScale() {
    // At lower pixel counts, keep subpixel details from costing extra draws.
    return Math.min(1, this.ratios[this.index] / .88);
  }
  limitRatio(maximum, now) {
    const limit = this.ratios.findIndex(ratio => ratio <= maximum);
    if (limit <= this.index) return false;
    this.index = limit;
    this.resetTiming();
    this.settleUntil = now + 200;
    return true;
  }
  sample(now) {
    if (now < this.settleUntil) return false;
    if (this.start === null) {
      this.start = now;
      return false;
    }
    this.frames++;
    const elapsed = now - this.start;
    if (elapsed < 520) return false;
    const fps = this.frames * 1000 / elapsed;
    this.start = now;
    this.frames = 0;
    const current = this.index;
    if (fps < target) {
      this.index = Math.min(this.ratios.length - 1, this.index + (fps < 32 ? 2 : 1));
      this.goodWindows = 0;
    } else if (fps >= 55) {
      if (++this.goodWindows === 5) {
        this.index = Math.max(0, this.index - 1);
        this.goodWindows = 0;
      }
    } else {
      this.goodWindows = 0;
    }
    if (current === this.index) return false;
    this.start = null;
    this.settleUntil = now + 160;
    return true;
  }
}
