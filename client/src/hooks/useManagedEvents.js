import { useCallback, useEffect, useState } from 'react';
import { usePreviewSession } from '../app/SessionContext';
import { apiFetch } from '../services/api';

export function useManagedEvents() {
  const { activeEventId, selectActiveEventId } = usePreviewSession();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);

  const reloadEvents = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch('/api/events/my');
      const list = data.events || [];
      setEvents(list);
      if (list.length > 0 && !list.some((e) => e._id === activeEventId)) {
        selectActiveEventId(list[0]._id);
      }
    } finally {
      setLoading(false);
    }
  }, [activeEventId, selectActiveEventId]);

  useEffect(() => {
    reloadEvents();
  }, [reloadEvents]);

  const selectedEvent = events.find((e) => e._id === activeEventId) || events[0] || null;

  return {
    events,
    selectedEvent,
    selectedEventId: selectedEvent?._id || '',
    setSelectedEventId: selectActiveEventId,
    loading,
    reloadEvents,
  };
}
