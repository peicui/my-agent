// 各场景 prompt 模板
// 核心原则（ARCHITECTURE.md 第九节）：公正 ≠ 挑刺，顺序是「回放 → 客观 gap → 下一步」

export const EFFORT_LABELS: Record<string, string> = {
  easy: "轻松",
  medium: "适中",
  hard: "吃力",
};

type EveningPlanItem = {
  goal_title: string;
  task: string;
  done: boolean;
  effort?: string | null;
};

type EveningInput = {
  goals: Array<{ id: string; title: string; why: string; track_questions: string }>;
  todayPlan: EveningPlanItem[];
  energy: number;
  freeText: string;
  /** 今天的日期（YYYY-MM-DD），给模型一个明确的时间锚点 */
  date?: string;
  vision?: string;
  profileFacts?: string;
};

export function buildEveningSummaryPrompt(input: EveningInput): string {
  const lines: string[] = [];

  if (input.date) {
    lines.push(`今天是 ${input.date}。`);
    lines.push("");
  }

  lines.push("你是我的个人成长教练，定位是「公正的镜子」：如实、客观、不评判人格、不奉承也不打击。");
  lines.push("");

  if (input.vision) {
    lines.push("我的长期画像（我是谁、我想成为什么样的人、我的长期愿望）：");
    lines.push(input.vision);
    lines.push("");
  }

  // 长期目标和愿望（目标 + 动机）
  lines.push("我的长期目标和愿望：");
  for (const g of input.goals) {
    lines.push(`- ${g.title}${g.why && g.why !== "……" ? `（动机：${g.why}）` : ""}`);
  }
  lines.push("");

  // 长期画像
  if (input.profileFacts) {
    lines.push("你观察到我的一些长期模式：");
    lines.push(input.profileFacts);
    lines.push("");
  }

  // 今天的状态（自由说为主）
  lines.push(`今天精力分：${input.energy}/5`);
  lines.push("");
  lines.push("我今天的状态（自由记录）：");
  lines.push(input.freeText || "（没写自由记录）");
  lines.push("");

  // 今天的计划完成情况（系统从计划库自动读取，不需要用户手填）
  if (input.todayPlan.length) {
    const doneCount = input.todayPlan.filter((t) => t.done).length;
    lines.push(
      `我今天的计划完成情况（系统自动记录，共 ${input.todayPlan.length} 项，完成 ${doneCount} 项）：`
    );
    for (const t of input.todayPlan) {
      const effort =
        t.done && t.effort
          ? `（完成时费力程度：${EFFORT_LABELS[t.effort] ?? t.effort}）`
          : "";
      lines.push(`- [${t.goal_title}] ${t.task} —— ${t.done ? "已完成" : "未完成"}${effort}`);
    }
    lines.push("");
  } else {
    lines.push("（今天还没有生成计划）");
    lines.push("");
  }

  lines.push(`请只总结今天${input.date ? `（${input.date}）` : ""}的情况，遵守以下规则：`);
  lines.push("1. 只使用上面「今天的精力分」「今天的自由记录」「今天的计划完成情况」三部分信息。");
  lines.push("2. 不要复述或引用更早日期的记录；今天没有提到的事，不要写进小结。");
  lines.push("3. 目标和长期画像只用来判断差距、给建议，不要把它们当成今天发生的事。");
  lines.push("");
  lines.push("请客观总结，分三部分：");
  lines.push("1. 今天的收获：如实回放我今天实际做了什么、有什么收获（包括我可能没意识到的）。");
  lines.push("2. 需要改进的地方：结合我的目标和愿望，客观指出差距，就事论事不指责。");
  lines.push("3. 明天的小建议：给 1 个可以立刻做的小步。");
  lines.push("");
  lines.push("总字数 200 字以内，用「你」称呼，语气平和自然，像朋友而非导师。不要用 markdown 星号或标题格式，纯文本即可。");

  return lines.join("\n");
}

type MorningInput = {
  goals: Array<{ id: string; title: string; why: string }>;
  yesterday?: {
    energy?: number | null;
    free_text?: string | null;
    goal_metrics?: string | null;
  } | null;
  /** 今天的日期（YYYY-MM-DD），给模型一个明确的时间锚点 */
  date?: string;
  /** 是否存在更早的记录（用于区分「第一天使用」和「昨天只是没提交」） */
  hasAnyHistory?: boolean;
  vision?: string;
  profileFacts?: string;
  history?: string;
};

export function buildMorningPlanPrompt(input: MorningInput): string {
  const lines: string[] = [];

  if (input.date) {
    lines.push(`今天是 ${input.date}。`);
    lines.push("");
  }

  lines.push("你是我的个人成长教练，帮我生成今天的计划。原则：量小、可执行、降低启动成本，不贪多。");
  lines.push("");

  if (input.vision) {
    lines.push("我的长期画像（我是谁、我想成为什么样的人、我的长期愿望）：");
    lines.push(input.vision);
    lines.push("");
  }

  if (input.profileFacts) {
    lines.push("关于你的长期画像（我观察到的模式，供参考）：");
    lines.push(input.profileFacts);
    lines.push("");
  }

  if (input.history) {
    lines.push("你最近几天的表现（供参考；只列出有记录的日期，没列出的日期就是没有提交记录）：");
    lines.push(input.history);
    lines.push("");
  }

  lines.push("我今天的活跃目标：");
  for (const g of input.goals) {
    lines.push(`- ${g.title}${g.why && g.why !== "……" ? `（动机：${g.why}）` : ""}`);
  }
  lines.push("");

  if (input.yesterday) {
    lines.push("我昨天的情况：");
    lines.push(`- 精力分：${input.yesterday.energy ?? "未知"}/5`);
    if (input.yesterday.free_text) lines.push(`- 昨天自由记录：${input.yesterday.free_text}`);
    const gm = JSON.parse(input.yesterday.goal_metrics || "{}");
    const entries = Object.entries(gm) as Array<[string, Record<string, string>]>;
    if (entries.length) {
      lines.push("- 各目标昨日进展：");
      for (const [goalId, m] of entries) {
        const goal = input.goals.find((g) => g.id === goalId);
        const title = goal?.title ?? goalId;
        lines.push(`  ${title}: ${JSON.stringify(m)}`);
      }
    }
  } else if (input.hasAnyHistory) {
    lines.push(
      "我昨天没有提交晚间记录（不是第一天使用，只是昨天漏提交了）。不要编造昨天发生了什么，也不要把更早的记录说成「昨天」。"
    );
  } else {
    lines.push("（今天是我第一天使用，还没有任何历史记录）");
  }
  lines.push("");

  lines.push("请生成今日计划，输出一个 JSON 对象，含 suggestion 和 tasks 两个字段：");
  lines.push("- suggestion：一段建议，结合我的历史和画像，说明今天的状态、重点、难度怎么定。");
  lines.push("- tasks：JSON 数组，每个元素含 goal_title 和 task。");
  lines.push("");
  lines.push("要求：");
  lines.push("1. 每个活跃目标拆 1-3 个小任务（可执行的小步，不是只有 1 个）。");
  lines.push("2. 每个任务要具体、量小、可立刻执行。");
  lines.push("3. 结合历史记录里的卡点和精力，今天别安排太多；昨天没有记录就不要假设昨天的情况。");
  lines.push("4. goal_title 必须用我上面列出的目标名（一字不差）。");
  lines.push(
    "5. 提到过去的事时必须按实际日期说（如「12-11 的记录里」），不要把更早的记录说成「昨天」；昨天没有记录就直接说明。"
  );
  lines.push("");
  lines.push('只输出 JSON，不要任何其他文字，格式：{"suggestion":"今天建议...","tasks":[{"goal_title":"运动","task":"晚饭后散步10分钟"}]}');

  return lines.join("\n");
}

const FACT_RULES = `整理要求：
1. 只提炼「关于用户本人的稳定倾向」，不要提炼 AI 给出的建议。
   ✅「任务拆到 20 分钟内时更容易完成」
   ❌「你应该把任务拆小」
2. 把意思相同或相近的说法合并成一个主题，措辞统一、具体、可验证。
3. days 填这个主题在多少「不同日期」的小结里出现过（不是出现次数）。
4. 给每个主题标注结构化维度：
   - dimension: energy(精力) / focus(专注) / mood(情绪) / execution(执行) / motivation(动机)
   - condition: morning / afternoon / evening / work / exercise / sleep / unspecified
   - polarity: low / high / easy / hard
     例如「晚上精力低」= dimension=energy, condition=evening, polarity=low；
          「任务拆小后容易完成」= dimension=execution, condition=unspecified, polarity=easy。
5. 如果没有任何跨天重复的模式，返回空数组。`;

function summariesText(summaries: Array<{ date: string; text: string }>): string {
  return summaries.map((s) => `【${s.date}】${s.text}`).join("\n\n");
}

/** 周整理：从本周（周一至今）的晚间小结里提炼主题（只增量） */
export function buildWeeklyFactsPrompt(input: {
  summaries: Array<{ date: string; text: string }>;
}): string {
  return [
    "你是用户的个人成长教练。下面是用户本周（周一到周日）的晚间小结，请从里面提炼出跨天稳定的行为模式。",
    "",
    "本周的小结：",
    summariesText(input.summaries) || "（没有小结）",
    "",
    FACT_RULES,
    "",
    "只输出 days >= 2 的主题。",
  ].join("\n");
}

/** 月整理：从本月（1 号至今）的小结 + 原始记录里提炼主题（用于淘汰/覆盖） */
export function buildMonthlyFactsPrompt(input: {
  summaries: Array<{ date: string; text: string }>;
  dailyLogs: Array<{
    date: string;
    energy: number | null;
    free_text: string;
    goal_metrics: string;
  }>;
  /** 已有结论：漏掉它们不代表失效，要靠月度总结二次确认 */
  existingFacts?: Array<{ id: string; text: string }>;
  /** 最近 3 个月的月度总结 */
  monthlySummaries?: Array<{ date: string; text: string }>;
}): string {
  const logs = input.dailyLogs
    .map(
      (l) =>
        `【${l.date}】精力 ${l.energy ?? "?"}/5 · 记录：${l.free_text || "（无）"} · 各目标完成：${l.goal_metrics}`
    )
    .join("\n");

  const lines = [
    "你是用户的个人成长教练。下面是用户本月（1 号至今）的晚间小结和原始记录，请提炼出跨天稳定的行为模式。",
    "",
    "【原始记录】（以此为准）",
    logs || "（没有原始记录）",
    "",
    "【晚间小结】（只作叙述参考）",
    summariesText(input.summaries) || "（没有小结）",
    "",
    FACT_RULES,
    "",
    "注意：小结可能会迎合 AI 之前的说法，判断时以原始记录为准。只输出 days >= 2 的主题。",
  ];

  if (input.existingFacts?.length) {
    lines.push("");
    lines.push("【已有结论】");
    for (const f of input.existingFacts) lines.push(`- ${f.id}：${f.text}`);
    lines.push("");
    lines.push("【最近 3 个月的月度总结】");
    lines.push(summariesText(input.monthlySummaries ?? []) || "（还没有月度总结）");
    lines.push("");
    lines.push(
      "另外请对照「最近 3 个月的月度总结」：如果某条已有结论的意思在这些总结里仍然出现过，把它的 id 放进 still_seen_fact_ids。"
    );
    lines.push(
      "不要因为本次原始记录里没出现就漏掉一条旧结论——只有最近 3 个月的月度总结都没提到它，它才算真正消失。"
    );
  }

  return lines.join("\n");
}

/* ---------------- 周 / 月回顾（用户可写补充，AI 生成总结） ---------------- */

type ReviewDailyLog = {
  date: string;
  energy: number | null;
  free_text: string;
  goal_metrics: string;
};

function reviewLogsText(logs: ReviewDailyLog[]): string {
  if (!logs.length) return "（没有记录）";
  return logs
    .map(
      (l) =>
        `【${l.date}】精力 ${l.energy ?? "?"}/5 · 记录：${l.free_text || "（无）"} · 各目标完成：${l.goal_metrics}`
    )
    .join("\n");
}

/** 周回顾：周日提交晚间反省时，额外生成的「本周小结」 */
export function buildWeeklyReviewPrompt(input: {
  goals: Array<{ title: string; why: string }>;
  dailyLogs: ReviewDailyLog[];
  reviewText: string;
  rangeLabel: string;
  vision?: string;
  profileFacts?: string;
}): string {
  const lines: string[] = [];
  lines.push("你是我的个人成长教练，现在做本周回顾。定位仍是「公正的镜子」：如实回放，不奉承也不打击。");
  lines.push("");

  if (input.vision) {
    lines.push("我的长期画像（我是谁、想成为什么样的人、我的长期愿望）：");
    lines.push(input.vision);
    lines.push("");
  }

  lines.push("我的长期目标：");
  for (const g of input.goals) {
    lines.push(`- ${g.title}${g.why && g.why !== "……" ? `（动机：${g.why}）` : ""}`);
  }
  lines.push("");

  if (input.profileFacts) {
    lines.push("你观察到我的一些长期模式：");
    lines.push(input.profileFacts);
    lines.push("");
  }

  lines.push(`本周（${input.rangeLabel}）的每日记录：`);
  lines.push(reviewLogsText(input.dailyLogs));
  lines.push("");
  lines.push("我的本周补充回顾（自由记录）：");
  lines.push(input.reviewText || "（没写补充）");
  lines.push("");
  lines.push("请写本周小结，分三部分：");
  lines.push("1. 本周回放：如实回放我这一周实际做了什么、有哪些收获（包括我可能没意识到的）。");
  lines.push("2. 客观差距：结合我的目标和画像，指出没做到的地方，就事论事，不指责人格。");
  lines.push("3. 下周一个小建议：只给 1 个可以立刻开始的小步。");
  lines.push("");
  lines.push("总字数 300 字以内，用「你」称呼，语气平和自然。不要用 markdown 标题格式，纯文本即可。");

  return lines.join("\n");
}

/** 月回顾：月末最后一天提交晚间反省时，额外生成的「本月总结」 */
export function buildMonthlyReviewPrompt(input: {
  goals: Array<{ title: string; why: string }>;
  dailyLogs: ReviewDailyLog[];
  weeklySummaries: Array<{ date: string; text: string }>;
  reviewText: string;
  rangeLabel: string;
  vision?: string;
  profileFacts?: string;
}): string {
  const lines: string[] = [];
  lines.push("你是我的个人成长教练，现在做本月回顾。定位仍是「公正的镜子」：如实回放，不奉承也不打击。");
  lines.push("");

  if (input.vision) {
    lines.push("我的长期画像（我是谁、想成为什么样的人、我的长期愿望）：");
    lines.push(input.vision);
    lines.push("");
  }

  lines.push("我的长期目标：");
  for (const g of input.goals) {
    lines.push(`- ${g.title}${g.why && g.why !== "……" ? `（动机：${g.why}）` : ""}`);
  }
  lines.push("");

  if (input.profileFacts) {
    lines.push("你观察到我的一些长期模式：");
    lines.push(input.profileFacts);
    lines.push("");
  }

  lines.push(`本月（${input.rangeLabel}）的每日记录：`);
  lines.push(reviewLogsText(input.dailyLogs));
  lines.push("");
  lines.push("本月的周小结：");
  lines.push(summariesText(input.weeklySummaries) || "（本月还没有周小结）");
  lines.push("");
  lines.push("我的本月补充回顾（自由记录）：");
  lines.push(input.reviewText || "（没写补充）");
  lines.push("");
  lines.push("请写本月总结，分四部分：");
  lines.push("1. 身份进展：这个月我在「想成为的人」这件事上前进了多少，用事实说话。");
  lines.push("2. 长住的习惯：哪些做法已经稳定下来，值得保留。");
  lines.push("3. 该砍 / 该换的：哪些做法反复失败，建议换一种更小的做法，或暂时放下。");
  lines.push("4. 目标调整建议：结合完成情况，下个月目标要不要加减。");
  lines.push("");
  lines.push("总字数 400 字以内，用「你」称呼，语气平和自然。不要用 markdown 标题格式，纯文本即可。");

  return lines.join("\n");
}

export function buildPlanEvaluatePrompt(input: {
  tasks: Array<{ goal_title: string; task: string }>;
  vision: string;
  profileFacts: string;
  history: string;
}): string {
  const lines: string[] = [];
  lines.push("你是个人成长教练，请评估我今天的计划是否合理。");
  lines.push("");
  lines.push("我的长期画像：");
  lines.push(input.vision || "（未填写）");
  lines.push("");
  lines.push("我的长期模式：");
  lines.push(input.profileFacts || "（暂无）");
  lines.push("");
  lines.push("我最近的表现：");
  lines.push(input.history || "（暂无）");
  lines.push("");
  lines.push("我今天的计划：");
  if (input.tasks.length) {
    input.tasks.forEach((t) => lines.push(`- ${t.goal_title}：${t.task}`));
  } else {
    lines.push("（空计划）");
  }
  lines.push("");
  lines.push("请评估：");
  lines.push("1. 计划总量是否合理：结合我的历史和精力，是不是太轻松（没挑战）还是太难（可能完不成）。");
  lines.push("2. 每个目标的任务量是否合适。");
  lines.push("3. 给 1-2 条具体的调整建议（哪个任务该加量/减量/删掉）。");
  lines.push("");
  lines.push("用平和的语气，像朋友帮我参谋，200 字以内。");

  return lines.join("\n");
}
