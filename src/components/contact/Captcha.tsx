"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { contact } from "@/config/contact";

interface Recaptcha {
  ready(done: () => void): void;
  render(
    element: HTMLElement,
    options: {
      sitekey: string;
      theme: "light" | "dark";
      size: "normal" | "compact";
      callback: (answer: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
    },
  ): number;
}
declare global {
  interface Window {
    grecaptcha?: Recaptcha;
  }
}

/** The full-size box is this wide and can't shrink. */
const FULL_WIDTH = 304;

let loading: Promise<Recaptcha> | undefined;

/** Loads Google's script once, the first time someone needs it. */
function load(): Promise<Recaptcha> {
  loading ??= new Promise<Recaptcha>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://www.google.com/recaptcha/api.js?render=explicit";
    script.onload = () => {
      const api = window.grecaptcha;
      if (api) api.ready(() => resolve(api));
      else reject(new Error("reCAPTCHA didn't start"));
    };
    script.onerror = () => reject(new Error("reCAPTCHA didn't load"));
    document.head.append(script);
  }).catch((error: unknown) => {
    loading = undefined; // So the next try starts over.
    throw error;
  });
  return loading;
}

/** Google's "I'm not a robot" box. An answer works once, so give it a new `key` after using one. */
export function Captcha({ onAnswer }: { onAnswer: (answer: string) => void }) {
  const holder = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const answered = useEffectEvent(onAnswer);
  useEffect(() => {
    const parent = holder.current;
    if (!parent) return;
    const box = document.createElement("div"); // reCAPTCHA refuses to use the same element twice.
    parent.append(box);
    let gone = false;
    load().then(
      (api) => {
        if (gone) return;
        api.render(box, {
          sitekey: contact.recaptchaSiteKey,
          theme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
          size: parent.clientWidth < FULL_WIDTH ? "compact" : "normal",
          callback: (answer) => answered(answer),
          "expired-callback": () => answered(""),
          "error-callback": () => setState("failed"),
        });
        setState("ready");
      },
      () => {
        if (!gone) setState("failed");
      },
    );
    return () => {
      gone = true;
      box.remove();
    };
  }, []);
  return (
    <div>
      {/* Google's frame is a light document. Without this, dark mode puts white corners behind it. */}
      <div ref={holder} className="scheme-light" />
      {state === "loading" && <p role="status" className="text-quiet">Loading the robot check…</p>}
      {state === "failed" && (
        <p role="alert" className="text-was">
          The robot check couldn’t load from Google. Check your connection, or turn off anything that blocks google.com on this page, then reload.
        </p>
      )}
    </div>
  );
}
