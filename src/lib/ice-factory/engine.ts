import {
  createEmptyShopLevels,
  getShopItemCost,
  getWeaponTier,
  getZoneDef,
  SHOP_ITEMS,
  UPGRADE_DEFS,
  ZONE_DEFS,
} from "./config";
import { renderIceFactoryScene, type RenderZoneState } from "./renderer";
import { soundManager } from "./sound";
import type {
  HudSnapshot,
  ShopItemDef,
  ShopItemId,
  ShopLevels,
  UpgradeDef,
  UpgradeId,
  WeaponLevel,
  ZoneDef,
  ZoneNumber,
} from "./types";

type IceSize = "small" | "medium" | "giant";

interface IceBlock {
  id: number;
  wx: number;
  wy: number;
  size: IceSize;
  hp: number;
  maxHp: number;
  fishValue: number;
  hitFlash: number;
  falling: boolean;
  fallProgress: number;
  wobble: number;
}

interface GroundFish {
  id: number;
  wx: number;
  wy: number;
  size: IceSize;
  value: number;
  age: number;
  onBelt?: boolean;
  beltT?: number;
}

interface BeltSteak {
  id: number;
  t: number;
}

interface WorkerNPC {
  id: number;
  wx: number;
  wy: number;
  carrying: number;
  swingPhase: number;
  hitCooldown: number;
  state: "hunt" | "deliver";
  homeX: number;
  homeY: number;
}

interface Villager {
  zone: ZoneNumber;
  slot: number;
  angry: number;
  bobOffset: number;
  happyTimer: number;
}

interface Particle {
  wx: number;
  wy: number;
  wz: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface FloatingText {
  wx: number;
  wy: number;
  wz: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface WeaponCrate {
  wx: number;
  wy: number;
  remaining: number;
  maxLife: number;
  dropZ: number;
  standProgress: number;
}

interface ZoneRuntime {
  inputBuffer: number;
  cookProgress: number;
  counterStock: number;
  cashPile: number;
  autoTimer: number;
  serveTimer: number;
  nodeHp: number;
  nodeMaxHp: number;
  nodeRespawn: number;
  nodeHitFlash: number;
}

export interface EngineCallbacks {
  onTriggerUpgradeQuiz: (upgrade: UpgradeDef) => void;
  onTriggerWeaponQuiz: () => void;
  onTriggerShopQuiz: (item: ShopItemDef, cost: number, nextLevel: number) => void;
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onSaveNeeded: () => void;
}

export interface EngineExportState {
  cash: number;
  unlocked: UpgradeId[];
  weaponLevel: WeaponLevel;
  shopLevels: ShopLevels;
  empireStars: number;
  prestigeCount: number;
  elapsedSec: number;
  victoryReached: boolean;
}

/**
 * 8-Zone Rebalanced 2.5D Isometric Canvas Engine for "極地漁廠大亨" (Polar Fishing Empire).
 * Includes per-zone cash mat caps, courier fee on remote cash collection,
 * infinite Polar Shop money sinks, Aurora Fireworks show, Empire Stars, and Prestige NG+.
 */
export class IceFactoryEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private callbacks: EngineCallbacks;

  private rafId: number | null = null;
  private lastTimestamp = 0;
  private hudTimer = 0;
  private saveTimer = 0;
  private worldTime = 0;

  public paused = false;
  public correctCount = 0;
  public wrongCount = 0;
  public victoryReached = false;

  // Economy & Progression
  public cash = 30;
  public unlocked = new Set<UpgradeId>();
  public weaponLevel: WeaponLevel = 1;
  public shopLevels: ShopLevels = createEmptyShopLevels();
  public empireStars = 0;
  public prestigeCount = 0;
  public elapsedSec = 0;
  private feverRemaining = 0;
  private fireworksTimer = 0;
  private fireworkPulse = 0;

  // Player state
  private player = {
    wx: 5.8,
    wy: 5.4,
    vx: 0,
    vy: 0,
    facing: 1,
    carryingFish: 0,
    carryingSteaks: 0,
    carryingSoups: 0,
    carryingZoneMat: 0,
    carryingZoneMatZone: 2 as ZoneNumber,
    swingPhase: 0,
    hitCooldown: 0,
    walkCycle: 0,
    activePadId: null as UpgradeId | null,
    padProgress: 0,
  };

  // Input state
  private keys = new Set<string>();
  private joystick = {
    active: false,
    pointerId: -1,
    originX: 0,
    originY: 0,
    curX: 0,
    curY: 0,
    dx: 0,
    dy: 0,
  };

  // Smooth camera state
  private camX = 0;
  private camY = 0;

  // Entities
  private nextId = 1;
  private iceBlocks: IceBlock[] = [];
  private groundFish: GroundFish[] = [];
  private beltSteaks: BeltSteak[] = [];
  private workers: WorkerNPC[] = [];
  private villagers: Villager[] = [];
  private particles: Particle[] = [];
  private floatingTexts: FloatingText[] = [];
  private crate: WeaponCrate | null = null;

  // Zone 1 cutting table buffers
  private tableRawFish = 0;
  private tableSteaks = 0;
  private chopProgress = 0;
  private chefChopAnim = 0;

  // Per-zone runtime buffers (Zones 1..8)
  private zoneState = new Map<ZoneNumber, ZoneRuntime>();

  // Timers
  private iceSpawnTimer = 0.6;
  private crateSpawnTimer = 30;
  private padCooldowns = new Map<UpgradeId, number>();

  // Bound event listeners
  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundKeyUp: (e: KeyboardEvent) => void;
  private boundPointerDown: (e: PointerEvent) => void;
  private boundPointerMove: (e: PointerEvent) => void;
  private boundPointerUp: (e: PointerEvent) => void;
  private boundResize: () => void;

  constructor(canvas: HTMLCanvasElement, callbacks: EngineCallbacks) {
    this.canvas = canvas;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Could not initialize 2D canvas context");
    }
    this.ctx = context;
    this.callbacks = callbacks;

    this.resetZoneStates();
    this.initVillagers();
    this.seedInitialIce();

    this.boundKeyDown = this.handleKeyDown.bind(this);
    this.boundKeyUp = this.handleKeyUp.bind(this);
    this.boundPointerDown = this.handlePointerDown.bind(this);
    this.boundPointerMove = this.handlePointerMove.bind(this);
    this.boundPointerUp = this.handlePointerUp.bind(this);
    this.boundResize = this.resize.bind(this);

    window.addEventListener("keydown", this.boundKeyDown);
    window.addEventListener("keyup", this.boundKeyUp);
    window.addEventListener("resize", this.boundResize);
    canvas.addEventListener("pointerdown", this.boundPointerDown);
    window.addEventListener("pointermove", this.boundPointerMove);
    window.addEventListener("pointerup", this.boundPointerUp);
    window.addEventListener("pointercancel", this.boundPointerUp);

    this.resize();
  }

  private resetZoneStates() {
    this.zoneState.clear();
    for (const z of ZONE_DEFS) {
      const hp = z.resourceHp ?? 0;
      this.zoneState.set(z.id, {
        inputBuffer: 0,
        cookProgress: 0,
        counterStock: 0,
        cashPile: 0,
        autoTimer: 0,
        serveTimer: 0,
        nodeHp: hp,
        nodeMaxHp: hp,
        nodeRespawn: 0,
        nodeHitFlash: 0,
      });
    }
  }

  public loadState(saved: {
    cash: number;
    unlocked: UpgradeId[];
    weaponLevel: WeaponLevel;
    shopLevels?: ShopLevels;
    empireStars?: number;
    prestigeCount?: number;
    elapsedSec: number;
    victoryReached: boolean;
    correctCount: number;
    wrongCount: number;
  }) {
    this.cash = saved.cash;
    this.unlocked = new Set(saved.unlocked);
    this.weaponLevel = saved.weaponLevel;
    this.shopLevels = { ...createEmptyShopLevels(), ...(saved.shopLevels ?? {}) };
    this.empireStars = saved.empireStars ?? 0;
    this.prestigeCount = saved.prestigeCount ?? 0;
    this.elapsedSec = saved.elapsedSec;
    this.victoryReached = saved.victoryReached;
    this.correctCount = saved.correctCount;
    this.wrongCount = saved.wrongCount;
    this.syncWorkers();
    this.emitHud();
  }

  public exportState(): EngineExportState {
    return {
      cash: this.cash,
      unlocked: Array.from(this.unlocked),
      weaponLevel: this.weaponLevel,
      shopLevels: { ...this.shopLevels },
      empireStars: this.empireStars,
      prestigeCount: this.prestigeCount,
      elapsedSec: this.elapsedSec,
      victoryReached: this.victoryReached,
    };
  }

  public start() {
    if (this.rafId !== null) return;
    this.lastTimestamp = performance.now();
    this.emitHud();
    const loop = (now: number) => {
      const rawDt = (now - this.lastTimestamp) / 1000;
      this.lastTimestamp = now;
      const dt = Math.min(rawDt, 0.05);
      if (!this.paused) {
        this.update(dt);
      }
      this.render();
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  public destroy() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener("keydown", this.boundKeyDown);
    window.removeEventListener("keyup", this.boundKeyUp);
    window.removeEventListener("resize", this.boundResize);
    this.canvas.removeEventListener("pointerdown", this.boundPointerDown);
    window.removeEventListener("pointermove", this.boundPointerMove);
    window.removeEventListener("pointerup", this.boundPointerUp);
    window.removeEventListener("pointercancel", this.boundPointerUp);
  }

  public resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(320, Math.floor(rect.width));
    const h = Math.max(360, Math.floor(rect.height));
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  public setPaused(p: boolean) {
    this.paused = p;
    if (p) {
      this.keys.clear();
      this.joystick.active = false;
      this.joystick.dx = 0;
      this.joystick.dy = 0;
    }
  }

  public isZoneUnlocked(id: ZoneNumber): boolean {
    const def = getZoneDef(id);
    if (!def.unlockUpgrade) return true;
    return this.unlocked.has(def.unlockUpgrade);
  }

  private getGlobalPriceMultiplier(): number {
    const brandBonus = 1 + this.shopLevels.brandBoost * 0.15;
    const prestigeBonus = 1 + this.prestigeCount * 0.5;
    const feverBonus = this.feverRemaining > 0 ? 2 : 1;
    return brandBonus * prestigeBonus * feverBonus;
  }

  private getZoneUnitPrice(z: ZoneDef): number {
    const hasMega =
      z.id === 1
        ? this.unlocked.has("speedCap")
        : z.megaUpgrade
          ? this.unlocked.has(z.megaUpgrade)
          : false;
    const rawBase = hasMega ? z.megaPrice : z.basePrice;
    return Math.round(rawBase * this.getGlobalPriceMultiplier());
  }

  /** Cash mat cap (12 sales worth) so players actively patrol & collect instead of passive AFK overflow */
  private getZoneCashCap(z: ZoneDef): number {
    const hasMega =
      z.id === 1
        ? this.unlocked.has("speedCap")
        : z.megaUpgrade
          ? this.unlocked.has(z.megaUpgrade)
          : false;
    const rawBase = hasMega ? z.megaPrice : z.basePrice;
    const brandAndPrestige = (1 + this.shopLevels.brandBoost * 0.15) * (1 + this.prestigeCount * 0.5);
    return Math.round(rawBase * brandAndPrestige * 12);
  }

  public teleportToZone(zoneId: ZoneNumber) {
    if (this.paused || !this.isZoneUnlocked(zoneId)) return;
    const z = getZoneDef(zoneId);
    this.player.wx = z.spawnX;
    this.player.wy = z.spawnY;
    this.player.activePadId = null;
    this.player.padProgress = 0;
    this.spawnBurst(z.spawnX, z.spawnY, 10, "#38bdf8");
    this.addFloatingText(z.spawnX, z.spawnY, 1.3, `抵達 ${z.shortName}`, "#0284c7");
    this.emitHud();
  }

  /** Remote courier collection charges a 10% fee (walking to mats personally yields 100%!) */
  public collectAllWaitingCash() {
    if (this.paused) return;
    let gross = 0;
    for (const [, st] of this.zoneState.entries()) {
      if (st.cashPile > 0) {
        gross += st.cashPile;
        st.cashPile = 0;
      }
    }
    if (gross > 0) {
      const net = Math.max(1, Math.round(gross * 0.9));
      this.cash += net;
      soundManager.playCash();
      this.spawnBurst(this.player.wx, this.player.wy, 16, "#22c55e");
      this.addFloatingText(
        this.player.wx,
        this.player.wy,
        1.45,
        `快遞收鈔 +$${net.toLocaleString()} (-10% 運費)`,
        "#16a34a"
      );
      this.emitHud();
    }
  }

  /** Purchase a Polar Shop item (triggers quiz if requiresQuiz, or fires immediately for Aurora Fireworks!) */
  public requestShopPurchase(itemId: ShopItemId) {
    const item = SHOP_ITEMS.find((i) => i.id === itemId);
    if (!item) return;
    if (item.requiresVictory && !this.victoryReached) return;
    const currentLv = this.shopLevels[itemId];
    const cost = getShopItemCost(item, currentLv);
    if (this.cash < cost) return;

    if (!item.requiresQuiz) {
      this.cash -= cost;
      this.shopLevels[itemId] = currentLv + 1;
      if (itemId === "auroraShow") {
        this.feverRemaining = Math.max(this.feverRemaining, 30);
        this.fireworksTimer = 5.5;
        this.fireworkPulse = 0;
        soundManager.playWeaponLevelUp();
        this.launchFireworkBurst();
        this.addFloatingText(
          this.player.wx,
          this.player.wy,
          1.7,
          "🎆 極光煙花慶典！雙倍金幣 30 秒！",
          "#f59e0b"
        );
      }
      this.emitHud();
      this.callbacks.onSaveNeeded();
      return;
    }

    this.setPaused(true);
    this.callbacks.onTriggerShopQuiz(item, cost, currentLv + 1);
  }

  public resolveShopQuiz(item: ShopItemDef, cost: number, correct: boolean) {
    if (correct) {
      this.correctCount += 1;
      this.cash = Math.max(0, this.cash - cost);
      this.shopLevels[item.id] += 1;

      if (item.id === "weaponForge") {
        if (this.weaponLevel < 7) {
          this.weaponLevel = (this.weaponLevel + 1) as WeaponLevel;
          const tier = getWeaponTier(this.weaponLevel);
          this.addFloatingText(this.player.wx, this.player.wy, 1.6, `武器鍛造進化：${tier.name}！`, "#0ea5e9");
        } else {
          this.addFloatingText(
            this.player.wx,
            this.player.wy,
            1.6,
            `武器鍛造 Lv.${this.shopLevels.weaponForge}（威力 +25%）！`,
            "#0ea5e9"
          );
        }
        soundManager.playWeaponLevelUp();
      } else if (item.id === "snowBoots") {
        soundManager.playUpgradeSuccess();
        this.addFloatingText(
          this.player.wx,
          this.player.wy,
          1.5,
          `雪靴 Lv.${this.shopLevels.snowBoots}（跑速＋背包提升）！`,
          "#16a34a"
        );
      } else if (item.id === "workerCrew") {
        this.syncWorkers();
        soundManager.playUpgradeSuccess();
        this.addFloatingText(
          this.player.wx,
          this.player.wy,
          1.5,
          `破冰隊擴編（共 ${this.workers.length} 人 · 加速 +15%）！`,
          "#16a34a"
        );
      } else if (item.id === "brandBoost") {
        soundManager.playUpgradeSuccess();
        this.addFloatingText(
          this.player.wx,
          this.player.wy,
          1.5,
          `品牌溢價 Lv.${this.shopLevels.brandBoost}（全廠 +15% 售價）！`,
          "#f59e0b"
        );
      } else if (item.id === "empireStar") {
        this.empireStars += 1;
        this.fireworksTimer = 4.5;
        soundManager.playWeaponLevelUp();
        this.launchFireworkBurst();
        this.addFloatingText(
          this.player.wx,
          this.player.wy,
          1.75,
          `🌟 榮譽帝國星章 ★${this.empireStars} 鑄造成功！`,
          "#eab308"
        );
      }
      this.spawnBurst(this.player.wx, this.player.wy, 22, "#facc15");
    } else {
      this.wrongCount += 1;
      const penalty = Math.max(10, Math.round(cost * 0.2));
      this.cash = Math.max(0, this.cash - penalty);
      soundManager.playWrong();
      this.spawnBurst(this.player.wx, this.player.wy, 10, "#ef4444");
      this.addFloatingText(this.player.wx, this.player.wy, 1.35, `商店挑戰失敗 -$${penalty.toLocaleString()}`, "#ef4444");
    }

    this.emitHud();
    this.callbacks.onSaveNeeded();
  }

  /** Prestige New Game+: keep Empire Stars & +50% permanent global revenue bonus, rebuild all 8 zones! */
  public triggerPrestigeReset() {
    if (!this.victoryReached) return;
    this.prestigeCount += 1;
    this.cash = 30;
    this.unlocked.clear();
    this.weaponLevel = 1;
    this.shopLevels = createEmptyShopLevels();
    this.victoryReached = false;
    this.feverRemaining = 0;
    this.fireworksTimer = 4.0;
    this.tableRawFish = 0;
    this.tableSteaks = 0;
    this.beltSteaks = [];
    this.groundFish = [];
    this.workers = [];
    this.crate = null;
    this.padCooldowns.clear();
    this.resetZoneStates();
    this.seedInitialIce();
    this.player.wx = 5.8;
    this.player.wy = 5.4;
    this.player.carryingFish = 0;
    this.player.carryingSteaks = 0;
    this.player.carryingSoups = 0;
    this.player.carryingZoneMat = 0;
    this.camX = 0;
    this.camY = 0;
    soundManager.playWeaponLevelUp();
    this.addFloatingText(
      5.8,
      5.4,
      1.8,
      `🔄 傳奇第 ${this.prestigeCount + 1} 周目！永久收益 +${this.prestigeCount * 50}%！`,
      "#f59e0b"
    );
    this.emitHud();
    this.callbacks.onSaveNeeded();
  }

  public resolveUpgradeQuiz(upgrade: UpgradeDef, correct: boolean) {
    this.player.activePadId = null;
    this.player.padProgress = 0;

    if (correct) {
      this.correctCount += 1;
      this.cash = Math.max(0, this.cash - upgrade.cost);
      this.unlocked.add(upgrade.id);
      if (upgrade.id === "grandFinish") {
        this.victoryReached = true;
        this.fireworksTimer = 5.0;
      }
      this.syncWorkers();
      soundManager.playUpgradeSuccess();
      this.spawnBurst(upgrade.wx, upgrade.wy, 22, "#22c55e");
      this.spawnBurst(upgrade.wx, upgrade.wy, 16, "#facc15");
      this.addFloatingText(upgrade.wx, upgrade.wy, 1.4, `已解鎖：${upgrade.shortName}！`, "#16a34a");

      const newlyOpenedZone = ZONE_DEFS.find((z) => z.unlockUpgrade === upgrade.id);
      if (newlyOpenedZone) {
        const st = this.zoneState.get(newlyOpenedZone.id);
        if (st) st.inputBuffer += 3; // Small starter batch; afterwards deliver fish or hire Auto-Chef!
        if (newlyOpenedZone.id === 5) {
          this.player.wx = newlyOpenedZone.spawnX;
          this.player.wy = newlyOpenedZone.spawnY;
        }
      }
    } else {
      this.wrongCount += 1;
      const penalty = Math.max(5, Math.round(upgrade.cost * 0.2));
      this.cash = Math.max(0, this.cash - penalty);
      this.padCooldowns.set(upgrade.id, 5.0);
      soundManager.playWrong();
      this.spawnBurst(upgrade.wx, upgrade.wy, 10, "#ef4444");
      this.addFloatingText(upgrade.wx, upgrade.wy, 1.3, `-$${penalty.toLocaleString()} (冷卻 5 秒)`, "#ef4444");
    }
    this.emitHud();
    this.callbacks.onSaveNeeded();
  }

  public resolveWeaponQuiz(correct: boolean) {
    const cx = this.crate ? this.crate.wx : this.player.wx;
    const cy = this.crate ? this.crate.wy : this.player.wy;
    this.crate = null;
    this.crateSpawnTimer = 38 + Math.random() * 12;

    if (correct) {
      this.correctCount += 1;
      if (this.weaponLevel < 7) {
        this.weaponLevel = (this.weaponLevel + 1) as WeaponLevel;
        const tier = getWeaponTier(this.weaponLevel);
        soundManager.playWeaponLevelUp();
        this.spawnBurst(cx, cy, 26, tier.color);
        this.spawnBurst(cx, cy, 18, "#facc15");
        this.addFloatingText(cx, cy, 1.6, `武器進化：${tier.name}！`, "#0ea5e9");
      } else {
        this.feverRemaining = Math.max(this.feverRemaining, 25);
        soundManager.playWeaponLevelUp();
        this.spawnBurst(cx, cy, 26, "#f59e0b");
        this.addFloatingText(cx, cy, 1.6, "雙倍金幣狂熱 25 秒！", "#f59e0b");
      }
    } else {
      this.wrongCount += 1;
      soundManager.playWrong();
      this.addFloatingText(cx, cy, 1.4, "補給箱消失了，下次再試！", "#f97316");
    }
    this.emitHud();
    this.callbacks.onSaveNeeded();
  }

  public triggerWeaponCrateIfNearOrGuide() {
    if (!this.crate || this.paused) return;
    const dist = Math.hypot(this.player.wx - this.crate.wx, this.player.wy - this.crate.wy);
    if (dist > 2.2) {
      this.player.wx = this.crate.wx;
      this.player.wy = this.crate.wy;
    }
    this.setPaused(true);
    this.callbacks.onTriggerWeaponQuiz();
  }

  private getCarryCap(): number {
    const base = this.unlocked.has("speedCap") ? 12 : 6;
    return base + this.shopLevels.snowBoots * 2;
  }

  private getCurrentZone(): ZoneNumber {
    for (const z of ZONE_DEFS) {
      if (
        this.player.wx >= z.x1 - 0.3 &&
        this.player.wx <= z.x2 + 0.3 &&
        this.player.wy >= z.y1 - 0.3 &&
        this.player.wy <= z.y2 + 0.3
      ) {
        return z.id;
      }
    }
    return 1;
  }

  private initVillagers() {
    this.villagers = [];
    for (const z of ZONE_DEFS) {
      const count = z.id === 1 ? 30 : 24;
      for (let i = 0; i < count; i += 1) {
        this.villagers.push({
          zone: z.id,
          slot: i,
          angry: 0,
          bobOffset: Math.random() * Math.PI * 2,
          happyTimer: 0,
        });
      }
    }
  }

  private seedInitialIce() {
    this.iceBlocks = [];
    const starters: { wx: number; wy: number; size: IceSize }[] = [
      { wx: 2.3, wy: 3.4, size: "small" },
      { wx: 3.1, wy: 5.0, size: "medium" },
      { wx: 2.0, wy: 6.4, size: "small" },
      { wx: 2.9, wy: 7.4, size: "medium" },
    ];
    for (const s of starters) {
      this.iceBlocks.push(this.createIceBlock(s.wx, s.wy, s.size));
    }
  }

  private createIceBlock(wx: number, wy: number, size: IceSize): IceBlock {
    const maxHp = size === "giant" ? 8.0 : size === "medium" ? 3.8 : 1.8;
    const fishValue = size === "giant" ? 3 : size === "medium" ? 2 : 1;
    return {
      id: this.nextId++,
      wx,
      wy,
      size,
      hp: maxHp,
      maxHp,
      fishValue,
      hitFlash: 0,
      falling: false,
      fallProgress: 0,
      wobble: Math.random() * Math.PI * 2,
    };
  }

  private syncWorkers() {
    const baseCount =
      (this.unlocked.has("worker1") ? 1 : 0) + (this.unlocked.has("worker2") ? 1 : 0);
    const shopExtras = Math.min(4, this.shopLevels.workerCrew);
    const targetCount = Math.min(6, baseCount + shopExtras);
    while (this.workers.length < targetCount) {
      const idx = this.workers.length;
      this.workers.push({
        id: this.nextId++,
        wx: 4.5,
        wy: 3.6 + (idx % 4) * 1.15,
        carrying: 0,
        swingPhase: 0,
        hitCooldown: 0,
        state: "hunt",
        homeX: 4.5,
        homeY: 3.8 + (idx % 4) * 1.1,
      });
    }
  }

  private handleKeyDown(e: KeyboardEvent) {
    if (this.paused) return;
    const k = e.key.toLowerCase();
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d"].includes(k)) {
      soundManager.unlock();
      this.keys.add(k);
      if (k.startsWith("arrow")) e.preventDefault();
    }
  }

  private handleKeyUp(e: KeyboardEvent) {
    this.keys.delete(e.key.toLowerCase());
  }

  private handlePointerDown(e: PointerEvent) {
    if (this.paused) return;
    soundManager.unlock();
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    this.joystick.active = true;
    this.joystick.pointerId = e.pointerId;
    this.joystick.originX = x;
    this.joystick.originY = y;
    this.joystick.curX = x;
    this.joystick.curY = y;
    this.joystick.dx = 0;
    this.joystick.dy = 0;
  }

  private handlePointerMove(e: PointerEvent) {
    if (!this.joystick.active || e.pointerId !== this.joystick.pointerId) return;
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const rawDx = x - this.joystick.originX;
    const rawDy = y - this.joystick.originY;
    const maxR = 46;
    const dist = Math.hypot(rawDx, rawDy);
    const clamped = Math.min(dist, maxR);
    if (dist > 4) {
      this.joystick.curX = this.joystick.originX + (rawDx / dist) * clamped;
      this.joystick.curY = this.joystick.originY + (rawDy / dist) * clamped;
      this.joystick.dx = rawDx / dist;
      this.joystick.dy = rawDy / dist;
    } else {
      this.joystick.curX = x;
      this.joystick.curY = y;
      this.joystick.dx = 0;
      this.joystick.dy = 0;
    }
  }

  private handlePointerUp(e: PointerEvent) {
    if (this.joystick.active && e.pointerId === this.joystick.pointerId) {
      this.joystick.active = false;
      this.joystick.dx = 0;
      this.joystick.dy = 0;
    }
  }

  private isWalkable(wx: number, wy: number): boolean {
    if (wx >= 1.2 && wx <= 4.35 && wy >= 1.6 && wy <= 8.35) return true;
    for (const z of ZONE_DEFS) {
      if (!this.isZoneUnlocked(z.id)) continue;
      if (wx >= z.x1 + 0.15 && wx <= z.x2 - 0.15 && wy >= z.y1 + 0.45 && wy <= z.y2 - 0.25) {
        return true;
      }
    }
    const row1Doors: [number, ZoneNumber][] = [
      [9.7, 2],
      [15.1, 3],
      [20.5, 4],
    ];
    for (const [dx, targetZ] of row1Doors) {
      if (this.isZoneUnlocked(targetZ) && Math.abs(wx - dx) <= 0.45 && wy >= 3.7 && wy <= 5.7) return true;
    }
    const row2Doors: [number, ZoneNumber][] = [
      [9.7, 6],
      [15.1, 7],
      [20.5, 8],
    ];
    for (const [dx, targetZ] of row2Doors) {
      if (this.isZoneUnlocked(targetZ) && Math.abs(wx - dx) <= 0.45 && wy >= 10.9 && wy <= 13.0) return true;
    }
    const bridges: [number, ZoneNumber][] = [
      [6.9, 5],
      [12.4, 6],
      [17.8, 7],
      [23.1, 8],
    ];
    for (const [bx, targetZ] of bridges) {
      if (this.isZoneUnlocked(targetZ) && Math.abs(wx - bx) <= 1.0 && wy >= 7.8 && wy <= 9.6) return true;
    }
    return false;
  }

  // ==================== SIMULATION UPDATE ====================

  private update(dt: number) {
    this.worldTime += dt;
    this.elapsedSec += dt;
    if (this.feverRemaining > 0) {
      this.feverRemaining = Math.max(0, this.feverRemaining - dt);
    }

    if (this.fireworksTimer > 0) {
      this.fireworksTimer = Math.max(0, this.fireworksTimer - dt);
      this.fireworkPulse -= dt;
      if (this.fireworkPulse <= 0) {
        this.fireworkPulse = 0.55;
        this.launchFireworkBurst();
      }
    }

    for (const [id, cd] of this.padCooldowns.entries()) {
      if (cd - dt <= 0) this.padCooldowns.delete(id);
      else this.padCooldowns.set(id, cd - dt);
    }

    this.updatePlayer(dt);
    this.updateIceRiver(dt);
    this.updateGroundFishAndBelts(dt);
    this.updateWorkers(dt);
    this.updateZone1CuttingAndServing(dt);
    this.updateZones2To8(dt);
    this.updateWeaponCrate(dt);
    this.updateUpgradePads(dt);
    this.updateParticles(dt);

    this.hudTimer += dt;
    if (this.hudTimer >= 0.12) {
      this.hudTimer = 0;
      this.emitHud();
    }

    this.saveTimer += dt;
    if (this.saveTimer >= 6.0) {
      this.saveTimer = 0;
      this.callbacks.onSaveNeeded();
    }
  }

  private launchFireworkBurst() {
    const palette = ["#facc15", "#38bdf8", "#f472b6", "#34d399", "#fb923c", "#c084fc"];
    const ox = this.player.wx + (Math.random() - 0.5) * 4.2;
    const oy = this.player.wy + (Math.random() - 0.5) * 3.4;
    const color = palette[Math.floor(Math.random() * palette.length)];
    for (let i = 0; i < 18; i += 1) {
      const a = (Math.PI * 2 * i) / 18;
      const spd = 1.1 + Math.random() * 1.4;
      this.particles.push({
        wx: ox,
        wy: oy,
        wz: 2.1 + Math.random() * 0.6,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: 1.4 + Math.random() * 1.6,
        life: 0.9,
        maxLife: 0.9,
        size: 4 + Math.random() * 2.5,
        color,
      });
    }
  }

  private updatePlayer(dt: number) {
    let sx = 0;
    let sy = 0;
    if (this.keys.has("w") || this.keys.has("arrowup")) sy -= 1;
    if (this.keys.has("s") || this.keys.has("arrowdown")) sy += 1;
    if (this.keys.has("a") || this.keys.has("arrowleft")) sx -= 1;
    if (this.keys.has("d") || this.keys.has("arrowright")) sx += 1;

    if (this.joystick.active && (Math.abs(this.joystick.dx) > 0.05 || Math.abs(this.joystick.dy) > 0.05)) {
      sx = this.joystick.dx;
      sy = this.joystick.dy;
    }

    const mag = Math.hypot(sx, sy);
    if (mag > 0.01) {
      sx /= mag;
      sy /= mag;
      let wxDir = sx + sy * 1.45;
      let wyDir = -sx + sy * 1.45;
      const wMag = Math.hypot(wxDir, wyDir) || 1;
      wxDir /= wMag;
      wyDir /= wMag;

      const bootMult = Math.min(1.96, 1 + this.shopLevels.snowBoots * 0.08);
      const speed = (this.unlocked.has("speedCap") ? 4.65 : 3.8) * bootMult;
      const nextX = this.player.wx + wxDir * speed * dt;
      const nextY = this.player.wy + wyDir * speed * dt;

      let moved = false;
      if (this.isWalkable(nextX, nextY)) {
        this.player.wx = nextX;
        this.player.wy = nextY;
        moved = true;
      } else if (this.isWalkable(nextX, this.player.wy)) {
        this.player.wx = nextX;
        moved = true;
      } else if (this.isWalkable(this.player.wx, nextY)) {
        this.player.wy = nextY;
        moved = true;
      }

      this.player.vx = moved ? wxDir * speed : 0;
      this.player.vy = moved ? wyDir * speed : 0;
      if (Math.abs(sx) > 0.1) this.player.facing = sx > 0 ? 1 : -1;
      if (moved) this.player.walkCycle += dt * 11.5;
    } else {
      this.player.vx = 0;
      this.player.vy = 0;
    }

    const weapon = getWeaponTier(this.weaponLevel);
    const forgeMult = 1 + this.shopLevels.weaponForge * 0.25;
    if (this.player.hitCooldown > 0) this.player.hitCooldown -= dt;
    if (this.player.swingPhase > 0) {
      this.player.swingPhase = Math.max(0, this.player.swingPhase - dt * 5.2 * weapon.swingSpeed);
    }

    let closestIce: IceBlock | null = null;
    let closestDist = weapon.range;
    for (const block of this.iceBlocks) {
      if (block.falling) continue;
      const bonusR = block.size === "giant" ? 0.55 : block.size === "medium" ? 0.25 : 0;
      const d = Math.hypot(block.wx - this.player.wx, block.wy - this.player.wy) - bonusR;
      if (d < closestDist) {
        closestDist = d;
        closestIce = block;
      }
    }

    if (closestIce && this.player.hitCooldown <= 0) {
      this.player.swingPhase = 1.0;
      this.player.hitCooldown = 0.42 / weapon.swingSpeed;
      soundManager.playIceHit();
      const dmg = weapon.damage * forgeMult;
      this.damageIceBlock(closestIce, dmg);

      if (weapon.aoeRadius > 0) {
        for (const other of this.iceBlocks) {
          if (other.id === closestIce.id || other.falling) continue;
          const d = Math.hypot(other.wx - closestIce.wx, other.wy - closestIce.wy);
          if (d <= weapon.aoeRadius) {
            this.damageIceBlock(other, dmg * 0.65);
          }
        }
        this.spawnBurst(closestIce.wx, closestIce.wy, 7, weapon.glow);
      }
    } else if (!closestIce && this.player.hitCooldown <= 0) {
      // Auto-swing weapon at Zones 2–8 interactive specialty resource nodes!
      for (const z of ZONE_DEFS) {
        if (z.id === 1 || !this.isZoneUnlocked(z.id) || z.resourceX == null || z.resourceY == null) continue;
        const st = this.zoneState.get(z.id)!;
        if (st.nodeRespawn > 0 || st.nodeHp <= 0) continue;
        const d = Math.hypot(z.resourceX - this.player.wx, z.resourceY - this.player.wy);
        if (d < weapon.range + 0.45) {
          this.player.swingPhase = 1.0;
          this.player.hitCooldown = 0.42 / weapon.swingSpeed;
          const dmg = weapon.damage * forgeMult;
          st.nodeHp -= dmg;
          st.nodeHitFlash = 0.14;
          soundManager.playIceHit();
          this.spawnBurst(z.resourceX, z.resourceY, 6, z.resourceColor ?? "#38bdf8");

          if (st.nodeHp <= 0) {
            st.nodeHp = 0;
            st.nodeRespawn = 2.2;
            soundManager.playIceShatter();
            this.spawnBurst(z.resourceX, z.resourceY, 16, z.resourceColor ?? "#facc15");
            this.spawnBurst(z.resourceX, z.resourceY, 8, "#ffffff");
            const capNow = this.getCarryCap();
            const currentHeld =
              this.player.carryingFish +
              this.player.carryingSteaks +
              this.player.carryingSoups +
              this.player.carryingZoneMat;
            const space = Math.max(0, capNow - currentHeld);
            const gain = Math.min(space > 0 ? space : 2, 2);
            if (this.player.carryingZoneMat === 0 || this.player.carryingZoneMatZone === z.id) {
              this.player.carryingZoneMatZone = z.id;
              this.player.carryingZoneMat = Math.min(capNow, this.player.carryingZoneMat + gain);
              this.addFloatingText(
                z.resourceX,
                z.resourceY,
                1.25,
                `+${gain} ${z.resourceName ?? "原料"}！`,
                z.resourceColor ?? "#0ea5e9"
              );
            } else {
              // Carrying another zone's material -> auto-deliver directly into this zone's station!
              st.inputBuffer += 2;
              this.addFloatingText(z.resourceX, z.resourceY, 1.25, `+2 直接投入${z.productName}！`, "#f59e0b");
            }
          }
          break;
        }
      }
    }

    const cap = this.getCarryCap();
    const totalCarry =
      this.player.carryingFish +
      this.player.carryingSteaks +
      this.player.carryingSoups +
      this.player.carryingZoneMat;
    if (totalCarry < cap) {
      for (let i = this.groundFish.length - 1; i >= 0; i -= 1) {
        const gf = this.groundFish[i];
        if (gf.onBelt) continue;
        const d = Math.hypot(gf.wx - this.player.wx, gf.wy - this.player.wy);
        if (d < 1.2) {
          const space =
            cap -
            (this.player.carryingFish +
              this.player.carryingSteaks +
              this.player.carryingSoups +
              this.player.carryingZoneMat);
          if (space <= 0) break;
          const take = Math.min(space, gf.value);
          this.player.carryingFish += take;
          this.groundFish.splice(i, 1);
          soundManager.playPickup();
        }
      }
    }

    const z1 = this.zoneState.get(1)!;
    if (this.player.carryingFish > 0 && Math.hypot(this.player.wx - 7.3, this.player.wy - 5.4) < 1.5) {
      this.tableRawFish += this.player.carryingFish;
      this.addFloatingText(7.5, 5.1, 1.1, `+${this.player.carryingFish} 鮮魚入桌`, "#0284c7");
      this.player.carryingFish = 0;
      soundManager.playPickup();
    }
    if (this.tableSteaks > 0 && Math.hypot(this.player.wx - 7.3, this.player.wy - 4.7) < 1.35) {
      const space =
        cap -
        (this.player.carryingFish +
          this.player.carryingSteaks +
          this.player.carryingSoups +
          this.player.carryingZoneMat);
      if (space > 0) {
        const take = Math.min(space, this.tableSteaks);
        this.tableSteaks -= take;
        this.player.carryingSteaks += take;
        soundManager.playPickup();
      }
    }
    if (this.player.carryingSteaks > 0 && Math.hypot(this.player.wx - 6.1, this.player.wy - 3.3) < 1.55) {
      z1.counterStock += this.player.carryingSteaks;
      this.addFloatingText(6.1, 2.9, 1.1, `上架 ${this.player.carryingSteaks} 魚柳！`, "#ea580c");
      this.player.carryingSteaks = 0;
      soundManager.playPickup();
    }

    for (const z of ZONE_DEFS) {
      if (!this.isZoneUnlocked(z.id)) continue;
      const st = this.zoneState.get(z.id)!;

      // Personal pickup gives 100% cash!
      if (st.cashPile > 0 && Math.hypot(this.player.wx - z.cashX, this.player.wy - z.cashY) < 1.65) {
        const amount = st.cashPile;
        st.cashPile = 0;
        this.cash += amount;
        soundManager.playCash();
        this.spawnBurst(z.cashX, z.cashY, 12, "#22c55e");
        this.addFloatingText(z.cashX, z.cashY, 1.25, `+$${amount.toLocaleString()}`, "#16a34a");
      }

      // Drop carried fish, steaks, OR this zone's harvested specialty materials into Zones 2..8 station!
      if (z.id >= 2) {
        const hasZoneMat = this.player.carryingZoneMat > 0 && this.player.carryingZoneMatZone === z.id;
        const hasAny = this.player.carryingFish > 0 || this.player.carryingSteaks > 0 || hasZoneMat;
        if (hasAny && Math.hypot(this.player.wx - z.stationX, this.player.wy - z.stationY) < 1.7) {
          const added =
            this.player.carryingFish +
            this.player.carryingSteaks +
            (hasZoneMat ? this.player.carryingZoneMat : 0);
          st.inputBuffer += added;
          this.player.carryingFish = 0;
          this.player.carryingSteaks = 0;
          if (hasZoneMat) this.player.carryingZoneMat = 0;
          // Active hands-on crafting tip bonus!
          const tip = Math.max(5, Math.round(this.getZoneUnitPrice(z) * 0.35 * added));
          this.cash += tip;
          soundManager.playCash();
          this.spawnBurst(z.stationX, z.stationY, 10, "#facc15");
          this.addFloatingText(
            z.stationX,
            z.stationY,
            1.25,
            `+${added} 投入${z.productName} (+$${tip.toLocaleString()} 獎金)`,
            "#f59e0b"
          );
        }
      }
    }
  }

  private damageIceBlock(block: IceBlock, dmg: number) {
    block.hp -= dmg;
    block.hitFlash = 0.14;
    this.spawnBurst(block.wx, block.wy, 5, "#e0f2fe");

    if (block.hp <= 0) {
      soundManager.playIceShatter();
      this.spawnBurst(block.wx, block.wy, block.size === "giant" ? 18 : 10, "#bae6fd");
      this.spawnBurst(block.wx, block.wy, 6, "#ffffff");

      const count = block.size === "giant" ? 3 : block.size === "medium" ? 2 : 1;
      for (let i = 0; i < count; i += 1) {
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.5;
        this.groundFish.push({
          id: this.nextId++,
          wx: Math.min(3.9, Math.max(1.3, block.wx + Math.cos(angle) * 0.35)),
          wy: Math.min(8.2, Math.max(1.8, block.wy + Math.sin(angle) * 0.35)),
          size: block.size,
          value: 1,
          age: 0,
        });
      }
      const idx = this.iceBlocks.findIndex((b) => b.id === block.id);
      if (idx !== -1) this.iceBlocks.splice(idx, 1);
    }
  }

  private updateIceRiver(dt: number) {
    const hasDam = this.unlocked.has("dam");
    const maxIce = hasDam ? 13 : 9;

    this.iceSpawnTimer -= dt;
    if (this.iceSpawnTimer <= 0 && this.iceBlocks.length < maxIce) {
      this.iceSpawnTimer = hasDam ? 1.5 : 1.85;
      const roll = Math.random();
      const giantChance = this.weaponLevel >= 2 || hasDam ? 0.28 : 0.12;
      const size: IceSize = roll < giantChance ? "giant" : roll < 0.62 ? "medium" : "small";
      const wx = 1.65 + Math.random() * 1.75;
      this.iceBlocks.push(this.createIceBlock(wx, 0.8, size));
    }

    for (let i = this.iceBlocks.length - 1; i >= 0; i -= 1) {
      const b = this.iceBlocks[i];
      if (b.hitFlash > 0) b.hitFlash -= dt;
      b.wobble += dt * 2.4;

      if (b.falling) {
        b.fallProgress += dt * 1.9;
        b.wy += dt * 1.6;
        if (b.fallProgress >= 1) {
          this.spawnBurst(b.wx, 9.2, 8, "#e0f2fe");
          this.iceBlocks.splice(i, 1);
        }
        continue;
      }

      const flowSpeed = b.size === "giant" ? 0.65 : b.size === "medium" ? 0.9 : 1.08;
      let blocked = false;
      const damLimit = b.size === "giant" ? 7.85 : 8.25;

      if (hasDam && b.wy >= damLimit) {
        blocked = true;
      } else if (hasDam) {
        for (const other of this.iceBlocks) {
          if (other.id === b.id || other.falling) continue;
          if (other.wy > b.wy && other.wy - b.wy < 0.95 && Math.abs(other.wx - b.wx) < 0.95) {
            blocked = true;
            break;
          }
        }
      }

      if (!blocked) b.wy += flowSpeed * dt;
      if (!hasDam && b.wy >= 8.95) b.falling = true;
    }
  }

  private updateGroundFishAndBelts(dt: number) {
    const hasConveyor = this.unlocked.has("conveyor");

    for (let i = this.groundFish.length - 1; i >= 0; i -= 1) {
      const gf = this.groundFish[i];
      gf.age += dt;

      if (hasConveyor) {
        if (!gf.onBelt && gf.wx >= 3.3 && gf.wy >= 4.0 && gf.wy <= 7.8) {
          gf.onBelt = true;
          gf.beltT = 0;
        }
        if (gf.onBelt) {
          gf.beltT = (gf.beltT ?? 0) + dt * 0.55;
          const t = Math.min(1, gf.beltT);
          const p0 = { x: 4.3, y: 6.1 };
          const p1 = { x: 6.1, y: 7.0 };
          const p2 = { x: 7.4, y: 5.6 };
          gf.wx = (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * p1.x + t * t * p2.x;
          gf.wy = (1 - t) * (1 - t) * p0.y + 2 * (1 - t) * t * p1.y + t * t * p2.y;
          if (t >= 1) {
            this.tableRawFish += gf.value;
            this.groundFish.splice(i, 1);
            continue;
          }
        }
      }

      if (!gf.onBelt && gf.age > 35) this.groundFish.splice(i, 1);
    }

    if (hasConveyor) {
      if (this.tableSteaks > 0 && this.beltSteaks.length < 6) {
        const lastT = this.beltSteaks.length > 0 ? this.beltSteaks[this.beltSteaks.length - 1].t : 1;
        if (lastT > 0.24) {
          this.tableSteaks -= 1;
          this.beltSteaks.push({ id: this.nextId++, t: 0 });
        }
      }
      const z1 = this.zoneState.get(1)!;
      for (let i = this.beltSteaks.length - 1; i >= 0; i -= 1) {
        const bs = this.beltSteaks[i];
        bs.t += dt * 0.6;
        if (bs.t >= 1) {
          z1.counterStock += 1;
          this.beltSteaks.splice(i, 1);
        }
      }
    }
  }

  private updateWorkers(dt: number) {
    const hasConveyor = this.unlocked.has("conveyor");
    const crewMult = 1 + this.shopLevels.workerCrew * 0.15;
    for (const w of this.workers) {
      if (w.hitCooldown > 0) w.hitCooldown -= dt;
      if (w.swingPhase > 0) w.swingPhase = Math.max(0, w.swingPhase - dt * 5);

      if (w.carrying >= 3) w.state = "deliver";
      else if (w.carrying === 0) w.state = "hunt";

      if (w.state === "deliver") {
        const tx = hasConveyor ? 4.4 : 7.1;
        const ty = hasConveyor ? 6.1 : 5.5;
        const dx = tx - w.wx;
        const dy = ty - w.wy;
        const dist = Math.hypot(dx, dy);
        if (dist < 0.45) {
          if (hasConveyor) {
            for (let k = 0; k < w.carrying; k += 1) {
              this.groundFish.push({
                id: this.nextId++,
                wx: 4.3,
                wy: 6.1,
                size: "medium",
                value: 1,
                age: 0,
                onBelt: true,
                beltT: 0,
              });
            }
          } else {
            this.tableRawFish += w.carrying;
          }
          w.carrying = 0;
          w.state = "hunt";
        } else {
          w.wx += (dx / dist) * 2.5 * Math.min(1.8, crewMult) * dt;
          w.wy += (dy / dist) * 2.5 * Math.min(1.8, crewMult) * dt;
        }
        continue;
      }

      let looseTarget: GroundFish | null = null;
      let looseDist = 99;
      for (const gf of this.groundFish) {
        if (gf.onBelt) continue;
        const d = Math.hypot(gf.wx - w.wx, gf.wy - w.wy);
        if (d < looseDist) {
          looseDist = d;
          looseTarget = gf;
        }
      }

      if (looseTarget && looseDist < 2.2) {
        if (looseDist < 0.45) {
          w.carrying += looseTarget.value;
          const idx = this.groundFish.findIndex((g) => g.id === looseTarget!.id);
          if (idx !== -1) this.groundFish.splice(idx, 1);
        } else {
          w.wx += ((looseTarget.wx - w.wx) / looseDist) * 2.4 * Math.min(1.8, crewMult) * dt;
          w.wy += ((looseTarget.wy - w.wy) / looseDist) * 2.4 * Math.min(1.8, crewMult) * dt;
        }
        continue;
      }

      let target: IceBlock | null = null;
      let bestD = 99;
      for (const b of this.iceBlocks) {
        if (b.falling) continue;
        const d = Math.hypot(b.wx - w.wx, b.wy - w.wy);
        if (d < bestD) {
          bestD = d;
          target = b;
        }
      }

      if (target) {
        if (bestD < 1.05) {
          if (w.hitCooldown <= 0) {
            w.swingPhase = 1;
            w.hitCooldown = Math.max(0.28, 0.72 / crewMult);
            this.damageIceBlock(target, 1.25 * crewMult);
          }
        } else {
          w.wx += ((target.wx - w.wx) / bestD) * 2.35 * Math.min(1.8, crewMult) * dt;
          w.wy += ((target.wy - w.wy) / bestD) * 2.35 * Math.min(1.8, crewMult) * dt;
        }
      } else {
        const dx = w.homeX - w.wx;
        const dy = w.homeY - w.wy;
        const d = Math.hypot(dx, dy);
        if (d > 0.3) {
          w.wx += (dx / d) * 1.9 * dt;
          w.wy += (dy / d) * 1.9 * dt;
        }
      }
    }
  }

  private updateZone1CuttingAndServing(dt: number) {
    const z1Def = getZoneDef(1);
    const z1 = this.zoneState.get(1)!;
    const chopDuration = this.unlocked.has("speedCap") ? 0.55 : 1.0;

    if (this.tableRawFish > 0 && this.tableSteaks < 16) {
      this.chopProgress += dt;
      this.chefChopAnim += dt * 14;
      if (this.chopProgress >= chopDuration) {
        this.chopProgress = 0;
        this.tableRawFish -= 1;
        this.tableSteaks += 1;
        this.spawnBurst(7.6, 5.1, 3, "#fb923c");
      }
    } else {
      this.chopProgress = 0;
    }

    const cap = this.getZoneCashCap(z1Def);
    z1.serveTimer += dt;
    const serveInterval = this.unlocked.has("conveyor") ? 0.85 : 1.05;
    if (z1.counterStock > 0 && z1.cashPile < cap && z1.serveTimer >= serveInterval) {
      z1.serveTimer = 0;
      z1.counterStock -= 1;
      const price = this.getZoneUnitPrice(z1Def);
      z1.cashPile = Math.min(cap, z1.cashPile + price);
      this.spawnBurst(5.4, 3.0, 4, "#22c55e");
      const v = this.villagers.find((x) => x.zone === 1 && x.happyTimer <= 0);
      if (v) v.happyTimer = 1.1;
    }

    for (const v of this.villagers) {
      if (v.happyTimer > 0) v.happyTimer -= dt;
      if (v.zone === 1 && v.slot < 3 && z1.counterStock === 0) {
        v.angry = Math.min(1, v.angry + dt * 0.08);
      } else {
        v.angry = Math.max(0, v.angry - dt * 0.35);
      }
    }
  }

  private updateZones2To8(dt: number) {
    for (const z of ZONE_DEFS) {
      if (z.id === 1 || !this.isZoneUnlocked(z.id)) continue;
      const st = this.zoneState.get(z.id)!;
      if (st.nodeHitFlash > 0) st.nodeHitFlash = Math.max(0, st.nodeHitFlash - dt);
      if (st.nodeRespawn > 0) {
        st.nodeRespawn -= dt;
        if (st.nodeRespawn <= 0) {
          st.nodeRespawn = 0;
          st.nodeHp = st.nodeMaxHp;
          if (z.resourceX != null && z.resourceY != null) {
            this.spawnBurst(z.resourceX, z.resourceY, 6, z.resourceColor ?? "#38bdf8");
          }
        }
      }
      const hasAuto = z.autoUpgrade ? this.unlocked.has(z.autoUpgrade) : false;
      const hasMega = z.megaUpgrade ? this.unlocked.has(z.megaUpgrade) : false;

      // No free magic trickle before hiring Auto-Chef! Players deliver fish/steaks manually OR hire Auto-Chef.
      if (hasAuto) {
        st.autoTimer += dt;
        const supplyInterval = hasMega ? 1.65 : 2.4;
        if (st.autoTimer >= supplyInterval && st.inputBuffer < 8) {
          st.autoTimer = 0;
          st.inputBuffer += 1;
        }
      }

      const cookDuration = hasMega ? 0.95 : 1.55;
      if (st.inputBuffer > 0 && st.counterStock < 10) {
        st.cookProgress += dt;
        if (this.particles.length < 130 && Math.random() < dt * 3.8) {
          const pColor =
            z.stationKind === "smokehouse"
              ? "rgba(226,232,240,0.75)"
              : hasMega
                ? "rgba(253,224,71,0.75)"
                : "rgba(255,255,255,0.7)";
          this.particles.push({
            wx: z.stationX + (Math.random() - 0.5) * 0.45,
            wy: z.stationY + (Math.random() - 0.5) * 0.45,
            wz: 1.0,
            vx: (Math.random() - 0.5) * 0.25,
            vy: (Math.random() - 0.5) * 0.25,
            vz: 1.35,
            life: 0.85,
            maxLife: 0.85,
            size: 5,
            color: pColor,
          });
        }
        if (st.cookProgress >= cookDuration) {
          st.cookProgress = 0;
          st.inputBuffer -= 1;
          st.counterStock += 1;
        }
      } else {
        st.cookProgress = 0;
      }

      const cap = this.getZoneCashCap(z);
      st.serveTimer += dt;
      if (st.counterStock > 0 && st.cashPile < cap && st.serveTimer >= 1.25) {
        st.serveTimer = 0;
        st.counterStock -= 1;
        const unitPrice = this.getZoneUnitPrice(z);
        st.cashPile = Math.min(cap, st.cashPile + unitPrice);
        const v = this.villagers.find((x) => x.zone === z.id && x.happyTimer <= 0);
        if (v) v.happyTimer = 1.1;
      }
    }
  }

  private updateWeaponCrate(dt: number) {
    if (this.crate) {
      if (this.crate.dropZ > 0) {
        this.crate.dropZ = Math.max(0, this.crate.dropZ - dt * 4.5);
      } else {
        this.crate.remaining -= dt;
        const d = Math.hypot(this.player.wx - this.crate.wx, this.player.wy - this.crate.wy);
        if (d < 1.15) {
          this.crate.standProgress += dt * 2.5;
          if (this.crate.standProgress >= 1) {
            this.crate.standProgress = 0;
            this.setPaused(true);
            this.callbacks.onTriggerWeaponQuiz();
            return;
          }
        } else {
          this.crate.standProgress = Math.max(0, this.crate.standProgress - dt * 2);
        }
        if (this.crate.remaining <= 0) {
          this.crate = null;
          this.crateSpawnTimer = 38 + Math.random() * 12;
        }
      }
      return;
    }

    this.crateSpawnTimer -= dt;
    if (this.crateSpawnTimer <= 0) {
      const curZone = getZoneDef(this.getCurrentZone());
      const cx = (curZone.x1 + curZone.x2) * 0.5;
      const cy = (curZone.y1 + curZone.y2) * 0.5;
      const dx = this.player.wx < cx ? 1.5 : -1.5;
      const dy = this.player.wy < cy ? 1.2 : -1.2;
      const wx = Math.max(curZone.x1 + 0.9, Math.min(curZone.x2 - 0.9, cx + dx));
      const wy = Math.max(curZone.y1 + 1.1, Math.min(curZone.y2 - 1.1, cy + dy));
      this.crate = {
        wx,
        wy,
        remaining: 28,
        maxLife: 28,
        dropZ: 3.5,
        standProgress: 0,
      };
      soundManager.playCrateDrop();
      this.addFloatingText(wx, wy, 2.2, "⚔️ 武器補給箱空降！", "#f59e0b");
    }
  }

  private getVisibleUpgrades(): UpgradeDef[] {
    return UPGRADE_DEFS.filter((u) => {
      if (this.unlocked.has(u.id)) return false;
      if (!this.isZoneUnlocked(u.zone)) return false;
      if (u.requires && !u.requires.every((req) => this.unlocked.has(req))) return false;
      return true;
    });
  }

  private updateUpgradePads(dt: number) {
    const visible = this.getVisibleUpgrades();
    let standingPad: UpgradeDef | null = null;

    for (const u of visible) {
      const d = Math.hypot(this.player.wx - u.wx, this.player.wy - u.wy);
      if (d < 0.96) {
        standingPad = u;
        break;
      }
    }

    if (!standingPad) {
      this.player.activePadId = null;
      this.player.padProgress = 0;
      return;
    }

    if (this.padCooldowns.has(standingPad.id) || this.cash < standingPad.cost) {
      this.player.activePadId = null;
      this.player.padProgress = 0;
      return;
    }

    if (this.player.activePadId !== standingPad.id) {
      this.player.activePadId = standingPad.id;
      this.player.padProgress = 0;
    }

    this.player.padProgress += dt * 2.2;
    if (this.player.padProgress >= 1) {
      this.player.padProgress = 0;
      this.setPaused(true);
      this.callbacks.onTriggerUpgradeQuiz(standingPad);
    }
  }

  private updateParticles(dt: number) {
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.wx += p.vx * dt;
      p.wy += p.vy * dt;
      p.wz = Math.max(0, p.wz + p.vz * dt);
      p.vz -= 4.5 * dt;
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i -= 1) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      ft.wz += dt * 1.15;
      if (ft.life <= 0) this.floatingTexts.splice(i, 1);
    }
  }

  private spawnBurst(wx: number, wy: number, count: number, color: string) {
    if (this.particles.length > 160) return;
    for (let i = 0; i < count; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const spd = 0.6 + Math.random() * 1.8;
      this.particles.push({
        wx,
        wy,
        wz: 0.35,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: 1.5 + Math.random() * 2.2,
        life: 0.45 + Math.random() * 0.35,
        maxLife: 0.8,
        size: 3 + Math.random() * 3.5,
        color,
      });
    }
  }

  private addFloatingText(wx: number, wy: number, wz: number, text: string, color: string) {
    this.floatingTexts.push({ wx, wy, wz, text, color, life: 1.45, maxLife: 1.45 });
  }

  private computeGuideTarget(): { wx: number; wy: number; color: string } | null {
    if (this.crate) {
      return { wx: this.crate.wx, wy: this.crate.wy, color: "#f59e0b" };
    }
    // If carrying specialty zone materials, point straight to that zone's centerpiece station!
    if (this.player.carryingZoneMat > 0) {
      const targetZ = getZoneDef(this.player.carryingZoneMatZone);
      return { wx: targetZ.stationX, wy: targetZ.stationY, color: targetZ.resourceColor ?? "#f59e0b" };
    }
    const visible = this.getVisibleUpgrades();
    const affordable = visible.find((u) => this.cash >= u.cost && !this.padCooldowns.has(u.id));
    if (affordable) {
      return { wx: affordable.wx, wy: affordable.wy, color: "#22c55e" };
    }
    // If standing inside a newly unlocked Zone 2-8 without Auto-Chef and no cash waiting, point to its harvest node!
    const curZ = getZoneDef(this.getCurrentZone());
    if (curZ.id >= 2 && curZ.resourceX != null && curZ.resourceY != null) {
      const st = this.zoneState.get(curZ.id)!;
      if (st.cashPile < this.getZoneUnitPrice(curZ) * 2 && st.nodeRespawn <= 0) {
        return { wx: curZ.resourceX, wy: curZ.resourceY, color: curZ.resourceColor ?? "#38bdf8" };
      }
    }
    let bestCash = 0;
    let bestZone: ZoneDef | null = null;
    for (const z of ZONE_DEFS) {
      if (!this.isZoneUnlocked(z.id)) continue;
      const amt = this.zoneState.get(z.id)?.cashPile ?? 0;
      if (amt > bestCash) {
        bestCash = amt;
        bestZone = z;
      }
    }
    if (bestZone && bestCash >= 20) {
      return { wx: bestZone.cashX, wy: bestZone.cashY, color: "#10b981" };
    }
    return null;
  }

  private emitHud() {
    const visible = this.getVisibleUpgrades();
    const cheapest = [...visible].sort((a, b) => a.cost - b.cost)[0];
    const nextHint = cheapest
      ? `${cheapest.shortName} ($${cheapest.cost.toLocaleString()})`
      : this.victoryReached
        ? `強化商店衝星章 ★${this.empireStars}`
        : "收集現金解鎖下一區";

    const unlockedZones: ZoneNumber[] = [];
    const zoneCashWaiting: Partial<Record<ZoneNumber, number>> = {};
    const zoneCashFull: Partial<Record<ZoneNumber, boolean>> = {};
    let totalWaitingCash = 0;
    for (const z of ZONE_DEFS) {
      if (this.isZoneUnlocked(z.id)) {
        unlockedZones.push(z.id);
        const amt = this.zoneState.get(z.id)?.cashPile ?? 0;
        if (amt > 0) {
          zoneCashWaiting[z.id] = amt;
          totalWaitingCash += amt;
          if (amt >= this.getZoneCashCap(z)) {
            zoneCashFull[z.id] = true;
          }
        }
      }
    }

    const canAffordShopItem = SHOP_ITEMS.some((item) => {
      if (item.requiresVictory && !this.victoryReached) return false;
      return this.cash >= getShopItemCost(item, this.shopLevels[item.id]);
    });

    const weapon = getWeaponTier(this.weaponLevel);
    const matZoneDef = getZoneDef(this.player.carryingZoneMatZone);
    this.callbacks.onHudUpdate({
      cash: this.cash,
      carryingFish: this.player.carryingFish,
      carryingSteaks: this.player.carryingSteaks,
      carryingSoups: this.player.carryingSoups,
      carryingZoneMat: this.player.carryingZoneMat,
      carryingZoneMatName: matZoneDef.resourceName ?? "原料",
      carryingCash: totalWaitingCash,
      carryCap: this.getCarryCap(),
      weaponLevel: this.weaponLevel,
      weaponName:
        this.shopLevels.weaponForge > 0
          ? `${weapon.shortName} +${this.shopLevels.weaponForge}`
          : weapon.shortName,
      unlockedCount: this.unlocked.size,
      totalUpgrades: UPGRADE_DEFS.length,
      unlockedZones,
      currentZone: this.getCurrentZone(),
      zoneCashWaiting,
      zoneCashFull,
      victoryReached: this.victoryReached,
      feverRemaining: Math.ceil(this.feverRemaining),
      crateActive: this.crate !== null,
      crateTimer: this.crate ? Math.ceil(this.crate.remaining) : 0,
      nextUpgradeHint: nextHint,
      correctCount: this.correctCount,
      wrongCount: this.wrongCount,
      elapsedSec: Math.floor(this.elapsedSec),
      shopLevels: { ...this.shopLevels },
      empireStars: this.empireStars,
      prestigeCount: this.prestigeCount,
      canAffordShopItem,
    });
  }

  // ==================== 2.5D ISOMETRIC RENDERING ====================

  private render() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.width / dpr;
    const h = this.canvas.height / dpr;

    const zonesRender: RenderZoneState[] = ZONE_DEFS.map((def) => {
      const st = this.zoneState.get(def.id)!;
      const cap = this.getZoneCashCap(def);
      return {
        def,
        unlocked: this.isZoneUnlocked(def.id),
        hasAuto: def.autoUpgrade ? this.unlocked.has(def.autoUpgrade) : false,
        hasMega: def.megaUpgrade ? this.unlocked.has(def.megaUpgrade) : false,
        inputBuffer: st.inputBuffer,
        counterStock: st.counterStock,
        cashPile: st.cashPile,
        cashFull: st.cashPile >= cap,
        nodeHp: st.nodeHp,
        nodeMaxHp: st.nodeMaxHp,
        nodeRespawn: st.nodeRespawn,
        nodeHitFlash: st.nodeHitFlash,
      };
    });

    const { nextCamX, nextCamY } = renderIceFactoryScene(this.ctx, w, h, {
      worldTime: this.worldTime,
      cash: this.cash,
      unlocked: this.unlocked,
      weaponLevel: this.weaponLevel,
      empireStars: this.empireStars,
      feverRemaining: this.feverRemaining,
      player: this.player,
      joystick: this.joystick,
      camX: this.camX,
      camY: this.camY,
      iceBlocks: this.iceBlocks,
      groundFish: this.groundFish,
      beltSteaks: this.beltSteaks,
      workers: this.workers,
      villagers: this.villagers,
      particles: this.particles,
      floatingTexts: this.floatingTexts,
      crate: this.crate,
      visibleUpgrades: this.getVisibleUpgrades(),
      padCooldowns: this.padCooldowns,
      tableRawFish: this.tableRawFish,
      tableSteaks: this.tableSteaks,
      chefChopAnim: this.chefChopAnim,
      zones: zonesRender,
      guideTarget: this.computeGuideTarget(),
    });
    this.camX = nextCamX;
    this.camY = nextCamY;
  }
}
