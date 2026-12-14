"use client";

import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Coins,
  Maximize2,
  Minimize2,
  Play,
  RotateCcw,
  Snowflake,
  Sparkles,
  Star,
  Store,
  Swords,
  Trophy,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GradeId } from "@/lib/curriculum";
import {
  createEmptyShopLevels,
  getQuizConfig,
  getShopItemCost,
  getWeaponTier,
  SAVE_KEY_PREFIX,
  SHOP_ITEMS,
  UPGRADE_DEFS,
  ZONE_DEFS,
} from "@/lib/ice-factory/config";
import { IceFactoryEngine } from "@/lib/ice-factory/engine";
import { pickNextQuestion } from "@/lib/ice-factory/quiz-picker";
import { soundManager } from "@/lib/ice-factory/sound";
import type {
  ActiveQuizTrigger,
  HudSnapshot,
  MissedRecord,
  SavedGameProgress,
  ShopItemDef,
  UnitNumber,
  UpgradeDef,
} from "@/lib/ice-factory/types";

const ALL_UNITS: UnitNumber[] = [1, 2, 3, 4, 5];
const OPTION_LABELS = ["A", "B", "C", "D"] as const;

function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function readSavedProgress(grade: GradeId): SavedGameProgress | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(`${SAVE_KEY_PREFIX}${grade}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedGameProgress;
    if (parsed && parsed.version === 3 && parsed.grade === grade) {
      return parsed;
    }
  } catch {
    // Ignore corrupt localStorage entries
  }
  return null;
}

function writeSavedProgress(progress: SavedGameProgress) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(`${SAVE_KEY_PREFIX}${progress.grade}`, JSON.stringify(progress));
  } catch {
    // Ignore storage quota errors
  }
}

function clearSavedProgress(grade: GradeId) {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(`${SAVE_KEY_PREFIX}${grade}`);
  } catch {
    // Ignore
  }
}

const INITIAL_HUD: HudSnapshot = {
  cash: 30,
  carryingFish: 0,
  carryingSteaks: 0,
  carryingSoups: 0,
  carryingZoneMat: 0,
  carryingZoneMatName: "原料",
  carryingCash: 0,
  carryCap: 6,
  weaponLevel: 1,
  weaponName: "Lv.1 木鎬",
  unlockedCount: 0,
  totalUpgrades: UPGRADE_DEFS.length,
  unlockedZones: [1],
  currentZone: 1,
  zoneCashWaiting: {},
  zoneCashFull: {},
  victoryReached: false,
  feverRemaining: 0,
  crateActive: false,
  crateTimer: 0,
  nextUpgradeHint: "防墜木欄 ($120)",
  correctCount: 0,
  wrongCount: 0,
  elapsedSec: 0,
  shopLevels: createEmptyShopLevels(),
  empireStars: 0,
  prestigeCount: 0,
  canAffordShopItem: false,
};

export function IceFactoryGame({ grade }: { grade: GradeId }) {
  const quizConfig = useMemo(() => getQuizConfig(grade), [grade]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<IceFactoryEngine | null>(null);

  const [phase, setPhase] = useState<"setup" | "playing">("setup");
  const [selectedUnits, setSelectedUnits] = useState<UnitNumber[]>(ALL_UNITS);
  const [savedPreview, setSavedPreview] = useState<SavedGameProgress | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [muted, setMuted] = useState(false);
  const [expanded, setExpanded] = useState(false);

  // Quiz, shop & review state
  const [activeQuiz, setActiveQuiz] = useState<ActiveQuizTrigger | null>(null);
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [missedList, setMissedList] = useState<MissedRecord[]>([]);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [showShopModal, setShowShopModal] = useState(false);
  const [endlessMode, setEndlessMode] = useState(false);

  // Refs synced with engine callbacks (avoid recreating engine on React state changes)
  const selectedUnitsRef = useRef<UnitNumber[]>(ALL_UNITS);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const missedIdsRef = useRef<Set<string>>(new Set());
  const missedListRef = useRef<MissedRecord[]>([]);
  const lastQuestionIdRef = useRef<string | null>(null);
  const endlessModeRef = useRef<boolean>(false);
  const pendingLoadRef = useRef<SavedGameProgress | null>(null);

  useEffect(() => {
    selectedUnitsRef.current = selectedUnits;
  }, [selectedUnits]);

  useEffect(() => {
    missedListRef.current = missedList;
  }, [missedList]);

  useEffect(() => {
    endlessModeRef.current = endlessMode;
  }, [endlessMode]);

  // Check existing localStorage save on mount
  useEffect(() => {
    const existing = readSavedProgress(grade);
    setSavedPreview(existing);
    if (existing && existing.selectedUnits.length > 0) {
      setSelectedUnits(existing.selectedUnits);
    }
  }, [grade]);

  const persistCurrentState = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const snap = engine.exportState();
    const payload: SavedGameProgress = {
      version: 3,
      grade,
      selectedUnits: selectedUnitsRef.current,
      cash: snap.cash,
      unlocked: snap.unlocked,
      weaponLevel: snap.weaponLevel,
      shopLevels: snap.shopLevels,
      empireStars: snap.empireStars,
      prestigeCount: snap.prestigeCount,
      correctCount: engine.correctCount,
      wrongCount: engine.wrongCount,
      elapsedSec: snap.elapsedSec,
      victoryReached: snap.victoryReached,
      endlessMode: endlessModeRef.current,
      missed: missedListRef.current,
      seenQuestionIds: Array.from(seenIdsRef.current),
    };
    writeSavedProgress(payload);
  }, [grade]);

  const drawQuestion = useCallback(() => {
    const picked = pickNextQuestion({
      allQuestions: quizConfig.questions,
      selectedUnits: selectedUnitsRef.current,
      seenIds: seenIdsRef.current,
      missedIds: missedIdsRef.current,
      lastQuestionId: lastQuestionIdRef.current,
    });
    if (picked.resetSeen) {
      seenIdsRef.current.clear();
    }
    seenIdsRef.current.add(picked.question.id);
    lastQuestionIdRef.current = picked.question.id;
    return picked;
  }, [quizConfig.questions]);

  // Mount Canvas Engine when entering "playing" phase
  useEffect(() => {
    if (phase !== "playing" || !canvasRef.current) return;

    const engine = new IceFactoryEngine(canvasRef.current, {
      onTriggerUpgradeQuiz: (upgrade: UpgradeDef) => {
        const picked = drawQuestion();
        setSelectedChoice(null);
        setShowShopModal(false);
        setActiveQuiz({
          kind: "upgrade",
          upgrade,
          question: picked.question,
          shuffledOptions: picked.shuffledOptions,
        });
      },
      onTriggerWeaponQuiz: () => {
        const picked = drawQuestion();
        const curLv = engineRef.current?.weaponLevel ?? 1;
        const nextWeapon = curLv < 7 ? getWeaponTier(curLv + 1) : null;
        setSelectedChoice(null);
        setShowShopModal(false);
        setActiveQuiz({
          kind: "weapon",
          nextWeapon,
          question: picked.question,
          shuffledOptions: picked.shuffledOptions,
        });
      },
      onTriggerShopQuiz: (shopItem: ShopItemDef, cost: number, nextLevel: number) => {
        const picked = drawQuestion();
        setSelectedChoice(null);
        setShowShopModal(false);
        setActiveQuiz({
          kind: "shop",
          shopItem,
          cost,
          nextLevel,
          question: picked.question,
          shuffledOptions: picked.shuffledOptions,
        });
      },
      onHudUpdate: (snapshot) => {
        setHud(snapshot);
      },
      onSaveNeeded: () => {
        persistCurrentState();
      },
    });

    engineRef.current = engine;

    if (pendingLoadRef.current) {
      const s = pendingLoadRef.current;
      pendingLoadRef.current = null;
      seenIdsRef.current = new Set(s.seenQuestionIds);
      missedIdsRef.current = new Set(s.missed.map((m) => m.questionId));
      setMissedList(s.missed);
      setEndlessMode(s.endlessMode);
      engine.loadState({
        cash: s.cash,
        unlocked: s.unlocked,
        weaponLevel: s.weaponLevel,
        shopLevels: s.shopLevels,
        empireStars: s.empireStars,
        prestigeCount: s.prestigeCount,
        elapsedSec: s.elapsedSec,
        victoryReached: s.victoryReached,
        correctCount: s.correctCount,
        wrongCount: s.wrongCount,
      });
    }

    engine.start();

    return () => {
      persistCurrentState();
      engine.destroy();
      engineRef.current = null;
    };
  }, [phase, drawQuestion, persistCurrentState]);

  // Resize canvas smoothly when expanding/collapsing theater mode
  useEffect(() => {
    const id = window.setTimeout(() => {
      engineRef.current?.resize();
    }, 60);
    return () => window.clearTimeout(id);
  }, [expanded]);

  const handleToggleUnit = (u: UnitNumber) => {
    setSelectedUnits((prev) => {
      if (prev.includes(u)) {
        if (prev.length <= 1) return prev; // keep at least 1 unit
        return prev.filter((item) => item !== u);
      }
      return [...prev, u].sort((a, b) => a - b);
    });
  };

  const handleSelectAllUnits = () => {
    setSelectedUnits(ALL_UNITS);
  };

  const handleStartNew = () => {
    soundManager.unlock();
    clearSavedProgress(grade);
    pendingLoadRef.current = null;
    seenIdsRef.current = new Set();
    missedIdsRef.current = new Set();
    lastQuestionIdRef.current = null;
    setMissedList([]);
    setEndlessMode(false);
    setShowReviewModal(false);
    setShowShopModal(false);
    setActiveQuiz(null);
    setHud(INITIAL_HUD);
    setPhase("playing");
  };

  const handleContinueSaved = () => {
    if (!savedPreview) return;
    soundManager.unlock();
    pendingLoadRef.current = savedPreview;
    setPhase("playing");
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundManager.setMuted(next);
  };

  const handleChooseOption = useCallback(
    (choiceIdx: number) => {
      if (!activeQuiz || selectedChoice !== null) return;
      setSelectedChoice(choiceIdx);

      const chosenOpt = activeQuiz.shuffledOptions[choiceIdx];
      const isCorrect = chosenOpt.originalIndex === activeQuiz.question.answerIndex;

      if (!isCorrect) {
        const correctText = activeQuiz.question.options[activeQuiz.question.answerIndex];
        missedIdsRef.current.add(activeQuiz.question.id);
        setMissedList((prev) => {
          const withoutDup = prev.filter((item) => item.questionId !== activeQuiz.question.id);
          return [
            {
              questionId: activeQuiz.question.id,
              unit: activeQuiz.question.unit,
              subtopic: activeQuiz.question.subtopic,
              prompt: activeQuiz.question.prompt,
              chosenText: chosenOpt.text,
              correctText,
              explanation: activeQuiz.question.explanation,
            },
            ...withoutDup,
          ];
        });
        soundManager.playWrong();
      } else {
        soundManager.playPickup();
      }
    },
    [activeQuiz, selectedChoice]
  );

  const handleFinishQuizModal = useCallback(() => {
    if (!activeQuiz || selectedChoice === null) return;
    const chosenOpt = activeQuiz.shuffledOptions[selectedChoice];
    const isCorrect = chosenOpt.originalIndex === activeQuiz.question.answerIndex;
    const engine = engineRef.current;

    const trigger = activeQuiz;
    setActiveQuiz(null);
    setSelectedChoice(null);

    if (engine) {
      if (trigger.kind === "upgrade") {
        engine.resolveUpgradeQuiz(trigger.upgrade, isCorrect);
        if (isCorrect && trigger.upgrade.id === "grandFinish") {
          engine.setPaused(true);
          setShowReviewModal(true);
          return;
        }
      } else if (trigger.kind === "shop") {
        engine.resolveShopQuiz(trigger.shopItem, trigger.cost, isCorrect);
      } else {
        engine.resolveWeaponQuiz(isCorrect);
      }
      engine.setPaused(false);
    }
  }, [activeQuiz, selectedChoice]);

  // Keyboard shortcuts inside quiz modal (1-4 to pick, Enter/Space to continue)
  useEffect(() => {
    if (!activeQuiz) return;
    const onKey = (e: KeyboardEvent) => {
      if (selectedChoice === null) {
        if (["1", "2", "3", "4"].includes(e.key)) {
          e.preventDefault();
          handleChooseOption(Number(e.key) - 1);
        }
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        handleFinishQuizModal();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeQuiz, selectedChoice, handleChooseOption, handleFinishQuizModal]);

  const handleOpenReview = () => {
    engineRef.current?.setPaused(true);
    setShowReviewModal(true);
  };

  const handleResumeFromReview = () => {
    if (hud.victoryReached) {
      setEndlessMode(true);
    }
    setShowReviewModal(false);
    engineRef.current?.setPaused(false);
    persistCurrentState();
  };

  const handleResetGame = () => {
    clearSavedProgress(grade);
    setPhase("setup");
    setSavedPreview(null);
    setShowReviewModal(false);
    setActiveQuiz(null);
  };

  const filteredQuestionCount = useMemo(
    () => quizConfig.questions.filter((q) => selectedUnits.includes(q.unit)).length,
    [quizConfig.questions, selectedUnits]
  );

  const totalAnswered = hud.correctCount + hud.wrongCount;
  const accuracy = totalAnswered > 0 ? Math.round((hud.correctCount / totalAnswered) * 100) : 100;

  const accentBadge =
    quizConfig.accent === "blue"
      ? "bg-blue-50 text-blue-800 dark:bg-blue-500/15 dark:text-sky-200"
      : "bg-orange-50 text-orange-800 dark:bg-orange-500/15 dark:text-orange-200";

  // ==================== SETUP SCREEN ====================
  if (phase === "setup") {
    return (
      <section className="rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-sm sm:p-8 dark:border-slate-700 dark:bg-slate-900/95">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="font-display text-xs font-semibold tracking-[0.18em] text-sky-600 dark:text-sky-300">
              ICE FISHING FACTORY · REVISION TYCOON
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
              極地漁廠大亨
            </h1>
            <p className="mt-1.5 text-sm font-medium text-slate-600 dark:text-slate-300">
              {quizConfig.examTitle} — {quizConfig.subtitle}
            </p>
          </div>
          <span className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-bold ${accentBadge}`}>
            <Snowflake className="size-4" aria-hidden="true" />
            {quizConfig.gradeLabel}
          </span>
        </div>

        {/* How to play visual steps */}
        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-sky-100 bg-sky-50/70 p-4 dark:border-sky-900/50 dark:bg-sky-950/30">
            <p className="text-xs font-bold text-sky-700 dark:text-sky-300">步驟 1 · 破冰捕魚賺鈔票</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              拖曳畫面（或用 WASD／方向鍵）落冰河擊碎冰塊捉魚，交去切魚桌並賣給排隊市民收集高疊綠鈔票。
            </p>
          </div>
          <div className="rounded-2xl border border-emerald-100 bg-emerald-50/70 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/30">
            <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300">步驟 2 · 答題連闖 8 大極地園區</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              共 27 個答題升級格！由切魚廠一路擴建至魚湯、煙燻、壽司吧、魚油、罐頭、海味市集及海鮮皇宮；答錯扣 20% 費並冷卻 5 秒換新題。
            </p>
          </div>
          <div className="rounded-2xl border border-amber-100 bg-amber-50/70 p-4 dark:border-amber-900/50 dark:bg-amber-950/30">
            <p className="text-xs font-bold text-amber-700 dark:text-amber-300">步驟 3 · 搶補給箱 7 階武器進化</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              留意各區空降的發光「⚔️ 武器補給箱」，答對即時進化冰鎬至雙鋼鎬、寒冰戰鎚、雷射器、暴風雪雙斧以至極光破冰砲！
            </p>
          </div>
        </div>

        {/* Unit Filter Selector */}
        <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 sm:p-5 dark:border-slate-700 dark:bg-slate-800/50">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">選擇溫習範圍</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                可勾選全部單元作考試總溫習，或專攻個別單元（已選 {filteredQuestionCount} 題）
              </p>
            </div>
            <button
              type="button"
              onClick={handleSelectAllUnits}
              className="press rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
            >
              全選（單元一至五）
            </button>
          </div>

          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {quizConfig.units.map((u) => {
              const active = selectedUnits.includes(u.unit);
              return (
                <button
                  key={u.unit}
                  type="button"
                  onClick={() => handleToggleUnit(u.unit)}
                  aria-pressed={active}
                  className={`press flex flex-col items-start rounded-xl border p-3 text-left transition ${
                    active
                      ? "border-sky-500 bg-sky-50 text-slate-900 ring-1 ring-sky-500 dark:border-sky-400 dark:bg-sky-500/20 dark:text-white"
                      : "border-slate-200 bg-white text-slate-500 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
                  }`}
                >
                  <span className="text-xs font-bold text-sky-700 dark:text-sky-300">
                    {u.shortLabel} ({u.range})
                  </span>
                  <span className="mt-1 text-xs font-semibold leading-snug">{u.title}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Start / Continue buttons */}
        <div className="mt-6 flex flex-wrap items-center gap-3">
          {savedPreview ? (
            <>
              <button
                type="button"
                onClick={handleContinueSaved}
                className="press inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-emerald-600 px-6 text-sm font-bold text-white shadow-sm hover:bg-emerald-500"
              >
                <Play className="size-4 fill-current" aria-hidden="true" />
                繼續上次進度（${savedPreview.cash.toLocaleString()} · 已解鎖 {savedPreview.unlocked.length}/{UPGRADE_DEFS.length}）
              </button>
              <button
                type="button"
                onClick={handleStartNew}
                className="press inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-slate-300 bg-white px-5 text-sm font-bold text-slate-800 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
              >
                <RotateCcw className="size-4" aria-hidden="true" />
                重新開始新局
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleStartNew}
              className="press inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-slate-900 px-7 text-sm font-bold text-white shadow-sm hover:bg-slate-800 dark:bg-white dark:text-slate-950"
            >
              <Play className="size-4 fill-current" aria-hidden="true" />
              開始 8 區極地漁廠挑戰
            </button>
          )}
        </div>
      </section>
    );
  }

  // ==================== PLAYING SCREEN ====================
  const isAnswered = selectedChoice !== null;
  const isChosenCorrect =
    activeQuiz !== null &&
    selectedChoice !== null &&
    activeQuiz.shuffledOptions[selectedChoice].originalIndex === activeQuiz.question.answerIndex;

  return (
    <div
      className={
        expanded
          ? "fixed inset-0 z-50 flex flex-col bg-slate-950 p-2 sm:p-3"
          : "relative flex flex-col overflow-hidden rounded-3xl border border-slate-200 bg-slate-950 shadow-lg dark:border-slate-700"
      }
    >
      {/* Top HUD Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/95 px-3 py-2 text-white">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 text-sm font-bold text-emerald-300 ring-1 ring-emerald-500/40">
            <Coins className="size-4" aria-hidden="true" />
            ${hud.cash.toLocaleString()}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/20 px-3 py-1 text-xs font-bold text-sky-200 ring-1 ring-sky-500/40">
            <Swords className="size-3.5" aria-hidden="true" />
            {hud.weaponName}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-800 px-2.5 py-1 text-xs font-bold text-slate-200">
            <Trophy className="size-3.5 text-amber-400" aria-hidden="true" />
            {hud.unlockedCount}/{hud.totalUpgrades}
          </span>
          {hud.empireStars > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-1 text-xs font-bold text-amber-300 ring-1 ring-amber-400/50">
              <Star className="size-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
              ×{hud.empireStars}
            </span>
          ) : null}
          {hud.prestigeCount > 0 ? (
            <span className="inline-flex items-center rounded-full bg-fuchsia-500/20 px-2.5 py-1 text-xs font-bold text-fuchsia-200 ring-1 ring-fuchsia-400/40">
              第 {hud.prestigeCount + 1} 周目 (+{hud.prestigeCount * 50}%)
            </span>
          ) : null}
          {hud.feverRemaining > 0 ? (
            <span className="inline-flex animate-pulse items-center gap-1 rounded-full bg-amber-500/25 px-2.5 py-1 text-xs font-bold text-amber-200 ring-1 ring-amber-400">
              <Sparkles className="size-3.5" aria-hidden="true" />
              雙倍金幣 {hud.feverRemaining}s
            </span>
          ) : null}
          {hud.crateActive ? (
            <button
              type="button"
              onClick={() => engineRef.current?.triggerWeaponCrateIfNearOrGuide()}
              className="inline-flex animate-bounce items-center gap-1 rounded-full bg-amber-500 px-2.5 py-1 text-xs font-bold text-slate-950 shadow"
            >
              ⚔️ 武器箱 {hud.crateTimer}s
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="hidden rounded-full bg-slate-800 px-2.5 py-1 text-xs text-slate-300 lg:inline-flex">
            目標：{hud.nextUpgradeHint}
          </span>
          <button
            type="button"
            onClick={() => {
              engineRef.current?.setPaused(true);
              setShowShopModal(true);
            }}
            className={`relative inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition ${
              hud.canAffordShopItem
                ? "bg-amber-400 text-slate-950 shadow hover:bg-amber-300"
                : "bg-slate-800 text-slate-200 hover:bg-slate-700"
            }`}
          >
            <Store className="size-3.5" aria-hidden="true" />
            強化商店
            {hud.canAffordShopItem ? (
              <span className="size-2 rounded-full bg-emerald-600" aria-hidden="true" />
            ) : null}
          </button>
          <button
            type="button"
            onClick={handleOpenReview}
            className="inline-flex items-center gap-1 rounded-full bg-slate-800 px-2.5 py-1 text-xs font-bold text-slate-200 hover:bg-slate-700"
            title="查看答題統計與錯題重溫"
          >
            <BookOpen className="size-3.5 text-sky-400" aria-hidden="true" />
            ✓{hud.correctCount} ✗{hud.wrongCount}
          </button>
          <button
            type="button"
            onClick={handleToggleMute}
            className="grid size-8 place-items-center rounded-full bg-slate-800 text-slate-200 hover:bg-slate-700"
            aria-label={muted ? "開啟音效" : "靜音"}
          >
            {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="grid size-8 place-items-center rounded-full bg-slate-800 text-slate-200 hover:bg-slate-700"
            aria-label={expanded ? "縮小畫面" : "放大全螢幕"}
          >
            {expanded ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
          </button>
        </div>
      </div>

      {/* 8-Zone Quick-Jump Navigation Bar */}
      <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-800 bg-slate-950/95 px-3 py-1.5">
        {ZONE_DEFS.map((z) => {
          const unlocked = hud.unlockedZones.includes(z.id);
          const active = hud.currentZone === z.id;
          const cashWaiting = hud.zoneCashWaiting[z.id] ?? 0;
          const cashFull = Boolean(hud.zoneCashFull[z.id]);
          return (
            <button
              key={z.id}
              type="button"
              disabled={!unlocked}
              onClick={() => engineRef.current?.teleportToZone(z.id)}
              className={`relative inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                active
                  ? "bg-sky-500 text-slate-950"
                  : unlocked
                    ? "bg-slate-800 text-slate-200 hover:bg-slate-700"
                    : "cursor-not-allowed bg-slate-900/70 text-slate-600"
              }`}
            >
              {unlocked ? z.shortName : `🔒 ${z.id}區`}
              {unlocked && cashFull ? (
                <span className="rounded bg-amber-400 px-1 text-[9px] font-black text-slate-950">滿</span>
              ) : unlocked && cashWaiting > 0 ? (
                <span className="size-2 rounded-full bg-emerald-400" aria-label="有待收現金" />
              ) : null}
            </button>
          );
        })}

        {hud.unlockedZones.length >= 2 && hud.carryingCash > 0 ? (
          <button
            type="button"
            onClick={() => engineRef.current?.collectAllWaitingCash()}
            className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500 px-3 py-1 text-[11px] font-bold text-slate-950 shadow hover:bg-emerald-400"
            title="親自行過去收錢可拎 100%，快遞收鈔收 10% 運費"
          >
            🚚 快遞收鈔 (${Math.round(hud.carryingCash * 0.9).toLocaleString()} · -10%)
          </button>
        ) : null}
      </div>

      {/* Interactive 2.5D Canvas Viewport */}
      <div
        className={`relative w-full overflow-hidden ${
          expanded ? "flex-1" : "h-[68dvh] min-h-[460px] max-h-[680px]"
        }`}
      >
        <canvas
          ref={canvasRef}
          className="block size-full touch-none select-none cursor-grab active:cursor-grabbing"
        />

        {/* Subtle Bottom Status Strip */}
        <div className="pointer-events-none absolute right-3 bottom-3 left-3 flex flex-wrap items-end justify-between gap-2">
          <div className="rounded-xl bg-slate-950/75 px-3 py-1.5 text-xs font-medium text-slate-100 backdrop-blur-sm">
            背包：{hud.carryingFish} 魚 · {hud.carryingSteaks} 魚柳
            {hud.carryingZoneMat > 0 ? ` · ${hud.carryingZoneMat} ${hud.carryingZoneMatName}` : ""}
            （上限 {hud.carryCap}）
            {hud.carryingCash > 0 ? ` ｜ 地上待收 $${hud.carryingCash.toLocaleString()}` : ""}
          </div>
          <div className="rounded-xl bg-slate-950/70 px-3 py-1.5 text-[11px] text-slate-300 backdrop-blur-sm">
            行近各區發光晶礦自動採集 · 交去設施賺獎金 · 按「強化商店」持續消費
          </div>
        </div>
      </div>

      {/* ==================== POLAR UPGRADE SHOP MODAL ==================== */}
      {showShopModal && !activeQuiz ? (
        <div
          role="dialog"
          aria-modal="true"
          className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-sm sm:p-5"
        >
          <div className="max-h-[92%] w-full max-w-2xl overflow-y-auto rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6 dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-display text-xs font-bold tracking-[0.16em] text-amber-600 dark:text-amber-300">
                  POLAR UPGRADE SHOP · 持續強化與後期消費
                </p>
                <h2 className="mt-1 text-xl font-bold text-slate-900 sm:text-2xl dark:text-white">
                  🏪 極地強化商店
                </h2>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  現有現金：<strong className="text-emerald-600 dark:text-emerald-400">${hud.cash.toLocaleString()}</strong> · 購買強化項目答 1 題即生效，無限疊加！
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowShopModal(false);
                  engineRef.current?.setPaused(false);
                }}
                className="grid size-9 place-items-center rounded-full bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                aria-label="關閉商店"
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {SHOP_ITEMS.map((item) => {
                const lv = hud.shopLevels[item.id] ?? 0;
                const cost = getShopItemCost(item, lv);
                const lockedByVictory = Boolean(item.requiresVictory && !hud.victoryReached);
                const canAfford = !lockedByVictory && hud.cash >= cost;
                const iconEmoji: Record<typeof item.icon, string> = {
                  sword: "⚔️",
                  boots: "🥾",
                  crew: "👷",
                  brand: "💰",
                  firework: "🎆",
                  star: "🌟",
                };

                return (
                  <div
                    key={item.id}
                    className={`flex flex-col justify-between rounded-2xl border p-4 ${
                      lockedByVictory
                        ? "border-slate-200 bg-slate-100/60 opacity-70 dark:border-slate-800 dark:bg-slate-900/50"
                        : "border-slate-200 bg-slate-50/90 dark:border-slate-700 dark:bg-slate-800/60"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-slate-900 dark:text-white">
                          {iconEmoji[item.icon]} {item.name}
                        </span>
                        <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-bold text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                          {item.id === "auroraShow" ? `已放 ${lv} 次` : `Lv.${lv}`}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        {item.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!canAfford}
                      onClick={() => {
                        if (!item.requiresQuiz) {
                          setShowShopModal(false);
                          engineRef.current?.setPaused(false);
                        }
                        engineRef.current?.requestShopPurchase(item.id);
                      }}
                      className={`mt-3 inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-full px-4 text-xs font-bold transition ${
                        lockedByVictory
                          ? "cursor-not-allowed bg-slate-300 text-slate-600 dark:bg-slate-800 dark:text-slate-500"
                          : canAfford
                            ? "bg-emerald-600 text-white hover:bg-emerald-500"
                            : "cursor-not-allowed bg-slate-200 text-slate-500 dark:bg-slate-700 dark:text-slate-400"
                      }`}
                    >
                      {lockedByVictory
                        ? "🔒 需先完成八區竣工慶典"
                        : `${item.requiresQuiz ? "答題購買" : "立即施放"} · $${cost.toLocaleString()}`}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Prestige New Game+ card after completing Zone 8 */}
            {hud.victoryReached ? (
              <div className="mt-4 rounded-2xl border border-fuchsia-300 bg-fuchsia-50/90 p-4 dark:border-fuchsia-700/70 dark:bg-fuchsia-950/30">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-fuchsia-900 dark:text-fuchsia-200">
                      🔄 傳奇重開（New Game+ · 第 {hud.prestigeCount + 2} 周目）
                    </p>
                    <p className="mt-0.5 text-xs text-fuchsia-800/90 dark:text-fuchsia-300">
                      保留已鑄造的帝國星章（★{hud.empireStars}）與答題紀錄，永久獲得 <strong>+50% 全廠收益加成</strong>，從一區重新挑戰全題庫！
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowShopModal(false);
                      engineRef.current?.triggerPrestigeReset();
                      engineRef.current?.setPaused(false);
                    }}
                    className="press rounded-full bg-fuchsia-600 px-4 py-2 text-xs font-bold text-white hover:bg-fuchsia-500"
                  >
                    立即開啟新周目
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* ==================== QUIZ MODAL OVERLAY ==================== */}
      {activeQuiz ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ice-quiz-title"
          className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-sm sm:p-5"
        >
          <div className="max-h-[92%] w-full max-w-xl overflow-y-auto rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6 dark:border-slate-700 dark:bg-slate-900">
            {/* Header badge */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              {activeQuiz.kind === "upgrade" ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200">
                  <Coins className="size-3.5" aria-hidden="true" />
                  升級挑戰：{activeQuiz.upgrade.name}（${activeQuiz.upgrade.cost.toLocaleString()}）
                </span>
              ) : activeQuiz.kind === "shop" ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-3 py-1 text-xs font-bold text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-200">
                  <Store className="size-3.5" aria-hidden="true" />
                  強化商店：{activeQuiz.shopItem.name} Lv.{activeQuiz.nextLevel}（${activeQuiz.cost.toLocaleString()}）
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">
                  <Swords className="size-3.5" aria-hidden="true" />
                  {activeQuiz.nextWeapon
                    ? `武器補給箱：進化至 ${activeQuiz.nextWeapon.name}`
                    : "武器補給箱：雙倍金幣狂熱 25 秒"}
                </span>
              )}
              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                單元{["一", "二", "三", "四", "五"][activeQuiz.question.unit - 1]} · {activeQuiz.question.subtopic}
              </span>
            </div>

            <h2
              id="ice-quiz-title"
              className="mt-4 text-lg font-bold leading-snug text-slate-900 sm:text-xl dark:text-white"
            >
              {activeQuiz.question.prompt}
            </h2>

            {/* 4 Options */}
            <div className="mt-4 grid gap-2.5">
              {activeQuiz.shuffledOptions.map((opt, idx) => {
                const isCorrectOpt = opt.originalIndex === activeQuiz.question.answerIndex;
                const isSelected = selectedChoice === idx;

                let btnStyle =
                  "border-slate-200 bg-slate-50 text-slate-900 hover:border-sky-400 hover:bg-sky-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:border-sky-400";
                if (isAnswered) {
                  if (isCorrectOpt) {
                    btnStyle =
                      "border-emerald-500 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-500 dark:border-emerald-400 dark:bg-emerald-500/20 dark:text-emerald-100";
                  } else if (isSelected) {
                    btnStyle =
                      "border-rose-500 bg-rose-50 text-rose-950 ring-1 ring-rose-500 dark:border-rose-400 dark:bg-rose-500/20 dark:text-rose-100";
                  } else {
                    btnStyle =
                      "border-slate-200 bg-slate-50/50 text-slate-400 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-500";
                  }
                }

                return (
                  <button
                    key={opt.originalIndex}
                    type="button"
                    disabled={isAnswered}
                    onClick={() => handleChooseOption(idx)}
                    className={`flex items-start gap-3 rounded-2xl border p-3.5 text-left text-sm font-semibold transition ${btnStyle}`}
                  >
                    <span className="grid size-6 shrink-0 place-items-center rounded-lg bg-slate-900/10 font-display text-xs font-bold dark:bg-white/10">
                      {OPTION_LABELS[idx]}
                    </span>
                    <span className="flex-1 leading-snug">{opt.text}</span>
                    {isAnswered && isCorrectOpt ? (
                      <CheckCircle2 className="size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    ) : null}
                    {isAnswered && isSelected && !isCorrectOpt ? (
                      <XCircle className="size-5 shrink-0 text-rose-600 dark:text-rose-400" />
                    ) : null}
                  </button>
                );
              })}
            </div>

            {/* Feedback & Explanation */}
            {isAnswered ? (
              <div
                className={`mt-4 rounded-2xl border p-4 ${
                  isChosenCorrect
                    ? "border-emerald-200 bg-emerald-50/90 dark:border-emerald-800 dark:bg-emerald-950/40"
                    : "border-rose-200 bg-rose-50/90 dark:border-rose-800 dark:bg-rose-950/40"
                }`}
              >
                <p
                  className={`text-sm font-bold ${
                    isChosenCorrect
                      ? "text-emerald-800 dark:text-emerald-200"
                      : "text-rose-800 dark:text-rose-200"
                  }`}
                >
                  {isChosenCorrect
                    ? activeQuiz.kind === "upgrade"
                      ? `答啱咗！立即完成升級：${activeQuiz.upgrade.name}`
                      : activeQuiz.kind === "shop"
                        ? `答啱咗！成功強化：${activeQuiz.shopItem.name} Lv.${activeQuiz.nextLevel}`
                        : activeQuiz.nextWeapon
                          ? `答啱咗！武器進化：${activeQuiz.nextWeapon.name}`
                          : "答啱咗！觸發雙倍金幣狂熱 25 秒！"
                    : activeQuiz.kind === "upgrade"
                      ? `答錯咗！將扣除 $${Math.max(5, Math.round(activeQuiz.upgrade.cost * 0.2)).toLocaleString()}（20% 手續費）並冷卻 5 秒，之後換新題再試。`
                      : activeQuiz.kind === "shop"
                        ? `答錯咗！扣除 $${Math.max(10, Math.round(activeQuiz.cost * 0.2)).toLocaleString()}（20% 手續費），睇清重點可以再挑戰！`
                        : "答錯咗！武器補給箱消失（不扣金幣），睇清重點下次再搶！"}
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                  <strong className="font-bold">筆記重點：</strong>
                  {activeQuiz.question.explanation}
                </p>

                <button
                  type="button"
                  onClick={handleFinishQuizModal}
                  className="press mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-slate-900 px-5 text-sm font-bold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-950"
                >
                  繼續遊戲
                  <ArrowRight className="size-4" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <p className="mt-3 text-center text-xs text-slate-500 dark:text-slate-400">
                遊戲已自動暫停 · 可點選答案或按鍵盤 1–4 作答
              </p>
            )}
          </div>
        </div>
      ) : null}

      {/* ==================== VICTORY & MISSED-QUESTION REVIEW MODAL ==================== */}
      {showReviewModal ? (
        <div
          role="dialog"
          aria-modal="true"
          className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/80 p-3 backdrop-blur-sm sm:p-5"
        >
          <div className="max-h-[92%] w-full max-w-2xl overflow-y-auto rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-7 dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-display text-xs font-bold tracking-[0.16em] text-amber-600 dark:text-amber-300">
                  {hud.victoryReached ? "FACTORY COMPLETE · 通關結算" : "REVISION STATS · 溫習統計"}
                </p>
                <h2 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
                  {hud.victoryReached ? "🎉 極地漁廠全面竣工！" : "本局溫習進度與錯題重溫"}
                </h2>
              </div>
              <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-amber-100 text-amber-600 dark:bg-amber-500/20 dark:text-amber-300">
                <Trophy className="size-6" />
              </span>
            </div>

            {/* Stats grid */}
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-2xl bg-slate-100 p-3 text-center dark:bg-slate-800">
                <Clock className="mx-auto size-4 text-sky-600 dark:text-sky-400" />
                <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                  {formatDuration(hud.elapsedSec)}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">遊玩時間</p>
              </div>
              <div className="rounded-2xl bg-slate-100 p-3 text-center dark:bg-slate-800">
                <CheckCircle2 className="mx-auto size-4 text-emerald-600 dark:text-emerald-400" />
                <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                  {accuracy}%
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  答對率（{hud.correctCount}/{totalAnswered}）
                </p>
              </div>
              <div className="rounded-2xl bg-slate-100 p-3 text-center dark:bg-slate-800">
                <Swords className="mx-auto size-4 text-indigo-600 dark:text-indigo-400" />
                <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                  Lv.{hud.weaponLevel}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">武器等級</p>
              </div>
              <div className="rounded-2xl bg-slate-100 p-3 text-center dark:bg-slate-800">
                <Trophy className="mx-auto size-4 text-amber-600 dark:text-amber-400" />
                <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                  {hud.unlockedCount}/{hud.totalUpgrades}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">已解鎖設施</p>
              </div>
            </div>

            {/* Missed Questions Review */}
            <div className="mt-6">
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <AlertCircle className="size-4 text-rose-500" aria-hidden="true" />
                本局錯題重溫（{missedList.length} 題）
              </h3>

              {missedList.length === 0 ? (
                <div className="mt-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">
                  暫時未有答錯題目！繼續保持，考試一定得心應手！
                </div>
              ) : (
                <ul className="mt-3 space-y-3">
                  {missedList.map((m) => (
                    <li
                      key={m.questionId}
                      className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/60"
                    >
                      <p className="text-xs font-bold text-sky-700 dark:text-sky-300">
                        單元{["一", "二", "三", "四", "五"][m.unit - 1]} · {m.subtopic}
                      </p>
                      <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                        {m.prompt}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                        <span className="text-rose-600 line-through dark:text-rose-400">
                          你的選擇：{m.chosenText}
                        </span>
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">
                          正確答案：{m.correctText}
                        </span>
                      </div>
                      <p className="mt-2 rounded-xl bg-white p-2.5 text-xs leading-relaxed text-slate-700 dark:bg-slate-900 dark:text-slate-300">
                        {m.explanation}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleResumeFromReview}
                className="press inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full bg-slate-900 px-5 text-sm font-bold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-950"
              >
                <Play className="size-4 fill-current" aria-hidden="true" />
                {hud.victoryReached ? "繼續無盡經營模式" : "返回遊戲"}
              </button>
              <button
                type="button"
                onClick={handleResetGame}
                className="press inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-slate-300 bg-white px-5 text-sm font-bold text-slate-800 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
              >
                <RotateCcw className="size-4" aria-hidden="true" />
                重新開始／重選單元
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
