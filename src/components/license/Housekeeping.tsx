"use client";

import { useEffect, useState } from "react";
import { refreshLicense } from "@/lib/license";
import { CLEAR_EVENT, clearWork, removeExpiredWork } from "@/lib/work";

/** Runs on every page: deletes saved work after 24 hours, and renews a license if there is one. */
export function ClearMyData() {
  const [message, setMessage] = useState("");
  useEffect(() => {
    void removeExpiredWork();
    void refreshLicense();
  }, []);
  const clear = async () => {
    window.dispatchEvent(new Event(CLEAR_EVENT));
    await clearWork();
    setMessage("Cleared. No file is open or saved in this browser. Your license, if you have one, is still here.");
  };
  return (
    <div>
      <button type="button" className="btn-link" onClick={() => void clear()}>
        Clear my data
      </button>
      <p role="status" className="max-w-[48ch]">{message}</p>
    </div>
  );
}
