/**
 * Fixed-Timestep Engine Loop with:
 *  - Crisp Hit-Stop freezes (40-105ms)
 *  - Cinematic Slow-Motion ramp (for Deathblow Executions!)
 *  - Smooth 120Hz/144Hz render interpolation alpha (eliminates high-refresh judder!)
 */
export class GameLoop {
  private readonly fixedDt = 1 / 60;
  private accumulator = 0;
  private lastTime = 0;
  private rafId = 0;
  private running = false;

  private hitStopRemaining = 0;
  private slowMoRemaining = 0;
  private slowMoScale = 1.0;

  private fpsSmoothed = 60;
  private frameCounter = 0;

  constructor(
    private readonly onFixedUpdate: (dt: number) => void,
    private readonly onRealtimeUpdate: (rawDt: number, simTimeScale: number, renderAlpha: number) => void,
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

      const instFps = 1 / rawDt;
      this.fpsSmoothed = this.fpsSmoothed * 0.92 + instFps * 0.08;
      this.frameCounter++;

      const isHitStopped = this.hitStopRemaining > 0;
      if (isHitStopped) {
        this.hitStopRemaining = Math.max(0, this.hitStopRemaining - rawDt);
      }

      let timeScale = 1.0;
      if (this.slowMoRemaining > 0) {
        this.slowMoRemaining = Math.max(0, this.slowMoRemaining - rawDt);
        timeScale = this.slowMoScale;
      }

      if (!isHitStopped) {
        this.accumulator += rawDt * timeScale;
        let steps = 0;
        while (this.accumulator >= this.fixedDt && steps < 4) {
          this.onFixedUpdate(this.fixedDt);
          this.accumulator -= this.fixedDt;
          steps++;
        }
        if (steps >= 4) this.accumulator = 0;
      }

      const alpha = Math.max(0, Math.min(1, this.accumulator / this.fixedDt));
      this.onRealtimeUpdate(rawDt, isHitStopped ? 0 : timeScale, alpha);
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

  public triggerHitStop(durationSeconds: number): void {
    this.hitStopRemaining = Math.max(this.hitStopRemaining, durationSeconds);
  }

  public triggerSlowMo(durationSeconds: number, scale = 0.24): void {
    this.slowMoRemaining = Math.max(this.slowMoRemaining, durationSeconds);
    this.slowMoScale = scale;
  }

  public getFps(): number {
    return Math.round(this.fpsSmoothed);
  }

  public getFrameCount(): number {
    return this.frameCounter;
  }
}
