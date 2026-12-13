import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { API_BASE_URL, getAccessToken } from '../services/api';

/**
 * Connects an authenticated Socket.IO client, joins an event room (string ID or
 * { eventId, gateId, deviceId }), and handles reconnects automatically.
 */
export function useSocketEvents(joinTarget, handlers = {}) {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  const eventId =
    typeof joinTarget === 'object' && joinTarget !== null ? joinTarget.eventId : joinTarget;
  const gateId =
    typeof joinTarget === 'object' && joinTarget !== null ? joinTarget.gateId || null : null;
  const deviceId =
    typeof joinTarget === 'object' && joinTarget !== null ? joinTarget.deviceId || null : null;

  useEffect(() => {
    const token = getAccessToken();
    if (!token) return undefined;

    const socketTarget = (import.meta.env.VITE_SOCKET_URL || API_BASE_URL || '/').trim() || '/';
    const socket = io(socketTarget, {
      auth: (cb) => cb({ token: getAccessToken() }),
      withCredentials: true,
      transports: ['websocket', 'polling'],
    });

    const emitJoin = () => {
      if (!eventId) return;
      if (gateId || deviceId) {
        socket.emit('join:event', { eventId, gateId, deviceId });
      } else {
        socket.emit('join:event', eventId);
      }
    };

    socket.on('connect', emitJoin);

    const eventNames = [
      'scan:logged',
      'conflict:detected',
      'conflict:resolved',
      'sync:completed',
      'registration:created',
      'ticket:checkedIn',
      'ticket:checkedOut',
      'volunteer:activity',
      'gate:activity',
    ];

    for (const name of eventNames) {
      socket.on(name, (payload) => {
        handlersRef.current?.[name]?.(payload);
      });
    }

    return () => {
      if (eventId) {
        socket.emit('leave:event', eventId);
      }
      socket.disconnect();
    };
  }, [eventId, gateId, deviceId]);
}

export const useEventSocket = useSocketEvents;
