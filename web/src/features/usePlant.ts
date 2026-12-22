import { useCallback, useEffect, useState } from 'react';
import { DemoSource } from '../data/demoSource';
import { PlantClient } from '../data/plantClient';
import { isServerUp, ServerSource } from '../data/serverSource';
import type { DataSource } from '../data/types';

/** Unset: same origin (the Go server serves this page). "none": demo only. Otherwise the server's address. */
const SERVER = (import.meta.env.VITE_SERVER_URL as string | undefined) ?? '';
const HAS_SERVER = SERVER !== 'none';

export interface Plant {
  client: PlantClient | null;
  error: string | null;
  /** The server answered after the page had already started on demo data. */
  serverReady: boolean;
  connect(): void;
}

/**
 * Free hosting puts an idle server to sleep, and waking it takes about a minute. Rather than
 * show a spinner, the page starts on the in-browser demo if the server doesn't answer
 * quickly, keeps checking, and offers to switch once it's awake.
 */
export function usePlant(): Plant {
  const [client, setClient] = useState<PlantClient | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [serverReady, setServerReady] = useState(false);

  const open = useCallback(async (source: DataSource, isCurrent: () => boolean) => {
    try {
      const next = await PlantClient.open(source);
      if (!isCurrent()) return next.close();
      setClient((previous) => {
        previous?.close();
        return next;
      });
      setError(null);
    } catch (e) {
      source.close();
      if (isCurrent()) setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    const isCurrent = () => current;
    const poll = async () => {
      if (await isServerUp(SERVER, 60_000)) {
        if (current) setServerReady(true);
      } else if (current) timer = setTimeout(poll, 10_000);
    };
    void (async () => {
      if (HAS_SERVER && (await isServerUp(SERVER, 1000))) return open(new ServerSource(SERVER), isCurrent);
      if (!current) return;
      await open(new DemoSource(), isCurrent);
      if (HAS_SERVER && current) void poll();
    })();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [open]);

  const connect = useCallback(() => {
    setServerReady(false);
    void open(new ServerSource(SERVER), () => true);
  }, [open]);

  return { client, error, serverReady, connect };
}
