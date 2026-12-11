import { useEffect, useRef, useState } from "react";

interface Props {
  initial: string;
  onCommit(value: string): void;
  onCancel(): void;
  className?: string;
}

/** Text field used for inline rename: Enter or blur saves, Escape cancels. */
export function InlineInput({ initial, onCommit, onCancel, className }: Props) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const finish = (commit: boolean) => {
    if (done.current) return;
    done.current = true;
    if (commit) onCommit(value);
    else onCancel();
  };

  return (
    <input
      ref={ref}
      className={`inline-input ${className ?? ""}`}
      value={value}
      spellCheck={false}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(true);
        if (e.key === "Escape") finish(false);
      }}
      onClick={(e) => e.stopPropagation()}
    />
  );
}
