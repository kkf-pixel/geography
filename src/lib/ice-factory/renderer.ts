import { getWeaponTier } from "./config";
import type { ProductKind, UpgradeDef, UpgradeId, WeaponLevel, ZoneDef, ZoneNumber } from "./types";

export type RenderIceSize = "small" | "medium" | "giant";

export interface RenderIceBlock {
  id: number;
  wx: number;
  wy: number;
  size: RenderIceSize;
  hp: number;
  maxHp: number;
  hitFlash: number;
  falling: boolean;
  fallProgress: number;
  wobble: number;
}

export interface RenderGroundFish {
  id: number;
  wx: number;
  wy: number;
  size: RenderIceSize;
  onBelt?: boolean;
}

export interface RenderBeltSteak {
  id: number;
  t: number;
}

export interface RenderWorker {
  id: number;
  wx: number;
  wy: number;
  carrying: number;
  swingPhase: number;
}

export interface RenderVillager {
  zone: ZoneNumber;
  slot: number;
  angry: number;
  bobOffset: number;
  happyTimer: number;
}

export interface RenderParticle {
  wx: number;
  wy: number;
  wz: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

export interface RenderFloatingText {
  wx: number;
  wy: number;
  wz: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface RenderWeaponCrate {
  wx: number;
  wy: number;
  remaining: number;
  dropZ: number;
}

export interface RenderZoneState {
  def: ZoneDef;
  unlocked: boolean;
  hasAuto: boolean;
  hasMega: boolean;
  inputBuffer: number;
  counterStock: number;
  cashPile: number;
  cashFull: boolean;
  nodeHp: number;
  nodeMaxHp: number;
  nodeRespawn: number;
  nodeHitFlash: number;
}

export interface RenderSceneState {
  worldTime: number;
  cash: number;
  unlocked: Set<UpgradeId>;
  weaponLevel: WeaponLevel;
  empireStars: number;
  feverRemaining: number;
  player: {
    wx: number;
    wy: number;
    vx: number;
    vy: number;
    facing: number;
    carryingFish: number;
    carryingSteaks: number;
    carryingZoneMat: number;
    carryingZoneMatZone: ZoneNumber;
    swingPhase: number;
    walkCycle: number;
    activePadId: UpgradeId | null;
    padProgress: number;
  };
  joystick: {
    active: boolean;
    originX: number;
    originY: number;
    curX: number;
    curY: number;
  };
  camX: number;
  camY: number;
  iceBlocks: RenderIceBlock[];
  groundFish: RenderGroundFish[];
  beltSteaks: RenderBeltSteak[];
  workers: RenderWorker[];
  villagers: RenderVillager[];
  particles: RenderParticle[];
  floatingTexts: RenderFloatingText[];
  crate: RenderWeaponCrate | null;
  visibleUpgrades: UpgradeDef[];
  padCooldowns: Map<UpgradeId, number>;
  tableRawFish: number;
  tableSteaks: number;
  chefChopAnim: number;
  zones: RenderZoneState[];
  guideTarget: { wx: number; wy: number; color: string } | null;
}

const TILE_W = 92;
const TILE_H = 52;
const INK = "#222d3d";
const WOOD_INK = "#3b2214";

type IsoFn = (wx: number, wy: number, wz?: number) => { x: number; y: number };

/**
 * Rich cel-shaded 2.5D Isometric Renderer supporting all 8 themed Polar Factory zones:
 * Zone 1 Cutting Deck | Zone 2 Campfire Soup | Zone 3 Charcoal Smokehouse | Zone 4 Sushi Bar
 * Zone 5 Fish-Oil Refinery | Zone 6 Seafood Cannery | Zone 7 Aurora Dried Market | Zone 8 Grand Palace
 */
export function renderIceFactoryScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  s: RenderSceneState
): { nextCamX: number; nextCamY: number } {
  const zoom = Math.max(0.68, Math.min(1.08, Math.min(w / 840, h / 540)));

  // Smooth camera follows player cleanly across all 8 zones
  const targetCamX = (s.player.wx - s.player.wy) * (TILE_W * 0.5) - (w * 0.5) / zoom;
  const targetCamY = (s.player.wx + s.player.wy) * (TILE_H * 0.5) - (h * 0.52) / zoom;
  const camX = s.camX === 0 && s.camY === 0 ? targetCamX : s.camX + (targetCamX - s.camX) * 0.09;
  const camY = s.camX === 0 && s.camY === 0 ? targetCamY : s.camY + (targetCamY - s.camY) * 0.09;

  const iso: IsoFn = (wx: number, wy: number, wz = 0) => ({
    x: (wx - wy) * (TILE_W * 0.5) - camX,
    y: (wx + wy) * (TILE_H * 0.5) - wz * 32 - camY,
  });

  // 1. Snowfield background
  const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
  bgGrad.addColorStop(0, "#dce8f4");
  bgGrad.addColorStop(0.55, "#cfdfee");
  bgGrad.addColorStop(1, "#bdd2e6");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.scale(zoom, zoom);

  // Soft snowdrifts across the 8-zone plateau
  drawSnowDrifts(ctx, iso);

  // 2. Icy River, Waterfall & Ice Cliffs
  drawRiverAndCliffs(ctx, iso, s.worldTime);

  // 3. All 8 Zone Decks + Bridges + Work Mats
  drawAllZoneFloorsAndBridges(ctx, iso, s);

  // 4. Zone 1 Curved Steel Conveyor Belt
  if (s.unlocked.has("conveyor")) {
    drawConveyorBelt(ctx, iso, s.worldTime);
  }

  // 5. Tilted Dark Isometric Upgrade Tiles
  drawUpgradePadTiles(ctx, iso, s);

  // 6. Cash Brick Piles across all unlocked zones (+ amber "已滿!" alert when capped)
  for (const zs of s.zones) {
    if (zs.unlocked && zs.cashPile > 0) {
      const bricks = Math.min(18, Math.max(2, Math.ceil(zs.cashPile / Math.max(12, zs.def.basePrice * 0.7))));
      drawCashPileOnFloor(ctx, iso, zs.def.cashX, zs.def.cashY, bricks, zs.cashFull, s.worldTime);
    }
  }

  // 7. Depth-sorted 2.5D Cel-Shaded World Objects
  const drawables: { depth: number; draw: () => void }[] = [];

  // Perimeter Snowy Pine Trees & Boulders
  const trees: [number, number, number][] = [
    [-0.1, 2.2, 1.0],
    [-0.3, 4.8, 1.15],
    [-0.15, 7.6, 1.25],
    [0.5, 9.6, 0.95],
    [4.4, 0.0, 0.95],
    [9.4, 0.2, 1.0],
    [14.8, 0.2, 1.05],
    [20.2, 0.2, 1.0],
    [26.5, 2.0, 1.1],
    [26.8, 6.2, 1.15],
    [26.6, 11.2, 1.15],
    [26.4, 15.2, 1.05],
    [3.1, 13.8, 1.05],
    [9.4, 17.6, 1.0],
    [15.0, 17.6, 1.05],
    [20.5, 17.6, 1.0],
  ];
  for (const [tx, ty, sc] of trees) {
    drawables.push({ depth: tx + ty, draw: () => drawSnowPine(ctx, iso, tx, ty, sc) });
  }

  const rocks: [number, number, number][] = [
    [0.2, 6.2, 1.0],
    [9.2, 1.5, 0.8],
    [14.6, 1.5, 0.85],
    [20.1, 1.5, 0.8],
    [26.3, 8.6, 1.0],
  ];
  for (const [rx, ry, sc] of rocks) {
    drawables.push({ depth: rx + ry, draw: () => drawSnowBoulder(ctx, iso, rx, ry, sc) });
  }

  // Log Fences & Locked Gates across all 8 zones
  collectAllFenceDrawables(drawables, ctx, iso, s);

  // Waterfall Dam
  if (s.unlocked.has("dam")) {
    for (let x = 1.02; x <= 3.92; x += 0.32) {
      const px = x;
      drawables.push({ depth: px + 8.78, draw: () => drawLogPost(ctx, iso, px, 8.78, 1.12) });
    }
  }

  // Villager Crowds (Row 1 top edge, Row 2 bottom snow plaza!)
  collectVillagerDrawables(drawables, ctx, iso, s);

  // Counters, Distinct Stations, & Interactive Resource Nodes for every unlocked zone!
  for (const zs of s.zones) {
    if (!zs.unlocked) continue;
    const d = zs.def;
    drawables.push({
      depth: d.counterX + d.counterY,
      draw: () => drawWoodenCounter(ctx, iso, d.counterX, d.counterY, zs.counterStock, d.productKind, zs.hasMega),
    });
    if (d.id === 1) {
      drawables.push({
        depth: d.stationX + d.stationY,
        draw: () => drawCuttingTableAndChef(ctx, iso, s),
      });
    } else {
      drawables.push({
        depth: d.stationX + d.stationY,
        draw: () => drawThemedStation(ctx, iso, zs, s.worldTime),
      });
      if (d.resourceX != null && d.resourceY != null) {
        drawables.push({
          depth: d.resourceX + d.resourceY,
          draw: () => drawZoneResourceNode(ctx, iso, zs, s.worldTime),
        });
      }
    }
  }

  // Grand Empire Victory Monument in Zone 8 (with glowing Golden Empire Stars!)
  if (s.unlocked.has("grandFinish")) {
    drawables.push({
      depth: 24.4 + 12.7,
      draw: () => drawVictoryMonument(ctx, iso, 24.4, 12.7, s.worldTime, s.empireStars),
    });
  }

  // Ice Blocks
  for (const b of s.iceBlocks) {
    drawables.push({ depth: b.wx + b.wy, draw: () => drawCrystalIceBlock(ctx, iso, b) });
  }

  // Ground & Belt Fish
  for (const gf of s.groundFish) {
    drawables.push({
      depth: gf.wx + gf.wy + 0.12,
      draw: () => drawDetailedFish(ctx, iso(gf.wx, gf.wy, gf.onBelt ? 0.34 : 0.14), gf.size === "giant" ? "medium" : "small"),
    });
  }

  // Belt Steaks
  for (const bs of s.beltSteaks) {
    const sx = 7.4 + (6.2 - 7.4) * bs.t;
    const sy = 4.8 + (3.1 - 4.8) * bs.t;
    drawables.push({
      depth: sx + sy + 0.22,
      draw: () => drawProductItem(ctx, iso(sx, sy, 0.35), "steak", 1.0, false),
    });
  }

  // Ice-Breaker Workers
  for (const wk of s.workers) {
    drawables.push({ depth: wk.wx + wk.wy, draw: () => drawWorkerNPC(ctx, iso, wk) });
  }

  // Weapon Crate
  if (s.crate) {
    const c = s.crate;
    drawables.push({ depth: c.wx + c.wy + 0.18, draw: () => drawWeaponCrate(ctx, iso, c, s.worldTime) });
  }

  // Protagonist
  drawables.push({
    depth: s.player.wx + s.player.wy + 0.08,
    draw: () => drawProtagonist(ctx, iso, s),
  });

  drawables.sort((a, b) => a.depth - b.depth);
  for (const d of drawables) {
    d.draw();
  }

  // 7.5 Upgrade Pad Price Pills & Directional Guide Arrow cleanly above fences
  drawUpgradePadLabels(ctx, iso, s);
  if (s.guideTarget) {
    drawGuideArrow(ctx, iso, s.player.wx, s.player.wy, s.guideTarget, s.worldTime);
  }

  // 8. Particles & Floating Texts
  drawParticlesAndTexts(ctx, iso, s);

  ctx.restore();

  // 9. Virtual Joystick Overlay
  if (s.joystick.active) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(s.joystick.originX, s.joystick.originY, 46, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(15, 23, 42, 0.24)";
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.65)";
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(s.joystick.curX, s.joystick.curY, 21, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.restore();
  }

  return { nextCamX: camX, nextCamY: camY };
}

// ==================== TERRAIN & FLOORS ====================

function drawIsoQuad(
  ctx: CanvasRenderingContext2D,
  iso: IsoFn,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  fill: string | CanvasGradient,
  stroke?: string,
  lineWidth = 1.6,
  wz = 0
) {
  const p1 = iso(x1, y1, wz);
  const p2 = iso(x2, y1, wz);
  const p3 = iso(x2, y2, wz);
  const p4 = iso(x1, y2, wz);
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.lineTo(p3.x, p3.y);
  ctx.lineTo(p4.x, p4.y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = "round";
    ctx.stroke();
  }
}

function drawSnowDrifts(ctx: CanvasRenderingContext2D, iso: IsoFn) {
  const mounds: [number, number, number, number][] = [
    [-0.6, 5.2, 170, 75],
    [9.5, 0.0, 260, 95],
    [20.0, 0.0, 260, 95],
    [27.2, 7.5, 210, 100],
    [12.0, 17.2, 320, 105],
    [22.5, 17.2, 280, 95],
  ];
  ctx.save();
  ctx.fillStyle = "#eaf3fc";
  for (const [mx, my, rx, ry] of mounds) {
    const p = iso(mx, my);
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawRiverAndCliffs(ctx: CanvasRenderingContext2D, iso: IsoFn, worldTime: number) {
  const cliffH = 148;
  const drawCliffFace = (x1: number, y1: number, x2: number, y2: number, shade: string, rim: string) => {
    const a = iso(x1, y1);
    const b = iso(x2, y2);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(b.x, b.y + cliffH);
    ctx.lineTo(a.x, a.y + cliffH);
    ctx.closePath();
    ctx.fillStyle = shade;
    ctx.fill();
    ctx.strokeStyle = "#6c8ba8";
    ctx.lineWidth = 1.6;
    ctx.stroke();

    const midX = (a.x + b.x) * 0.5;
    const midY = (a.y + b.y) * 0.5;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(b.x, b.y + 16);
    ctx.quadraticCurveTo(midX, midY + 24, a.x, a.y + 15);
    ctx.closePath();
    ctx.fillStyle = rim;
    ctx.fill();
  };

  drawCliffFace(-0.9, 9.1, 0.85, 9.1, "#90b2d1", "#f4f9ff");
  drawCliffFace(4.15, 9.1, 4.9, 9.1, "#7da3c5", "#eef6ff");

  const pTop = iso(2.4, -0.5);
  const pBot = iso(2.4, 9.2);
  const riverGrad = ctx.createLinearGradient(pTop.x, pTop.y, pBot.x, pBot.y);
  riverGrad.addColorStop(0, "#4ea3f0");
  riverGrad.addColorStop(0.55, "#2b7de0");
  riverGrad.addColorStop(1, "#1c5fc4");
  drawIsoQuad(ctx, iso, 0.88, -0.6, 4.12, 9.1, riverGrad);
  drawIsoQuad(ctx, iso, 1.5, -0.5, 3.45, 9.0, "rgba(125, 211, 252, 0.2)");
  drawIsoQuad(ctx, iso, 0.62, -0.6, 0.96, 9.1, "#f4f9ff", "#9cb9d4", 1.5);
  drawIsoQuad(ctx, iso, 4.02, -0.6, 4.26, 9.1, "#f4f9ff", "#9cb9d4", 1.5);

  ctx.save();
  ctx.lineCap = "round";
  for (let i = 0; i < 9; i += 1) {
    const rx = 1.2 + (i % 4) * 0.78;
    const offset = ((worldTime * 1.55 + i * 1.25) % 8.6) + 0.1;
    const s1 = iso(rx, offset);
    const s2 = iso(rx, Math.min(8.95, offset + 0.95));
    ctx.strokeStyle = i % 2 === 0 ? "rgba(224, 242, 254, 0.68)" : "rgba(186, 230, 253, 0.45)";
    ctx.lineWidth = i % 2 === 0 ? 3.2 : 2.2;
    ctx.beginPath();
    ctx.moveTo(s1.x, s1.y);
    ctx.lineTo(s2.x, s2.y);
    ctx.stroke();
  }
  ctx.restore();

  const wfL = iso(0.88, 9.1);
  const wfR = iso(4.12, 9.1);
  const wfGrad = ctx.createLinearGradient(0, wfL.y, 0, wfR.y + cliffH);
  wfGrad.addColorStop(0, "#4ea4f5");
  wfGrad.addColorStop(0.55, "#2b7de0");
  wfGrad.addColorStop(1, "#7cc4fa");
  ctx.beginPath();
  ctx.moveTo(wfL.x, wfL.y);
  ctx.lineTo(wfR.x, wfR.y);
  ctx.lineTo(wfR.x, wfR.y + cliffH);
  ctx.lineTo(wfL.x, wfL.y + cliffH);
  ctx.closePath();
  ctx.fillStyle = wfGrad;
  ctx.fill();

  ctx.save();
  ctx.lineCap = "round";
  for (let i = 0; i < 11; i += 1) {
    const t = (i + 0.35) / 11;
    const x = wfL.x + (wfR.x - wfL.x) * t;
    const yTop = wfL.y + (wfR.y - wfL.y) * t;
    const anim = (worldTime * 115 + i * 31) % (cliffH - 22);
    ctx.strokeStyle = i % 2 === 0 ? "rgba(255,255,255,0.82)" : "rgba(224,242,254,0.62)";
    ctx.lineWidth = i % 3 === 0 ? 5 : 3;
    ctx.beginPath();
    ctx.moveTo(x, yTop + anim);
    ctx.lineTo(x, yTop + anim + 30);
    ctx.stroke();
  }
  ctx.restore();

  for (let i = 0; i <= 10; i += 1) {
    const t = i / 10;
    const x = wfL.x + (wfR.x - wfL.x) * t;
    const y = wfL.y + (wfR.y - wfL.y) * t;
    ctx.fillStyle = "rgba(240, 249, 255, 0.92)";
    ctx.beginPath();
    ctx.arc(x, y + 2, 6 + Math.sin(worldTime * 8 + i) * 2, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 7; i += 1) {
    const t = (i + 0.5) / 7;
    const x = wfL.x + (wfR.x - wfL.x) * t;
    const y = wfL.y + (wfR.y - wfL.y) * t + cliffH - 6;
    ctx.fillStyle = "rgba(241, 249, 255, 0.72)";
    ctx.beginPath();
    ctx.arc(x, y, 14 + Math.sin(worldTime * 5 + i * 1.4) * 4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawAllZoneFloorsAndBridges(ctx: CanvasRenderingContext2D, iso: IsoFn, s: RenderSceneState) {
  // Determine highest unlocked zone so we render the NEXT locked zone as a tempting preview!
  const highestUnlocked = Math.max(...s.zones.filter((z) => z.unlocked).map((z) => z.def.id));

  for (const zs of s.zones) {
    const d = zs.def;
    const showLockedPreview = !zs.unlocked && d.id <= highestUnlocked + 1;
    if (!zs.unlocked && !showLockedPreview) continue;

    if (zs.unlocked) {
      const pTop = iso(d.x1, d.y1);
      const pBot = iso(d.x2, d.y2);
      const grad = ctx.createLinearGradient(pTop.x, pTop.y, pBot.x, pBot.y);
      grad.addColorStop(0, d.floorTop);
      grad.addColorStop(1, d.floorBot);
      drawIsoQuad(ctx, iso, d.x1, d.y1, d.x2, d.y2, grad, "#8a5a3a", 2.2);

      // Subtle floor plank lines
      ctx.save();
      ctx.strokeStyle = "rgba(92, 50, 24, 0.13)";
      ctx.lineWidth = 1.1;
      for (let x = d.x1 + 0.75; x < d.x2 - 0.2; x += 0.8) {
        const a = iso(x, d.y1 + 0.08);
        const b = iso(x, d.y2 - 0.08);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();

      // Cash pickup green mat
      drawIsoQuad(
        ctx,
        iso,
        d.cashX - 0.48,
        d.cashY - 0.36,
        d.cashX + 0.48,
        d.cashY + 0.36,
        "rgba(34, 197, 94, 0.32)",
        "#22c55e",
        2.1
      );

      // Dark brown delivery mat with crisp white rim in front of counter
      const matY = d.row === 1 ? d.counterY + 0.56 : d.counterY - 0.56;
      drawIsoQuad(
        ctx,
        iso,
        d.counterX - 0.45,
        matY - 0.3,
        d.counterX + 0.45,
        matY + 0.3,
        "#6f5d54",
        "#f8fafc",
        1.7
      );

      // Subtle zone badge engraved in corner
      const corner = iso(d.x1 + 1.0, d.row === 1 ? d.y2 - 0.4 : d.y1 + 0.55);
      ctx.save();
      ctx.font = "bold 10px 'Noto Sans TC', system-ui, sans-serif";
      ctx.fillStyle = "rgba(59, 34, 20, 0.55)";
      ctx.textAlign = "center";
      ctx.fillText(d.shortName, corner.x, corner.y);
      ctx.restore();
    } else {
      // Snow-covered locked next zone preview
      drawIsoQuad(ctx, iso, d.x1, d.y1, d.x2, d.y2, "rgba(205, 222, 238, 0.74)", "#8ba5be", 2);
      const center = iso((d.x1 + d.x2) * 0.5, (d.y1 + d.y2) * 0.5);
      ctx.save();
      ctx.fillStyle = "rgba(30, 41, 59, 0.82)";
      ctx.beginPath();
      ctx.roundRect(center.x - 92, center.y - 18, 184, 34, 10);
      ctx.fill();
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.font = "bold 13px 'Noto Sans TC', system-ui, sans-serif";
      ctx.fillStyle = "#f8fafc";
      ctx.textAlign = "center";
      ctx.fillText(`🔒 ${d.name}`, center.x, center.y + 4);
      ctx.restore();
    }
  }

  // Wooden walkways / bridges linking Row 1 <-> Row 2 whenever a Row 2 zone is unlocked
  const bridges: [number, ZoneNumber][] = [
    [6.9, 5],
    [12.4, 6],
    [17.8, 7],
    [23.1, 8],
  ];
  for (const [bx, targetZ] of bridges) {
    if (s.zones[targetZ - 1]?.unlocked) {
      drawIsoQuad(ctx, iso, bx - 0.85, 8.2, bx + 0.85, 9.1, "#c88d59", WOOD_INK, 2);
    }
  }
}

function drawConveyorBelt(ctx: CanvasRenderingContext2D, iso: IsoFn, worldTime: number) {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const p0 = iso(4.3, 6.1);
  const p1 = iso(6.1, 7.0);
  const p2 = iso(7.4, 5.6);

  ctx.strokeStyle = "rgba(59, 34, 20, 0.28)";
  ctx.lineWidth = 30;
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y + 6);
  ctx.quadraticCurveTo(p1.x, p1.y + 6, p2.x, p2.y + 6);
  ctx.stroke();

  ctx.strokeStyle = INK;
  ctx.lineWidth = 28;
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.quadraticCurveTo(p1.x, p1.y, p2.x, p2.y);
  ctx.stroke();

  ctx.strokeStyle = "#64748b";
  ctx.lineWidth = 24;
  ctx.stroke();
  ctx.strokeStyle = "#1e293b";
  ctx.lineWidth = 18;
  ctx.stroke();
  ctx.strokeStyle = "#475569";
  ctx.lineWidth = 14;
  ctx.setLineDash([7, 11]);
  ctx.lineDashOffset = -worldTime * 48;
  ctx.stroke();

  const o0 = iso(7.4, 4.8);
  const o1 = iso(6.2, 3.1);
  ctx.setLineDash([]);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 24;
  ctx.beginPath();
  ctx.moveTo(o0.x, o0.y);
  ctx.lineTo(o1.x, o1.y);
  ctx.stroke();
  ctx.strokeStyle = "#64748b";
  ctx.lineWidth = 20;
  ctx.stroke();
  ctx.strokeStyle = "#1e293b";
  ctx.lineWidth = 15;
  ctx.stroke();
  ctx.strokeStyle = "#475569";
  ctx.lineWidth = 11;
  ctx.setLineDash([6, 10]);
  ctx.lineDashOffset = -worldTime * 46;
  ctx.stroke();
  ctx.restore();
}

function drawUpgradePadTiles(ctx: CanvasRenderingContext2D, iso: IsoFn, s: RenderSceneState) {
  const emojiMap: Record<UpgradeDef["icon"], string> = {
    fence: "🪵",
    worker: "👷",
    conveyor: "⚙️",
    speed: "⚡",
    gate: "🔒",
    soup: "🥣",
    pot: "🍲",
    smoke: "🔥",
    sushi: "🍣",
    oil: "🧴",
    can: "🥫",
    market: "🏮",
    palace: "👑",
    trophy: "🏆",
  };

  for (const u of s.visibleUpgrades) {
    const canAfford = s.cash >= u.cost;
    const cd = s.padCooldowns.get(u.id) ?? 0;
    const isCooling = cd > 0;
    const isStanding = s.player.activePadId === u.id;
    const pulse = 0.5 + 0.5 * Math.sin(s.worldTime * 5.5);
    const outerGlow = isCooling ? "#ef4444" : canAfford ? "#4ade80" : "#cbd5e1";

    drawIsoQuad(
      ctx,
      iso,
      u.wx - 0.58,
      u.wy - 0.58,
      u.wx + 0.58,
      u.wy + 0.58,
      isCooling
        ? "rgba(239, 68, 68, 0.35)"
        : canAfford
          ? `rgba(74, 222, 128, ${0.28 + pulse * 0.22})`
          : "rgba(255, 255, 255, 0.22)",
      outerGlow,
      2.4
    );
    drawIsoQuad(ctx, iso, u.wx - 0.46, u.wy - 0.46, u.wx + 0.46, u.wy + 0.46, "#273243", "#f8fafc", 1.5);

    const c = iso(u.wx, u.wy);
    ctx.save();
    if (isStanding && s.player.padProgress > 0) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, 32, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * s.player.padProgress);
      ctx.strokeStyle = "#4ade80";
      ctx.lineWidth = 6;
      ctx.stroke();
    }
    ctx.font = "17px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(emojiMap[u.icon], c.x, c.y - 4);
    ctx.restore();
  }
}

function drawUpgradePadLabels(ctx: CanvasRenderingContext2D, iso: IsoFn, s: RenderSceneState) {
  for (const u of s.visibleUpgrades) {
    const canAfford = s.cash >= u.cost;
    const cd = s.padCooldowns.get(u.id) ?? 0;
    const isCooling = cd > 0;
    const outerGlow = isCooling ? "#ef4444" : canAfford ? "#4ade80" : "#cbd5e1";

    const c = iso(u.wx, u.wy);
    const pillW = 92;
    const pillH = 30;
    const px = c.x - pillW / 2;
    const py = c.y + 10;

    ctx.save();
    ctx.fillStyle = "rgba(18, 26, 38, 0.92)";
    ctx.beginPath();
    ctx.roundRect(px, py, pillW, pillH, 8);
    ctx.fill();
    ctx.strokeStyle = outerGlow;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.font = "bold 11px 'Noto Sans TC', system-ui, sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(u.shortName, c.x, py + 12);

    ctx.font = "bold 11px 'Noto Sans TC', system-ui, sans-serif";
    ctx.fillStyle = isCooling ? "#fca5a5" : canAfford ? "#86efac" : "#cbd5e1";
    ctx.fillText(isCooling ? `冷卻 ${Math.ceil(cd)}s` : `💵 $${u.cost.toLocaleString()}`, c.x, py + 25);
    ctx.restore();
  }
}

// ==================== FENCES & PROPS ====================

function collectAllFenceDrawables(
  drawables: { depth: number; draw: () => void }[],
  ctx: CanvasRenderingContext2D,
  iso: IsoFn,
  s: RenderSceneState
) {
  for (const zs of s.zones) {
    if (!zs.unlocked) continue;
    const d = zs.def;
    const nextEastUnlocked = d.id % 4 !== 0 && s.zones[d.id]?.unlocked;
    const southPartner = d.row === 1 ? s.zones[d.id + 3] : undefined;
    const bridgeOpen = d.row === 1 ? Boolean(southPartner?.unlocked) : true;
    const bridgeCenter = d.row === 1 ? [6.9, 12.4, 17.8, 23.1][d.id - 1] : [6.9, 12.4, 17.8, 23.1][d.id - 5];

    // Top fence
    for (let x = d.x1 + 0.1; x <= d.x2 - 0.05; x += 0.36) {
      if (d.row === 1 && Math.abs(x - d.counterX) < 1.05) continue;
      if (d.row === 2 && Math.abs(x - bridgeCenter) < 0.92) continue;
      const px = x;
      drawables.push({ depth: px + d.y1, draw: () => drawLogPost(ctx, iso, px, d.y1, 0.92) });
    }

    // Bottom fence
    for (let x = d.x1 + 0.1; x <= d.x2 - 0.05; x += 0.36) {
      if (d.row === 1 && bridgeOpen && Math.abs(x - bridgeCenter) < 0.92) continue;
      if (d.row === 2 && Math.abs(x - d.counterX) < 1.05) continue;
      const px = x;
      drawables.push({ depth: px + d.y2, draw: () => drawLogPost(ctx, iso, px, d.y2, 0.92) });
    }

    // Right (east) fence / gate
    const gateMidY = d.row === 1 ? 4.65 : 12.0;
    for (let y = d.y1 + 0.35; y <= d.y2 - 0.25; y += 0.36) {
      if (Math.abs(y - gateMidY) < 0.92 && d.id % 4 !== 0) {
        if (!nextEastUnlocked && Math.abs(y - gateMidY) < 0.22) {
          drawables.push({ depth: d.x2 + gateMidY, draw: () => drawLockedGate(ctx, iso, d.x2, gateMidY) });
        }
        continue;
      }
      const py = y;
      drawables.push({ depth: d.x2 + py, draw: () => drawLogPost(ctx, iso, d.x2, py, 0.96) });
    }

    // Left (west) fence for Row 2 Zone 5 only (Zone 1 west edge is open to icy river)
    if (d.id === 5) {
      for (let y = d.y1 + 0.35; y <= d.y2 - 0.25; y += 0.36) {
        const py = y;
        drawables.push({ depth: d.x1 + py, draw: () => drawLogPost(ctx, iso, d.x1, py, 0.92) });
      }
    }
  }
}

function drawLogPost(ctx: CanvasRenderingContext2D, iso: IsoFn, wx: number, wy: number, hScale: number) {
  const p = iso(wx, wy);
  const h = 28 * hScale;
  const r = 7.2;

  ctx.fillStyle = "rgba(59, 34, 20, 0.24)";
  ctx.beginPath();
  ctx.ellipse(p.x + 3, p.y + 3, r + 2, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();

  const grad = ctx.createLinearGradient(p.x - r, p.y, p.x + r, p.y);
  grad.addColorStop(0, "#c87941");
  grad.addColorStop(0.5, "#a65928");
  grad.addColorStop(1, "#7b3d17");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(p.x - r, p.y - h, r * 2, h + 4, 4);
  ctx.fill();
  ctx.strokeStyle = WOOD_INK;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.fillStyle = "#f1c496";
  ctx.beginPath();
  ctx.ellipse(p.x, p.y - h + 2, r, 4.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = WOOD_INK;
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

function drawLockedGate(ctx: CanvasRenderingContext2D, iso: IsoFn, wx: number, wy: number) {
  const a = iso(wx, wy - 0.8);
  const b = iso(wx, wy + 0.8);
  const midX = (a.x + b.x) * 0.5;
  const midY = (a.y + b.y) * 0.5;

  ctx.save();
  ctx.fillStyle = "#b0622d";
  ctx.strokeStyle = WOOD_INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y - 34);
  ctx.quadraticCurveTo(midX, midY - 46, b.x, b.y - 34);
  ctx.lineTo(b.x, b.y + 2);
  ctx.lineTo(a.x, a.y + 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = "#475569";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(midX, midY - 26, 9, Math.PI, 0);
  ctx.stroke();
  ctx.fillStyle = "#94a3b8";
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(midX - 12, midY - 24, 24, 20, 5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#1e293b";
  ctx.beginPath();
  ctx.arc(midX, midY - 15, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawSnowPine(ctx: CanvasRenderingContext2D, iso: IsoFn, wx: number, wy: number, sc: number) {
  const p = iso(wx, wy);
  ctx.fillStyle = "rgba(44, 72, 104, 0.2)";
  ctx.beginPath();
  ctx.ellipse(p.x + 5 * sc, p.y + 4 * sc, 30 * sc, 15 * sc, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#7c4727";
  ctx.strokeStyle = WOOD_INK;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.roundRect(p.x - 5 * sc, p.y - 14 * sc, 10 * sc, 18 * sc, 3);
  ctx.fill();
  ctx.stroke();

  const tiers = [
    { base: -10, w: 30, h: 30, pine: "#5d849e", snow: "#dcebf8" },
    { base: -28, w: 24, h: 27, pine: "#7097b0", snow: "#eaf3fc" },
    { base: -45, w: 17, h: 24, pine: "#84abc2", snow: "#f6fbff" },
  ];
  for (const t of tiers) {
    const by = p.y + t.base * sc;
    const tw = t.w * sc;
    const th = t.h * sc;
    ctx.fillStyle = t.pine;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(p.x, by - th);
    ctx.lineTo(p.x - tw, by);
    ctx.quadraticCurveTo(p.x - tw * 0.45, by + 6 * sc, p.x, by + 2 * sc);
    ctx.quadraticCurveTo(p.x + tw * 0.45, by + 6 * sc, p.x + tw, by);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = t.snow;
    ctx.beginPath();
    ctx.moveTo(p.x, by - th);
    ctx.lineTo(p.x - tw * 0.72, by - th * 0.34);
    ctx.quadraticCurveTo(p.x - tw * 0.28, by - th * 0.12, p.x, by - th * 0.32);
    ctx.quadraticCurveTo(p.x + tw * 0.28, by - th * 0.1, p.x + tw * 0.72, by - th * 0.34);
    ctx.closePath();
    ctx.fill();
  }
}

function drawSnowBoulder(ctx: CanvasRenderingContext2D, iso: IsoFn, wx: number, wy: number, sc: number) {
  const p = iso(wx, wy);
  ctx.fillStyle = "rgba(44, 72, 104, 0.16)";
  ctx.beginPath();
  ctx.ellipse(p.x + 2, p.y + 3, 18 * sc, 9 * sc, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#b8cde0";
  ctx.strokeStyle = "#4c6782";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y - 4 * sc, 15 * sc, 11 * sc, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#f4f9ff";
  ctx.beginPath();
  ctx.ellipse(p.x - 2 * sc, p.y - 8 * sc, 11 * sc, 6 * sc, -0.15, 0, Math.PI * 2);
  ctx.fill();
}

// ==================== VILLAGERS & 8 DISTINCT STATIONS ====================

function collectVillagerDrawables(
  drawables: { depth: number; draw: () => void }[],
  ctx: CanvasRenderingContext2D,
  iso: IsoFn,
  s: RenderSceneState
) {
  for (const v of s.villagers) {
    const zs = s.zones[v.zone - 1];
    if (!zs || !zs.unlocked) continue;
    const d = zs.def;
    const cols = 6;
    const col = v.slot % cols;
    const row = Math.floor(v.slot / cols);
    const wx = d.counterX - 1.15 + col * 0.44 + (row % 2) * 0.16;
    const wy = d.row === 1 ? 1.75 - row * 0.42 : 15.35 + row * 0.42;
    drawables.push({
      depth: wx + wy,
      draw: () => drawCartoonVillager(ctx, iso, wx, wy, v, d, s.worldTime),
    });
  }
}

function drawCartoonVillager(
  ctx: CanvasRenderingContext2D,
  iso: IsoFn,
  wx: number,
  wy: number,
  v: RenderVillager,
  zDef: ZoneDef,
  worldTime: number
) {
  const bob = Math.sin(worldTime * 4.5 + v.bobOffset) * 2.1 + (v.happyTimer > 0 ? 7 : 0);
  const p = iso(wx, wy);

  ctx.fillStyle = "rgba(25, 38, 56, 0.24)";
  ctx.beginPath();
  ctx.ellipse(p.x, p.y + 3, 9.5, 5.2, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#4b3222";
  ctx.fillRect(p.x - 5.5, p.y - 4 - bob * 0.4, 4, 5);
  ctx.fillRect(p.x + 1.5, p.y - 4 - bob * 0.4, 4, 5);

  ctx.fillStyle = zDef.villagerCoat;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(p.x - 9, p.y - 22 - bob, 18, 19, 6);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = zDef.villagerCoatDark;
  ctx.beginPath();
  ctx.roundRect(p.x + 2, p.y - 21 - bob, 6, 17, 4);
  ctx.fill();

  ctx.fillStyle = "#f8fafc";
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(p.x, p.y - 25 - bob, 8.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#fcd5a5";
  ctx.beginPath();
  ctx.arc(p.x, p.y - 24 - bob, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.fillRect(p.x - 2.4, p.y - 25 - bob, 1.6, 2);
  ctx.fillRect(p.x + 0.9, p.y - 25 - bob, 1.6, 2);

  if (v.slot === 1 || v.slot === 4) {
    const bx = p.x;
    const by = p.y - 46 - bob;
    ctx.save();
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(bx, by, 12.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (v.angry > 0.72 && v.slot === 1) {
      ctx.fillStyle = "#f97316";
      ctx.beginPath();
      ctx.arc(bx, by, 9, 0, Math.PI * 2);
      ctx.fill();
    } else {
      drawProductItem(ctx, { x: bx, y: by + 1 }, zDef.productKind, 0.85, false);
    }
    ctx.restore();
  }
}

function drawWoodenCounter(
  ctx: CanvasRenderingContext2D,
  iso: IsoFn,
  wx: number,
  wy: number,
  stock: number,
  kind: ProductKind,
  mega: boolean
) {
  drawIsoQuad(ctx, iso, wx - 0.92, wy - 0.34, wx + 0.92, wy + 0.34, "rgba(59,34,20,0.25)");
  drawIsoQuad(ctx, iso, wx - 0.92, wy - 0.34, wx + 0.92, wy + 0.34, "#cf8845", WOOD_INK, 2, 0.32);

  const p = iso(wx, wy, 0.42);
  const shown = Math.min(8, stock);
  for (let i = 0; i < shown; i += 1) {
    const col = i % 4;
    const row = Math.floor(i / 4);
    drawProductItem(ctx, { x: p.x - 24 + col * 16, y: p.y - row * 8 }, kind, 0.88, mega);
  }
}

function drawCuttingTableAndChef(ctx: CanvasRenderingContext2D, iso: IsoFn, s: RenderSceneState) {
  drawIsoQuad(ctx, iso, 6.95, 4.82, 8.22, 5.78, "rgba(59,34,20,0.25)");
  drawIsoQuad(ctx, iso, 6.95, 4.82, 8.22, 5.78, "#dc9854", WOOD_INK, 2, 0.36);

  const tp = iso(7.55, 5.3, 0.45);
  if (s.tableRawFish > 0) drawDetailedFish(ctx, tp, "small");

  const shown = Math.min(9, s.tableSteaks);
  for (let i = 0; i < shown; i += 1) {
    drawProductItem(ctx, iso(7.35, 4.72, 0.36 + i * 0.12), "steak", 0.95, false);
  }

  const chef = iso(8.25, 4.95);
  const chopAngle = s.tableRawFish > 0 ? Math.sin(s.chefChopAnim) * 0.85 : 0;
  ctx.fillStyle = "rgba(25,38,56,0.22)";
  ctx.beginPath();
  ctx.ellipse(chef.x, chef.y + 4, 13, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f1f5f9";
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(chef.x - 11, chef.y - 30, 22, 26, 7);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#fcd5a5";
  ctx.beginPath();
  ctx.arc(chef.x, chef.y - 35, 9.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(chef.x, chef.y - 31, 6.5, 0.1, Math.PI - 0.1);
  ctx.fill();
  ctx.stroke();

  ctx.save();
  ctx.translate(chef.x - 10, chef.y - 20);
  ctx.rotate(-0.55 + chopAngle);
  ctx.fillStyle = "#e2e8f0";
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.roundRect(-20, -6, 20, 10, 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#78350f";
  ctx.fillRect(0, -3, 8, 5);
  ctx.restore();
}

/**
 * Hand-crafted cel-shaded 2.5D centerpiece station for Zones 2..8!
 */
function drawThemedStation(ctx: CanvasRenderingContext2D, iso: IsoFn, zs: RenderZoneState, worldTime: number) {
  const d = zs.def;
  const p = iso(d.stationX, d.stationY);
  const mega = zs.hasMega;

  ctx.save();
  if (d.stationKind === "campfire") {
    // Zone 2: Stone-ring campfire + bubbling fish soup cauldron
    const r = mega ? 30 : 24;
    for (let i = 0; i < 10; i += 1) {
      const a = (Math.PI * 2 * i) / 10;
      ctx.fillStyle = i % 2 === 0 ? "#94a3b8" : "#64748b";
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(p.x + Math.cos(a) * (r + 5), p.y + 4 + Math.sin(a) * (r * 0.52 + 3), 7, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    const fl = Math.sin(worldTime * 17) * 4;
    ctx.fillStyle = "#ea580c";
    ctx.beginPath();
    ctx.moveTo(p.x - 19, p.y + 5);
    ctx.lineTo(p.x - 4, p.y - 16 - fl);
    ctx.lineTo(p.x + 10, p.y + 5);
    ctx.fill();
    ctx.fillStyle = "#facc15";
    ctx.beginPath();
    ctx.moveTo(p.x - 8, p.y + 6);
    ctx.lineTo(p.x + 6, p.y - 12 + fl);
    ctx.lineTo(p.x + 19, p.y + 6);
    ctx.fill();

    ctx.fillStyle = mega ? "#92400e" : "#334155";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(p.x, p.y - 16, r, 0, Math.PI);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = mega ? "#d97706" : "#475569";
    ctx.beginPath();
    ctx.ellipse(p.x, p.y - 16, r, r * 0.54, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = mega ? "#fde047" : "#d9e89b";
    ctx.beginPath();
    ctx.ellipse(p.x, p.y - 16, r - 5, (r - 5) * 0.46, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (d.stationKind === "smokehouse") {
    // Zone 3: Red-Brick Charcoal Smokehouse + Chimney + Glowing Ember Door
    ctx.fillStyle = "#991b1b";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(p.x - 28, p.y - 44, 56, 46, 8);
    ctx.fill();
    ctx.stroke();
    // Pitched snowy roof
    ctx.fillStyle = "#e2e8f0";
    ctx.beginPath();
    ctx.moveTo(p.x - 34, p.y - 40);
    ctx.lineTo(p.x, p.y - 62);
    ctx.lineTo(p.x + 34, p.y - 40);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Chimney
    ctx.fillStyle = "#7f1d1d";
    ctx.fillRect(p.x + 10, p.y - 72, 13, 24);
    ctx.strokeRect(p.x + 10, p.y - 72, 13, 24);
    // Glowing oven grate
    ctx.fillStyle = mega ? "#facc15" : "#f97316";
    ctx.beginPath();
    ctx.roundRect(p.x - 14, p.y - 22, 28, 18, 6);
    ctx.fill();
    ctx.stroke();
  } else if (d.stationKind === "sushibar") {
    // Zone 4: Bamboo-Trimmed Arctic Sushi Bar + Colorful Maki Platters
    drawIsoQuad(ctx, iso, d.stationX - 0.85, d.stationY - 0.55, d.stationX + 0.85, d.stationY + 0.55, "#fef3c7", WOOD_INK, 2, 0.35);
    ctx.fillStyle = "#0f766e";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(p.x - 32, p.y - 54, 64, 14, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#92400e";
    ctx.fillRect(p.x - 28, p.y - 40, 5, 28);
    ctx.fillRect(p.x + 23, p.y - 40, 5, 28);
    drawProductItem(ctx, { x: p.x - 10, y: p.y - 16 }, "sushi", 1.15, mega);
    drawProductItem(ctx, { x: p.x + 12, y: p.y - 12 }, "sushi", 1.15, mega);
  } else if (d.stationKind === "refinery") {
    // Zone 5: Gleaming Copper Fish-Oil Refinery Vat + Gauge
    ctx.fillStyle = mega ? "#eab308" : "#d97706";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(p.x - 24, p.y - 52, 48, 52, 14);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#fde68a";
    ctx.beginPath();
    ctx.ellipse(p.x, p.y - 50, 22, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Pressure dial
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(p.x, p.y - 26, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = "#dc2626";
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - 26);
    ctx.lineTo(p.x + Math.cos(worldTime * 3) * 6, p.y - 26 + Math.sin(worldTime * 3) * 6);
    ctx.stroke();
  } else if (d.stationKind === "cannery") {
    // Zone 6: Industrial Steel Seafood Canning Press
    ctx.fillStyle = "#475569";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(p.x - 30, p.y - 44, 60, 44, 6);
    ctx.fill();
    ctx.stroke();
    // Pressing piston animation
    const pressY = Math.abs(Math.sin(worldTime * 5)) * 8;
    ctx.fillStyle = mega ? "#f59e0b" : "#38bdf8";
    ctx.fillRect(p.x - 16, p.y - 36 + pressY, 32, 14);
    ctx.strokeRect(p.x - 16, p.y - 36 + pressY, 32, 14);
    drawProductItem(ctx, { x: p.x - 12, y: p.y - 8 }, "can", 1.0, mega);
    drawProductItem(ctx, { x: p.x + 12, y: p.y - 8 }, "can", 1.0, mega);
  } else if (d.stationKind === "market") {
    // Zone 7: Aurora Dried-Seafood Timber Rack + Glowing Red-Gold Lanterns
    ctx.strokeStyle = WOOD_INK;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(p.x - 30, p.y + 4);
    ctx.lineTo(p.x - 30, p.y - 50);
    ctx.lineTo(p.x + 30, p.y - 50);
    ctx.lineTo(p.x + 30, p.y + 4);
    ctx.stroke();
    // Festive awning
    ctx.fillStyle = "#be185d";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(p.x - 36, p.y - 58, 72, 14, 5);
    ctx.fill();
    ctx.stroke();
    // Glowing hanging lanterns
    for (const lx of [p.x - 20, p.x, p.x + 20]) {
      ctx.fillStyle = mega ? "#fde047" : "#ef4444";
      ctx.beginPath();
      ctx.arc(lx, p.y - 36, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  } else if (d.stationKind === "palace") {
    // Zone 8: Royal Polar Crystal Seafood Palace Banquet Hall
    ctx.fillStyle = mega ? "#facc15" : "#38bdf8";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(p.x - 36, p.y - 36);
    ctx.lineTo(p.x, p.y - 68);
    ctx.lineTo(p.x + 36, p.y - 36);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#1e3a8a";
    ctx.beginPath();
    ctx.roundRect(p.x - 32, p.y - 38, 64, 38, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#fde047";
    ctx.font = "22px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("👑", p.x, p.y - 12);
  }

  // Station caption pill
  ctx.fillStyle = "rgba(18, 26, 38, 0.84)";
  ctx.beginPath();
  ctx.roundRect(p.x - 52, p.y + 16, 104, 20, 6);
  ctx.fill();
  ctx.font = "bold 11px 'Noto Sans TC', system-ui, sans-serif";
  ctx.fillStyle = mega ? "#fde047" : "#f1f5f9";
  ctx.textAlign = "center";
  ctx.fillText(mega ? `★ ${d.productName}` : d.productName, p.x, p.y + 30);
  ctx.restore();
}

function drawZoneResourceNode(ctx: CanvasRenderingContext2D, iso: IsoFn, zs: RenderZoneState, worldTime: number) {
  const d = zs.def;
  if (d.resourceX == null || d.resourceY == null) return;
  const p = iso(d.resourceX, d.resourceY);
  const col = d.resourceColor ?? "#38bdf8";
  const core = d.resourceCoreColor ?? "#0369a1";

  ctx.save();
  // Respawning state: faint dashed circle + regenerate ring
  if (zs.nodeRespawn > 0) {
    const prog = Math.max(0, 1 - zs.nodeRespawn / 2.2);
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 2, 22, 12, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = col;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(p.x, p.y - 6, 14, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog);
    ctx.stroke();
    ctx.restore();
    return;
  }

  const pulse = 0.5 + 0.5 * Math.sin(worldTime * 4.5 + d.id);
  const flash = zs.nodeHitFlash > 0;

  // Glowing ground ring showing it's breakable!
  ctx.fillStyle = `${col}33`;
  ctx.strokeStyle = col;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y + 4, 28 + pulse * 3, 15 + pulse * 1.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Cel-shaded 3-shard faceted crystal/resource cluster!
  const drawShard = (ox: number, oy: number, w: number, h: number, fill: string) => {
    ctx.fillStyle = flash ? "#ffffff" : fill;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(p.x + ox, p.y + oy - h);
    ctx.lineTo(p.x + ox + w, p.y + oy - h * 0.35);
    ctx.lineTo(p.x + ox + w * 0.72, p.y + oy);
    ctx.lineTo(p.x + ox - w * 0.72, p.y + oy);
    ctx.lineTo(p.x + ox - w, p.y + oy - h * 0.35);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Specular highlight bevel
    ctx.fillStyle = "rgba(255,255,255,0.5)";
    ctx.beginPath();
    ctx.moveTo(p.x + ox, p.y + oy - h + 3);
    ctx.lineTo(p.x + ox - w * 0.55, p.y + oy - h * 0.35);
    ctx.lineTo(p.x + ox, p.y + oy - h * 0.2);
    ctx.closePath();
    ctx.fill();
  };

  drawShard(-13, 2, 12, 24, core);
  drawShard(14, 3, 11, 21, core);
  drawShard(0, 5, 16, 34, col);

  // HP bar when chipped
  if (zs.nodeHp < zs.nodeMaxHp) {
    const ratio = Math.max(0, zs.nodeHp / Math.max(1, zs.nodeMaxHp));
    ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
    ctx.beginPath();
    ctx.roundRect(p.x - 24, p.y - 44, 48, 7, 3);
    ctx.fill();
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.roundRect(p.x - 22.5, p.y - 42.5, 45 * ratio, 4, 2);
    ctx.fill();
  }

  // Crisp interactive label
  ctx.fillStyle = "rgba(18, 26, 38, 0.86)";
  ctx.beginPath();
  ctx.roundRect(p.x - 42, p.y + 12, 84, 18, 6);
  ctx.fill();
  ctx.font = "bold 10px 'Noto Sans TC', system-ui, sans-serif";
  ctx.fillStyle = "#f8fafc";
  ctx.textAlign = "center";
  ctx.fillText(`⛏ ${d.resourceName ?? "採集"}`, p.x, p.y + 24);
  ctx.restore();
}

function drawVictoryMonument(
  ctx: CanvasRenderingContext2D,
  iso: IsoFn,
  wx: number,
  wy: number,
  worldTime: number,
  empireStars: number
) {
  const p = iso(wx, wy);
  const glow = 0.5 + 0.5 * Math.sin(worldTime * 4);
  ctx.fillStyle = `rgba(250, 204, 21, ${0.3 + glow * 0.22})`;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y + 3, 42, 22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f59e0b";
  ctx.strokeStyle = WOOD_INK;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.roundRect(p.x - 18, p.y - 56, 36, 56, 8);
  ctx.fill();
  ctx.stroke();
  ctx.font = "28px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("🏆", p.x, p.y - 20);

  if (empireStars > 0) {
    const floatY = Math.sin(worldTime * 3.5) * 4;
    ctx.save();
    ctx.fillStyle = "rgba(18, 26, 38, 0.9)";
    ctx.beginPath();
    ctx.roundRect(p.x - 38, p.y - 84 + floatY, 76, 22, 11);
    ctx.fill();
    ctx.strokeStyle = "#facc15";
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.font = "bold 12px 'Noto Sans TC', system-ui, sans-serif";
    ctx.fillStyle = "#fde047";
    ctx.textAlign = "center";
    ctx.fillText(`★ 帝國 ×${empireStars}`, p.x, p.y - 69 + floatY);
    ctx.restore();
  }
}

// ==================== ICE, FISH, PRODUCTS & CASH ====================

function drawCrystalIceBlock(ctx: CanvasRenderingContext2D, iso: IsoFn, b: RenderIceBlock) {
  const zOffset = b.falling ? -b.fallProgress * 4.0 : Math.sin(b.wobble) * 0.05;
  const p = iso(b.wx, b.wy, zOffset);
  const s = b.size === "giant" ? 46 : b.size === "medium" ? 31 : 22;
  const h = s * 0.88;

  ctx.save();
  ctx.globalAlpha = b.falling ? Math.max(0.15, 1 - b.fallProgress) : 1;

  if (!b.falling) {
    ctx.strokeStyle = "rgba(224, 242, 254, 0.55)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 8, s * 0.98, s * 0.52, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  drawDetailedFish(ctx, { x: p.x, y: p.y - h * 0.44 }, b.size);

  const topCol = b.hitFlash > 0 ? "rgba(255,255,255,0.92)" : "rgba(224, 242, 254, 0.52)";
  const leftCol = b.hitFlash > 0 ? "rgba(224,242,254,0.9)" : "rgba(147, 215, 253, 0.44)";
  const rightCol = b.hitFlash > 0 ? "rgba(186,230,253,0.9)" : "rgba(59, 165, 240, 0.42)";

  ctx.fillStyle = topCol;
  ctx.beginPath();
  ctx.moveTo(p.x, p.y - h - s * 0.46);
  ctx.lineTo(p.x + s * 0.86, p.y - h);
  ctx.lineTo(p.x, p.y - h + s * 0.46);
  ctx.lineTo(p.x - s * 0.86, p.y - h);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = leftCol;
  ctx.beginPath();
  ctx.moveTo(p.x - s * 0.86, p.y - h);
  ctx.lineTo(p.x, p.y - h + s * 0.46);
  ctx.lineTo(p.x, p.y + s * 0.46);
  ctx.lineTo(p.x - s * 0.86, p.y);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = rightCol;
  ctx.beginPath();
  ctx.moveTo(p.x + s * 0.86, p.y - h);
  ctx.lineTo(p.x, p.y - h + s * 0.46);
  ctx.lineTo(p.x, p.y + s * 0.46);
  ctx.lineTo(p.x + s * 0.86, p.y);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
  ctx.lineWidth = 2.2;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(p.x, p.y - h - s * 0.46);
  ctx.lineTo(p.x + s * 0.86, p.y - h);
  ctx.lineTo(p.x + s * 0.86, p.y);
  ctx.lineTo(p.x, p.y + s * 0.46);
  ctx.lineTo(p.x - s * 0.86, p.y);
  ctx.lineTo(p.x - s * 0.86, p.y - h);
  ctx.closePath();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(p.x - s * 0.86, p.y - h);
  ctx.lineTo(p.x, p.y - h + s * 0.46);
  ctx.lineTo(p.x + s * 0.86, p.y - h);
  ctx.moveTo(p.x, p.y - h + s * 0.46);
  ctx.lineTo(p.x, p.y + s * 0.46);
  ctx.stroke();

  if (b.hp < b.maxHp) {
    const ratio = Math.max(0, b.hp / b.maxHp);
    ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
    ctx.beginPath();
    ctx.roundRect(p.x - 22, p.y - h - s * 0.68, 44, 7, 3);
    ctx.fill();
    ctx.fillStyle = "#38bdf8";
    ctx.beginPath();
    ctx.roundRect(p.x - 20.5, p.y - h - s * 0.68 + 1.5, 41 * ratio, 4, 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawDetailedFish(ctx: CanvasRenderingContext2D, p: { x: number; y: number }, size: RenderIceSize) {
  const r = size === "giant" ? 26 : size === "medium" ? 15 : 10.5;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(-0.35);

  ctx.fillStyle = "#334155";
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(r * 0.68, 0);
  ctx.lineTo(r * 1.38, -r * 0.55);
  ctx.lineTo(r * 1.12, 0);
  ctx.lineTo(r * 1.38, r * 0.55);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#f1f5f9";
  ctx.beginPath();
  ctx.ellipse(0, 0, r, r * 0.48, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = size === "giant" ? "#1e3a5f" : "#3b5e85";
  ctx.beginPath();
  ctx.ellipse(0, -r * 0.08, r * 0.96, r * 0.36, 0, Math.PI, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#dc2626";
  ctx.lineWidth = Math.max(2, r * 0.16);
  ctx.beginPath();
  ctx.moveTo(-r * 0.62, r * 0.05);
  ctx.quadraticCurveTo(0, -r * 0.06, r * 0.62, r * 0.05);
  ctx.stroke();

  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(0, 0, r, r * 0.48, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(-r * 0.58, -r * 0.08, Math.max(2.2, r * 0.14), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(-r * 0.6, -r * 0.08, Math.max(1.2, r * 0.07), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawProductItem(
  ctx: CanvasRenderingContext2D,
  p: { x: number; y: number },
  kind: ProductKind,
  sc: number,
  mega: boolean
) {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.scale(sc, sc);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.4;

  if (kind === "steak") {
    ctx.fillStyle = "#334155";
    ctx.beginPath();
    ctx.ellipse(0, 0, 9.5, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#fb7141";
    ctx.beginPath();
    ctx.ellipse(0, -0.5, 7.6, 4.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff7ed";
    ctx.beginPath();
    ctx.arc(0, -0.5, 2, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === "soup") {
    ctx.fillStyle = "#78350f";
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = mega ? "#fde047" : "#d9e89b";
    ctx.beginPath();
    ctx.ellipse(0, 0, 8, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (kind === "smoked") {
    ctx.fillStyle = "#b45309";
    ctx.beginPath();
    ctx.ellipse(0, 0, 9, 5, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#fdba74";
    ctx.fillRect(-5, -2, 10, 2);
  } else if (kind === "sushi") {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(-7, -3, 14, 7, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#fb7141";
    ctx.beginPath();
    ctx.roundRect(-8, -6, 16, 4.5, 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(-2, -6, 4, 10);
  } else if (kind === "oil") {
    ctx.fillStyle = "#facc15";
    ctx.beginPath();
    ctx.roundRect(-5, -6, 10, 12, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#92400e";
    ctx.fillRect(-2.5, -9, 5, 3);
  } else if (kind === "can") {
    ctx.fillStyle = mega ? "#f59e0b" : "#38bdf8";
    ctx.beginPath();
    ctx.roundRect(-6.5, -5, 13, 10, 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#e2e8f0";
    ctx.beginPath();
    ctx.ellipse(0, -5, 6.5, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (kind === "dried") {
    ctx.fillStyle = "#d97706";
    ctx.beginPath();
    ctx.ellipse(0, 0, 8.5, 4.5, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    // Royal Feast Platter
    ctx.fillStyle = "#facc15";
    ctx.beginPath();
    ctx.ellipse(0, 1, 9.5, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#ef4444";
    ctx.beginPath();
    ctx.arc(0, -2, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawCashBrick(ctx: CanvasRenderingContext2D, x: number, y: number, w = 22, h = 7) {
  ctx.fillStyle = "#15803d";
  ctx.strokeStyle = "#14532d";
  ctx.lineWidth = 1.2;
  ctx.fillRect(x - w / 2, y - h / 2, w, h);
  ctx.strokeRect(x - w / 2, y - h / 2, w, h);
  ctx.fillStyle = "#22c55e";
  ctx.fillRect(x - w / 2 + 1, y - h / 2 - 2, w - 2, h - 2);
  ctx.fillStyle = "#f0fdf4";
  ctx.fillRect(x - 3.5, y - h / 2 - 2, 7, h + 1);
}

function drawCashPileOnFloor(
  ctx: CanvasRenderingContext2D,
  iso: IsoFn,
  wx: number,
  wy: number,
  count: number,
  cashFull = false,
  worldTime = 0
) {
  const p = iso(wx, wy);
  for (let i = 0; i < count; i += 1) {
    drawCashBrick(ctx, p.x - 10 + (i % 2) * 20, p.y - Math.floor(i / 2) * 5.2, 20, 6.5);
  }
  if (cashFull) {
    const bounce = Math.sin(worldTime * 6) * 3;
    const topY = p.y - Math.ceil(count / 2) * 5.2 - 18 + bounce;
    ctx.save();
    ctx.fillStyle = "#f59e0b";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(p.x - 24, topY - 12, 48, 18, 6);
    ctx.fill();
    ctx.stroke();
    ctx.font = "bold 10px 'Noto Sans TC', system-ui, sans-serif";
    ctx.fillStyle = "#0f172a";
    ctx.textAlign = "center";
    ctx.fillText("已滿收錢!", p.x, topY + 1);
    ctx.restore();
  }
}

// ==================== WORKERS, PROTAGONIST, CRATE & GUIDE ARROW ====================

function drawWorkerNPC(ctx: CanvasRenderingContext2D, iso: IsoFn, w: RenderWorker) {
  const p = iso(w.wx, w.wy);
  ctx.fillStyle = "rgba(25, 38, 56, 0.25)";
  ctx.beginPath();
  ctx.ellipse(p.x, p.y + 3, 12, 6.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#a16236";
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.roundRect(p.x - 10, p.y - 25, 20, 22, 7);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#f8fafc";
  ctx.beginPath();
  ctx.arc(p.x, p.y - 29, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#fcd5a5";
  ctx.beginPath();
  ctx.arc(p.x, p.y - 28, 5.5, 0, Math.PI * 2);
  ctx.fill();

  const swing = Math.sin(w.swingPhase * Math.PI) * 1.25;
  ctx.save();
  ctx.translate(p.x + 9, p.y - 18);
  ctx.rotate(-0.45 + swing);
  ctx.strokeStyle = "#78350f";
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(16, -12);
  ctx.stroke();
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.moveTo(10, -18);
  ctx.quadraticCurveTo(18, -12, 22, -4);
  ctx.stroke();
  ctx.restore();

  for (let i = 0; i < w.carrying; i += 1) {
    drawDetailedFish(ctx, { x: p.x - 12, y: p.y - 18 - i * 9 }, "small");
  }
}

function drawProtagonist(ctx: CanvasRenderingContext2D, iso: IsoFn, s: RenderSceneState) {
  const pl = s.player;
  const p = iso(pl.wx, pl.wy);
  const moving = Math.hypot(pl.vx, pl.vy) > 0.1;
  const bob = moving ? Math.abs(Math.sin(pl.walkCycle)) * 4 : 0;
  const sway = moving ? Math.sin(pl.walkCycle * 0.5) * 2.5 : 0;
  const weapon = getWeaponTier(s.weaponLevel);

  if (s.feverRemaining > 0) {
    ctx.fillStyle = "rgba(250, 204, 21, 0.34)";
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 3, 28, 15, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "rgba(20, 32, 50, 0.28)";
  ctx.beginPath();
  ctx.ellipse(p.x, p.y + 4, 16, 8.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Back carry stack (fish / steaks / specialty zone crystals / towering green cash bricks!)
  const backX = p.x - pl.facing * 15;
  let stackY = p.y - 16 - bob;
  for (let i = 0; i < pl.carryingFish; i += 1) {
    drawDetailedFish(ctx, { x: backX + sway * (i * 0.08), y: stackY }, "small");
    stackY -= 9;
  }
  for (let i = 0; i < pl.carryingSteaks; i += 1) {
    drawProductItem(ctx, { x: backX + sway * (i * 0.08), y: stackY }, "steak", 0.95, false);
    stackY -= 7;
  }
  if (pl.carryingZoneMat > 0) {
    const matZone = s.zones[pl.carryingZoneMatZone - 1]?.def;
    const matCol = matZone?.resourceColor ?? "#38bdf8";
    for (let i = 0; i < pl.carryingZoneMat; i += 1) {
      const mx = backX + sway * (i * 0.09);
      ctx.fillStyle = matCol;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(mx, stackY - 7);
      ctx.lineTo(mx + 7, stackY);
      ctx.lineTo(mx, stackY + 6);
      ctx.lineTo(mx - 7, stackY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      stackY -= 8.5;
    }
  }
  if (pl.carryingFish === 0 && pl.carryingSteaks === 0 && pl.carryingZoneMat === 0 && s.cash >= 25) {
    const bills = Math.min(26, Math.max(2, Math.floor(Math.log2(s.cash / 15) * 3.2)));
    for (let i = 0; i < bills; i += 1) {
      drawCashBrick(ctx, backX + sway * (i * 0.12), stackY, 20, 6);
      stackY -= 4.8;
    }
  }

  // Boots + Blue Winter Parka
  ctx.fillStyle = "#b45309";
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.fillRect(p.x - 8, p.y - 6 - bob * 0.3, 6, 7);
  ctx.strokeRect(p.x - 8, p.y - 6 - bob * 0.3, 6, 7);
  ctx.fillRect(p.x + 2, p.y - 6 - bob * 0.3, 6, 7);
  ctx.strokeRect(p.x + 2, p.y - 6 - bob * 0.3, 6, 7);

  ctx.fillStyle = "#1e56a0";
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.roundRect(p.x - 13, p.y - 30 - bob, 26, 25, 8);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#2d74d6";
  ctx.beginPath();
  ctx.roundRect(p.x - 10, p.y - 28 - bob, 9, 17, 4);
  ctx.fill();

  ctx.fillStyle = "#f8fafc";
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(p.x - 13.5, p.y - 11 - bob, 27, 6, 3);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#1d4ed8";
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(p.x, p.y - 35 - bob, 11.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#f8fafc";
  ctx.beginPath();
  ctx.arc(p.x + pl.facing * 2.5, p.y - 35 - bob, 8.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#fcd5a5";
  ctx.beginPath();
  ctx.arc(p.x + pl.facing * 3.5, p.y - 34 - bob, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.fillRect(p.x + pl.facing * 3.5 - 2.5, p.y - 35.5 - bob, 2, 2.5);
  ctx.fillRect(p.x + pl.facing * 3.5 + 1.5, p.y - 35.5 - bob, 2, 2.5);

  if (pl.swingPhase > 0.15) {
    ctx.save();
    ctx.strokeStyle = weapon.glow;
    ctx.lineWidth = 5;
    ctx.globalAlpha = pl.swingPhase * 0.7;
    ctx.beginPath();
    ctx.arc(p.x, p.y - 18 - bob, 32, -1.1, 0.8);
    ctx.stroke();
    ctx.restore();
  }

  const swing = Math.sin(pl.swingPhase * Math.PI) * 1.5;
  const drawWeaponInHand = (side: 1 | -1) => {
    ctx.save();
    ctx.translate(p.x + side * 13, p.y - 20 - bob);
    ctx.scale(side, 1);
    ctx.rotate(-0.45 + swing * (side === 1 ? 1 : -0.85));

    ctx.strokeStyle = s.weaponLevel >= 4 ? "#475569" : "#92400e";
    ctx.lineWidth = 4.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(22, -14);
    ctx.stroke();

    if (s.weaponLevel <= 2) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(12, -24);
      ctx.quadraticCurveTo(24, -15, 29, -3);
      ctx.stroke();
      ctx.strokeStyle = weapon.color;
      ctx.lineWidth = 4.2;
      ctx.stroke();
    } else if (s.weaponLevel === 3) {
      ctx.fillStyle = weapon.color;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(14, -25, 16, 17, 4);
      ctx.fill();
      ctx.stroke();
    } else if (s.weaponLevel === 4) {
      ctx.fillStyle = "#f97316";
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(23, -14, 10.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#fef08a";
      ctx.beginPath();
      ctx.arc(23, -14, 4.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (s.weaponLevel === 5) {
      ctx.strokeStyle = weapon.glow;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(18, -12);
      ctx.lineTo(42, -28);
      ctx.stroke();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 3;
      ctx.stroke();
    } else if (s.weaponLevel === 6) {
      // Lv.6 Blizzard Twin Axes
      ctx.fillStyle = "#34d399";
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(16, -28);
      ctx.quadraticCurveTo(32, -18, 28, -2);
      ctx.lineTo(14, -12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      // Lv.7 Aurora Plasma Cannon
      ctx.fillStyle = "#facc15";
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(12, -22, 24, 13, 5);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(36, -16);
      ctx.lineTo(54, -26);
      ctx.stroke();
    }
    ctx.restore();
  };

  drawWeaponInHand(1);
  if (s.weaponLevel >= 2) drawWeaponInHand(-1);
}

function drawGuideArrow(
  ctx: CanvasRenderingContext2D,
  iso: IsoFn,
  px: number,
  py: number,
  target: { wx: number; wy: number; color: string },
  worldTime: number
) {
  const dist = Math.hypot(target.wx - px, target.wy - py);
  if (dist < 1.3) return;
  const p = iso(px, py);
  const t = iso(target.wx, target.wy);
  const angle = Math.atan2(t.y - p.y, t.x - p.x);
  const orbitR = 44 + Math.sin(worldTime * 6) * 4;
  const ax = p.x + Math.cos(angle) * orbitR;
  const ay = p.y - 12 + Math.sin(angle) * (orbitR * 0.65);

  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(angle);
  ctx.fillStyle = target.color;
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(12, 0);
  ctx.lineTo(-7, -8);
  ctx.lineTo(-3, 0);
  ctx.lineTo(-7, 8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawWeaponCrate(ctx: CanvasRenderingContext2D, iso: IsoFn, c: RenderWeaponCrate, worldTime: number) {
  const pulse = 0.5 + 0.5 * Math.sin(worldTime * 7);
  const ground = iso(c.wx, c.wy, 0);
  const p = iso(c.wx, c.wy, c.dropZ + Math.sin(worldTime * 5) * 0.12);

  ctx.save();
  ctx.strokeStyle = `rgba(245, 158, 11, ${0.5 + pulse * 0.5})`;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.ellipse(ground.x, ground.y, 32 + pulse * 7, 17 + pulse * 3, 0, 0, Math.PI * 2);
  ctx.stroke();

  const beamGrad = ctx.createLinearGradient(0, ground.y - 105, 0, ground.y);
  beamGrad.addColorStop(0, "rgba(250, 204, 21, 0)");
  beamGrad.addColorStop(1, "rgba(250, 204, 21, 0.42)");
  ctx.fillStyle = beamGrad;
  ctx.fillRect(ground.x - 18, ground.y - 105, 36, 105);

  ctx.fillStyle = "#f59e0b";
  ctx.strokeStyle = WOOD_INK;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.roundRect(p.x - 18, p.y - 30, 36, 28, 6);
  ctx.fill();
  ctx.stroke();
  ctx.font = "16px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("⚔️", p.x, p.y - 10);

  ctx.fillStyle = "rgba(18, 26, 38, 0.9)";
  ctx.beginPath();
  ctx.roundRect(p.x - 42, p.y - 54, 84, 20, 6);
  ctx.fill();
  ctx.font = "bold 11px 'Noto Sans TC', system-ui, sans-serif";
  ctx.fillStyle = "#fde047";
  ctx.fillText(`武器升級 ${Math.ceil(c.remaining)}s`, p.x, p.y - 40);
  ctx.restore();
}

function drawParticlesAndTexts(ctx: CanvasRenderingContext2D, iso: IsoFn, s: RenderSceneState) {
  for (const pt of s.particles) {
    const p = iso(pt.wx, pt.wy, pt.wz);
    ctx.save();
    ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, pt.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  for (const ft of s.floatingTexts) {
    const p = iso(ft.wx, ft.wy, ft.wz);
    ctx.save();
    ctx.globalAlpha = Math.min(1, (ft.life / ft.maxLife) * 1.4);
    ctx.font = "bold 15px 'Noto Sans TC', system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.95)";
    ctx.lineWidth = 4;
    ctx.strokeText(ft.text, p.x, p.y);
    ctx.fillStyle = ft.color;
    ctx.fillText(ft.text, p.x, p.y);
    ctx.restore();
  }
}
