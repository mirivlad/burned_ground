/**
 * Физика снарядов и танков (UMD: сервер + браузер), обёрнуто в IIFE.
 * Клиент использует calculateProjectileTrajectory для анимации,
 * сервер — все функции для авторитетных расчетов.
 */

(function () {
  'use strict';

  const C = (typeof require !== 'undefined')
    ? require('./constants')
    : window.CONSTANTS;

  const PH = C.PHYSICS;
  const MAP_W = C.MAP_WIDTH;
  const MAP_H = C.MAP_HEIGHT;

  /**
   * Расчет траектории снаряда. Идентична на сервере и клиенте.
   * Система углов: 0° = влево, 90° = вверх, 180° = вправо.
   * @returns {Object[]} массив позиций по тикам, последний элемент — точка падения
   */
  /**
   * Скорость снаряда пропорциональна мощности: 0 — снаряд падает под ноги,
   * 1000 — максимальная дальность. Раньше при нулевой мощности снаряд все
   * равно улетал с базовой скоростью 15, и ближний навес был невозможен.
   */
  function speedFromPower(power) {
    const p = Math.max(C.POWER.min, Math.min(C.POWER.max, Number(power) || 0));
    return Math.max(PH.projectileMinSpeed, (p / C.POWER.max) * PH.projectileMaxSpeed);
  }

  /**
   * Длительность визуального и серверного полета. Точек N — перемещений N - 1:
   * первая точка уже показана в момент выстрела.
   */
  function projectileFlightMs(pointCount) {
    return Math.max(0, (Math.max(0, Number(pointCount) || 0) - 1) * PH.projectileStepMs);
  }

  /**
   * Кратчайшее расстояние от эпицентра до прямоугольного силуэта танка.
   * Попадание в сам танк имеет дистанцию 0 и потому наносит полный базовый урон.
   */
  function distanceToTankHitbox({ impactX, impactY, tankX, tankGroundY }) {
    const halfWidth = PH.tankWidth / 2;
    const left = tankX - halfWidth;
    const right = tankX + halfWidth;
    const top = tankGroundY - PH.tankHeight;
    const bottom = tankGroundY;
    const nearestX = Math.max(left, Math.min(right, impactX));
    const nearestY = Math.max(top, Math.min(bottom, impactY));
    return Math.hypot(impactX - nearestX, impactY - nearestY);
  }

  function tankBounds(tank) {
    const halfWidth = PH.tankWidth / 2;
    return {
      left: tank.x - halfWidth,
      right: tank.x + halfWidth,
      top: tank.y - PH.tankHeight,
      bottom: tank.y
    };
  }

  function pointInTank(point, tank) {
    const bounds = tankBounds(tank);
    return point.x >= bounds.left && point.x <= bounds.right &&
      point.y >= bounds.top && point.y <= bounds.bottom;
  }

  /**
   * Первое пересечение отрезка с прямоугольным хитбоксом танка.
   * Проверяется весь путь между физическими тиками, поэтому быстрый снаряд
   * не может визуально пролететь сквозь корпус.
   */
  function segmentTankIntersection(from, to, tank) {
    const bounds = tankBounds(tank);
    let enter = 0;
    let exit = 1;

    for (const axis of [
      { origin: from.x, delta: to.x - from.x, min: bounds.left, max: bounds.right },
      { origin: from.y, delta: to.y - from.y, min: bounds.top, max: bounds.bottom }
    ]) {
      if (Math.abs(axis.delta) < 1e-9) {
        if (axis.origin < axis.min || axis.origin > axis.max) return null;
        continue;
      }

      let near = (axis.min - axis.origin) / axis.delta;
      let far = (axis.max - axis.origin) / axis.delta;
      if (near > far) [near, far] = [far, near];
      enter = Math.max(enter, near);
      exit = Math.min(exit, far);
      if (enter > exit) return null;
    }

    if (exit < 0 || enter > 1) return null;
    const t = Math.max(0, enter);
    return {
      t,
      x: from.x + (to.x - from.x) * t,
      y: from.y + (to.y - from.y) * t,
      tankId: tank.playerId
    };
  }

  /** Первое пересечение отрезка с колонками грунта с точностью до пикселя. */
  function segmentTerrainIntersection(from, to, heights) {
    if (!heights) return null;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));

    for (let step = 1; step <= steps; step++) {
      const t = step / steps;
      const x = from.x + dx * t;
      const y = from.y + dy * t;
      const xi = Math.floor(x);
      if (xi < 0 || xi >= heights.length) continue;
      if (y >= heights[xi]) return { t, x, y: heights[xi] };
    }

    return null;
  }

  function firstSegmentImpact(from, to, { heights, tanks, shooterId, shooterCleared }) {
    let first = segmentTerrainIntersection(from, to, heights);

    for (const tank of tanks || []) {
      if (!tank || tank.isAlive === false) continue;
      if (tank.playerId === shooterId && !shooterCleared) continue;
      const hit = segmentTankIntersection(from, to, tank);
      if (hit && (!first || hit.t < first.t)) first = hit;
    }

    return first;
  }

  function calculateProjectileTrajectory({
    startX, startY, angle, power, wind, heights, tanks = [], shooterId = null
  }) {
    const trajectory = [];

    const angleRad = (angle * Math.PI) / 180;
    const speed = speedFromPower(power);

    let vx = -Math.cos(angleRad) * speed;
    let vy = -Math.sin(angleRad) * speed;

    let x = startX;
    let y = startY;
    let shooterCleared = !shooterId;

    for (let i = 0; i < PH.maxTrajectoryTicks; i++) {
      trajectory.push({ x, y });

      if (x < 0 || x >= MAP_W || y > MAP_H) break;

      const xi = Math.floor(x);
      if (heights && xi >= 0 && xi < heights.length && y >= heights[xi]) break;

      if (!shooterCleared) {
        const shooter = tanks.find(t => t.playerId === shooterId);
        shooterCleared = !shooter || !pointInTank({ x, y }, shooter);
      }

      const next = { x: x + vx, y: y + vy };
      const impact = firstSegmentImpact({ x, y }, next, {
        heights, tanks, shooterId, shooterCleared
      });
      if (impact) {
        trajectory.push({ x: impact.x, y: impact.y });
        break;
      }

      x = next.x;
      y = next.y;
      vy += PH.gravity;
      vx += wind * PH.windCoeff;
    }

    return trajectory;
  }

  /**
   * Урон от взрыва: падает линейно с расстоянием.
   */
  function calculateExplosionDamage(distance, explosionRadius, baseDamage) {
    if (distance >= explosionRadius || explosionRadius <= 0) return 0;
    const damageMultiplier = 1 - (distance / explosionRadius);
    return Math.round(baseDamage * damageMultiplier);
  }

  /**
   * Урон от падения: до порога безвредно, дальше линейно.
   * Падение с ~250px убивает танк (как в классике).
   */
  function calculateFallDamage(fallDistance) {
    if (fallDistance <= PH.fallDamageThreshold) return 0;
    return Math.round((fallDistance - PH.fallDamageThreshold) * PH.fallDamageFactor);
  }

  /**
   * Обновление физики танка: опора, падение, скатывание.
   * Мутирует переданный танк. Один вызов = один тик (PHYSICS.tickMs).
   * @returns {{moved: boolean, landed: boolean, fallDistance: number, stabilized: boolean}}
   */
  function updateTankPhysics(tank, heights) {
    const result = { moved: false, landed: false, fallDistance: 0, stabilized: false, buried: false };

    if (tank.isAlive === false) return result;

    const support = checkTankSupport(tank, heights);

    if (!support.hasSupport) {
      // Свободное падение
      tank.velocityY = (tank.velocityY || 0) + PH.tankGravity;
      tank.y += tank.velocityY;
      result.moved = true;

      const xi = Math.max(0, Math.min(heights.length - 1, Math.floor(tank.x)));
      const groundY = heights[xi];
      if (tank.y >= groundY) {
        result.fallDistance = Math.max(0, tank.y - groundY);
        tank.y = groundY;
        tank.velocityY = 0;
        result.landed = true;
      }
    } else {
      // На земле: прижимаем к поверхности, но только сверху вниз.
      // Земля, насыпанная сверху (Dirt Ball, Ton of Dirt), не выталкивает
      // танк на склон кучи — он остается под ней и должен откапываться.
      const xi = Math.max(0, Math.min(heights.length - 1, Math.floor(tank.x)));
      const groundY = heights[xi];
      const buried = tank.y > groundY + PH.buriedThreshold;

      if (!buried && tank.y !== groundY) {
        tank.y = groundY;
        result.moved = true;
      }
      tank.velocityY = 0;
      result.buried = buried;

      // Засыпанный танк зажат грунтом и никуда не съезжает
      if (buried) {
        result.stabilized = true;
      } else {
        const slope = checkSlope(tank, heights);
        if (slope.shouldSlide) {
          tank.x += slope.direction;
          result.moved = true;
        } else {
          result.stabilized = true;
        }
      }
    }

    // Гусеницы шире логического корпуса на 6px. Центр не должен доходить
    // до края: иначе часть танка оказывается вне карты, а прямой снаряд
    // уходит за пределы поля до взрыва.
    const halfVisualWidth = (PH.tankWidth + 6) / 2;
    const newX = Math.max(halfVisualWidth, Math.min(MAP_W - 1 - halfVisualWidth, tank.x));
    if (newX !== tank.x) {
      tank.x = newX;
      result.moved = true;
    }

    return result;
  }

  /**
   * Правило 50% опоры: танк стоит, если земля есть под >= половиной ширины.
   */
  function checkTankSupport(tank, heights) {
    const halfWidth = PH.tankWidth / 2;
    const leftX = Math.floor(tank.x - halfWidth);
    const rightX = Math.floor(tank.x + halfWidth);

    let contactCount = 0;
    let totalCount = 0;

    for (let x = leftX; x <= rightX; x++) {
      if (x >= 0 && x < heights.length) {
        totalCount++;
        if (heights[x] <= tank.y) contactCount++;
      }
    }

    const supportRatio = totalCount > 0 ? contactCount / totalCount : 0;
    return { hasSupport: supportRatio >= PH.tankStabilityThreshold, supportRatio };
  }

  /**
   * Скатывание: если под гусеницами перепад больше порога, танк съезжает вниз.
   */
  function checkSlope(tank, heights) {
    const halfWidth = PH.tankWidth / 2;
    const leftX = Math.max(0, Math.floor(tank.x - halfWidth));
    const rightX = Math.min(heights.length - 1, Math.floor(tank.x + halfWidth));

    const leftHeight = heights[leftX];
    const rightHeight = heights[rightX];
    const heightDiff = Math.abs(leftHeight - rightHeight);

    if (heightDiff < PH.slideSlopeThreshold) {
      return { shouldSlide: false };
    }

    // Скатываемся туда, где земля ниже (больше Y)
    const direction = leftHeight > rightHeight ? -1 : 1;
    return { shouldSlide: true, direction };
  }

  /**
   * MIRV: снаряд летит до апекса, там распадается на 3 боеголовки
   * с разносом горизонтальной скорости. Все траектории детерминированы —
   * сервер и клиент анимируют одинаково.
   * @returns {{apexTicks:number, main:[], warheads:{trajectory:[], impact:{x,y}}[]}}
   */
  function simulateMirv({
    startX, startY, angle, power, wind, heights, tanks = [], shooterId = null
  }) {
    const angleRad = (angle * Math.PI) / 180;
    const speed = speedFromPower(power);

    let vx = -Math.cos(angleRad) * speed;
    let vy = -Math.sin(angleRad) * speed;

    let x = startX;
    let y = startY;
    const main = [];
    let apexTicks = 0;
    let shooterCleared = !shooterId;

    // Полет до апекса (vy >= 0)
    for (let t = 0; t < PH.maxTrajectoryTicks; t++) {
      main.push(Math.round(x), Math.round(y));
      if (x < 0 || x >= MAP_W || y > MAP_H) break;

      const xi = Math.floor(x);
      if (heights && xi >= 0 && xi < heights.length && y >= heights[xi]) break;

      if (vy >= 0 && t > 0) { apexTicks = t; break; } // апекс

      if (!shooterCleared) {
        const shooter = tanks.find(tank => tank.playerId === shooterId);
        shooterCleared = !shooter || !pointInTank({ x, y }, shooter);
      }

      const next = { x: x + vx, y: y + vy };
      const impact = firstSegmentImpact({ x, y }, next, {
        heights, tanks, shooterId, shooterCleared
      });
      if (impact) {
        x = impact.x;
        y = impact.y;
        main.push(Math.round(x), Math.round(y));
        apexTicks = t + 1;
        break;
      }

      x = next.x;
      y = next.y;
      vy += PH.gravity;
      vx += wind * PH.windCoeff;
      apexTicks = t + 1;
    }

    // Три боеголовки из апекса
    const warheads = [];
    for (const dv of [-2.5, 0, 2.5]) {
      let wx = x, wy = y, wvx = vx + dv, wvy = 0;
      const trajectory = [];
      let warheadShooterCleared = !shooterId || !tanks.some(tank =>
        tank.playerId === shooterId && pointInTank({ x: wx, y: wy }, tank));

      for (let t = 0; t < PH.maxTrajectoryTicks; t++) {
        trajectory.push(Math.round(wx), Math.round(wy));
        if (wx < 0 || wx >= MAP_W || wy > MAP_H) break;

        const xi = Math.floor(wx);
        if (heights && xi >= 0 && xi < heights.length && wy >= heights[xi]) break;

        if (!warheadShooterCleared) {
          const shooter = tanks.find(tank => tank.playerId === shooterId);
          warheadShooterCleared = !shooter || !pointInTank({ x: wx, y: wy }, shooter);
        }

        const next = { x: wx + wvx, y: wy + wvy };
        const impact = firstSegmentImpact({ x: wx, y: wy }, next, {
          heights, tanks, shooterId, shooterCleared: warheadShooterCleared
        });
        if (impact) {
          wx = impact.x;
          wy = impact.y;
          trajectory.push(Math.round(wx), Math.round(wy));
          break;
        }

        wx = next.x;
        wy = next.y;
        wvy += PH.gravity;
        wvx += wind * PH.windCoeff;
      }

      warheads.push({ trajectory, impact: { x: wx, y: wy } });
    }

    return { apexTicks, main, warheads };
  }

  const PhysicsAPI = {
    speedFromPower,
    projectileFlightMs,
    calculateProjectileTrajectory,
    segmentTankIntersection,
    calculateExplosionDamage,
    distanceToTankHitbox,
    calculateFallDamage,
    updateTankPhysics,
    checkTankSupport,
    checkSlope,
    simulateMirv
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = PhysicsAPI;
  } else {
    window.SharedPhysics = PhysicsAPI;
  }
})();
