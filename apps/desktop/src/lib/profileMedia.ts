import { useEffect, useState } from "react";

import { isTauriRuntime, profileFetchMedia } from "./ipc";

const mediaCache = new Map<string, string>();
const inflightRequests = new Map<string, Promise<string | null>>();

export function formatUserHandle(username: string, tag?: string | null): string {
  const cleanTag = tag?.trim();
  return cleanTag ? `${username}#${cleanTag}` : username;
}

export function useProfileMediaUrl(
  userId?: string | null,
  kind: "avatar" | "banner" = "avatar",
  mediaKey?: string | null,
): string | undefined {
  const cacheKey = userId && mediaKey ? `${userId}:${kind}:${mediaKey}` : "";
  const [url, setUrl] = useState<string | undefined>(() =>
    cacheKey ? mediaCache.get(cacheKey) : undefined,
  );

  useEffect(() => {
    if (!cacheKey || !userId || !mediaKey || !isTauriRuntime()) {
      setUrl(undefined);
      return;
    }

    const cached = mediaCache.get(cacheKey);
    if (cached) {
      setUrl(cached);
      return;
    }

    let cancelled = false;
    let promise = inflightRequests.get(cacheKey);
    if (!promise) {
      promise = profileFetchMedia(userId, kind)
        .then((dataUrl) => {
          mediaCache.set(cacheKey, dataUrl);
          return dataUrl;
        })
        .catch(() => null)
        .finally(() => {
          inflightRequests.delete(cacheKey);
        });
      inflightRequests.set(cacheKey, promise);
    }

    void promise.then((result) => {
      if (!cancelled && result) {
        setUrl(result);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [cacheKey, userId, kind, mediaKey]);

  return url;
}
