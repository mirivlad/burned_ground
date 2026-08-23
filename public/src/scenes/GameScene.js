/**
 * GameScene — игровое поле: ландшафт, танки, снаряды, взрывы.
 * Логика авторитетна на сервере; сцена отрисовывает события комнаты.
 */

// Порядок отрисовки: небо -> танки -> грунт -> эффекты -> интерфейс.
// Грунт выше танков, чтобы засыпанная землей машина скрывалась под ней.
const DEPTH = { sky: -10, tanks: 0, terrain: 1, effects: 6, hud: 8 };

class GameScene extends Phaser.Scene {
  constructor() {
    super({ key: 'GameScene' });

    this.tanks = {};          // playerId -> Tank
    this.wrecks = {};         // playerId -> Tank (остов убитого, живет до конца раунда)
    this.activeShots = [];    // снаряды в полете: позиция считается по времени в update()
    this.terrain = null;
    this.sky = null;
    this.players = {};        // id -> player info (с colorIdx)
    this.currentPlayerId = null;
    this.wind = 0;
    this.round = 0;
  }

  create() {
    const net = window.network;

    net.on('round_start', (d) => this.handleRoundStart(d));
    net.on('game_snapshot', (d) => this.handleGameSnapshot(d));
    net.on('special_update', (d) => {
      // Roller/Napalm: путь приходит в момент приземления снаряда
      if (d && d.special) {
        this.pendingSpecial = { ...(this.pendingSpecial || {}), ...d.special };
      }
    });
    // При реконнекте снапшот приходит внутри rejoin_result
    net.on('rejoin_result', (d) => {
      if (d && d.ok && d.snapshot) this.handleGameSnapshot(d.snapshot);
    });
    net.on('turn_start', (d) => this.handleTurnStart(d));
    net.on('aim_update', (d) => this.handleAimUpdate(d));
    net.on('shot', (d) => this.handleShot(d));
    net.on('explosion', (d) => this.handleExplosion(d));
    net.on('terrain_update', (d) => this.handleTerrainUpdate(d));
    net.on('tank_update', (d) => this.handleTankUpdate(d));
    net.on('players_update', (d) => this.handlePlayersUpdate(d));
    net.on('hp_update', (d) => this.handleHpUpdate(d));
    net.on('shield_up', (d) => this.handleShieldUp(d));
    net.on('shield_hit', (d) => this.handleShieldHit(d));
    net.on('parachute_used', (d) => this.handleParachute(d));
    net.on('fall_damage', (d) => this.handleFallDamage(d));
    net.on('death', (d) => this.handleDeath(d));
    net.on('round_end', () => {
      Object.values(this.tanks).forEach(t => t.setCurrent(false));
    });
    net.on('match_reset', () => this.clearObjects());
  }

  colorOf(playerId) {
    const p = this.players[playerId];
    const idx = p ? p.colorIdx : 0;
    return (window.CONSTANTS.PALETTE[idx] || window.CONSTANTS.PALETTE[0]).hex;
  }

  // ==== События ====

  // Тема неба раунда выводится из seed ландшафта
  themeForSeed(seed) {
    return ['day', 'sunset', 'night'][Math.abs(seed | 0) % 3];
  }

  /**
   * Индикатор ветра: стрелка вверху в центре канваса.
   * Длина пропорциональна силе, направление — куда сносит снаряды.
   */
  drawWindIndicator(wind) {
    if (this.windGfx) this.windGfx.destroy();
    if (this.windText) this.windText.destroy();

    const W = window.CONSTANTS.MAP_WIDTH;
    // Шкала — из настроек комнаты: хост мог задать свой предел ветра
    const maxWind = this.maxWind || window.CONSTANTS.GAME.maxWind;
    const cx = W / 2;
    const y = 25;
    const len = Math.round((Math.abs(wind) / maxWind) * 55);

    this.windGfx = this.add.graphics();
    this.windGfx.setDepth(DEPTH.hud);
    this.windGfx.fillStyle(0x001006, 0.82);
    this.windGfx.fillRect(cx - 120, y - 16, 240, 54);
    this.windGfx.lineStyle(1, 0x66ff66, 0.75);
    this.windGfx.strokeRect(cx - 120, y - 16, 240, 54);

    if (Math.abs(wind) < 0.05) {
      // Штиль — точка
      this.windGfx.fillStyle(0xffffff, 0.9);
      this.windGfx.fillCircle(cx, y, 3);
    } else {
      const dir = wind > 0 ? 1 : -1;   // ветер > 0 сносит вправо
      const color = Math.abs(wind) > maxWind * 0.66 ? 0xff5555 : 0xffffff;

      this.windGfx.lineStyle(3, color, 1);
      this.windGfx.beginPath();
      this.windGfx.moveTo(cx - dir * len, y);
      this.windGfx.lineTo(cx + dir * len, y);
      this.windGfx.strokePath();

      // Наконечник стрелки
      this.windGfx.beginPath();
      this.windGfx.moveTo(cx + dir * len, y);
      this.windGfx.lineTo(cx + dir * (len - 8), y - 5);
      this.windGfx.lineTo(cx + dir * (len - 8), y + 5);
      this.windGfx.closePath();
      this.windGfx.fillStyle(color, 1);
      this.windGfx.fillPath();
    }

    const direction = Math.abs(wind) < 0.05 ? '·' : (wind > 0 ? '→→' : '←←');
    this.windText = this.add.text(cx, y + 18, `ВЕТЕР ${direction} ${Math.abs(wind).toFixed(1)}`, {
      fontFamily: 'Courier New',
      fontSize: '14px',
      color: '#ffffcc',
      stroke: '#000000',
      strokeThickness: 2
    });
    this.windText.setOrigin(0.5);
    this.windText.setDepth(DEPTH.hud);
  }

  buildWorld({ terrainSeed, heights, tanks, players }) {
    this.clearObjects();

    if (players) {
      players.forEach(p => { this.players[p.id] = { ...this.players[p.id], ...p }; });
    }

    this.sky = new window.Sky(this, this.themeForSeed(terrainSeed || 1), terrainSeed || 1);
    this.terrain = new window.Terrain(this, heights || []);
    this.drawWindIndicator(this.wind);

    (tanks || []).forEach(tankData => {
      this.spawnTank(tankData.playerId, tankData.x, tankData.y);
    });
  }

  handleRoundStart(data) {
    const { wind, round } = data;

    this.round = round || 0;
    this.wind = wind || 0;
    this.maxWind = data.maxWind || this.maxWind;
    this.lastSeed = data.terrainSeed || 1;

    this.buildWorld(data);
  }

  handleGameSnapshot(snapshot) {
    // Зритель может зайти и в паузе между раундами — поле уже есть, показываем его
    if (!snapshot || (snapshot.status !== 'playing' && snapshot.status !== 'interRound')) return;

    this.wind = snapshot.wind || 0;
    this.round = snapshot.round || 0;
    this.lastSeed = snapshot.terrainSeed || this.lastSeed || 1;

    this.buildWorld({
      terrainSeed: this.lastSeed,
      heights: snapshot.heights,
      tanks: snapshot.tanks,
      players: snapshot.players
    });
  }

  handleTurnStart(data) {
    if (data.wind !== undefined) {
      this.wind = data.wind;
      this.drawWindIndicator(this.wind);
    }

    this.currentPlayerId = data.playerId;

    Object.entries(this.tanks).forEach(([pid, tank]) => {
      tank.setCurrent(pid === data.playerId);
    });
  }

  handleAimUpdate(data) {
    if (!data || !data.playerId) return;
    this.players[data.playerId] = { ...this.players[data.playerId], ...data };
    const tank = this.tanks[data.playerId];
    if (tank && data.angle !== undefined) tank.setAngle(data.angle);
  }

  /**
   * Анимация снаряда по точкам, привязанная к часам сцены.
   *
   * Раньше шаг задавался через time.addEvent, но TimerEvent не может
   * сработать чаще кадра: шаг 22мс на 60fps фактически превращался в 33мс,
   * снаряд отставал в полтора раза, и взрыв успевал прогреметь до его
   * прилета. По времени позиция считается точно при любом FPS, а пропущенные
   * при просадке кадров точки дорисовываются в след, чтобы не было разрывов.
   *
   * @returns {{endsAt:number}|null}
   */
  animatePoints(points, stepMs, colorNum, radius = 3, options = {}) {
    if (!points || points.length < 2) return null;

    const dot = this.createProjectile(points[0].x, points[0].y, colorNum, radius, options.presentation?.projectile);
    const shot = {
      points,
      stepMs,
      dot,
      startedAt: this.time.now,
      endsAt: this.time.now + (points.length - 1) * stepMs,
      lastIdx: 0,
      trail: options.trail || null,
      trailMode: options.trailMode || null,
      keepDot: !!options.keepDot
    };

    this.activeShots.push(shot);
    return shot;
  }

  createProjectile(x, y, color, radius, profile = 'missile') {
    const projectile = this.add.graphics();
    projectile.setPosition(x, y);
    projectile.setDepth(DEPTH.effects);

    const r = Math.max(2, radius);
    projectile.fillStyle(color, 1);
    projectile.lineStyle(1, 0xffffff, 0.7);

    if (profile === 'rocket' || profile === 'heavy_rocket' || profile === 'missile') {
      const length = profile === 'heavy_rocket' ? r * 4 : r * 3;
      projectile.fillTriangle(length / 2, 0, -length / 2, -r, -length / 2, r);
      projectile.lineBetween(-length / 2, 0, -length / 2 - r, 0);
    } else if (profile === 'nuclear') {
      projectile.fillCircle(0, 0, r * 1.45);
      projectile.lineStyle(2, 0xffffcc, 0.9);
      projectile.strokeCircle(0, 0, r * 2.1);
    } else if (profile === 'roller') {
      projectile.fillCircle(0, 0, r * 1.25);
      projectile.lineStyle(2, 0x1b3b2b, 0.9);
      projectile.beginPath();
      projectile.moveTo(-r, -r);
      projectile.lineTo(r, r);
      projectile.moveTo(-r, r);
      projectile.lineTo(r, -r);
      projectile.strokePath();
    } else if (profile === 'cluster' || profile === 'mirv') {
      projectile.fillCircle(-r, -r * 0.55, r * 0.75);
      projectile.fillCircle(r, -r * 0.55, r * 0.75);
      projectile.fillCircle(0, r * 0.7, r * 0.75);
    } else if (profile === 'flame') {
      projectile.fillStyle(0xffdd44, 1);
      projectile.fillCircle(0, 0, r * 1.2);
      projectile.fillStyle(color, 0.85);
      projectile.fillCircle(-r * 0.65, r * 0.55, r);
    } else if (profile === 'drill') {
      projectile.fillTriangle(r * 2, 0, -r * 1.5, -r, -r * 1.5, r);
      projectile.lineStyle(1, 0xffffff, 0.8);
      projectile.lineBetween(-r, -r, r, r);
    } else if (profile === 'dirt') {
      projectile.fillCircle(-r * 0.6, 0, r);
      projectile.fillCircle(r * 0.65, r * 0.2, r * 0.85);
    } else if (profile === 'tracer') {
      projectile.fillStyle(0xffffff, 1);
      projectile.fillCircle(0, 0, r);
      projectile.lineStyle(2, color, 0.9);
      projectile.strokeCircle(0, 0, r * 2.4);
    } else if (profile === 'hopper') {
      projectile.fillCircle(0, 0, r);
      projectile.lineStyle(2, 0xffffff, 0.8);
      projectile.strokeCircle(0, 0, r * 1.7);
    } else {
      projectile.fillCircle(0, 0, r);
    }

    return projectile;
  }

  /** Полилиния от сервера приходит плоским массивом [x,y,x,y,...] */
  animatePolyline(flat, stepMs, colorNum, radius = 3, options = {}) {
    if (!flat || flat.length < 4) return null;

    const points = [];
    for (let i = 0; i + 1 < flat.length; i += 2) {
      points.push({ x: flat[i], y: flat[i + 1] });
    }

    return this.animatePoints(points, stepMs, colorNum, radius, options);
  }

  update(time) {
    if (!this.activeShots || this.activeShots.length === 0) return;

    for (let i = this.activeShots.length - 1; i >= 0; i--) {
      const shot = this.activeShots[i];
      const last = shot.points.length - 1;
      const idx = Math.min(last, Math.max(0, Math.floor((time - shot.startedAt) / shot.stepMs)));

      if (shot.trail) {
        for (let k = shot.lastIdx + 1; k <= idx; k++) {
          const p = shot.points[k];
          if (shot.trailMode === 'smoke') {
            if (k % 5 !== 0) continue;
            shot.trail.fillStyle(0xcccccc, 0.85);
            shot.trail.fillCircle(p.x, p.y, 2);
          } else {
            shot.trail.fillStyle(0xffffff, 0.25);
            shot.trail.fillCircle(p.x, p.y, 1);
          }
        }
      }

      shot.lastIdx = idx;
      shot.dot.setPosition(shot.points[idx].x, shot.points[idx].y);
      const next = shot.points[Math.min(last, idx + 1)];
      const current = shot.points[idx];
      if (next !== current && shot.dot.setRotation) {
        shot.dot.setRotation(Math.atan2(next.y - current.y, next.x - current.x));
      }

      if (idx >= last) {
        if (shot.trailMode === 'smoke' && shot.trail) {
          // Отметка точки падения остается до следующего выстрела
          shot.trail.fillStyle(0xffffff, 0.9);
          shot.trail.fillCircle(shot.points[last].x, shot.points[last].y, 3);
        }
        if (!shot.keepDot) shot.dot.destroy();
        this.activeShots.splice(i, 1);
      }
    }
  }

  /**
   * Ждет появления поля в this.pendingSpecial (путь приходит отдельным событием),
   * затем запускает анимацию качения/растекания.
   */
  waitForSpecialPath(field, onReady, attempts = 60) {
    if (this.pendingSpecial && this.pendingSpecial[field]) {
      onReady(this.pendingSpecial[field]);
      return;
    }
    if (attempts <= 0) return;
    this.time.delayedCall(50, () => this.waitForSpecialPath(field, onReady, attempts - 1));
  }

  handleShot(data) {
    const { playerId, angle, power, wind, startX, startY, weaponId, special } = data;

    const tank = this.tanks[playerId];
    if (tank) {
      tank.setAngle(angle);
      tank.flash();
    }

    if (this.players[playerId]) this.players[playerId].angle = angle;

    const weapon = window.WEAPONS[weaponId] || {};
    const colorNum = Phaser.Display.Color.HexStringToColor(weapon.color || '#ffffff').color;

    if (this.aimTrail) {
      // Новый выстрел убирает пристрелочный след
      this.aimTrail.destroy();
      this.aimTrail = null;
    }

    // ==== Спец-оружие: анимация по полилиниям сервера ====
    if (special) {
      this.pendingSpecial = { ...special };
      window.sound.shot();

      const mainMs = special.stepMs || 30;
      // Длительность основного полета — та же, что отсчитывает сервер
      const mainPoints = Math.max(2, special.main.length / 2);
      const serverMainMs = Number(data.flightMs);
      const mainDoneMs = Number.isFinite(serverMainMs) && serverMainMs > 0
        ? serverMainMs
        : window.SharedPhysics.projectileFlightMs(mainPoints);
      const flightStep = mainDoneMs / (mainPoints - 1);

      // Спец-оружие тоже не должно взрываться раньше прилета
      this.projectileImpactAt = this.time.now + mainDoneMs;

      if (special.type === 'mirv') {
        this.animatePolyline(special.main, flightStep, colorNum, 3, { presentation: weapon.presentation });

        this.time.delayedCall(mainDoneMs + 50, () => {
          // Распад: три боеголовки
          for (const w of special.warheads) {
            this.animatePolyline(w, mainMs, colorNum, 2, { presentation: weapon.presentation });
          }
        });
      } else if (special.type === 'roller') {
        this.animatePolyline(special.main, flightStep, colorNum, 3, { presentation: weapon.presentation });

        this.time.delayedCall(mainDoneMs + 100, () => {
          this.waitForSpecialPath('path', (path) => {
            // Шар катится по склону
            this.animatePolyline(path, mainMs, colorNum, 4, { presentation: weapon.presentation });
          });
        });
      } else if (special.type === 'napalm') {
        this.animatePolyline(special.main, flightStep, colorNum, 3, { presentation: weapon.presentation });

        this.time.delayedCall(mainDoneMs + 100, () => {
          this.waitForSpecialPath('flows', (flows) => {
            for (const flow of flows) {
              // Огненные точки стекают по склону
              this.animatePolyline(flow, mainMs * 2, 0xff5522, 3, { presentation: weapon.presentation });
            }
          });
        });
      }
      return;
    }

    // ==== Обычный снаряд: серверная авторитетная траектория ====
    // Fallback оставлен для совместимости с уже открытым клиентом старой версии.
    const heights = this.terrain ? this.terrain.heights : null;
    const trajectory = Array.isArray(data.trajectory) && data.trajectory.length >= 2
      ? data.trajectory
      : window.SharedPhysics.calculateProjectileTrajectory({
        startX, startY, angle, power, wind, heights
      });

    if (!trajectory || trajectory.length < 2) return;

    const isSmoke = weaponId === 'smoke_tracer';

    if (isSmoke) { this.aimTrail = this.add.graphics(); this.aimTrail.setDepth(DEPTH.effects); }

    const trail = isSmoke ? this.aimTrail : null;
    if (trail) trail.setDepth(DEPTH.effects);

    // Длительность берем из события сервера: он же по ней отсчитывает момент
    // попадания. Локальная траектория может отличаться на точку-другую, если
    // рельеф у клиента на обновление отстает — тогда взрыв разъезжался с полетом.
    const steps = Math.max(1, trajectory.length - 1);
    const serverMs = Number(data.flightMs);
    const stepMs = Number.isFinite(serverMs) && serverMs > 0
      ? serverMs / steps
      : window.CONSTANTS.PHYSICS.projectileStepMs;

    const shot = this.animatePoints(trajectory, stepMs, colorNum, 3, {
      trail,
      trailMode: isSmoke ? 'smoke' : null,
      presentation: weapon.presentation
    });

    // Момент прилета: до него взрыв не показываем, даже если событие уже пришло
    this.projectileImpactAt = shot ? shot.endsAt : this.time.now;

    if (isSmoke) {
      window.sound.smoke();
    } else {
      window.sound.shot();
      window.sound.projectileFlight(this.projectileImpactAt - this.time.now);
    }
  }

  handleExplosion(data) {
    const waitMs = Math.max(0, (this.projectileImpactAt || 0) - this.time.now);
    if (waitMs > 0) {
      this.time.delayedCall(waitMs, () => this.handleExplosion(data));
      return;
    }
    this.projectileImpactAt = 0;
    const { x, y, radius, weaponId, damages } = data;
    const weapon = window.WEAPONS[weaponId] || {};
    const presentation = weapon.presentation || {};
    const profile = presentation.explosion || 'blast';
    const effectMs = presentation.effectMs || 1900;
    const isDirt = weapon.effect === 'add_earth';
    const r = Math.max(radius, 10);

    if (profile === 'tracer') {
      const puff = this.add.circle(x, y, 2, 0xdddddd, 0.7);
      puff.setDepth(DEPTH.effects);
      this.tweens.add({ targets: puff, radius: 12, alpha: 0, duration: 700, onComplete: () => puff.destroy() });
      return;
    }

    if (isDirt) {
      // Холм земли: коричневое пятно + комья
      const blob = this.add.circle(x, y, 2, 0x8b5a2b);
      blob.setDepth(DEPTH.effects);
      this.tweens.add({
        targets: blob,
        radius: r,
        alpha: 0,
        duration: effectMs,
        ease: 'Power1',
        onComplete: () => blob.destroy()
      });
      this.spawnDebris(x, y, r, 0x8b5a2b, 14, effectMs);
      this.spawnSmoke(x, y, r, effectMs, 0x7a5a38, 5);
      window.sound.explosion(radius, presentation.sound);
      return;
    }

    const styles = {
      light: { colors: [0xffffff, 0xffe95c, 0xff7a2a], debris: 8, smoke: 5, shake: 0 },
      blast: { colors: [0xffffff, 0xffe95c, 0xff7a2a], debris: 12, smoke: 7, shake: 1 },
      heavy: { colors: [0xffffcc, 0xffc13b, 0xff5522], debris: 18, smoke: 9, shake: 1 },
      nuclear: { colors: [0xffffff, 0xffff77, 0xff6622], debris: 22, smoke: 12, shake: 1.5 },
      apocalypse: { colors: [0xffffff, 0xffdd44, 0xff3355], debris: 28, smoke: 16, shake: 2 },
      roller: { colors: [0xd6bd81, 0xffb347, 0x795a36], debris: 18, smoke: 6, shake: 1 },
      cluster: { colors: [0xffffff, 0xff77ff, 0xffa640], debris: 9, smoke: 4, shake: 0.6 },
      napalm: { colors: [0xffff55, 0xff6622, 0xaa2200], debris: 6, smoke: 12, shake: 0.8 },
      digger: { colors: [0xffe95c, 0xc8a165, 0x6f4520], debris: 20, smoke: 6, shake: 0.7 },
      riot: { colors: [0xffffff, 0xd9d9d9, 0x777777], debris: 16, smoke: 10, shake: 1 },
      default: { colors: [0xffffff, 0xffe95c, 0xff7a2a], debris: 12, smoke: 7, shake: 1 }
    };
    const style = styles[profile] || styles.default;
    const rings = style.colors.map((color, index) => ({
      color,
      delay: index * 110,
      size: r * (1 - index * 0.13)
    }));

    rings.forEach(({ color, delay, size }) => {
      const ring = this.add.circle(x, y, 4, color);
      ring.setDepth(DEPTH.effects);
      ring.setStrokeStyle(4, color, 1);
      ring.setFillStyle();
      this.time.delayedCall(delay, () => {
        this.tweens.add({
          targets: ring,
          radius: size,
          alpha: 0,
          duration: Math.max(520, effectMs - delay),
          ease: 'Quad.easeOut',
          onComplete: () => ring.destroy()
        });
      });
    });

    // Ядро вспышки
    const core = this.add.circle(x, y, 3, 0xffffff);
    core.setDepth(DEPTH.effects);
    this.tweens.add({
      targets: core,
      radius: r * 0.5,
      alpha: 0,
      duration: Math.min(700, effectMs * 0.45),
      onComplete: () => core.destroy()
    });

    // Комья земли и дым
    this.spawnDebris(x, y, r, profile === 'napalm' ? 0xff6622 : 0xa68b5b, style.debris, effectMs);
    this.spawnSmoke(x, y, r, effectMs, profile === 'napalm' ? 0x773311 : 0x555555, style.smoke);

    // Тряска камеры на крупных взрывах
    if (style.shake && r >= 20) {
      this.cameras.main.shake(180 + r * 2, Math.min((0.003 + r * 0.0001) * style.shake, 0.018));
    }

    // Цифры урона
    (damages || []).forEach(({ playerId, damage }) => {
      const tank = this.tanks[playerId];
      if (tank && damage > 0) {
        this.showFloatingText(tank.x, tank.y - 40, `-${damage}`, '#ff4444');
      }
    });

    window.sound.explosion(radius, presentation.sound);
  }

  spawnDebris(x, y, r, color, count, effectMs = 1200) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = r * (0.3 + Math.random() * 0.8);
      const px = x + Math.cos(ang) * dist;
      const py = y + Math.sin(ang) * dist - 10;
      const chunk = this.add.circle(px, py, 2 + Math.random() * 3, color);
      chunk.setDepth(DEPTH.effects);
      this.tweens.add({
        targets: chunk,
        y: py + 40 + Math.random() * 50,
        x: px + (Math.random() - 0.5) * 40,
        alpha: 0,
        duration: Math.max(700, effectMs * (0.55 + Math.random() * 0.25)),
        ease: 'Quad.easeIn',
        onComplete: () => chunk.destroy()
      });
    }
  }

  spawnSmoke(x, y, r, effectMs = 1400, color = 0x555555, count = 7) {
    for (let i = 0; i < count; i++) {
      const px = x + (Math.random() - 0.5) * r;
      const py = y + (Math.random() - 0.5) * r * 0.6;
      const puff = this.add.circle(px, py, 3 + Math.random() * 4, color);
      puff.setDepth(DEPTH.effects);
      this.tweens.add({
        targets: puff,
        y: py - 25 - Math.random() * 35,
        radius: puff.radius + 6,
        alpha: 0,
        duration: Math.max(900, effectMs * (0.65 + Math.random() * 0.25)),
        onComplete: () => puff.destroy()
      });
    }
  }

  handleTerrainUpdate(data) {
    if (this.terrain && data.heights) {
      this.terrain.update(data.heights);
    }
  }

  handleTankUpdate(data) {
    const seen = new Set();

    (data.tanks || []).forEach(tankData => {
      seen.add(tankData.playerId);
      const tank = this.tanks[tankData.playerId];
      if (tank) {
        tank.setPosition(tankData.x, tankData.y);
      } else {
        this.spawnTank(tankData.playerId, tankData.x, tankData.y);
      }
    });

    Object.keys(this.tanks).forEach(pid => {
      if (!seen.has(pid)) {
        this.tanks[pid].destroy();
        delete this.tanks[pid];
      }
    });
  }

  handlePlayersUpdate(data) {
    (data.players || []).forEach(p => {
      this.players[p.id] = { ...this.players[p.id], ...p };
      const tank = this.tanks[p.id];
      if (tank) {
        tank.setHp(p.hp);
        tank.setShield(p.shield || 0);
        tank.setAlive(p.isAlive);
      }
    });
  }

  handleHpUpdate(data) {
    const tank = this.tanks[data.playerId];
    if (tank) tank.setHp(data.hp);
    if (this.players[data.playerId]) this.players[data.playerId].hp = data.hp;
  }

  handleShieldUp(data) {
    const tank = this.tanks[data.playerId];
    if (!tank) return;

    tank.setShield(data.shield);

    // Вспышка купола при поднятии
    const dome = this.add.circle(tank.x, tank.y - 4, 10, 0x55ffff, 0);
    dome.setStrokeStyle(2, 0x55ffff, 0.9);
    this.tweens.add({
      targets: dome,
      radius: 32,
      alpha: 0,
      duration: 450,
      onComplete: () => dome.destroy()
    });
  }

  handleShieldHit(data) {
    const tank = this.tanks[data.playerId];
    if (!tank) return;

    tank.setShield(data.shield);
    this.showFloatingText(tank.x, tank.y - 46, `ЩИТ -${data.absorbed}`, '#55ffff');

    if (data.broken) {
      // Осколки купола
      for (let i = 0; i < 8; i++) {
        const ang = Math.PI + Math.random() * Math.PI;
        const shard = this.add.circle(tank.x + Math.cos(ang) * 20, tank.y - 4 + Math.sin(ang) * 20, 2, 0x55ffff);
        this.tweens.add({
          targets: shard,
          x: shard.x + Math.cos(ang) * 30,
          y: shard.y + Math.sin(ang) * 30,
          alpha: 0,
          duration: 500,
          onComplete: () => shard.destroy()
        });
      }
    }
  }

  handleParachute(data) {
    const tank = this.tanks[data.playerId];
    if (tank) {
      this.showFloatingText(tank.x, tank.y - 40, 'ПАРАШЮТ', '#ffffff');
    }
  }

  handleFallDamage(data) {
    const tank = this.tanks[data.playerId];
    if (tank) {
      this.showFloatingText(tank.x, tank.y - 30, `ПАДЕНИЕ -${Math.round(data.distance)}px`, '#ffaa00');
    }
    window.sound.fall(data.distance);
  }

  handleDeath(data) {
    const tank = this.tanks[data.playerId];
    if (tank) {
      const boom = this.add.circle(tank.x, tank.y - 8, 4, 0xff5522);
      this.tweens.add({
        targets: boom,
        radius: 30,
        alpha: 0,
        duration: 600,
        onComplete: () => boom.destroy()
      });

      // Танк не исчезает, а остается обгоревшим остовом до конца раунда
      tank.setAlive(false);
      delete this.tanks[data.playerId];
      this.wrecks[data.playerId] = tank;
    }
    if (this.players[data.playerId]) this.players[data.playerId].isAlive = false;
    window.sound.explosion(50);
  }

  // ==== Вспомогательные ====

  spawnTank(playerId, x, y) {
    if (this.tanks[playerId]) return this.tanks[playerId];

    const player = this.players[playerId] || {};
    const color = this.colorOf(playerId);

    const tank = new window.Tank(this, x, y, playerId, color, player.name);
    tank.setHp(player.hp !== undefined ? player.hp : 100);
    tank.setAngle(player.angle !== undefined ? player.angle : 90);
    this.tanks[playerId] = tank;
    return tank;
  }

  showFloatingText(x, y, text, color) {
    const label = this.add.text(x, y, text, {
      fontFamily: 'Courier New',
      fontSize: '14px',
      color: color || '#ffffff',
      stroke: '#000000',
      strokeThickness: 3
    });
    label.setOrigin(0.5);
    label.setDepth(DEPTH.hud);

    this.tweens.add({
      targets: label,
      y: y - 40,
      alpha: 0,
      duration: 1400,
      ease: 'Quad.easeOut',
      onComplete: () => label.destroy()
    });
  }

  clearObjects() {
    (this.activeShots || []).forEach(shot => shot.dot.destroy());
    this.activeShots = [];
    this.projectileImpactAt = 0;

    Object.values(this.tanks).forEach(tank => tank.destroy());
    this.tanks = {};

    Object.values(this.wrecks).forEach(wreck => wreck.destroy());
    this.wrecks = {};

    if (this.terrain) {
      this.terrain.destroy();
      this.terrain = null;
    }

    if (this.sky) {
      this.sky.destroy();
      this.sky = null;
    }

    if (this.windGfx) { this.windGfx.destroy(); this.windGfx = null; }
    if (this.windText) { this.windText.destroy(); this.windText = null; }
    if (this.aimTrail) { this.aimTrail.destroy(); this.aimTrail = null; }
  }
}

window.GameScene = GameScene;
