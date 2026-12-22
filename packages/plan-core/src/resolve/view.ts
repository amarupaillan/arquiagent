import type { Direction, Hit, View } from "@arquiagent/plan-contract";

import { dot, EPS, leftNormal, type Point, rotateVec, scale } from "../geometry.ts";

/** La pantalla de quien habla, puesta sobre el piso del plano. */
export interface Frame {
  right: Point;
  /** Hacia arriba en la pantalla. En 3D, alejándose de la cámara. */
  up: Point;
  /** En 3D, mirando de frente, "arriba" es hacia el cielo y no hacia el fondo. */
  upIsVertical: boolean;
  scene: boolean;
  hit?: Hit | undefined;
}

export function frameOf(view: View): Frame {
  if (view.kind === "plan") {
    // El plano se muestra girado `rotation_deg`: para volver al plano se gira al revés.
    return {
      right: rotateVec({ x: 1, y: 0 }, -view.rotation_deg),
      up: rotateVec({ x: 0, y: -1 }, -view.rotation_deg),
      upIsVertical: false,
      scene: false,
    };
  }
  const { position, target } = view.camera;
  const look = { x: target.x - position.x, y: target.y - position.y };
  const drop = position.z - target.z;
  const ahead = Math.hypot(look.x, look.y);
  // Mirando justo hacia abajo no hay "fondo": vale el plano sin girar.
  const up =
    ahead <= 1e-6 * Math.abs(drop) || ahead < EPS ? { x: 0, y: -1 } : scale(look, 1 / ahead);
  return { right: leftNormal(up), up, upIsVertical: drop <= ahead, scene: true, hit: view.hit };
}

const OPPOSITE = { left: "right", right: "left", up: "down", down: "up" } as const;
export const opposite = (direction: Direction): Direction => OPPOSITE[direction];

export const isVertical = (frame: Frame, direction: Direction): boolean =>
  frame.upIsVertical && (direction === "up" || direction === "down");

/** Dirección de la pantalla como vector unitario del plano. */
export function floorVector(frame: Frame, direction: Direction): Point {
  switch (direction) {
    case "right":
      return frame.right;
    case "left":
      return scale(frame.right, -1);
    case "up":
      return frame.up;
    case "down":
      return scale(frame.up, -1);
  }
}

/**
 * En 3D la cámara casi nunca mira derecho: "a la derecha" es el eje de la pieza que más se le
 * parece, para que una cocina contra el muro corra a lo largo de él y no se meta. En el plano la
 * dirección se toma tal cual.
 */
export function alignedVector(frame: Frame, direction: Direction, axis: Point): Point {
  const wanted = floorVector(frame, direction);
  if (!frame.scene) return wanted;
  const side = leftNormal(axis);
  const candidates = [axis, scale(axis, -1), side, scale(side, -1)];
  return candidates.reduce((best, item) =>
    dot(item, wanted) > dot(best, wanted) + EPS ? item : best,
  );
}

/** "a la derecha", "hacia el fondo": como lo ve quien habla. */
export function directionWords(frame: Frame, direction: Direction): string {
  if (direction === "right") return "a la derecha";
  if (direction === "left") return "a la izquierda";
  const floor = frame.scene && !frame.upIsVertical;
  if (direction === "up") return floor ? "hacia el fondo" : "hacia arriba";
  return floor ? "hacia usted" : "hacia abajo";
}

/** Dirección de la pantalla más parecida a un vector del plano. */
export function nearestDirection(frame: Frame, v: Point): Direction {
  const x = dot(v, frame.right);
  const y = dot(v, frame.up);
  if (Math.abs(x) >= Math.abs(y) - EPS) return x >= 0 ? "right" : "left";
  return y > 0 ? "up" : "down";
}

const WALL_WORDS = {
  right: "de la derecha",
  left: "de la izquierda",
  up: "de arriba",
  down: "de abajo",
} as const;

/** "el muro de la derecha", según hacia dónde queda visto desde el recinto. */
export function wallWords(frame: Frame, normal: Point): string {
  const side = nearestDirection(frame, scale(normal, -1));
  if (frame.scene && side === "up") return "el muro del fondo";
  if (frame.scene && side === "down") return "el muro más cercano a usted";
  return `el muro ${WALL_WORDS[side]}`;
}

/** "de arriba a la izquierda": lugar de una esquina respecto del centro de su recinto. */
export function cornerWords(frame: Frame, fromCenter: Point): string {
  const side = dot(fromCenter, frame.right) >= 0 ? "a la derecha" : "a la izquierda";
  const far = dot(fromCenter, frame.up) >= 0;
  if (frame.scene) return `${far ? "del fondo" : "de adelante"} ${side}`;
  return `${far ? "de arriba" : "de abajo"} ${side}`;
}
