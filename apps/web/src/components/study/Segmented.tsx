import { RadioGroup } from "radix-ui";
import { cn } from "@/lib/utils";

export interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  onValueChange(value: T): void;
  options: readonly { value: T; label: string }[];
  className?: string;
}

/**
 * A segmented control: one choice of a few, switched instantly. It is a radio group, so arrow keys move and choose, and
 * each option names its state with aria-checked.
 */
export function Segmented<T extends string>({ label, value, onValueChange, options, className }: SegmentedProps<T>) {
  return (
    <RadioGroup.Root
      aria-label={label}
      value={value}
      onValueChange={(next) => onValueChange(next as T)}
      orientation="horizontal"
      className={cn("inline-flex rounded-md border bg-muted p-0.5", className)}
    >
      {options.map((option) => (
        <RadioGroup.Item
          key={option.value}
          value={option.value}
          className={cn(
            "inline-flex h-8 items-center justify-center rounded-[6px] px-3 text-body font-medium outline-none transition-colors pointer-coarse:h-11 pointer-coarse:min-w-11",
            "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
            "data-[state=checked]:bg-card data-[state=checked]:text-foreground data-[state=checked]:shadow-xs data-[state=unchecked]:text-muted-foreground data-[state=unchecked]:hover:text-foreground",
          )}
        >
          {option.label}
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  );
}
