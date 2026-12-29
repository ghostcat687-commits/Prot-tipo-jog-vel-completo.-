/**
 * Controles de toque: joystick virtual + botões de ação.
 *
 * O componente só traduz gestos para `InputController` (o mesmo caminho do
 * teclado): o código Bubble continua lendo `eixo_x`, `eixo_y`, `acao` e
 * `acao2`, sem saber de onde vem a entrada.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { InputController } from '../game/input';

const RADIUS = 46;

export interface TouchControlsProps {
  input: InputController;
  actionLabel: string;
  action2Label: string;
}

export function TouchControls({ input, actionLabel, action2Label }: TouchControlsProps): JSX.Element {
  const areaRef = useRef<HTMLDivElement | null>(null);
  const activePointer = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  const updateFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const area = areaRef.current;
      if (!area) return;
      const rect = area.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      let dx = clientX - centerX;
      let dy = clientY - centerY;
      const distance = Math.hypot(dx, dy);
      if (distance > RADIUS) {
        dx = (dx / distance) * RADIUS;
        dy = (dy / distance) * RADIUS;
      }
      setKnob({ x: dx, y: dy });
      input.setTouchAxis(dx / RADIUS, -dy / RADIUS);
    },
    [input],
  );

  const release = useCallback(() => {
    activePointer.current = null;
    setKnob({ x: 0, y: 0 });
    input.setTouchAxis(0, 0);
  }, [input]);

  useEffect(() => release, [release]);

  return (
    <div className="touch-controls">
      <div
        ref={areaRef}
        className="touch-stick"
        role="group"
        aria-label="joystick"
        onPointerDown={(event) => {
          activePointer.current = event.pointerId;
          event.currentTarget.setPointerCapture(event.pointerId);
          updateFromPointer(event.clientX, event.clientY);
        }}
        onPointerMove={(event) => {
          if (activePointer.current !== event.pointerId) return;
          updateFromPointer(event.clientX, event.clientY);
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onPointerLeave={() => {
          if (activePointer.current !== null) release();
        }}
      >
        <span className="touch-stick-base" aria-hidden="true" />
        <span
          className="touch-stick-knob"
          aria-hidden="true"
          style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
        />
      </div>

      <div className="touch-buttons">
        <button
          type="button"
          className="touch-button"
          onPointerDown={() => input.setTouchAction(true)}
          onPointerUp={() => input.setTouchAction(false)}
          onPointerLeave={() => input.setTouchAction(false)}
          onPointerCancel={() => input.setTouchAction(false)}
        >
          {actionLabel}
        </button>
        <button
          type="button"
          className="touch-button secondary"
          onPointerDown={() => input.setTouchAction2(true)}
          onPointerUp={() => input.setTouchAction2(false)}
          onPointerLeave={() => input.setTouchAction2(false)}
          onPointerCancel={() => input.setTouchAction2(false)}
        >
          {action2Label}
        </button>
      </div>
    </div>
  );
}
