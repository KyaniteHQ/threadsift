import { Button as BaseButton } from "@base-ui/react/button";
import type { ComponentProps, KeyboardEvent } from "react";

function pressOnce(event: KeyboardEvent): void {
  if (event.repeat && event.key === "Enter") event.preventDefault();
}

type ButtonProps = Omit<
  ComponentProps<typeof BaseButton>,
  "disabled" | "focusableWhenDisabled" | "render" | "nativeButton" | "style" | "className"
> &
  Readonly<{ className?: string; blocked?: boolean }>;

export function Button({ blocked = false, ...props }: ButtonProps) {
  return <BaseButton focusableWhenDisabled disabled={blocked} onKeyDown={pressOnce} {...props} />;
}
