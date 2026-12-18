import React, { useEffect, useState, type ReactNode } from "react";
import { Box, Text, useInput } from "ink";

const FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

export function Spinner({ label }: { label: string }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setI((n) => (n + 1) % FRAMES.length), 80);
    return () => clearInterval(id);
  }, []);
  return (
    <Text>
      <Text color="cyan">{FRAMES[i]}</Text> {label}
    </Text>
  );
}

export interface Item<V> {
  value: V;
  label: ReactNode;
}

/** Daftar pilihan dengan panah atas/bawah, Enter memilih, q atau Esc keluar. `detail` menerangkan baris yang disorot. */
export function Select<V>({ items, initial = 0, onSubmit, onQuit, detail }: { items: Item<V>[]; initial?: number; onSubmit: (v: V) => void; onQuit?: () => void; detail?: (v: V) => ReactNode }) {
  const [index, setIndex] = useState(initial);
  useInput((input, key) => {
    if (key.upArrow) setIndex((i) => Math.max(0, i - 1));
    else if (key.downArrow) setIndex((i) => Math.min(items.length - 1, i + 1));
    else if (key.return) onSubmit(items[index]!.value);
    else if (input === "q" || key.escape) onQuit?.();
  });
  return (
    <Box flexDirection="column">
      {items.map((item, i) => (
        <Text key={i} color={i === index ? "cyan" : undefined} bold={i === index}>
          {i === index ? "❯ " : "  "}
          {item.label}
        </Text>
      ))}
      {detail ? <Box marginTop={1}>{detail(items[index]!.value)}</Box> : null}
    </Box>
  );
}

/** Pertanyaan y/n. Enter memilih bawaan. */
export function Confirm({ question, defaultYes, onAnswer }: { question: string; defaultYes: boolean; onAnswer: (yes: boolean) => void }) {
  useInput((input, key) => {
    if (input === "y" || input === "Y") onAnswer(true);
    else if (input === "n" || input === "N" || key.escape) onAnswer(false);
    else if (key.return) onAnswer(defaultYes);
  });
  return <Text color="yellow">{question}</Text>;
}
