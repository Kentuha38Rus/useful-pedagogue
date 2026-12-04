import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import api from '../../utils/api';
import { getSocket } from '../../utils/socket';

// Инициализация: используем общий singleton-сокет
export const initSocket = () => (dispatch, getState) => {
  const userId = getState().auth.user?.id;
  if (!userId) {
    console.warn('[chat] initSocket: user not loaded yet');
    return;
  }
  const socket = getSocket(userId);
  if (!socket) return;

  socket.off('new_message');
  socket.off('message_read');

  socket.on('new_message', (message) => {
    console.log('[chat] new_message', message);
    dispatch(addMessage({ message, myUserId: userId }));
  });

  socket.on('message_read', (data) => {
    dispatch(markAsReadSuccess(data));
  });
};

// chat_id = "min_max" — вычисляем «собеседника»
export const getOtherUserId = (chatId, myUserId) => {
  const parts = String(chatId).split('_');
  if (parts.length !== 2) return null;
  return parts[0] === String(myUserId) ? parts[1] : parts[0];
};

export const fetchDialogs = createAsyncThunk('chat/fetchDialogs', async () => {
  const res = await api.get('/messages/chats');
  return res.data;
});

export const fetchMessages = createAsyncThunk(
  'chat/fetchMessages',
  async (chatId) => {
    const res = await api.get(`/messages/chat/${chatId}`);
    const messages = Array.isArray(res.data) ? res.data
      : (res.data.messages || res.data.rows || []);
    return { chatId, messages };
  }
);

export const sendMessage = createAsyncThunk(
  'chat/sendMessage',
  async ({ receiverId, content }, { dispatch }) => {
    const res = await api.post('/messages', {
      receiver_id: receiverId,
      content,
    });
    dispatch(fetchDialogs());
    return res.data;
  }
);

export const deleteChat = createAsyncThunk(
  'chat/deleteChat',
  async (chatId, { rejectWithValue }) => {
    try {
      await api.delete(`/messages/chats/${chatId}`);
      return chatId;
    } catch (err) {
      return rejectWithValue(
        err.response?.data?.error || 'Не удалось удалить чат'
      );
    }
  }
);

export const markMessageAsRead = (messageId) => async (dispatch, getState) => {
  const userId = getState().auth.user?.id;
  const socket = getSocket(userId);
  if (socket && socket.connected) {
    socket.emit('mark_read', { messageId });
    return;
  }
  try {
    await api.patch(`/messages/${messageId}/read`);
    dispatch(markAsReadSuccess({ messageId }));
  } catch (_) {
    // Сокет или REST — один из каналов должен сработать.
  }
};

export const markDialogAsRead = () => (dispatch, getState) => {
  const { messages, activeChatId } = getState().chat;
  const myId = getState().auth.user?.id;
  if (!activeChatId || !myId) return;

  const socket = getSocket(myId);
  const isAuto = String(activeChatId).startsWith('auto_');

  messages.forEach((m) => {
    const shouldRead =
      !m.is_read &&
      (String(m.sender_id) !== String(myId) || isAuto);
    if (!shouldRead) return;
    if (socket && socket.connected) {
      socket.emit('mark_read', { messageId: m.id });
    } else {
      api.patch(`/messages/${m.id}/read`).catch(() => {});
    }
  });
};

const initialState = {
  dialogs: [],
  messages: [],
  activeChatId: null,
  loading: false,
  unreadTotal: 0,
};

const chatSlice = createSlice({
  name: 'chat',
  initialState,
  reducers: {
    addMessage: (state, action) => {
      const { message, myUserId } = action.payload;
      if (!message) return;

      const chatId = message.chat_id;
      const isOwn = String(message.sender_id) === String(myUserId);
      const isAuto = String(chatId).startsWith('auto_');
      const isBroadcast = String(chatId).startsWith('broadcast_');
      // Автоуведомления приходят от имени админа, но для админа
      // это всё равно непрочитанные входящие уведомления.
      const countsAsUnread =
        isAuto || (!isOwn && !isBroadcast);

      let dialog = state.dialogs.find((d) => d.chat_id === chatId);
      if (!dialog) {
        dialog = {
          chat_id: chatId,
          other_user: isAuto
            ? { id: 'auto', name: 'Автоуведомления', role: 'system' }
            : isBroadcast
            ? { id: 'broadcast', name: 'Рассылки', role: 'system' }
            : message.sender || null,
          last_message: message,
          // Новый входящий диалог тоже должен попасть в счётчик непрочитанных
          unread_count:
            countsAsUnread && state.activeChatId !== chatId ? 1 : 0,
        };
        state.dialogs.unshift(dialog);
      } else {
        dialog.last_message = message;
        if (countsAsUnread && state.activeChatId !== chatId) {
          dialog.unread_count = (dialog.unread_count || 0) + 1;
        }
      }

      const exists = state.messages.some(
        (m) => String(m.id) === String(message.id)
      );
      if (state.activeChatId === chatId && !exists) {
        state.messages.push(message);
      }

      state.unreadTotal = state.dialogs.reduce(
        (acc, d) => acc + (d.unread_count || 0),
        0
      );
    },

    setActiveChat: (state, action) => {
      state.activeChatId = action.payload;
      const dialog = state.dialogs.find((d) => d.chat_id === action.payload);
      if (dialog) dialog.unread_count = 0;
      state.unreadTotal = state.dialogs.reduce(
        (acc, d) => acc + (d.unread_count || 0),
        0
      );
    },

    clearActiveChat: (state) => {
      state.activeChatId = null;
      state.messages = [];
    },

    markAsReadSuccess: (state, action) => {
      const { messageId } = action.payload || {};
      const msg = state.messages.find((m) => m.id === messageId);
      if (msg) msg.is_read = true;
    },

    markAllAsRead: (state) => {
      state.dialogs.forEach((d) => (d.unread_count = 0));
      state.unreadTotal = 0;
    },
  },

  extraReducers: (builder) => {
    builder
      .addCase(fetchDialogs.fulfilled, (state, action) => {
        state.dialogs = action.payload || [];
        state.unreadTotal = state.dialogs.reduce(
          (acc, d) => acc + (d.unread_count || 0),
          0
        );
      })
      .addCase(fetchMessages.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchMessages.fulfilled, (state, action) => {
        state.loading = false;
        state.messages = action.payload.messages || [];
        state.activeChatId = action.payload.chatId;
      })
      .addCase(fetchMessages.rejected, (state) => {
        state.loading = false;
      })
      .addCase(sendMessage.fulfilled, (state, action) => {
        const msg = action.payload;
        if (!msg) return;
        if (!state.messages.some((m) => String(m.id) === String(msg.id))) {
          state.messages.push(msg);
        }
      })
      .addCase(deleteChat.fulfilled, (state, action) => {
        const chatId = action.payload;
        state.dialogs = state.dialogs.filter((d) => d.chat_id !== chatId);
        if (state.activeChatId === chatId) {
          state.activeChatId = null;
          state.messages = [];
        }
        state.unreadTotal = state.dialogs.reduce(
          (acc, d) => acc + (d.unread_count || 0),
          0
        );
      });
  },
});

export const {
  addMessage,
  setActiveChat,
  clearActiveChat,
  markAsReadSuccess,
  markAllAsRead,
} = chatSlice.actions;
export default chatSlice.reducer;