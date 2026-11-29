import * as React from 'react';

const h = React.createElement;
const viewLabelKey = (name) => `view${name[0].toUpperCase()}${name.slice(1)}`;

/**
 * Projected, clickable world-axis gizmo.
 *
 * The camera quaternion is read synchronously from the scene view and the SVG
 * attributes are updated directly; no React render is needed while orbiting.
 */
export function AxisGizmo({ view, t }) {
  const xLineRef = React.useRef(null);
  const xPosDotRef = React.useRef(null);
  const xPosLabelRef = React.useRef(null);
  const xNegDotRef = React.useRef(null);
  const yLineRef = React.useRef(null);
  const yPosDotRef = React.useRef(null);
  const yPosLabelRef = React.useRef(null);
  const yNegDotRef = React.useRef(null);
  const zLineRef = React.useRef(null);
  const zPosDotRef = React.useRef(null);
  const zPosLabelRef = React.useRef(null);
  const zNegDotRef = React.useRef(null);
  const dragRef = React.useRef(null);
  const suppressClickRef = React.useRef(false);

  React.useEffect(() => {
    if (view === null || typeof view.subscribeCamera !== 'function') return undefined;

    const center = 44;
    const radius = 24;
    const labelGap = 10;
    const round = (value) => Math.round(value * 100) / 100;

    const updateAxis = (q, ax, ay, az, lineRef, posDotRef, posLabelRef, negDotRef) => {
      const qx = -q.x;
      const qy = -q.y;
      const qz = -q.z;
      const qw = q.w;
      const tx = 2 * (qy * az - qz * ay);
      const ty = 2 * (qz * ax - qx * az);
      const tz = 2 * (qx * ay - qy * ax);
      const vx = ax + qw * tx + (qy * tz - qz * ty);
      const vy = ay + qw * ty + (qz * tx - qx * tz);
      const sx = vx;
      const sy = -vy;
      const posX = round(center + sx * radius);
      const posY = round(center + sy * radius);
      const negX = round(center - sx * radius);
      const negY = round(center - sy * radius);
      const length = Math.hypot(sx, sy);

      lineRef.current?.setAttribute('x1', negX);
      lineRef.current?.setAttribute('y1', negY);
      lineRef.current?.setAttribute('x2', posX);
      lineRef.current?.setAttribute('y2', posY);
      posDotRef.current?.setAttribute('cx', posX);
      posDotRef.current?.setAttribute('cy', posY);
      negDotRef.current?.setAttribute('cx', negX);
      negDotRef.current?.setAttribute('cy', negY);

      if (length > 0.08) {
        posLabelRef.current?.setAttribute('x', round(posX + (sx / length) * labelGap));
        posLabelRef.current?.setAttribute('y', round(posY + (sy / length) * labelGap));
        posLabelRef.current?.setAttribute('opacity', '1');
      } else {
        posLabelRef.current?.setAttribute('opacity', '0');
      }
    };

    // OrbitControls can emit several changes per display frame, and
    // auto-rotate emits once per frame. Keep the latest quaternion and update
    // the SVG at most once per ~32ms so DOM attribute conversion and temporary
    // strings do not scale with input/render frequency.
    const latest = { x: 0, y: 0, z: 0, w: 1 };
    const last = { x: Number.NaN, y: Number.NaN, z: Number.NaN, w: Number.NaN };
    let frame = 0;
    let lastUpdate = 0;
    const interval = 32;

    const render = () => {
      frame = 0;
      const now = performance.now();
      const wait = interval - (now - lastUpdate);
      if (wait > 0) {
        frame = requestAnimationFrame(render);
        return;
      }
      const changed = Math.abs(latest.x - last.x)
        + Math.abs(latest.y - last.y)
        + Math.abs(latest.z - last.z)
        + Math.abs(latest.w - last.w);
      if (changed < 1e-5) return;
      last.x = latest.x;
      last.y = latest.y;
      last.z = latest.z;
      last.w = latest.w;
      lastUpdate = now;
      updateAxis(latest, 1, 0, 0, xLineRef, xPosDotRef, xPosLabelRef, xNegDotRef);
      updateAxis(latest, 0, 1, 0, yLineRef, yPosDotRef, yPosLabelRef, yNegDotRef);
      updateAxis(latest, 0, 0, 1, zLineRef, zPosDotRef, zPosLabelRef, zNegDotRef);
    };

    const unsubscribe = view.subscribeCamera((q) => {
      latest.x = q.x;
      latest.y = q.y;
      latest.z = q.z;
      latest.w = q.w;
      if (frame === 0) frame = requestAnimationFrame(render);
    });

    return () => {
      unsubscribe?.();
      if (frame !== 0) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    };
  }, [view]);

  const selectView = (name) => {
    if (suppressClickRef.current) return;
    view?.setCameraView?.(name);
  };

  const onPointerDown = (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    suppressClickRef.current = false;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      moved: false,
    };
  };

  const onPointerMove = (event) => {
    const drag = dragRef.current;
    if (drag === null || drag.pointerId !== event.pointerId) return;
    if (!drag.moved) {
      const moved = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
      if (moved <= 3) return;
      drag.moved = true;
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }

    const dx = event.clientX - drag.lastX;
    const dy = event.clientY - drag.lastY;
    if (dx === 0 && dy === 0) return;
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    view?.rotateByPixels?.(dx, dy);
  };

  const endDrag = (event) => {
    const drag = dragRef.current;
    if (drag === null || drag.pointerId !== event.pointerId) return;
    if (drag.moved) {
      suppressClickRef.current = true;
      setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    }
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId) === true) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const axis = (name, label, posView, negView, refs, initial) => h(React.Fragment, { key: name },
    h('line', {
      ref: refs.line,
      className: `dsh3dv-axis-line dsh3dv-axis-line--${name}`,
      x1: initial.negX,
      y1: initial.negY,
      x2: initial.posX,
      y2: initial.posY,
    }),
    h('g', {
      className: `dsh3dv-axis-end dsh3dv-axis-end--${name}`,
      role: 'button',
      tabIndex: 0,
      'aria-label': t(viewLabelKey(posView)),
      onClick: () => selectView(posView),
      onKeyDown: (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        selectView(posView);
      },
    },
    h('title', null, t(viewLabelKey(posView))),
    h('circle', {
      ref: refs.posDot,
      className: `dsh3dv-axis-dot dsh3dv-axis-dot--${name}`,
      cx: initial.posX,
      cy: initial.posY,
      r: 3.4,
    }),
    h('text', {
      ref: refs.posLabel,
      className: `dsh3dv-axis-label dsh3dv-axis-label--${name}`,
      x: initial.labelX,
      y: initial.labelY,
    }, label)),
    h('g', {
      className: `dsh3dv-axis-end dsh3dv-axis-end--${name} dsh3dv-axis-end--negative`,
      role: 'button',
      tabIndex: 0,
      'aria-label': t(viewLabelKey(negView)),
      onClick: () => selectView(negView),
      onKeyDown: (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        selectView(negView);
      },
    },
    h('title', null, t(viewLabelKey(negView))),
    h('circle', {
      ref: refs.negDot,
      className: `dsh3dv-axis-dot dsh3dv-axis-dot--${name} dsh3dv-axis-negative-dot`,
      cx: initial.negX,
      cy: initial.negY,
      r: 2.8,
    })));

  return h('svg', {
    className: 'dsh3dv-axis',
    viewBox: '0 0 88 88',
    role: 'group',
    'aria-label': t('cameraAxis'),
    onPointerDown,
    onPointerMove,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onLostPointerCapture: endDrag,
  },
  h('circle', {
    className: 'dsh3dv-axis-drag-surface',
    cx: 44,
    cy: 44,
    r: 42,
  }),
  axis('z', 'Z', 'front', 'back', {
    line: zLineRef,
    posDot: zPosDotRef,
    posLabel: zPosLabelRef,
    negDot: zNegDotRef,
  }, { posX: 27, posY: 61, negX: 61, negY: 27, labelX: 20, labelY: 68 }),
  axis('y', 'Y', 'top', 'bottom', {
    line: yLineRef,
    posDot: yPosDotRef,
    posLabel: yPosLabelRef,
    negDot: yNegDotRef,
  }, { posX: 44, posY: 20, negX: 44, negY: 68, labelX: 44, labelY: 10 }),
  axis('x', 'X', 'right', 'left', {
    line: xLineRef,
    posDot: xPosDotRef,
    posLabel: xPosLabelRef,
    negDot: xNegDotRef,
  }, { posX: 68, posY: 44, negX: 20, negY: 44, labelX: 78, labelY: 44 }));
}