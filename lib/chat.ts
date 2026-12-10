// 全项目唯一的 LLM 出口：单轮聊天 / 结构化生成。
//
// 边界（别再往里塞别的东西）：
//   lib/chat.ts      单轮。数据由调用方准备好，模型只负责生成。
//   lib/agents/*.ts  多轮 ReAct。模型自己决定调哪些工具取什么数据。
//
// 为什么要这一层：
//  - 取代了原来的 lib/llm.ts（裸 fetch）和散落各处的 `raw.match(/\{[\s\S]*\}/)`。
//  - 结构化输出由 zod schema 约束，拿到类型化对象，不用再从文字里抠 JSON。
//  - 模型实例集中一处，换模型 / 调温度只改这里。

import { ChatDeepSeek } from "@langchain/deepseek";
import type { z } from "zod";

let _model: ChatDeepSeek | null = null;

/** 懒加载模型实例：构建期没有 env 也不会炸，只有真正调用时才检查 key。 */
export function deepseekModel(): ChatDeepSeek {
  if (!_model) {
    const apiKey = process.env.DEEPSEEK_API_KEY;
    if (!apiKey) {
      throw new Error("缺少 DEEPSEEK_API_KEY，请在 .env.local 配置");
    }
    _model = new ChatDeepSeek({
      model: "deepseek-chat",
      apiKey,
      temperature: 0.7,
      maxTokens: 800,
    });
  }
  return _model;
}

/** 结构化的单轮生成：按 zod schema 返回对象。 */
export async function generateStructured<T extends z.ZodTypeAny>(
  schema: T,
  prompt: string,
  opts?: { name?: string }
): Promise<z.infer<T>> {
  const runnable = deepseekModel().withStructuredOutput(schema, {
    name: opts?.name ?? "output",
  });
  return (await runnable.invoke(prompt)) as z.infer<T>;
}

/** 纯文本的单轮生成：给不需要结构化的场景（晨间建议、评估等）。 */
export async function generateText(prompt: string): Promise<string> {
  const res = await deepseekModel().invoke(prompt);
  return typeof res.content === "string" ? res.content : JSON.stringify(res.content);
}
