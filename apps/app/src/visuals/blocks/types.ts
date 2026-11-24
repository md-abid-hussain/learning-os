import type { VisualBlock } from "@learning-os/schema";

type Of<T extends VisualBlock["type"]> = Extract<VisualBlock, { type: T }>;
export type Chart = Of<"chart">;
export type MathB = Of<"math">;
export type TableB = Of<"table">;
export type StepsB = Of<"steps">;
export type CardsB = Of<"cards">;
export type QuizB = Of<"quiz">;
export type CalloutB = Of<"callout">;
export type TimelineB = Of<"timeline">;
