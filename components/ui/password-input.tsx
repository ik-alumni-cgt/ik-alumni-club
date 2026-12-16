"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type Props = Omit<React.ComponentProps<"input">, "type">;

export function PasswordInput({ className, disabled, ...props }: Props) {
  const [isVisible, setIsVisible] = useState(false);
  const Icon = isVisible ? EyeOff : Eye;

  return (
    <div className="relative">
      <Input
        type={isVisible ? "text" : "password"}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        disabled={disabled}
        className={cn("pr-11 [&::-ms-reveal]:hidden", className)}
        {...props}
      />
      <button
        type="button"
        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-md outline-none focus-visible:ring-[3px] disabled:pointer-events-none disabled:opacity-50"
        aria-label={isVisible ? "パスワードを隠す" : "パスワードを表示"}
        disabled={disabled}
        onClick={() => setIsVisible((v) => !v)}
      >
        <Icon className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
