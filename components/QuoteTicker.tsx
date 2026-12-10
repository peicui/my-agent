"use client";

import { useEffect, useState } from "react";

const QUOTES = [
  "你不需要很厉害才能开始，但你需要开始才能很厉害。",
  "每天进步 1%，一年后是 37 倍。",
  "行动是治愈焦虑的良药。",
  "今天不想做，恰恰是最该做的时候。",
  "微小习惯，长期坚持，就是复利。",
  "先完成，再完美。",
  "慢就是快，少就是多。",
  "状态不好时，做最小的一步就够了。",
  "坚持记录，就是在给自己积累反馈。",
  "你已经比昨天的自己更好了。",
  "自律不是自我惩罚，是自我尊重。",
  "要有复仇般的态度去成长",
  "今天不走，明天要跑",
  "自律的苦轻如鸿毛，而后悔的痛生不如死",
  "弱者才渴望确定性，强者在羞耻感中开天辟地",
  "很多人太在意自己的情绪了，跳过情绪去解决事情，回头看，情绪消失了",
  "十年后的你，由现在的你决定",
  "从0到1很难，但是1之后就是惯性",
  "努力到无能为力",
  "无法重来的一生要尽量活的快乐和自由",
  "只有足够努力，才能看起来毫不费力"
];

export default function QuoteTicker() {
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    // 随机只在客户端执行（避免预渲染/客户端结果不一致）：
    // 放到下一帧再设，等水合完成后再随机，不会产生 hydration 不一致。
    const raf = requestAnimationFrame(() => {
      setIdx(Math.floor(Math.random() * QUOTES.length));
    });
    const timer = setInterval(() => {
      setIdx((i) => (i + 1) % QUOTES.length);
    }, 8000);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(timer);
    };
  }, []);

  return (
    <span className="text-sm text-gray-500 italic">{QUOTES[idx]}</span>
  );
}
