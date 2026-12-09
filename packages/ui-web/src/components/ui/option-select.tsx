import { cn } from "@rakazo/ui-web/lib/utils";
import type { ReactNode } from "react";
import type { FieldSize } from "../../lib/control-size.js";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./select.js";

type SelectOption<T extends string> = {
  readonly value: T;
  readonly label: string;
  readonly disabled?: boolean;
  /** Drawn before the label in the menu (and in the trigger when `showSelectedIcon` is set). */
  readonly icon?: ReactNode;
};

/**
 * A dropdown over a fixed list of options: the app's menu, never the browser's own, so every
 * dropdown looks and behaves the same. Give it an `id` to pair it with a `FieldLabel`.
 */
function OptionSelect<T extends string>({
  id,
  value,
  options,
  onValueChange,
  placeholder,
  disabled = false,
  required = false,
  size = "default",
  showSelectedIcon = false,
  className,
  "aria-label": ariaLabel,
  "aria-labelledby": labelledBy,
  "data-testid": testId,
}: {
  id?: string;
  /** null shows nothing chosen yet. */
  value: T | null;
  options: readonly SelectOption<T>[];
  onValueChange: (value: T) => void;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  size?: FieldSize;
  /** Render the selected option's `icon` inside the closed trigger as well as in the menu. */
  showSelectedIcon?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "data-testid"?: string;
}) {
  const selectedOption =
    value === null ? undefined : options.find((entry) => entry.value === value);
  return (
    <Select
      value={value}
      items={options}
      disabled={disabled}
      required={required}
      onValueChange={(next) => {
        const option = options.find((entry) => entry.value === next);
        if (option) onValueChange(option.value);
      }}
    >
      <SelectTrigger
        id={id}
        size={size}
        aria-label={ariaLabel}
        aria-labelledby={labelledBy}
        data-testid={testId}
        className={cn("w-full min-w-0", className)}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          {showSelectedIcon && selectedOption?.icon ? (
            <span className="inline-flex shrink-0 items-center">{selectedOption.icon}</span>
          ) : null}
          <SelectValue placeholder={placeholder} className="block min-w-0 truncate" />
        </span>
      </SelectTrigger>
      {/* As wide as its longest option, never narrower than the button. */}
      <SelectContent className="w-max max-w-(--available-width) min-w-(--anchor-width)">
        <SelectGroup>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
              {option.icon}
              {option.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

export type { SelectOption };
export { OptionSelect };
