"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useT } from "@/i18n/provider";
import { COMI_LABEL_KEYS, type ComiState } from "@/lib/comiState";
import s from "./comi.module.css";

type Props = {
  state: ComiState;
  /** Sisi gambar dalam piksel (pakai 40, 68, 72, 116, atau 170). */
  size: number;
  /** Denyut inti saat menjawab (≈0,95 sampai 1,09), dipicu pemanggil per potongan teks. Tanpa ini, denyutnya acak. */
  amplitude?: number;
};

const UP = "M12 122 A88 16 0 0 1 188 122";
const LO = "M12 122 A88 16 0 0 0 188 122";
const AMP_MIN = 0.8;
const AMP_MAX = 1.3;
const REDUCED = "(prefers-reduced-motion: reduce)";

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(REDUCED);
    setReduced(query.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    query.addEventListener?.("change", onChange);
    return () => query.removeEventListener?.("change", onChange);
  }, []);
  return reduced;
}

function Disk({ d, flow, id }: { d: string; flow: string; id: string }) {
  return (
    <g className={s.disk}>
      <g transform="rotate(-10 100 122)">
        <path d={d} fill="none" stroke={`url(#pd${id})`} strokeWidth="15" strokeLinecap="round" opacity=".5" filter={`url(#pg${id})`} />
        <path d={d} fill="none" stroke={`url(#pd${id})`} strokeWidth="8" strokeLinecap="round" />
        <path className={`${s.fl} ${flow}`} d={d} fill="none" stroke="#fff6e0" strokeOpacity=".8" strokeWidth="2.4" strokeLinecap="round" />
      </g>
    </g>
  );
}

function Spark({ x, y, scale, cls }: { x: number; y: number; scale: number; cls?: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <path className={`${s.spark} ${cls ?? ""}`} d="M0 -5 L1.4 -1.4 L5 0 L1.4 1.4 L0 5 L-1.4 1.4 L-5 0 L-1.4 -1.4Z" fill="#fff1cf" />
    </g>
  );
}

/** Comi, makhluk lubang hitam kosmik: wajah di cakrawala saat siaga, inti berputar saat berpikir dan menjawab. Gerak sepenuhnya di CSS. */
export default function Comi({ state, size, amplitude }: Props) {
  const t = useT();
  const id = useId(); // unik per instans; sejak React 19.2 formatnya (_r_0_) aman dipakai di url(#...)
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = (v: number) => el.style.setProperty("--amp", String(v));
    set(1);
    if (state !== "speaking" || reduced) return;
    if (amplitude !== undefined) {
      set(Math.min(AMP_MAX, Math.max(AMP_MIN, amplitude)));
      return () => set(1);
    }
    const timer = setInterval(() => set(Number((0.95 + Math.random() * 0.14).toFixed(3))), 140);
    return () => {
      clearInterval(timer);
      set(1);
    };
  }, [state, amplitude, reduced]);

  return (
    <div ref={ref} className={s.wrap} data-state={state} style={{ "--ps": `${size}px` } as React.CSSProperties}>
      <svg className={s.persona} viewBox="0 0 200 200" role="img" aria-label={t(COMI_LABEL_KEYS[state])}>
        <defs>
          <radialGradient id={`pa${id}`} cx="50%" cy="50%" r="50%">
            <stop offset="0" stopColor="#ff9a3d" stopOpacity=".9" />
            <stop offset=".55" stopColor="#ff4f8b" stopOpacity=".6" />
            <stop offset="1" stopColor="#c13bd6" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`pd${id}`} gradientUnits="userSpaceOnUse" x1="10" y1="0" x2="190" y2="0">
            <stop offset="0" stopColor="#c13bd6" />
            <stop offset=".22" stopColor="#ff4f8b" />
            <stop offset=".5" stopColor="#ffe3a3" />
            <stop offset=".78" stopColor="#ff9a3d" />
            <stop offset="1" stopColor="#ff4f8b" />
          </linearGradient>
          <linearGradient id={`pp${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fff1cf" />
            <stop offset=".5" stopColor="#ff9a3d" />
            <stop offset="1" stopColor="#ff4f8b" />
          </linearGradient>
          <radialGradient id={`pb${id}`} cx="50%" cy="34%" r="70%">
            <stop offset="0" stopColor="#201a28" />
            <stop offset=".65" stopColor="#07060b" />
            <stop offset="1" stopColor="#000" />
          </radialGradient>
          <linearGradient id={`pj${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffe3a3" stopOpacity="0" />
            <stop offset="1" stopColor="#ffe3a3" stopOpacity=".95" />
          </linearGradient>
          <filter id={`pf${id}`} x="-35%" y="-35%" width="170%" height="170%">
            <feGaussianBlur stdDeviation="13" result="b" />
            <feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="2" seed="4" result="n" />
            <feColorMatrix in="n" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1.8 0 0 0 -.72" result="w" />
            <feComposite in="w" in2="b" operator="in" result="g" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="g" />
            </feMerge>
          </filter>
          <filter id={`pg${id}`} x="-10%" y="-200%" width="120%" height="500%">
            <feGaussianBlur stdDeviation="4" />
          </filter>
        </defs>
        <g className={s.aura} filter={`url(#pf${id})`}>
          <circle cx="100" cy="108" r="82" fill={`url(#pa${id})`} />
        </g>
        <g>
          <Spark x={30} y={52} scale={1} />
          <Spark x={172} y={58} scale={0.8} cls={s.sparkB} />
          <Spark x={164} y={172} scale={0.65} cls={s.sparkC} />
          <Spark x={38} y={160} scale={0.75} cls={s.sparkB} />
        </g>
        <g className={s.rig}>
          <g className={s.lean}>
            <g className={s.jets}>
              <rect x="96.5" y="20" width="7" height="52" rx="3.5" fill={`url(#pj${id})`} />
              <rect x="96.5" y="128" width="7" height="52" rx="3.5" fill={`url(#pj${id})`} transform="rotate(180 100 154)" />
            </g>
            <circle className={s.halo} cx="100" cy="100" r="58" fill="none" stroke={`url(#pp${id})`} strokeWidth="3" strokeOpacity=".5" filter={`url(#pg${id})`} />
            <g className={s.ripples}>
              <circle cx="100" cy="100" r="52" fill="none" stroke="#ffd7a6" strokeWidth="2" />
              <circle cx="100" cy="100" r="52" fill="none" stroke="#ffd7a6" strokeWidth="2" />
              <circle cx="100" cy="100" r="52" fill="none" stroke="#ffd7a6" strokeWidth="2" />
            </g>
            <Disk d={UP} flow={s.flb} id={id} />
            <g className={s.horizon}>
              <circle cx="100" cy="100" r="48" fill={`url(#pb${id})`} />
              <circle className={s.photon} cx="100" cy="100" r="48.5" fill="none" stroke={`url(#pp${id})`} strokeWidth="2.6" />
            </g>
            <Disk d={LO} flow={s.flf} id={id} />
            <g className={s.infall}>
              <g className={`${s.in} ${s.i1}`}>
                <circle cx="100" cy="26" r="2.4" fill="#ffe3a3" />
                <circle cx="172" cy="112" r="1.8" fill="#ff9a3d" />
                <circle cx="52" cy="150" r="2" fill="#ff6b9d" />
              </g>
              <g className={`${s.in} ${s.i2}`}>
                <circle cx="150" cy="40" r="2" fill="#ff9a3d" />
                <circle cx="28" cy="98" r="2.4" fill="#ffe3a3" />
                <circle cx="130" cy="176" r="1.8" fill="#ff6b9d" />
              </g>
              <g className={`${s.in} ${s.i3}`}>
                <circle cx="60" cy="38" r="1.8" fill="#ff6b9d" />
                <circle cx="176" cy="150" r="2.2" fill="#ffe3a3" />
                <circle cx="84" cy="182" r="2" fill="#ff9a3d" />
              </g>
            </g>
            <g className={s.face}>
              <circle cx="68" cy="111" r="7.5" fill="#ff4f8b" fillOpacity=".55" />
              <circle cx="132" cy="111" r="7.5" fill="#ff4f8b" fillOpacity=".55" />
              <rect className={`${s.eye} ${s.eyeL}`} x="76" y="80" width="11" height="24" rx="5.5" fill="#fcf6e6" />
              <rect className={`${s.eye} ${s.eyeR}`} x="113" y="80" width="11" height="24" rx="5.5" fill="#fcf6e6" />
              <path className={s.mSmile} d="M90 114 Q100 123 110 114" fill="none" stroke="#fcf6e6" strokeWidth="4" strokeLinecap="round" />
              <path className={s.mFlat} d="M88 118 q4 -4.5 8 0 t8 0 t8 0" fill="none" stroke="#fcf6e6" strokeWidth="3.6" strokeLinecap="round" />
              <circle className={s.mO} cx="100" cy="117" r="5" fill="none" stroke="#fcf6e6" strokeWidth="3.6" />
              <path className={s.drop} d="M139 68 q-7 11 0 15.5 q7 -4.5 0 -15.5z" fill="#8fd3ff" />
            </g>
          </g>
        </g>
      </svg>
    </div>
  );
}
