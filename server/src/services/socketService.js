import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { verifyAccessToken } from '../utils/jwt.js';
import { User } from '../models/User.js';
import { Event } from '../models/Event.js';
import { Organization } from '../models/Organization.js';
import { VolunteerAssignment } from '../models/VolunteerAssignment.js';
import { isUserOrgMember } from '../middleware/tenantAuth.js';

let ioInstance = null;
const socketPresence = new Map();

export function getEventPresence(eventId) {
  const targetEventId = String(eventId);
  const onlineVolunteers = [];
  const gateConnections = {};

  for (const entry of socketPresence.values()) {
    if (entry.eventId !== targetEventId) continue;
    if (entry.role === 'volunteer') {
      onlineVolunteers.push({
        userId: entry.userId,
        name: entry.name,
        gateId: entry.gateId || null,
        deviceId: entry.deviceId || 'web-scanner',
        connectedAt: entry.connectedAt,
      });
    }
    if (entry.gateId) {
      gateConnections[entry.gateId] = (gateConnections[entry.gateId] || 0) + 1;
    }
  }

  return {
    onlineVolunteers,
    gateConnections,
    totalConnected: onlineVolunteers.length,
  };
}

export function initSocketServer(httpServer) {
  const allowedOrigins = env.CLIENT_ORIGIN.split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  ioInstance = new Server(httpServer, {
    cors: {
      origin: allowedOrigins,
      credentials: true,
    },
  });

  // Authenticate every WebSocket connection via JWT
  ioInstance.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) {
        return next(new Error('Authentication token required'));
      }
      const payload = verifyAccessToken(token);
      const user = await User.findById(payload.sub);
      if (!user || !user.isActive) {
        return next(new Error('Account inactive or not found'));
      }
      socket.user = user;
      return next();
    } catch {
      return next(new Error('Invalid authentication token'));
    }
  });

  ioInstance.on('connection', (socket) => {
    socket.join(`user:${socket.user._id}`);

    socket.on('join:event', async (payloadOrId, ack) => {
      try {
        const eventId =
          typeof payloadOrId === 'object' && payloadOrId !== null
            ? payloadOrId.eventId
            : payloadOrId;
        const gateId =
          typeof payloadOrId === 'object' && payloadOrId !== null
            ? payloadOrId.gateId || null
            : null;
        const deviceId =
          typeof payloadOrId === 'object' && payloadOrId !== null
            ? payloadOrId.deviceId || 'web-scanner'
            : 'web-scanner';

        if (!eventId) {
          return ack?.({ ok: false, message: 'Event ID is required' });
        }

        const event = await Event.findById(eventId);
        if (!event) {
          return ack?.({ ok: false, message: 'Event not found' });
        }

        let allowed = false;
        if (['organizer', 'admin'].includes(socket.user.role)) {
          const org = await Organization.findById(event.organizationId);
          allowed = Boolean(org && isUserOrgMember(org, socket.user._id));
        } else if (socket.user.role === 'volunteer') {
          const assignment = await VolunteerAssignment.findOne({
            volunteerId: socket.user._id,
            eventId: event._id,
            isActive: true,
          });
          allowed = Boolean(assignment);
        }

        if (!allowed) {
          return ack?.({ ok: false, message: 'Unauthorized for event room' });
        }

        const roomEventId = String(eventId);
        socket.join(`event:${roomEventId}`);
        socketPresence.set(socket.id, {
          userId: String(socket.user._id),
          name: socket.user.name,
          role: socket.user.role,
          eventId: roomEventId,
          gateId: gateId ? String(gateId) : null,
          deviceId,
          connectedAt: new Date().toISOString(),
        });

        const presence = getEventPresence(roomEventId);
        ioInstance.to(`event:${roomEventId}`).emit('volunteer:activity', presence);
        ioInstance.to(`event:${roomEventId}`).emit('gate:activity', presence);

        return ack?.({ ok: true, room: `event:${roomEventId}`, presence });
      } catch {
        return ack?.({ ok: false, message: 'Failed to join event room' });
      }
    });

    socket.on('leave:event', (eventId) => {
      const target = String(eventId || '');
      socket.leave(`event:${target}`);
      const prev = socketPresence.get(socket.id);
      if (prev && prev.eventId === target) {
        socketPresence.delete(socket.id);
        const presence = getEventPresence(target);
        ioInstance.to(`event:${target}`).emit('volunteer:activity', presence);
        ioInstance.to(`event:${target}`).emit('gate:activity', presence);
      }
    });

    socket.on('disconnect', () => {
      const prev = socketPresence.get(socket.id);
      socketPresence.delete(socket.id);
      if (prev?.eventId) {
        const presence = getEventPresence(prev.eventId);
        ioInstance.to(`event:${prev.eventId}`).emit('volunteer:activity', presence);
        ioInstance.to(`event:${prev.eventId}`).emit('gate:activity', presence);
      }
    });
  });

  return ioInstance;
}

export function emitToEvent(eventId, eventName, payload) {
  if (!ioInstance) return;
  ioInstance.to(`event:${String(eventId)}`).emit(eventName, payload);
}

export function emitToUser(userId, eventName, payload) {
  if (!ioInstance || !userId) return;
  ioInstance.to(`user:${String(userId)}`).emit(eventName, payload);
}
