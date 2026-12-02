"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const welcomeKey = "memory-forest:welcome-completed";
const storageKinds = ["localStorage", "sessionStorage"] as const;
let completedInPage = false;
const steps = [
  {
    scene: "forest",
    eyebrow: "认识记忆森林",
    title: "每一段回忆，\n都值得被留下。",
    description: "每棵树里都藏着一段故事。循着树影，读一段与你相遇的回忆。",
  },
  {
    scene: "memory",
    eyebrow: "留下自己的故事",
    title: "种下属于自己的回忆。",
    description: "写下一个舍不得忘记的片段。慢慢读一遍，确认后，让它在你的森林里长成一棵树。",
  },
  {
    scene: "connections",
    eyebrow: "与别人的故事相遇",
    title: "让两段回忆，\n彼此相遇。",
    description: "在公共森林读一段精选故事。有些故事彼此回应，顺着故事里的入口，还能读到另一棵树的回忆。",
  },
] as const;

function hasCompletedWelcome() {
  return completedInPage || storageKinds.some((storage) => {
    try {
      return window[storage].getItem(welcomeKey) === "1";
    } catch {
      return false;
    }
  });
}

function rememberWelcome() {
  completedInPage = true;
  for (const storage of storageKinds) {
    try {
      window[storage].setItem(welcomeKey, "1");
      break;
    } catch {
      // Fall back to this tab's storage or the current application session.
    }
  }
}

function WelcomeIllustration({ scene }: { scene: (typeof steps)[number]["scene"] }) {
  return (
    <svg className={`welcome-art welcome-art--${scene}`} viewBox="0 0 480 156" aria-hidden="true" focusable="false">
      <defs>
        <g id="welcome-tree">
          <path d="M-36-47C-53-61-41-80-30-84c0-15 16-22 28-17 12-10 29-1 32 11 19 1 26 16 20 28 14 20-5 38-24 34-14 10-34 10-44 1-18 3-34-7-31-18Z" fill="currentColor" opacity=".24" />
          <path d="M0 0v-75m0 49-25-21m25 9 26-17M0-54l-13-15M0-60l15-14M0-3q-15-2-24 4M0-3q13-3 25 3" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="2" />
        </g>
      </defs>
      <path d="M0 125Q100 93 224 127T480 119V156H0Z" fill="currentColor" opacity=".12" />
      <path d="M0 142Q118 124 245 144T480 135" fill="none" stroke="currentColor" opacity=".35" />
      {scene === "forest" && (
        <g>
          <circle cx="318" cy="38" r="24" fill="#e4bc7c" opacity=".26" />
          <circle cx="318" cy="38" r="16" fill="#efcd91" opacity=".48" />
          <g color="#9cb99a">
            <use href="#welcome-tree" transform="translate(150 113) scale(.74)" />
            <use href="#welcome-tree" transform="translate(299 120) scale(.65)" />
            <use href="#welcome-tree" transform="translate(373 115) scale(.83)" />
          </g>
          <use href="#welcome-tree" transform="translate(90 135) scale(.98)" />
          <use href="#welcome-tree" transform="translate(210 136) scale(.92)" />
          <use href="#welcome-tree" transform="translate(413 135) scale(.92)" />
          <path d="M268 149q19-12 39-17t24-10" fill="none" stroke="#e8c88f" strokeLinecap="round" opacity=".68" />
        </g>
      )}
      {scene === "memory" && (
        <g>
          <circle cx="244" cy="68" r="57" fill="#d69e69" opacity=".16" />
          <use href="#welcome-tree" transform="translate(225 136) scale(1.13)" />
          <path d="M274 121q-9-35 11-62c15-19 38-22 54-31-3 20 1 42-13 64-14 20-32 27-52 29Z" fill="#edd39e" />
          <path d="M261 134q29-36 62-87m-37 57q18 0 29-11m-16-11q0-12 4-22" fill="none" stroke="#72593c" strokeLinecap="round" strokeWidth="1.8" />
          <path d="M155 81v14m-7-7h14m195-17v9m-5-4h10" fill="none" stroke="#efd6a4" strokeLinecap="round" opacity=".68" />
        </g>
      )}
      {scene === "connections" && (
        <g>
          <circle cx="250" cy="70" r="54" fill="#a1aa9a" opacity=".11" />
          <use href="#welcome-tree" transform="translate(166 133) scale(1.06)" />
          <use href="#welcome-tree" color="#acbb9c" transform="translate(321 133) scale(.92)" />
          <path d="M173 104C204 64 240 113 267 89q25-21 53-4" fill="none" stroke="#edc68d" strokeWidth="2" strokeDasharray="2 6" strokeLinecap="round" />
          <g fill="#efd29b">
            <circle cx="173" cy="104" r="3" /><circle cx="320" cy="85" r="3" />
            <path d="M247 80q2 9 10 11-8 2-10 11-2-9-10-11 8-2 10-11Z" />
          </g>
        </g>
      )}
    </svg>
  );
}

export default function Welcome() {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const pathname = usePathname();
  const router = useRouter();
  const [step, setStep] = useState(0);
  const lastStep = step === steps.length - 1;

  useEffect(() => {
    if (dialog.current && !dialog.current.open && !hasCompletedWelcome()) {
      dialog.current.showModal();
    }
  }, []);

  useEffect(() => {
    if (dialog.current?.open) {
      dialog.current.scrollTop = 0;
      titleRef.current?.focus({ preventScroll: true });
    }
  }, [step]);

  function finish(destination?: "/forest" | "/my-forest") {
    rememberWelcome();
    dialog.current?.close();
    if (destination && pathname !== destination) {
      router.replace(destination);
    } else {
      const target = document.getElementById("forest-title")
        ?? document.querySelector<HTMLElement>('nav a[aria-current="page"]');
      target?.focus({ preventScroll: true });
    }
  }

  function next() {
    if (step < steps.length - 1) setStep((current) => current + 1);
  }

  function previous() {
    if (step > 0) setStep((current) => current - 1);
  }

  const current = steps[step];

  return (
    <dialog
      ref={dialog}
      className="forest-welcome"
      aria-labelledby="welcome-title"
      aria-describedby="welcome-description"
      onCancel={(event) => {
        event.preventDefault();
        finish();
      }}
    >
      <div className="welcome-content">
        <div className="welcome-topline">
          <span>{current.eyebrow}</span>
          <button className="welcome-skip" type="button" onClick={() => finish()}>
            跳过
          </button>
        </div>

        <div className="welcome-progress" role="progressbar" aria-label="引导进度"
             aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={step + 1}>
          {steps.map((item, index) => (
            <span key={item.scene} className={index <= step ? "is-active" : ""} />
          ))}
          <span className="welcome-count" aria-hidden="true">{step + 1} / {steps.length}</span>
        </div>

        <WelcomeIllustration scene={current.scene} />
        <section className="welcome-step">
          <h2 id="welcome-title" ref={titleRef} tabIndex={-1}>
            {current.title.split("\n").map((line, index) => (
              <span key={line}>
                {index > 0 && <br />}
                {line}
              </span>
            ))}
          </h2>
          <p id="welcome-description">{current.description}</p>
          {current.scene === "memory" && (
            <p className="welcome-privacy">私人记忆默认保存在当前浏览器，不会自动公开。</p>
          )}
        </section>

        {!lastStep ? (
          <div className="welcome-actions">
            {step > 0 && (
              <button className="welcome-secondary" type="button" onClick={previous}>
                上一步
              </button>
            )}
            <button className="welcome-primary" type="button" onClick={next}>
              下一步 <span aria-hidden="true">→</span>
            </button>
          </div>
        ) : (
          <div className="welcome-destinations">
            <button className="welcome-primary" type="button" onClick={() => finish("/forest")}>
              探索公共森林 <span aria-hidden="true">→</span>
            </button>
            <button className="welcome-secondary" type="button" onClick={() => finish("/my-forest")}>
              种下自己的回忆
            </button>
            <button className="welcome-previous" type="button" onClick={previous}>
              上一步
            </button>
          </div>
        )}
      </div>
    </dialog>
  );
}
