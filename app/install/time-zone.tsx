"use client";

import { useEffect } from "react";
import { saveDetectedTimeZone } from "./actions";

export function TimeZoneCapture({ needed }: { needed: boolean }) {
  useEffect(() => {
    if (!needed) return;
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zone) void saveDetectedTimeZone(zone);
  }, [needed]);
  return null;
}
