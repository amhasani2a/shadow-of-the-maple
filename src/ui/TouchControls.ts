import type { InputManager } from '../engine/InputManager';
import type { Lang, SwordStance } from '../types';

/**
 * Multi-Touch Virtual Joystick & Ergonomic Samurai Action Pad for Mobile/Tablet.
 * - Uses strict touch/coarse-pointer detection so narrow desktop windows never show fake touch pads.
 * - Always uses LTR physical screen anchoring (joystick bottom-left, combat pad bottom-right).
 * - Includes Lock-On (🎯) and Shinobi Kunai (✦) buttons alongside Slash, Parry, Heavy, Dodge, Heal & Stance.
 */
export class TouchControls {
  private container!: HTMLElement;
  private joyZone!: HTMLElement;
  private joyBase!: HTMLElement;
  private joyKnob!: HTMLElement;
  private joyHint!: HTMLElement;
  private btnExec!: HTMLButtonElement;
  private btnGourdBadge!: HTMLElement;
  private btnKunaiBadge!: HTMLElement;
  private btnStanceEl!: HTMLButtonElement;
  private btnLockEl!: HTMLButtonElement;

  private joyPointerId: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private readonly maxRadius = 46;

  private guardPointerId: number | null = null;
  private lang: Lang;
  private visible = false;
  private hasMovedOnce = false;

  // Cached values to avoid redundant DOM writes
  private lastGourds = -1;
  private lastKunai = -1;
  private lastStance: SwordStance | null = null;
  private lastLocked = false;
  private lastInteract = false;
  private lastDanger = false;

  constructor(
    private readonly parent: HTMLElement,
    private readonly input: InputManager,
    lang: Lang,
    private readonly onAudioUnlock: () => void
  ) {
    this.lang = lang;
    this.mount();
  }

  public static isTouchEnvironment(): boolean {
    if (typeof window === 'undefined') return false;
    return (
      Boolean(window.matchMedia?.('(pointer: coarse)').matches) ||
      ('ontouchstart' in window && navigator.maxTouchPoints > 0) ||
      navigator.maxTouchPoints > 0
    );
  }

  public setLanguage(lang: Lang): void {
    this.lang = lang;
    this.lastStance = null;
    this.lastInteract = !this.lastInteract;
    this.updateLabels();
  }

  public setVisible(show: boolean): void {
    this.visible = show;
    if (!this.container) return;
    const shouldShow = show && TouchControls.isTouchEnvironment();
    this.container.classList.toggle('active', shouldShow);
    if (!shouldShow) {
      this.resetJoystick();
      this.input.setTouchGuard(false);
    }
  }

  public updateDynamicState(
    gourds: number,
    kunai: number,
    stance: SwordStance,
    lockedOn: boolean,
    hasInteract: boolean,
    isDangerPrompt: boolean
  ): void {
    if (!this.container) return;

    if (gourds !== this.lastGourds) {
      this.lastGourds = gourds;
      this.btnGourdBadge.textContent = String(gourds);
    }

    if (kunai !== this.lastKunai) {
      this.lastKunai = kunai;
      this.btnKunaiBadge.textContent = String(kunai);
    }

    if (stance !== this.lastStance) {
      this.lastStance = stance;
      this.btnStanceEl.classList.toggle('stone', stance === 'stone');
      const lbl = this.btnStanceEl.querySelector('.tbtn-lbl');
      if (lbl) {
        lbl.textContent =
          this.lang === 'fa'
            ? stance === 'wind'
              ? 'باد'
              : 'صخره'
            : stance === 'wind'
            ? 'Wind'
            : 'Stone';
      }
    }

    if (lockedOn !== this.lastLocked) {
      this.lastLocked = lockedOn;
      this.btnLockEl.classList.toggle('locked', lockedOn);
    }

    if (hasInteract !== this.lastInteract || isDangerPrompt !== this.lastDanger) {
      this.lastInteract = hasInteract;
      this.lastDanger = isDangerPrompt;
      this.btnExec.classList.toggle('visible', hasInteract);
      this.btnExec.classList.toggle('danger', isDangerPrompt);
      const lbl = this.btnExec.querySelector('.tbtn-lbl');
      if (lbl) {
        lbl.textContent =
          this.lang === 'fa'
            ? isDangerPrompt
              ? 'تمام‌کننده!'
              : 'تعامل'
            : isDangerPrompt
            ? 'Execute!'
            : 'Interact';
      }
    }
  }

  private mount(): void {
    this.container = document.createElement('div');
    this.container.id = 'touch-controls';
    this.container.className = 'touch-controls';
    this.container.dir = 'ltr';
    this.container.innerHTML = `
      <!-- LEFT: Virtual Analog Movement Joystick -->
      <div class="joy-zone" id="touch-joy-zone">
        <div class="joy-base" id="touch-joy-base">
          <span class="joy-arrow up">▲</span>
          <span class="joy-arrow down">▼</span>
          <span class="joy-arrow left">◀</span>
          <span class="joy-arrow right">▶</span>
          <div class="joy-knob" id="touch-joy-knob"></div>
        </div>
        <div class="joy-hint" id="touch-joy-hint"></div>
      </div>

      <!-- RIGHT: Samurai Action Pad -->
      <div class="action-pad" id="touch-action-pad">
        <div class="util-row">
          <button class="tbtn util exec" id="tbtn-interact" type="button">
            <span class="tbtn-ico">斬</span>
            <span class="tbtn-lbl">تعامل</span>
          </button>
          <button class="tbtn util lock" id="tbtn-lock" type="button">
            <span class="tbtn-ico">◎</span>
            <span class="tbtn-lbl" data-i18n="lock">قفل</span>
          </button>
          <button class="tbtn util kunai" id="tbtn-kunai" type="button">
            <span class="tbtn-badge kunai-b" id="tbtn-kunai-badge">6</span>
            <span class="tbtn-ico">✧</span>
            <span class="tbtn-lbl" data-i18n="kunai">کونای</span>
          </button>
          <button class="tbtn util heal" id="tbtn-heal" type="button">
            <span class="tbtn-badge" id="tbtn-gourd-badge">3</span>
            <span class="tbtn-ico">✚</span>
            <span class="tbtn-lbl" data-i18n="heal">شفا</span>
          </button>
          <button class="tbtn util stance" id="tbtn-stance" type="button">
            <span class="tbtn-ico">☯</span>
            <span class="tbtn-lbl">باد</span>
          </button>
        </div>

        <div class="combat-cluster">
          <button class="tbtn dodge" id="tbtn-dodge" type="button">
            <span class="tbtn-ico">💨</span>
            <span class="tbtn-lbl" data-i18n="dodge">جاخالی</span>
          </button>
          <button class="tbtn heavy" id="tbtn-heavy" type="button">
            <span class="tbtn-ico">⚡</span>
            <span class="tbtn-lbl" data-i18n="heavy">سنگین</span>
          </button>
          <button class="tbtn parry" id="tbtn-parry" type="button">
            <span class="tbtn-ico">🛡</span>
            <span class="tbtn-lbl" data-i18n="parry">پَری</span>
          </button>
          <button class="tbtn slash" id="tbtn-slash" type="button">
            <span class="tbtn-ico">⚔</span>
            <span class="tbtn-lbl" data-i18n="slash">ضربه</span>
          </button>
        </div>
      </div>
    `;

    this.parent.appendChild(this.container);

    this.joyZone = this.container.querySelector('#touch-joy-zone')!;
    this.joyBase = this.container.querySelector('#touch-joy-base')!;
    this.joyKnob = this.container.querySelector('#touch-joy-knob')!;
    this.joyHint = this.container.querySelector('#touch-joy-hint')!;
    this.btnExec = this.container.querySelector('#tbtn-interact')!;
    this.btnGourdBadge = this.container.querySelector('#tbtn-gourd-badge')!;
    this.btnKunaiBadge = this.container.querySelector('#tbtn-kunai-badge')!;
    this.btnStanceEl = this.container.querySelector('#tbtn-stance')!;
    this.btnLockEl = this.container.querySelector('#tbtn-lock')!;

    this.updateLabels();
    this.bindPointerEvents();

    window.addEventListener('resize', () => {
      if (this.visible) this.setVisible(true);
    });
  }

  private updateLabels(): void {
    const isFa = this.lang === 'fa';
    const map: Record<string, string> = isFa
      ? { slash: 'ضربه', parry: 'پَری', heavy: 'سنگین', dodge: 'جاخالی', heal: 'شفا', lock: 'قفل', kunai: 'کونای' }
      : { slash: 'Slash', parry: 'Parry', heavy: 'Heavy', dodge: 'Dodge', heal: 'Heal', lock: 'Lock', kunai: 'Kunai' };

    this.container.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
      const k = el.dataset.i18n;
      if (k && map[k]) el.textContent = map[k];
    });

    if (this.joyHint) {
      this.joyHint.textContent = isFa ? 'بکشید برای حرکت' : 'Drag to Move';
    }
  }

  private bindPointerEvents(): void {
    // 1. Multi-touch Analog Joystick
    this.joyZone.addEventListener('pointerdown', (e) => {
      if (this.joyPointerId !== null) return;
      e.preventDefault();
      this.onAudioUnlock();
      this.joyPointerId = e.pointerId;
      this.joyZone.setPointerCapture(e.pointerId);

      const rect = this.joyBase.getBoundingClientRect();
      this.joyOriginX = rect.left + rect.width / 2;
      this.joyOriginY = rect.top + rect.height / 2;
      this.joyBase.classList.add('engaged');
      if (!this.hasMovedOnce) {
        this.hasMovedOnce = true;
        this.joyHint.classList.add('faded');
      }
      this.updateJoystickFromPoint(e.clientX, e.clientY);
    });

    this.joyZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.joyPointerId) return;
      e.preventDefault();
      this.updateJoystickFromPoint(e.clientX, e.clientY);
    });

    const endJoy = (e: PointerEvent) => {
      if (e.pointerId !== this.joyPointerId) return;
      this.resetJoystick();
    };
    this.joyZone.addEventListener('pointerup', endJoy);
    this.joyZone.addEventListener('pointercancel', endJoy);
    this.joyZone.addEventListener('lostpointercapture', endJoy);

    // 2. Discrete Combat & Shinobi Utility Buttons
    const bindTap = (
      selector: string,
      action: 'light' | 'heavy' | 'dodge' | 'interact' | 'heal' | 'stance' | 'lock' | 'kunai'
    ) => {
      const btn = this.container.querySelector<HTMLButtonElement>(selector);
      if (!btn) return;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.onAudioUnlock();
        btn.classList.add('pressed');
        this.input.triggerTouchAction(action);
      });
      const release = () => btn.classList.remove('pressed');
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      btn.addEventListener('pointerleave', release);
    };

    bindTap('#tbtn-slash', 'light');
    bindTap('#tbtn-heavy', 'heavy');
    bindTap('#tbtn-dodge', 'dodge');
    bindTap('#tbtn-interact', 'interact');
    bindTap('#tbtn-heal', 'heal');
    bindTap('#tbtn-stance', 'stance');
    bindTap('#tbtn-lock', 'lock');
    bindTap('#tbtn-kunai', 'kunai');

    // 3. Guard / Perfect Parry Hold+Tap Button
    const parryBtn = this.container.querySelector<HTMLButtonElement>('#tbtn-parry');
    if (parryBtn) {
      parryBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.onAudioUnlock();
        this.guardPointerId = e.pointerId;
        parryBtn.setPointerCapture(e.pointerId);
        parryBtn.classList.add('pressed');
        this.input.setTouchGuard(true);
      });
      const endGuard = (e: PointerEvent) => {
        if (this.guardPointerId !== null && e.pointerId !== this.guardPointerId) return;
        this.guardPointerId = null;
        parryBtn.classList.remove('pressed');
        this.input.setTouchGuard(false);
      };
      parryBtn.addEventListener('pointerup', endGuard);
      parryBtn.addEventListener('pointercancel', endGuard);
      parryBtn.addEventListener('lostpointercapture', endGuard);
    }
  }

  private updateJoystickFromPoint(clientX: number, clientY: number): void {
    const dx = clientX - this.joyOriginX;
    const dy = clientY - this.joyOriginY;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, this.maxRadius);
    const ang = Math.atan2(dy, dx);

    const kx = Math.cos(ang) * clamped;
    const ky = Math.sin(ang) * clamped;
    this.joyKnob.style.transform = `translate(${kx.toFixed(1)}px, ${ky.toFixed(1)}px)`;

    const norm = clamped / this.maxRadius;
    if (norm < 0.12) {
      this.input.setTouchMove(0, 0, false);
      this.joyBase.classList.remove('sprinting');
      return;
    }

    const nx = kx / this.maxRadius;
    const nz = ky / this.maxRadius;
    const isSprint = norm > 0.86;
    this.joyBase.classList.toggle('sprinting', isSprint);
    this.input.setTouchMove(nx, nz, isSprint);
  }

  private resetJoystick(): void {
    this.joyPointerId = null;
    this.joyKnob.style.transform = 'translate(0px, 0px)';
    this.joyBase.classList.remove('engaged', 'sprinting');
    this.input.setTouchMove(0, 0, false);
  }
}
