import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getToken, getServerBase } from '../api';

export type SocketEnvelope = { type: string; [key: string]: any };
export type Realtime = {
  connected: boolean;
  on: (listener: (message: SocketEnvelope) => void) => () => void;
  send: (message: unknown) => boolean;
};

/**
 * One authenticated WebSocket per tab. Reconnects with a small backoff and
 * queues messages sent while the socket is still opening.
 */
export function useSocket(enabled: boolean): Realtime {
  const [connected, setConnected] = useState(false);
  const listenersRef = useRef(new Set<(message: SocketEnvelope) => void>());
  const queueRef = useRef<string[]>([]);
  const socketRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (!enabled) {
      setConnected(false);
      return;
    }
    let disposed = false;
    let attempts = 0;
    let reconnectTimer: number | undefined;
    let socket: WebSocket | null = null;

    const connect = () => {
      if (disposed) return;
      const token = getToken();
      if (!token) return;
      const base = getServerBase();
      let wsUrl: string;
      if (base) {
        const u = new URL(base);
        const wsProtocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
        wsUrl = `${wsProtocol}//${u.host}/ws?token=${encodeURIComponent(token)}`;
      } else {
        const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
        wsUrl = `${protocol}://${window.location.host}/ws?token=${encodeURIComponent(token)}`;
      }
      socket = new WebSocket(wsUrl);
      socketRef.current = socket;

      socket.onopen = () => {
        if (disposed) {
          socket?.close();
          return;
        }
        attempts = 0;
        setConnected(true);
        const queued = queueRef.current;
        queueRef.current = [];
        for (const raw of queued) {
          try {
            socket?.send(raw);
          } catch {
            // The message was not delivered; the close handler reconnects.
          }
        }
      };

      socket.onmessage = (event) => {
        let message: SocketEnvelope;
        try {
          message = JSON.parse(String(event.data));
        } catch {
          return;
        }
        listenersRef.current.forEach((listener) => {
          try {
            listener(message);
          } catch (error) {
            console.error('Realtime listener failed:', error);
          }
        });
      };

      socket.onclose = () => {
        if (socketRef.current === socket) socketRef.current = null;
        if (disposed) return;
        setConnected(false);
        const delay = Math.min(1000 * 2 ** attempts, 8000);
        attempts += 1;
        reconnectTimer = window.setTimeout(connect, delay);
      };

      socket.onerror = () => {
        try {
          socket?.close();
        } catch {
          // ignore
        }
      };
    };

    connect();

    return () => {
      disposed = true;
      window.clearTimeout(reconnectTimer);
      queueRef.current = [];
      if (socket) {
        socket.onclose = null;
        socket.onerror = null;
        try {
          socket.close();
        } catch {
          // ignore
        }
      }
      if (socketRef.current === socket) socketRef.current = null;
      setConnected(false);
    };
  }, [enabled]);

  const on = useCallback((listener: (message: SocketEnvelope) => void) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const send = useCallback((message: unknown) => {
    const raw = JSON.stringify(message);
    const socket = socketRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(raw);
      return true;
    }
    queueRef.current.push(raw);
    return false;
  }, []);

  return useMemo(() => ({ connected, on, send }), [connected, on, send]);
}
