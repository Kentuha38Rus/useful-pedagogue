const jwt = require('jsonwebtoken');
const { Message, User, Tenant } = require('../models');
const ChatService = require('../services/chatService');
const { accessSecret } = require('../config/jwt');
const { sendChatPush } = require('../utils/chatPush');

const buckets = new Map();

function allow(key, max, windowMs) {
  const now = Date.now();
  const current = buckets.get(key);
  if (!current || now - current.startedAt > windowMs) {
    buckets.set(key, { startedAt: now, count: 1 });
    return true;
  }
  if (current.count >= max) return false;
  current.count += 1;
  return true;
}

module.exports = (io) => {
  io.use(async (socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        socket.handshake.headers?.authorization?.split(' ')[1];

      if (!token) return next(new Error('Authentication required'));

      const decoded = jwt.verify(token, accessSecret);
      const user = await User.findByPk(decoded.id, {
        attributes: ['id', 'role', 'tenantId'],
        include: [
          {
            model: Tenant,
            as: 'tenant',
            attributes: ['id', 'status'],
            required: false,
          },
        ],
      });
      if (!user) return next(new Error('User not found'));

      if ((decoded.tid || null) !== (user.tenantId || null)) {
        return next(new Error('Token tenant mismatch'));
      }

      if (
        user.tenantId &&
        (!user.tenant ||
          !['active', 'trial'].includes(String(user.tenant.status)))
      ) {
        return next(new Error('Tenant is suspended'));
      }

      socket.userId = String(user.id);
      socket.userRole = user.role;
      socket.userTenantId = user.tenantId ? String(user.tenantId) : null;
      next();
    } catch (err) {
      return next(new Error('Invalid token'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.userId;
    const role = socket.userRole;
    const tenantId = socket.userTenantId;

    if (tenantId) {
      socket.join(`tenant:${tenantId}:role:${role}`);
      socket.join(`tenant:${tenantId}:user:${userId}`);
    }

    socket.on('join_chat', async (chatId) => {
      try {
        if (!tenantId || !allow(`join:${userId}`, 60, 60000)) {
          socket.emit('error', 'Too many requests');
          return;
        }

        const id = String(chatId || '');
        const parts = id.split('_');
        const isBroadcastChat = id.startsWith('broadcast_');
        const broadcastRecipient = isBroadcastChat
          ? id.slice('broadcast_'.length)
          : null;
        const isAdminSpecial =
          role === 'admin' &&
          (id === `auto_${tenantId}` || isBroadcastChat);
        const isOwnBroadcast =
          isBroadcastChat && broadcastRecipient === userId;

        if (!parts.includes(userId) && !isAdminSpecial && !isOwnBroadcast) {
          socket.emit('error', 'Access denied to chat');
          return;
        }

        if (isOwnBroadcast) {
          socket.join(ChatService.chatRoom(tenantId, id));
          return;
        }

        // Для обычного диалога оба участника должны быть из этого тенанта.
        if (!isAdminSpecial) {
          const participantIds = parts.filter((part) =>
            /^[0-9a-f-]{36}$/i.test(part)
          );
          if (participantIds.length !== 2) {
            socket.emit('error', 'Invalid chat');
            return;
          }
          const count = await User.count({
            where: { id: participantIds, tenantId },
          });
          if (count !== 2) {
            socket.emit('error', 'Access denied to chat');
            return;
          }
        }

        socket.join(ChatService.chatRoom(tenantId, id));
      } catch (_) {
        socket.emit('error', 'Access denied to chat');
      }
    });

    socket.on('send_message', async (data) => {
      try {
        if (!allow(`msg:${userId}`, 30, 60000)) {
          socket.emit('error', 'Слишком много сообщений. Подождите минуту.');
          return;
        }

        const { receiver_id, content } = data || {};
        const text = String(content || '').trim();
        if (!receiver_id || !text) {
          socket.emit('error', 'receiver_id and content required');
          return;
        }
        if (text.length > 4000) {
          socket.emit('error', 'Сообщение слишком длинное');
          return;
        }
        if (!tenantId) {
          socket.emit('error', 'Tenant context required');
          return;
        }

        const receiver = await User.findOne({
          where: { id: receiver_id, tenantId },
          attributes: ['id', 'name', 'role'],
        });
        if (!receiver) {
          socket.emit('error', 'Invalid receiver');
          return;
        }
        if (!ChatService.canMessage(role, receiver.role)) {
          socket.emit('error', 'Messaging this user is not allowed');
          return;
        }

        const sender = await User.findByPk(userId, {
          attributes: ['id', 'name', 'role'],
        });

        const chatId = ChatService.getChatId(userId, receiver_id);
        const message = await ChatService.sendMessage(
          chatId,
          userId,
          text,
          tenantId,
          Message
        );

        const messageWithSender = await Message.findOne({
          where: { id: message.id, tenant_id: tenantId },
          include: [
            { model: User, as: 'sender', attributes: ['id', 'name', 'role'] },
          ],
        });

        io.to(ChatService.chatRoom(tenantId, chatId))
          .to(`tenant:${tenantId}:user:${receiver_id}`)
          .to(`tenant:${tenantId}:user:${userId}`)
          .emit('new_message', messageWithSender);
        socket.emit('message_sent', messageWithSender);

        await sendChatPush({
          io,
          receiver,
          sender,
          chatId,
          content: text,
          tenantId,
        });
      } catch (e) {
        socket.emit('error', 'Failed to send message');
      }
    });

    socket.on('mark_read', async ({ messageId } = {}) => {
      try {
        if (!messageId || !tenantId) return;
        const message = await Message.findOne({
          where: { id: messageId, tenant_id: tenantId },
        });
        if (!message) return;

        const parts = String(message.chat_id).split('_');
        const isAdminSpecial =
          role === 'admin' &&
          (message.chat_id === `auto_${tenantId}` ||
            String(message.chat_id).startsWith('broadcast_'));
        if (!parts.includes(userId) && !isAdminSpecial) return;
        const isAutoChat = String(message.chat_id) === `auto_${tenantId}`;
        if (String(message.sender_id) === userId && !isAutoChat) return;

        await message.update({ is_read: true, read_at: new Date() });
        io.to(ChatService.chatRoom(tenantId, message.chat_id)).emit(
          'message_read',
          { messageId, userId }
        );
      } catch (_) {
        // noop
      }
    });
  });
};
