import React, { useEffect, useRef, useState } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useParams, useLocation } from 'react-router-dom';
import {
  fetchMessages,
  sendMessage,
  setActiveChat,
  clearActiveChat,
  markMessageAsRead,
  getOtherUserId,
} from '../../store/slices/chatSlice';
import { ensureSocketConnected, getSocket } from '../../utils/socket';
import useLessonIntent from '../../hooks/useLessonIntent';
import MessageInput from './MessageInput';
import PhosphorIcon from '../icons/PhosphorIcon';

const formatTime = (value) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const formatDate = (value) => {
  const text = String(value || '').slice(0, 10);
  const [year, month, day] = text.split('-');
  return year && month && day ? `${day}.${month}.${year}` : text;
};

const formatClock = (value) => (value ? String(value).slice(0, 5) : '');

const extractChatId = (params, pathname) => {
  if (params?.chatId) return params.chatId;
  if (params && params['*']) {
    const v = params['*'];
    if (v) return String(v).split('/')[0];
  }
  const parts = String(pathname || '').split('/').filter(Boolean);
  const idx = parts.indexOf('chats');
  if (idx !== -1 && parts[idx + 1]) return parts[idx + 1];
  return null;
};

const ChatWindow = () => {
  const params = useParams();
  const location = useLocation();
  const dispatch = useDispatch();

  const chatId = extractChatId(params, location.pathname);

  const { messages, loading } = useSelector((state) => state.chat);
  const myUserId = useSelector((state) => state.auth.user?.id);
  const myUserRole = useSelector((state) => state.auth.user?.role);
  const messagesEndRef = useRef(null);
  const messagesContainerRef = useRef(null);
  const [sendError, setSendError] = useState('');
  const { state: intentState, respond: respondIntent } = useLessonIntent();

  const otherUserId = chatId ? getOtherUserId(chatId, myUserId) : null;
  const isReadOnlyChat =
    String(chatId || '').startsWith('broadcast_') ||
    String(chatId || '').startsWith('auto_');
  const isAutoChat = String(chatId || '').startsWith('auto_');
  const isBroadcastChat = String(chatId || '').startsWith('broadcast_');
  const specialGlow = isBroadcastChat
    ? '0 0 24px rgba(34, 197, 94, 0.45)'
    : isAutoChat
    ? '0 0 24px rgba(245, 158, 11, 0.45)'
    : undefined;

  useEffect(() => {
    if (!chatId) return;
    dispatch(setActiveChat(chatId));
    dispatch(fetchMessages(chatId));
    return () => {
      dispatch(clearActiveChat());
    };
  }, [dispatch, chatId]);

  // Подписываемся на комнату чата, чтобы получать новые сообщения
  useEffect(() => {
    if (!chatId || !myUserId) return undefined;

    const socket = getSocket(myUserId);
    if (!socket) return undefined;

    const join = () => socket.emit('join_chat', chatId);
    join();
    socket.on('connect', join);

    return () => {
      socket.off('connect', join);
    };
  }, [chatId, myUserId]);

  // Если сокет отвалился (например, iPhone после фона) — добираем сообщения
  // обычными запросами, чтобы чат не «замирал».
  useEffect(() => {
    if (!chatId) return undefined;

    const refresh = () => dispatch(fetchMessages(chatId));

    // Страховка на случай «полуживого» сокета (частая ситуация на iOS):
    // раз в 10 секунд подтягиваем сообщения обычным запросом.
    const interval = setInterval(refresh, 10000);

    const handleVisible = () => {
      if (document.visibilityState === 'visible') {
        ensureSocketConnected();
        refresh();
      }
    };

    document.addEventListener('visibilitychange', handleVisible);
    window.addEventListener('focus', handleVisible);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisible);
      window.removeEventListener('focus', handleVisible);
    };
  }, [chatId, myUserId, dispatch]);

  useEffect(() => {
    // Прокручиваем именно контейнер сообщений, а не всю страницу:
    // иначе верхнее сообщение уезжает под фиксированную шапку.
    const container = messagesContainerRef.current;
    if (container) container.scrollTop = container.scrollHeight;
  }, [messages.length]);

  useEffect(() => {
    if (!myUserId) return;
    const isAuto = String(chatId || '').startsWith('auto_');
    messages.forEach((m) => {
      const isIncoming = String(m.sender_id) !== String(myUserId);
      if (
        (isIncoming || isAuto) &&
        !m.is_read &&
        (!m.is_system || isAuto) &&
        m.id &&
        !String(m.id).startsWith('local-')
      ) {
        dispatch(markMessageAsRead(m.id));
      }
    });
  }, [messages, myUserId, dispatch, chatId]);

  const handleSend = async (text) => {
    if (!otherUserId) {
      console.error('[chat] receiver not found for chat', chatId);
      setSendError('Не найден получатель сообщения');
      return false;
    }

    setSendError('');
    try {
      await dispatch(
        sendMessage({ receiverId: otherUserId, content: text })
      ).unwrap();
      return true;
    } catch (err) {
      setSendError(
        typeof err === 'string' ? err : 'Не удалось отправить сообщение'
      );
      return false;
    }
  };

  if (!chatId) {
    return (
      <div
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#94a3b8',
          fontSize: 14,
        }}
      >
        Выберите диалог слева
      </div>
    );
  }

  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        background: '#f8fafc',
        minWidth: 0,
        minHeight: 0,
        height: '100%',
        overflow: 'hidden',
        boxShadow: specialGlow,
      }}
    >
      <div
        ref={messagesContainerRef}
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          WebkitOverflowScrolling: 'touch',
          overscrollBehavior: 'contain',
          padding: 16,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        {loading && messages.length === 0 && (
          <div style={{ color: '#94a3b8', textAlign: 'center', padding: 20 }}>
            Загрузка...
          </div>
        )}

        {!loading && messages.length === 0 && (
          <div style={{ color: '#94a3b8', textAlign: 'center', padding: 20 }}>
            Сообщений пока нет
          </div>
        )}

        {messages.map((msg) => {
          // Системное сообщение — по центру, курсив, серо-жёлтый фон
          if (msg.is_system) {
            return (
              <div key={msg.id} style={{ display: 'flex', justifyContent: 'center', margin: '4px 0' }}>
                <div
                  style={{
                    maxWidth: '85%',
                    padding: '8px 14px',
                    borderRadius: 12,
                    background: '#fef3c7',
                    color: '#78350f',
                    fontSize: 13,
                    fontStyle: 'italic',
                    textAlign: 'center',
                    boxShadow: '0 0 18px rgba(245, 158, 11, 0.35)',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  <div>{msg.content}</div>
                  <div style={{ fontSize: 11, opacity: 0.6, marginTop: 4 }}>
                    {formatTime(msg.created_at || msg.createdAt)}
                  </div>
                </div>
              </div>
            );
          }

          const isOwn = String(msg.sender_id) === String(myUserId);
          const senderRole = msg.sender?.role || (isOwn ? myUserRole : null);
          const roleBorder =
            senderRole === 'parent'
              ? '#3F4A56'
              : senderRole === 'teacher'
              ? '#A9C9EA'
              : null;
          return (
            <div
              key={msg.id}
              style={{
                display: 'flex',
                justifyContent: isOwn ? 'flex-end' : 'flex-start',
              }}
            >
              <div
                style={{
                  maxWidth: '70%',
                  padding: '8px 12px',
                  borderRadius: 12,
                  background: isOwn ? '#4f8fc9' : '#fff',
                  color: isOwn ? '#fff' : '#0f172a',
                  boxSizing: 'border-box',
                  boxShadow: roleBorder
                    ? `0 0 22px ${
                        senderRole === 'teacher'
                          ? 'rgba(169, 201, 234, 0.85)'
                          : 'rgba(63, 74, 86, 0.55)'
                      }, 0 0 38px ${
                        senderRole === 'teacher'
                          ? 'rgba(169, 201, 234, 0.32)'
                          : 'rgba(63, 74, 86, 0.22)'
                      }`
                    : '0 1px 2px rgba(0,0,0,0.05)',
                  wordBreak: 'break-word',
                  whiteSpace: 'pre-wrap',
                }}
              >
                <div style={{ fontSize: 14, lineHeight: 1.4 }}>{msg.content}</div>

                {myUserRole === 'parent' &&
                  !isOwn &&
                  msg.metadata?.type === 'lesson_intent' &&
                  Array.isArray(msg.metadata.items) && (
                    <div style={{ marginTop: 8, display: 'grid', gap: 6 }}>
                      {msg.metadata.items.map((item) => {
                        const key = `${item.lessonId}:${item.childId}`;
                        const st = intentState[key] || {};
                        const label = [
                          item.childName,
                          formatDate(item.date),
                          `${formatClock(item.startTime)}–${formatClock(item.endTime)}`,
                        ]
                          .filter(Boolean)
                          .join(' · ');

                        return (
                          <div
                            key={key}
                            style={{
                              borderTop: '1px solid #e2e8f0',
                              paddingTop: 6,
                            }}
                          >
                            <div style={{ fontSize: 12, marginBottom: 4 }}>
                              {label}
                            </div>
                            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                disabled={st.loading || st.status}
                                onClick={() =>
                                  respondIntent(item.lessonId, item.childId, 'yes')
                                }
                                style={{
                                  padding: '4px 10px',
                                  borderRadius: 6,
                                  border: '1px solid #27ae60',
                                  background: '#e8f7ee',
                                  color: '#1e7a45',
                                  cursor: 'pointer',
                                  fontSize: 12,
                                  fontWeight: 600,
                                  opacity: st.loading || st.status ? 0.6 : 1,
                                }}
                              >
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><PhosphorIcon name="checkCircle" size={14} gradient /> Приду</span>
                              </button>
                              <button
                                type="button"
                                disabled={st.loading || st.status}
                                onClick={() =>
                                  respondIntent(item.lessonId, item.childId, 'no')
                                }
                                style={{
                                  padding: '4px 10px',
                                  borderRadius: 6,
                                  border: '1px solid #e74c3c',
                                  background: '#fdecec',
                                  color: '#a5281b',
                                  cursor: 'pointer',
                                  fontSize: 12,
                                  fontWeight: 600,
                                  opacity: st.loading || st.status ? 0.6 : 1,
                                }}
                              >
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><PhosphorIcon name="xCircle" size={14} gradient /> Не приду</span>
                              </button>
                            </div>
                            {st.message && (
                              <div style={{ fontSize: 12, color: '#1e7a45', marginTop: 4 }}>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><PhosphorIcon name="checkCircle" size={13} gradient /> {st.message}</span>
                              </div>
                            )}
                            {st.error && (
                              <div style={{ fontSize: 12, color: '#a5281b', marginTop: 4 }}>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><PhosphorIcon name="warning" size={13} gradient /> {st.error}</span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                <div style={{ fontSize: 11, opacity: 0.7, marginTop: 4, textAlign: 'right' }}>
                  {formatTime(msg.created_at || msg.createdAt)}
                </div>
              </div>
            </div>
          );
        })}
        <div ref={messagesEndRef} />
      </div>

      {sendError && (
        <div
          style={{
            padding: '8px 16px',
            background: '#fee2e2',
            color: '#991b1b',
            fontSize: 13,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><PhosphorIcon name="warning" size={14} gradient /> {sendError}</span>
        </div>
      )}

      {isReadOnlyChat ? (
        <div
          style={{
            padding: '10px 16px',
            background: '#f8fafc',
            borderTop: '1px solid #e2e8f0',
            color: '#64748b',
            fontSize: 13,
            textAlign: 'center',
          }}
        >
          {String(chatId || '').startsWith('broadcast_')
            ? 'Чат рассылок — ответить нельзя.'
            : 'Чат автоуведомлений — ответить нельзя.'}
        </div>
      ) : (
        <MessageInput onSend={handleSend} />
      )}
    </div>
  );
};

export default ChatWindow;