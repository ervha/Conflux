import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';
import { useReactFlow } from '@xyflow/react';

const RIGHT_BUTTON = 2;
const DRAG_THRESHOLD = 2;

export function useRightButtonPan(
  spaceId: string | null,
  openMenu: (partId: string, anchor: { x: number; y: number }) => void,
) {
  const { getViewport, setViewport } = useReactFlow();
  const gesture = useRef<AbortController | null>(null);

  useEffect(() => () => gesture.current?.abort(), [spaceId]);

  function onPointerDownCapture(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== 'mouse' || event.button !== RIGHT_BUTTON) return;

    event.preventDefault();
    gesture.current?.abort();

    const controller = new AbortController();
    gesture.current = controller;
    const options = { capture: true, signal: controller.signal };
    const { clientX: startX, clientY: startY, pointerId } = event;
    const partId = event.target instanceof Element
      ? event.target.closest('.react-flow__node')?.getAttribute('data-id')
      : null;

    let lastX = startX;
    let lastY = startY;
    let dragging = false;

    function pan({ clientX, clientY }: globalThis.PointerEvent) {
      if (!dragging && Math.hypot(clientX - startX, clientY - startY) < DRAG_THRESHOLD) return;

      dragging = true;
      const { x, y, zoom } = getViewport();
      void setViewport({ x: x + clientX - lastX, y: y + clientY - lastY, zoom });
      lastX = clientX;
      lastY = clientY;
    }

    window.addEventListener('pointermove', (move) => {
      if (move.pointerId !== pointerId) return;
      if ((move.buttons & RIGHT_BUTTON) === 0) {
        controller.abort();
        return;
      }
      pan(move);
    }, options);

    window.addEventListener('pointerup', (up) => {
      if (up.pointerId !== pointerId) return;
      controller.abort();
      if (up.button !== RIGHT_BUTTON) return;

      pan(up);
      if (!dragging && partId) {
        openMenu(partId, { x: up.clientX, y: up.clientY });
      }
    }, options);

    window.addEventListener('pointercancel', (cancel) => {
      if (cancel.pointerId === pointerId) controller.abort();
    }, options);
    window.addEventListener('blur', () => controller.abort(), options);
  }

  function onContextMenuCapture(event: MouseEvent<HTMLDivElement>) {
    const nativeEvent = event.nativeEvent;
    if (event.button !== RIGHT_BUTTON) return;
    if ('pointerType' in nativeEvent && nativeEvent.pointerType && nativeEvent.pointerType !== 'mouse') return;

    // Some browsers dispatch contextmenu before the right button is released.
    event.preventDefault();
    event.stopPropagation();
  }

  return { onPointerDownCapture, onContextMenuCapture };
}
