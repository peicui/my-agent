// 结构化输出的 schema —— 模型输出契约的唯一真相源。
// 取代散落在各 route 里的 `JSON.parse(raw.match(/\{[\s\S]*\}/))`。

import { z } from "zod";

/** 晨间计划：suggestion + 拆好的任务 */
export const MorningPlanSchema = z.object({
  suggestion: z
    .string()
    .describe("结合用户的历史和画像，说明今天的状态、重点、以及难度该怎么定"),
  tasks: z
    .array(
      z.object({
        goal_title: z.string().describe("必须逐字等于给定的活跃目标名之一"),
        task: z.string().describe("具体、量小、可立刻执行的小步"),
      })
    )
    .describe("每个活跃目标拆 1-3 个小任务"),
});
export type MorningPlan = z.infer<typeof MorningPlanSchema>;

/** 长期模式整理：从多天小结里聚类出的主题 */
export const FactThemeSchema = z.object({
  text: z.string().describe("一句关于用户本人的稳定倾向，具体、可验证"),
  dimension: z
    .enum(["energy", "focus", "mood", "execution", "motivation", "unspecified"])
    .describe("energy=精力 focus=专注 mood=情绪 execution=执行 motivation=动机"),
  condition: z
    .enum(["morning", "afternoon", "evening", "work", "exercise", "sleep", "unspecified"])
    .describe("这个模式发生在什么场景"),
  polarity: z
    .enum(["low", "high", "easy", "hard", "unknown"])
    .describe("结论方向；例如精力 low=偏低，任务 easy=容易完成"),
  days: z.number().int().min(1).max(31).describe("在多少「不同日期」的小结里出现过"),
});

export const FactThemesSchema = z.object({
  themes: z.array(FactThemeSchema).describe("整理出的主题；没有就返回空数组"),
});
export type FactThemes = z.infer<typeof FactThemesSchema>;

/**
 * 月度整理：除了主题，还要判断「旧结论是否仍被最近 3 个月的月度总结提到」。
 * 提取时漏掉的旧 fact 不能直接退休，要靠这个列表保住。
 */
export const MonthlyFactThemesSchema = FactThemesSchema.extend({
  still_seen_fact_ids: z
    .array(z.string())
    .optional()
    .describe("已有结论中，在最近 3 个月的月度总结里仍然出现过的条目 id"),
});
export type MonthlyFactThemes = z.infer<typeof MonthlyFactThemesSchema>;
