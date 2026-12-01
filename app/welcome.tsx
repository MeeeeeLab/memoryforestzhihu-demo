"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const welcomeKey = "memory-forest:welcome-completed";

export default function Welcome() {
  const dialog = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();
  const router = useRouter();
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem(welcomeKey) === "1") return;
    } catch {
      // The welcome can still be dismissed when browser storage is disabled.
    }
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  useEffect(() => {
    if (!entered || pathname !== "/") return;
    dialog.current?.close();
    document.getElementById("forest-title")?.focus({ preventScroll: true });
  }, [entered, pathname]);

  function enterForest() {
    try {
      localStorage.setItem(welcomeKey, "1");
    } catch {
      // Continue to the homepage for the current session.
    }
    setEntered(true);
    if (pathname !== "/") router.replace("/");
  }

  return (
    <dialog
      ref={dialog}
      className="forest-welcome"
      aria-labelledby="welcome-title"
      aria-describedby="welcome-idea"
      onCancel={(event) => event.preventDefault()}
    >
      <div className="welcome-content">
        <h2 id="welcome-title">记忆森林</h2>
        <div id="welcome-idea">
          <p>一段回忆，可以长成一棵树。</p>
          <p>读着别人的往事，也许你会想起自己的故事。</p>
        </div>
        <button type="button" onClick={enterForest}>
          走进记忆森林 <span aria-hidden="true">→</span>
        </button>
      </div>
    </dialog>
  );
}
