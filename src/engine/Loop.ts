/**
 * Fixed-Timestep Engine Loop with Real-Time Hit-Stop Support & Smoothed FPS Counter
 */
export class GameLoop {
  private readonly fixedDt = 1 / 60;
  private accumulator = 0;
  private lastTime = 0;
  private rafId = 0;
  private running = false;

  private hitStopRemaining = 0;
  private fpsSmoothed = 60;
  private frameCounter = 0;

  constructor(
    private readonly onFixedUpdate: (dt: number) => void,
    private readonly onRealtimeUpdate: (rawDt: number, isHitStopped: boolean) => void,
    private readonly onRender: () => void
  ) {}

  public start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    const tick = (now: number) => {
      if (!this.running) return;
      this.rafId = requestAnimationFrame(tick);

      const rawDt = Math.min(0.08, Math.max(0.0001, (now - this.lastTime) / 1000));
      this.lastTime = now;

      // Exponential moving average FPS
      const instFps = 1 / rawDt;
      this.fpsSmoothed = this.fpsSmoothed * 0.92 + instFps * 0.08;
      this.frameCounter++;

      const isHitStopped = this.hitStopRemaining > 0;
      if (isHitStopped) {
        this.hitStopRemaining = Math.max(0, this.hitStopRemaining - rawDt);
      }

      // Real-time update always runs (camera shake decay, input buffering, UI transitions)
      this.onRealtimeUpdate(rawDt, isHitStopped);

      // Fixed-timestep simulation pauses cleanly during hit-stop (gives crisp 40-100ms impact freeze!)
      if (!isHitStopped) {
        this.accumulator += rawDt;
        let steps = 0;
        while (this.accumulator >= this.fixedDt && steps < 4) {
          this.onFixedUpdate(this.fixedDt);
          this.accumulator -= this.fixedDt;
          steps++;
        }
        if (steps >= 4) this.accumulator = 0;
      }

      this.onRender();
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public stop(): void {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  /**
   * Triggers a crisp hit-stop frame freeze (duration in seconds, e.g. 0.045 - 0.095s).
   * Overlapping calls extend to the longest remaining freeze safely.
   */
  public triggerHitStop(durationSeconds: number): void {
    this.hitStopRemaining = Math.max(this.hitStopRemaining, durationSeconds);
  }

  public getFps(): number {
    return Math.round(this.fpsSmoothed);
  }

  public getFrameCount(): number {
    return this.frameCounter;
  }
}
