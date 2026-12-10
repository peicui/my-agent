// 晨间计划的生成窗口：早上 6:00–9:00，且一天只能生成一次。
//
// 这里是唯一真相源：服务端用它做校验（防止绕过 UI 直接打接口），
// 客户端用它决定按钮状态和提示文案。两边不能各写一套。

export const MORNING_WINDOW_START = 6;
export const MORNING_WINDOW_END = 9;

export type MorningWindowReason =
  | "ok"
  | "too-early"
  | "too-late"
  | "already-generated";

export type MorningWindow = {
  canGenerate: boolean;
  /** 当前是否处在 6:00–9:00 的时间窗内（只看时间，不看是否已生成） */
  inWindow: boolean;
  reason: MorningWindowReason;
  /** 面向用户的一句话说明，不能生成时说明原因 */
  message: string;
  /** 服务器当前时间 HH:mm，便于页面显示 */
  now: string;
};

function formatTime(d: Date): string {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function getMorningWindow(
  hasPlanToday: boolean,
  now: Date = new Date()
): MorningWindow {
  const nowText = formatTime(now);
  // 用「分钟数」比较，避免 8:59 被算成已经过了 9 点
  const minutes = now.getHours() * 60 + now.getMinutes();
  const start = MORNING_WINDOW_START * 60;
  const end = MORNING_WINDOW_END * 60;
  const inWindow = minutes >= start && minutes < end;

  if (hasPlanToday) {
    return {
      canGenerate: false,
      inWindow,
      reason: "already-generated",
      message: `今天的计划已经生成过了，一天只能生成一次，不能再生成新的。现在是 ${nowText}。`,
      now: nowText,
    };
  }

  if (minutes < start) {
    return {
      canGenerate: false,
      inWindow,
      reason: "too-early",
      message: `现在是 ${nowText}，完整计划只能在早上 ${MORNING_WINDOW_START}:00–${MORNING_WINDOW_END}:00 之间生成。还没到时间。`,
      now: nowText,
    };
  }

  if (minutes >= end) {
    return {
      canGenerate: false,
      inWindow,
      reason: "too-late",
      message: `现在是 ${nowText}，今天 ${MORNING_WINDOW_START}:00–${MORNING_WINDOW_END}:00 的生成窗口已经过了，不能再生成新计划。`,
      now: nowText,
    };
  }

  return {
    canGenerate: true,
    inWindow,
    reason: "ok",
    message: `现在 ${nowText}，可以生成今天的计划（${MORNING_WINDOW_START}:00–${MORNING_WINDOW_END}:00 内，一天一次）。`,
    now: nowText,
  };
}

/**
 * 计划是否锁定（不能编辑任务）。
 * 规则：计划一旦生成就锁定；不在 6:00–9:00 时段内同样锁定。
 * 前端用它决定按钮/编辑开关，后端用它拒绝 PATCH。
 */
export function isPlanLocked(
  hasPlanToday: boolean,
  now: Date = new Date()
): boolean {
  return hasPlanToday || !getMorningWindow(false, now).inWindow;
}
