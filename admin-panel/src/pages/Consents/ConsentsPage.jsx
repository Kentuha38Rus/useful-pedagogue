import React, { useEffect, useMemo, useState } from 'react';
import api from '../../utils/api';
import Card from '../../components/common/Card';
import Button from '../../components/common/Button';

const roleLabel = (role) => {
  if (role === 'parent') return 'Родитель';
  if (role === 'teacher') return 'Учитель';
  if (role === 'admin') return 'Админ';
  return role || '—';
};

const formatDate = (value) => {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleString('ru-RU');
  } catch (_) {
    return String(value);
  }
};

const escapeCsv = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;

const ConsentsPage = () => {
  const [consents, setConsents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const { data } = await api.get('/admin/consents');
        if (!active) return;
        setConsents(Array.isArray(data) ? data : []);
      } catch (e) {
        if (active) {
          setError(
            e.response?.data?.message || 'Не удалось загрузить реестр согласий'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, []);

  const rows = useMemo(
    () =>
      consents.map((item) => ({
        id: item.id,
        name: item.user?.name || 'Без имени',
        role: roleLabel(item.user?.role),
        date: formatDate(item.createdAt),
        version: item.consentVersion || '1.0',
        ip: item.ipAddress || '—',
        push: item.agreedToPush ? 'Да' : 'Нет',
        subscription: item.hasPushSubscription ? 'Есть' : 'Нет',
      })),
    [consents]
  );

  const downloadCsv = () => {
    const headers = ['ФИО', 'Роль', 'Дата согласия', 'Версия', 'IP-адрес', 'Согласие на push', 'Подписка'];
    const lines = [
      headers.map(escapeCsv).join(';'),
      ...rows.map((row) =>
        [row.name, row.role, row.date, row.version, row.ip, row.push, row.subscription]
          .map(escapeCsv)
          .join(';')
      ),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `consents_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ padding: '8px 4px' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
          marginBottom: 16,
        }}
      >
        <div>
          <h1 style={{ margin: 0 }}>Реестр согласий</h1>
          <p style={{ margin: '6px 0 0', color: '#64748b', fontSize: 13 }}>
            Электронные согласия пользователей по 152-ФЗ: дата, версия, IP,
            согласие на push и наличие подписки на устройстве.
          </p>
        </div>
        <Button onClick={downloadCsv} disabled={!rows.length}>
          Скачать в Excel (CSV)
        </Button>
      </div>

      {error && (
        <div
          style={{
            marginBottom: 12,
            padding: '10px 12px',
            borderRadius: 9,
            background: '#fee2e2',
            color: '#991b1b',
            fontSize: 13,
          }}
        >
          {error}
        </div>
      )}

      <Card style={{ padding: 0, overflow: 'hidden' }}>
        {loading ? (
          <div style={{ padding: 20, color: '#64748b' }}>Загрузка...</div>
        ) : rows.length === 0 ? (
          <div style={{ padding: 20, color: '#64748b' }}>
            Пока нет записей о согласиях.
          </div>
        ) : (
          <div className="table-scroll">
            <table
              className="data-table"
              style={{ width: '100%', borderCollapse: 'collapse' }}
            >
              <thead>
                <tr style={{ background: '#f0f2f5' }}>
                  <th>ФИО пользователя</th>
                  <th>Роль</th>
                  <th>Дата согласия</th>
                  <th>Версия</th>
                  <th>IP-адрес</th>
                  <th>Согласие на push</th>
                  <th>Подписка</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} style={{ borderBottom: '1px solid #e2e8f0' }}>
                    <td data-label="ФИО">{row.name}</td>
                    <td data-label="Роль">{row.role}</td>
                    <td data-label="Дата">{row.date}</td>
                    <td data-label="Версия">{row.version}</td>
                    <td data-label="IP">{row.ip}</td>
                    <td data-label="Согласие на push">{row.push}</td>
                    <td data-label="Подписка">{row.subscription}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};

export default ConsentsPage;
