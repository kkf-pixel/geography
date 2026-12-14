import { ArrowRight, Snowflake } from "lucide-react";
import Link from "next/link";
import type { GradeId } from "@/lib/curriculum";

export function IceFactoryLink({ grade }: { grade: GradeId }) {
  const isS1 = grade === "s1";
  const href = isS1 ? "/s1/ice-factory" : "/s2/ice-factory";
  const badgeTone = isS1
    ? "bg-blue-50 text-blue-800 dark:bg-blue-500/15 dark:text-sky-200"
    : "bg-orange-50 text-orange-800 dark:bg-orange-500/15 dark:text-orange-200";
  const badgeLabel = isS1 ? "考試總溫習 · 單元 1–5" : "考試總溫習 · 單元 1–5";
  const description = isS1
    ? "橫跨 8 大極地園區（破冰切魚、熱魚湯、炭火煙燻、壽司吧、魚油站、罐頭廠、海味市集至海鮮皇宮）！每次踩格升級或拾取武器箱都要答中中一地理題（單元 1.1–5.4，共 27 項升級＋7 階武器，附錯題重溫）。"
    : "橫跨 8 大極地園區（破冰切魚、熱魚湯、炭火煙燻、壽司吧、魚油站、罐頭廠、海味市集至海鮮皇宮）！每次踩格升級或拾取武器箱都要答中中二地理題（單元 1.1–5.2，共 27 項升級＋7 階武器，附錯題重溫）。";

  return (
    <section className="rounded-3xl border border-sky-200/80 bg-white/95 p-5 shadow-sm sm:p-8 dark:border-sky-800/60 dark:bg-slate-900/90">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-display text-xs font-semibold tracking-[0.18em] text-sky-600 dark:text-sky-300">
            ICE FISHING FACTORY · NEW
          </p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight">
            極地漁廠大亨
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {description}
          </p>
        </div>
        <span
          className={`inline-flex min-h-10 items-center gap-2 self-start rounded-full px-3 text-sm font-bold ${badgeTone}`}
        >
          <Snowflake className="size-4" aria-hidden="true" />
          {badgeLabel}
        </span>
      </div>
      <Link
        href={href}
        className="press mt-6 inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-slate-900 px-6 text-sm font-bold text-white dark:bg-white dark:text-slate-950"
      >
        開始遊戲
        <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </section>
  );
}
