import type { InputSnapshot } from '../types';

/**
 * Unified Keyboard + Mouse + Multi-Gamepad + Touch Input Manager
 * Fixes from code audit:
 *  - Pointer aim decays after 2.0s so keyboard/gamepad players never swing toward a parked cursor
 *  - Left Click ALWAYS triggers Light Attack even while holding Shift (Sprint)
 *  - Scans ALL connected gamepads (not just pads[0]) and supports Gamepad menu confirm
 *  - Clean Lock-On (Q / R3) and Shinobi Kunai (G / D-Right) triggers
 */
export class InputManager {
  private keysDown = new Set<string>();
  private mouseButtons = new Set<number>();

  private buffers: Record<string, number> = {
    light: 0,
    heavy: 0,
    parry: 0,
    dodge: 0,
    interact: 0,
    heal: 0,
    stance: 0,
    lock: 0,
    kunai: 0,
    map: 0,
    pause: 0,
    menuConfirm: 0,
  };

  private prevGamepadButtons: boolean[] = [];
  private pointerNdcX = 0;
  private pointerNdcY = 0;
  private pointerRecentTimer = 0;
  private gameplayActive = false;

  private touchMoveX = 0;
  private touchMoveZ = 0;
  private touchSprint = false;
  private touchGuardHeld = false;

  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onMouseDownBound: (e: MouseEvent) => void;
  private readonly onMouseUpBound: (e: MouseEvent) => void;
  private readonly onMouseMoveBound: (e: MouseEvent) => void;
  private readonly onContextMenuBound: (e: MouseEvent) => void;
  private readonly onBlurBound: () => void;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.onKeyDownBound = this.onKeyDown.bind(this);
    this.onKeyUpBound = this.onKeyUp.bind(this);
    this.onMouseDownBound = this.onMouseDown.bind(this);
    this.onMouseUpBound = this.onMouseUp.bind(this);
    this.onMouseMoveBound = this.onMouseMove.bind(this);
    this.onContextMenuBound = (e) => e.preventDefault();
    this.onBlurBound = () => {
      this.keysDown.clear();
      this.mouseButtons.clear();
      this.touchMoveX = 0;
      this.touchMoveZ = 0;
      this.touchSprint = false;
      this.touchGuardHeld = false;
    };

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    this.canvas.addEventListener('mousedown', this.onMouseDownBound);
    window.addEventListener('mouseup', this.onMouseUpBound);
    window.addEventListener('mousemove', this.onMouseMoveBound);
    this.canvas.addEventListener('contextmenu', this.onContextMenuBound);
    window.addEventListener('blur', this.onBlurBound);
  }

  public setGameplayActive(active: boolean): void {
    this.gameplayActive = active;
    if (!active) {
      this.mouseButtons.clear();
      this.touchMoveX = 0;
      this.touchMoveZ = 0;
      this.touchSprint = false;
      this.touchGuardHeld = false;
    }
  }

  public setTouchMove(x: number, z: number, sprint: boolean): void {
    this.touchMoveX = x;
    this.touchMoveZ = z;
    this.touchSprint = sprint;
    this.pointerRecentTimer = 0;
  }

  public setTouchGuard(held: boolean): void {
    if (held && !this.touchGuardHeld && this.gameplayActive) {
      this.bufferAction('parry', 0.16);
    }
    this.touchGuardHeld = held;
  }

  public triggerTouchAction(
    action: 'light' | 'heavy' | 'parry' | 'dodge' | 'interact' | 'heal' | 'stance' | 'lock' | 'kunai'
  ): void {
    if (!this.gameplayActive) return;
    this.pointerRecentTimer = 0;
    this.bufferAction(action, 0.18);
  }

  private bufferAction(name: string, duration = 0.15): void {
    this.buffers[name] = Math.max(this.buffers[name] || 0, duration);
  }

  public consumeBuffer(name: string): boolean {
    if ((this.buffers[name] || 0) > 0) {
      this.buffers[name] = 0;
      return true;
    }
    return false;
  }

  public peekBuffer(name: string): boolean {
    return (this.buffers[name] || 0) > 0;
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (e.repeat) return;
    const code = e.code;

    if (
      code === 'Tab' ||
      code === 'Space' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      if (this.gameplayActive) e.preventDefault();
    }

    this.keysDown.add(code);

    if (code === 'KeyM') this.bufferAction('map', 0.12);
    if (code === 'Escape' || code === 'KeyP') this.bufferAction('pause', 0.12);
    if (code === 'Enter') this.bufferAction('menuConfirm', 0.14);

    if (!this.gameplayActive) return;

    if (code === 'KeyJ') this.bufferAction('light');
    if (code === 'KeyK' || code === 'KeyX') this.bufferAction('heavy');
    if (code === 'KeyL' || code === 'KeyF') this.bufferAction('parry', 0.14);
    if (code === 'Space') this.bufferAction('dodge', 0.16);
    if (code === 'KeyE') this.bufferAction('interact', 0.18);
    if (code === 'KeyR') this.bufferAction('heal', 0.18);
    if (code === 'Tab' || code === 'KeyC') this.bufferAction('stance', 0.16);
    if (code === 'KeyQ') this.bufferAction('lock', 0.16);
    if (code === 'KeyG') this.bufferAction('kunai', 0.16);
  }

  private onKeyUp(e: KeyboardEvent): void {
    this.keysDown.delete(e.code);
  }

  private onMouseDown(e: MouseEvent): void {
    if (!this.gameplayActive) return;
    this.mouseButtons.add(e.button);
    this.pointerRecentTimer = 2.0;
    if (e.button === 0) {
      // LMB ALWAYS triggers Light Attack (never hijacked by Shift Sprint!)
      this.bufferAction('light');
    } else if (e.button === 2) {
      this.bufferAction('parry', 0.14);
    } else if (e.button === 1) {
      e.preventDefault();
      this.bufferAction('heavy');
    }
  }

  private onMouseUp(e: MouseEvent): void {
    this.mouseButtons.delete(e.button);
  }

  private onMouseMove(e: MouseEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.pointerNdcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdcY = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    this.pointerRecentTimer = 2.0;
  }

  public update(dt: number): void {
    for (const k of Object.keys(this.buffers)) {
      if (this.buffers[k] > 0) {
        this.buffers[k] = Math.max(0, this.buffers[k] - dt);
      }
    }
    if (this.pointerRecentTimer > 0) {
      this.pointerRecentTimer = Math.max(0, this.pointerRecentTimer - dt);
    }
    this.pollGamepad();
  }

  private getActiveGamepad(): Gamepad | null {
    const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
    return pads.find((p): p is Gamepad => Boolean(p && p.connected)) || null;
  }

  private pollGamepad(): void {
    const pad = this.getActiveGamepad();
    if (!pad) return;

    const justPressed = (idx: number): boolean => {
      const curr = Boolean(pad.buttons[idx]?.pressed);
      const prev = Boolean(this.prevGamepadButtons[idx]);
      return curr && !prev;
    };

    if (justPressed(9)) this.bufferAction('pause', 0.12);
    if (justPressed(8)) this.bufferAction('map', 0.12);

    if (!this.gameplayActive) {
      if (justPressed(0)) this.bufferAction('menuConfirm', 0.14); // A confirms in menus!
    } else {
      if (justPressed(2) || justPressed(5)) this.bufferAction('light');
      if (justPressed(3) || justPressed(7)) this.bufferAction('heavy');
      if (justPressed(4) || justPressed(6)) this.bufferAction('parry', 0.14);
      if (justPressed(0) || justPressed(1)) this.bufferAction('dodge', 0.16);
      if (justPressed(11)) this.bufferAction('lock', 0.16); // R3 Lock-On!
      if (justPressed(12)) this.bufferAction('heal', 0.16);
      if (justPressed(13)) this.bufferAction('stance', 0.16);
      if (justPressed(15)) this.bufferAction('kunai', 0.16);
      if (justPressed(14)) this.bufferAction('interact', 0.16);
    }

    this.prevGamepadButtons = pad.buttons.map((b) => b.pressed);
  }

  public sample(): InputSnapshot {
    let mx = 0;
    let mz = 0;
    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) mz -= 1;
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) mz += 1;
    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) mx -= 1;
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) mx += 1;

    let gpSprint = false;
    let gpGuard = false;
    const pad = this.getActiveGamepad();
    if (pad) {
      const lx = Math.abs(pad.axes[0] || 0) > 0.18 ? pad.axes[0] : 0;
      const ly = Math.abs(pad.axes[1] || 0) > 0.18 ? pad.axes[1] : 0;
      if (Math.hypot(lx, ly) > 0.18) {
        mx += lx;
        mz += ly;
        this.pointerRecentTimer = 0;
      }
      gpSprint = Boolean(pad.buttons[10]?.pressed);
      gpGuard = Boolean(pad.buttons[4]?.pressed || pad.buttons[6]?.pressed);
    }

    if (Math.hypot(this.touchMoveX, this.touchMoveZ) > 0.06) {
      mx += this.touchMoveX;
      mz += this.touchMoveZ;
    }

    const len = Math.hypot(mx, mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }

    const sprint =
      this.keysDown.has('ShiftLeft') ||
      this.keysDown.has('ShiftRight') ||
      gpSprint ||
      this.touchSprint;
    const guardHeld =
      this.mouseButtons.has(2) ||
      this.keysDown.has('KeyL') ||
      this.keysDown.has('KeyF') ||
      gpGuard ||
      this.touchGuardHeld;

    return {
      moveX: mx,
      moveZ: mz,
      sprint,
      guardHeld,
      lightPressed: this.peekBuffer('light'),
      heavyPressed: this.peekBuffer('heavy'),
      parryPressed: this.peekBuffer('parry'),
      dodgePressed: this.peekBuffer('dodge'),
      interactPressed: this.peekBuffer('interact'),
      healPressed: this.peekBuffer('heal'),
      stancePressed: this.peekBuffer('stance'),
      lockPressed: this.peekBuffer('lock'),
      kunaiPressed: this.peekBuffer('kunai'),
      mapPressed: this.peekBuffer('map'),
      pausePressed: this.peekBuffer('pause'),
      pointerNdcX: this.pointerNdcX,
      pointerNdcY: this.pointerNdcY,
      hasRecentPointerAim: this.pointerRecentTimer > 0,
    };
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    this.canvas.removeEventListener('mousedown', this.onMouseDownBound);
    window.removeEventListener('mouseup', this.onMouseUpBound);
    window.removeEventListener('mousemove', this.onMouseMoveBound);
    this.canvas.removeEventListener('contextmenu', this.onContextMenuBound);
    window.removeEventListener('blur', this.onBlurBound);
  }
}
