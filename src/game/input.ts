/**
 * ENTRADA — teclado, mouse e toque.
 *
 * O Bubble recebe a entrada por globais (`eixo_x`, `eixo_y`, `olhar_x`,
 * `olhar_y`, `acao`, `acao2`): este módulo só traduz teclado/mouse/joystick
 * para esses valores. O jogo não sabe qual dispositivo está sendo usado.
 *
 * PC: W A S D / setas, Espaço (ação), Shift (ação secundária), arrastar o
 * mouse para olhar.
 * Celular: joystick virtual + botões (componente `TouchControls`).
 */

export interface InputSnapshot {
  x: number;
  y: number;
  lookX: number;
  lookY: number;
  action: number;
  action2: number;
}

const LOOK_SENSITIVITY = 0.0042;

export class InputController {
  private readonly keys = new Set<string>();
  private touchX = 0;
  private touchY = 0;
  private touchAction = 0;
  private touchAction2 = 0;
  private lookX = 0;
  private lookY = 0;
  private dragging = false;
  private pointerX = 0;
  private pointerY = 0;
  private canvas: HTMLCanvasElement | null = null;

  attach(canvas: HTMLCanvasElement): void {
    this.detach();
    this.canvas = canvas;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
  }

  detach(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.canvas?.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas = null;
    this.reset();
  }

  reset(): void {
    this.keys.clear();
    this.touchX = 0;
    this.touchY = 0;
    this.touchAction = 0;
    this.touchAction2 = 0;
    this.lookX = 0;
    this.lookY = 0;
    this.dragging = false;
  }

  setTouchAxis(x: number, y: number): void {
    this.touchX = Math.max(-1, Math.min(1, x));
    this.touchY = Math.max(-1, Math.min(1, y));
  }

  setTouchAction(pressed: boolean): void {
    this.touchAction = pressed ? 1 : 0;
  }

  setTouchAction2(pressed: boolean): void {
    this.touchAction2 = pressed ? 1 : 0;
  }

  /** Lê e consome a entrada do quadro (os deltas de olhar zeram a cada leitura). */
  snapshot(): InputSnapshot {
    let x = 0;
    let y = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y -= 1;

    const action = this.keys.has('Space') || this.keys.has('KeyJ') ? 1 : this.touchAction;
    const action2 =
      this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.keys.has('KeyK')
        ? 1
        : this.touchAction2;

    const snapshot: InputSnapshot = {
      x: Math.max(-1, Math.min(1, x + this.touchX)),
      y: Math.max(-1, Math.min(1, y + this.touchY)),
      lookX: this.lookX,
      lookY: this.lookY,
      action,
      action2,
    };
    this.lookX = 0;
    this.lookY = 0;
    return snapshot;
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (event.repeat) return;
    if (this.isGameKey(event.code) && event.target instanceof HTMLElement) {
      const tag = event.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || event.target.isContentEditable) return;
    }
    if (this.isGameKey(event.code)) event.preventDefault();
    this.keys.add(event.code);
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code);
  };

  private onBlur = (): void => {
    this.reset();
  };

  private onPointerDown = (event: PointerEvent): void => {
    this.dragging = true;
    this.pointerX = event.clientX;
    this.pointerY = event.clientY;
  };

  private onPointerMove = (event: PointerEvent): void => {
    if (!this.dragging) return;
    const deltaX = event.clientX - this.pointerX;
    const deltaY = event.clientY - this.pointerY;
    this.pointerX = event.clientX;
    this.pointerY = event.clientY;
    this.lookX = Math.max(-1, Math.min(1, this.lookX + deltaX * LOOK_SENSITIVITY));
    this.lookY = Math.max(-1, Math.min(1, this.lookY + deltaY * LOOK_SENSITIVITY));
  };

  private onPointerUp = (): void => {
    this.dragging = false;
  };

  private isGameKey(code: string): boolean {
    return (
      code === 'Space' ||
      code === 'KeyW' ||
      code === 'KeyA' ||
      code === 'KeyS' ||
      code === 'KeyD' ||
      code === 'KeyJ' ||
      code === 'KeyK' ||
      code === 'ShiftLeft' ||
      code === 'ShiftRight' ||
      code.startsWith('Arrow')
    );
  }
}
