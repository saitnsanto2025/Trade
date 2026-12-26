"use client";

import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef } from "react";
import { api } from "@/convex/_generated/api";
import { repairPush } from "@/lib/pwa";

/** Once per visit, makes sure the server can still reach this device. */
export function useKeepPush() {
  const prefs = useQuery(api.notifications.prefs, {});
  const save = useMutation(api.notifications.subscribePush);
  const done = useRef(false);
  useEffect(() => {
    if (!prefs?.vapidPublicKey || done.current) return;
    done.current = true;
    repairPush(prefs.vapidPublicKey, prefs.pushDevices)
      .then((keys) => (keys ? save(keys) : null))
      .catch((e) => console.warn("Notifications couldn't be repaired:", e));
  }, [prefs, save]);
}
