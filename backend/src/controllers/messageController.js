const ChatService = require('../services/chatService');
const { Message, User } = require('../models');
const { requireTenant } = require('../utils/helpers');
const { sendChatPush } = require('../utils/chatPush');

exports.getDialogs = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const userId = req.user.id;
    const dialogs = await ChatService.getDialogs(
      userId,
      tid,
      Message,
      User,
      req.user.role,
      req.user.hiddenChats || {}
    );
    res.json(dialogs);
  } catch (error) {
    next(error);
  }
};

exports.getChatHistory = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const { chatId } = req.params;
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 100);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    const userId = req.user.id;

    const parts = chatId.split('_');
    const isAdminSpecial =
      req.user.role === 'admin' &&
      (chatId === `auto_${tid}` || chatId.startsWith('broadcast_'));
    if (!parts.includes(userId.toString()) && !isAdminSpecial) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const hiddenAt = req.user.hiddenChats?.[chatId] || null;
    const result = await ChatService.getChatHistory(
      chatId,
      tid,
      Message,
      User,
      limit,
      offset,
      hiddenAt
    );
    res.json({
      messages: result.rows,
      total: result.count,
      limit: parseInt(limit),
      offset: parseInt(offset),
    });
  } catch (error) {
    next(error);
  }
};

exports.deleteChat = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const userId = req.user.id;
    const { chatId } = req.params;

    const parts = String(chatId).split('_');
    const isAdminSpecial =
      req.user.role === 'admin' &&
      (chatId === `auto_${tid}` || chatId.startsWith('broadcast_'));
    if (!parts.includes(userId.toString()) && !isAdminSpecial) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const current =
      req.user.hiddenChats && typeof req.user.hiddenChats === 'object'
        ? req.user.hiddenChats
        : {};

    await req.user.update({
      hiddenChats: {
        ...current,
        [chatId]: new Date().toISOString(),
      },
    });

    res.json({ success: true, chatId });
  } catch (error) {
    next(error);
  }
};

exports.sendMessage = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const { receiver_id, content } = req.body;
    const senderId = req.user.id;

    if (!receiver_id || !content) {
      return res.status(400).json({ error: 'receiver_id and content are required' });
    }

    const text = String(content).trim();
    if (!text) {
      return res.status(400).json({ error: 'Message is empty' });
    }
    if (text.length > 4000) {
      return res.status(400).json({ error: 'Message is too long' });
    }

    const receiver = await User.findOne({ where: { id: receiver_id, tenantId: tid } });
    if (!receiver) {
      return res.status(404).json({ error: 'Receiver not found' });
    }

    const chatId = ChatService.getChatId(senderId, receiver_id);
    const message = await ChatService.sendMessage(chatId, senderId, text, tid, Message);

    const messageWithSender = await Message.findOne({
      where: { id: message.id, tenant_id: tid },
      include: [{ model: User, as: 'sender', attributes: ['id', 'name', 'role'] }],
    });

    const io = req.app.get('io');
    if (io) {
      // Комнаты чата и пользователей привязаны к тенанту.
      io.to(ChatService.chatRoom(tid, chatId))
        .to(`tenant:${tid}:user:${receiver_id}`)
        .to(`tenant:${tid}:user:${senderId}`)
        .emit('new_message', messageWithSender);
    }

    await sendChatPush({
      io,
      receiver,
      sender: req.user,
      chatId,
      content: text,
      tenantId: tid,
    });

    res.status(201).json(messageWithSender);
  } catch (error) {
    next(error);
  }
};

exports.markAsRead = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const { id } = req.params;
    const userId = req.user.id;

    const message = await Message.findOne({ where: { id, tenant_id: tid } });
    if (!message) {
      return res.status(404).json({ error: 'Message not found' });
    }

    const chatId = message.chat_id;
    const parts = chatId.split('_');
    const isAdminSpecial =
      req.user.role === 'admin' &&
      (chatId === `auto_${tid}` || chatId.startsWith('broadcast_'));
    if (!parts.includes(userId.toString()) && !isAdminSpecial) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const isAutoChat = String(chatId) === `auto_${tid}`;
    if (message.sender_id === userId && !isAutoChat) {
      return res.status(400).json({ error: 'Cannot mark own message as read' });
    }

    await message.update({ is_read: true, read_at: new Date() });

    const io = req.app.get('io');
    if (io) {
      io.to(ChatService.chatRoom(tid, chatId)).emit('message_read', { messageId: id, userId });
    }

    res.json({ success: true, message });
  } catch (error) {
    next(error);
  }
};