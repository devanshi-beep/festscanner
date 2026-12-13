import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  apiFetch,
  markSessionLoggedOut,
  performRefresh,
  setAccessToken,
  setSessionInvalidatedHandler,
} from '../services/api';

const SessionContext = createContext(null);

export function mapBackendRoleToUiRole(backendRole) {
  if (!backendRole) return null;
  if (['attendee', 'student'].includes(backendRole)) return 'student';
  if (backendRole === 'volunteer') return 'volunteer';
  if (['organizer', 'admin'].includes(backendRole)) return 'admin';
  return null;
}

export function SessionProvider({ children }) {
  const [user, setUser] = useState(null);
  const [organizations, setOrganizations] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [activeEventId, setActiveEventId] = useState(
    () => sessionStorage.getItem('fest_active_event_id') || ''
  );
  const [booting, setBooting] = useState(true);

  const clearClientSessionState = useCallback(() => {
    setUser(null);
    setOrganizations([]);
    setAssignments([]);
    sessionStorage.removeItem('fest_active_event_id');
    setActiveEventId('');
  }, []);

  useEffect(() => {
    setSessionInvalidatedHandler(clearClientSessionState);
    return () => setSessionInvalidatedHandler(null);
  }, [clearClientSessionState]);

  const loadProfile = useCallback(async () => {
    const data = await apiFetch('/api/auth/me');
    setUser(data.user);
    setOrganizations(data.organizations || []);
    setAssignments(data.assignments || []);
    return data;
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const token = await performRefresh();
        if (token && active) {
          await loadProfile();
        } else if (active) {
          clearClientSessionState();
        }
      } catch {
        if (active) {
          clearClientSessionState();
        }
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadProfile, clearClientSessionState]);

  const login = async ({ email, password, portalRole }) => {
    const data = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { email, password, portalRole },
    });
    setAccessToken(data.accessToken);
    return loadProfile();
  };

  const registerOrganizer = async (payload) => {
    const data = await apiFetch('/api/auth/register-organizer', {
      method: 'POST',
      body: payload,
    });
    setAccessToken(data.accessToken);
    await loadProfile();
    return data;
  };

  const setSessionFromRegistration = async (accessToken) => {
    if (accessToken) {
      setAccessToken(accessToken);
      await loadProfile();
    }
  };

  const logout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear local state regardless
    }
    markSessionLoggedOut();
    clearClientSessionState();
  };

  const selectActiveEventId = (eventId) => {
    setActiveEventId(eventId);
    if (eventId) {
      sessionStorage.setItem('fest_active_event_id', eventId);
    } else {
      sessionStorage.removeItem('fest_active_event_id');
    }
  };

  const role = mapBackendRoleToUiRole(user?.role);

  return (
    <SessionContext.Provider
      value={{
        user,
        role,
        organizations,
        assignments,
        activeEventId,
        selectActiveEventId,
        booting,
        login,
        registerOrganizer,
        setSessionFromRegistration,
        loadProfile,
        logout,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function usePreviewSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error('usePreviewSession must be used inside SessionProvider');
  }
  return ctx;
}
