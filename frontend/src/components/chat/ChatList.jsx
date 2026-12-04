import React, { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { fetchDialogs, deleteChat } from '../../store/slices/chatSlice';
import Card from '../common/Card';
import PhosphorIcon from '../icons/PhosphorIcon';
import api from '../../utils/api';
import styles from './ChatList.module.scss';

const roleLabel = (role) => {
  switch (role) {
    case 'admin': return 'админ';
    case 'teacher': return 'педагог';
    case 'parent': return 'родитель';
    case 'system': return 'система';
    case 'broadcast': return 'рассылка';
    default: return role || '';
  }
};

const ChatList = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { dialogs, activeChatId } = useSelector((state) => state.chat);
  const myUserId = useSelector((state) => state.auth.user?.id);
  const myRole = useSelector((state) => state.auth.user?.role);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    dispatch(fetchDialogs());

    // Страховка для iOS: если сокет «заснул», обновляем список диалогов
    const interval = setInterval(() => dispatch(fetchDialogs()), 15000);
    return () => clearInterval(interval);
  }, [dispatch]);

  const openChat = (chatId) => {
    navigate(`/app/chats/${chatId}`);
  };

  // Родителю и педагогу — быстрый вход в личный чат с администратором.
  const handleWriteAdmin = async () => {
    if (starting || !myUserId) return;
    setStarting(true);
    try {
      const { data } = await api.get('/users/admins');
      const admin = Array.isArray(data) && data.length ? data[0] : null;
      if (!admin) {
        window.alert('В школе не найден администратор');
        return;
      }
      const chatId = [String(myUserId), String(admin.id)].sort().join('_');
      navigate(`/app/chats/${chatId}`);
    } catch (err) {
      window.alert('Не удалось открыть чат с администратором');
    } finally {
      setStarting(false);
    }
  };

  const writeAdminButton =
    myRole === 'admin' ? null : (
      <button
        type="button"
        className={styles.writeAdmin}
        onClick={handleWriteAdmin}
        disabled={starting || !myUserId}
      >
        {starting ? (
          'Открываем...'
        ) : (
          <span
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <PhosphorIcon name="pencilSimple" size={16} gradient />
            Написать администратору
          </span>
        )}
      </button>
    );

  const handleDelete = (event, dialog) => {
    event.stopPropagation();
    if (
      !window.confirm(
        'Удалить чат из своей истории? У собеседника он останется.'
      )
    ) {
      return;
    }

    dispatch(deleteChat(dialog.chat_id))
      .unwrap()
      .then(() => {
        if (activeChatId === dialog.chat_id) navigate('/app/chats');
      })
      .catch((err) => {
        window.alert(
          typeof err === 'string' ? err : 'Не удалось удалить чат'
        );
      });
  };

  if (!dialogs || dialogs.length === 0) {
    return (
      <div className={styles.chatList}>
        {writeAdminButton}
        <Card className={styles.dialogCard}>
          <div className={styles.info}>
            <div className={styles.name}>Пока нет диалогов</div>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className={styles.chatList}>
      {writeAdminButton}
      {dialogs.map((dialog) => {
        const other = dialog.other_user || {};
        const last = dialog.last_message;
        const isActive = activeChatId === dialog.chat_id;
        const isAutoChat = String(dialog.chat_id).startsWith('auto_');
        const isBroadcastChat = String(dialog.chat_id).startsWith('broadcast_');
        const accent = isBroadcastChat
          ? {
              background: isActive ? '#dcfce7' : '#f0fdf4',
              boxShadow:
                'inset 0 0 0 1px #86efac, 0 0 14px rgba(34, 197, 94, 0.45)',
            }
          : isAutoChat
          ? {
              background: isActive ? '#fef3c7' : '#fffbeb',
              boxShadow:
                'inset 0 0 0 1px #fdba74, 0 0 14px rgba(245, 158, 11, 0.45)',
            }
          : {};
        const roleAccent =
          isAutoChat || isBroadcastChat
            ? {}
            : other.role === 'parent'
            ? {
                background: isActive ? '#eef1f3' : '#f8f9fa',
                boxShadow:
                  'inset 0 0 0 2px #3F4A56, 0 0 0 3px rgba(63, 74, 86, 0.18), 0 0 22px rgba(63, 74, 86, 0.55)',
              }
            : other.role === 'teacher'
            ? {
                background: isActive ? '#eff8ff' : '#f8fcff',
                boxShadow:
                  'inset 0 0 0 2px #A9C9EA, 0 0 0 3px rgba(169, 201, 234, 0.28), 0 0 24px rgba(169, 201, 234, 0.85)',
              }
            : {};

        return (
          <Card
            key={dialog.chat_id}
            className={styles.dialogCard}
            onClick={() => openChat(dialog.chat_id)}
            style={{
              ...(isActive ? { background: '#eff6ff' } : {}),
              ...accent,
              ...roleAccent,
              transition: 'background .15s, box-shadow .15s',
            }}
          >
            <div className={styles.avatar}>
              {(other.name || '?')[0]?.toUpperCase()}
            </div>
            <div className={styles.info}>
              <div className={styles.name}>
                {other.name || 'Без имени'}
                {other.role ? ` · ${roleLabel(other.role)}` : ''}
              </div>
              <div className={styles.lastMessage}>
                {last?.content || 'Нет сообщений'}
              </div>
            </div>
            {dialog.unread_count > 0 && (
              <span className={styles.unread}>{dialog.unread_count}</span>
            )}
            <button
              type="button"
              title="Удалить чат"
              className={styles.deleteButton}
              onClick={(event) => handleDelete(event, dialog)}
            >
              ×
            </button>
          </Card>
        );
      })}
    </div>
  );
};

export default ChatList;