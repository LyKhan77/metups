import raw from "../../demo/demo.json";

export type Seg = { id: number; speaker: number; t: string; text: string };
export const DEMO = raw as {
  title: string;
  meta: string;
  language: string;
  speakers: string[];
  segments: Seg[];
  showcase: number[];
  summary: string;
  decisions: { text: string; cites: number[] }[];
  actions: { owner: string; text: string; due: string; cites: number[] }[];
  open: { text: string; cites: number[] }[];
  comi: { q: string; answer: string; cites: number[]; found: boolean }[];
};
export const seg = (id: number) => DEMO.segments.find((s) => s.id === id)!;
