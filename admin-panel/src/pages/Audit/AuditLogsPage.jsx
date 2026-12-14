import React, { useCallback, useEffect, useState } from 'react';
import api from '../../utils/api';
import Card from '../../components/common/Card';
import Button from '../../components/common/Button';
import {
  actionLabel,
  entityLabel,
  roleLabel,
  resultLabel,
} from '../../utils/auditLabels';

const formatDate = (value) => {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleString('ru-RU');
  } catch (_) {
    return String(value);
  }
};

const escapeCsv = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;

const AuditLogsPage = () => {
  const [logs, setLogs] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    pages: 1,
    total: 0,
    limit: 25,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [stats, setStats] = useState(null);

  const [filters, setFilters] = useState({
    search: '',
    action: '',
    entityType: '',
    result: '',
    from: '',
    to: '',
  });
  const [applied, setApplied] = useState(filters);
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = { page, limit: 25 };
      Object.entries(applied).forEach(([key, value]) => {
        if (value) params[key] = value;
      });
      const { data } = await api.get('/admin/audit-logs', { params });
      setLogs(Array.isArray(data?.data) ? data.data : []);
      setPagination(
        data?.pagination || { page: 1, pages: 1, total: 0, limit: 25 }
      );
      try {
        const statsResponse = await api.get('/admin/audit-logs/stats', { params });
        setStats(statsResponse.data);
      } catch (_) {
        setStats(null);
      }
    } catch (err) {
      setError(
        err.response?.data?.message ||
          'Не удалось загрузить журнал действий'
      );
    } finally {
      setLoading(false);
    }
  }, [applied, page]);

  useEffect(() => {
    load();
  }, [load]);

  const applyFilters = (event) => {
    event?.preventDefault();
    setPage(1);
    setApplied({ ...filters });
  };

  const resetFilters = () => {
    const empty = {
      search: '',
      action: '',
      entityType: '',
      result: '',
      from: '',
      to: '',
    };
    setFilters(empty);
    setApplied(empty);
    setPage(1);
  };

  const downloadCsv = () => {
    const headers = [
      'Дата',
      'Кто',
      'Роль',
      'Действие',
      'Объект',
      'Результат',
      'IP',
      'Request ID',
    ];
    const lines = [
      headers.map(escapeCsv).join(';'),
      ...logs.map((row) =>
        [
          formatDate(row.created_at),
          row.actor_name || '',
          roleLabel(row.actor_role),
          actionLabel(row),
          [entityLabel(row.entity_type), row.entity_id].filter(Boolean).join(' / '),
          resultLabel(row.result),
          row.ip || '',
          row.request_id || '',
        ]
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
    link.download = `audit_${new Date().toISOString().slice(0, 10)}.csv`;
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
          <h1 style={{ margin: 0 }}>Журнал действий</h1>
          <p style={{ margin: '6px 0 0', color: '#64748b', fontSize: 13 }}>
            Кто, когда и что изменил или посмотрел. Записи доступны только
            администратору Центра.
          </p>
        </div>
        <Button onClick={downloadCsv} disabled={!logs.length}>
          Скачать CSV
        </Button>
      </div>

      {stats && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
            gap: 12,
            marginBottom: 16,
          }}
        >
          <Card style={{ padding: 14 }}>
            <div style={{ fontSize: 12, color: '#64748b' }}>Всего событий</div>
            <div style={{ fontSize: 26, fontWeight: 700, marginTop: 4 }}>
              {stats.total ?? 0}
            </div>
          </Card>
          <Card style={{ padding: 14 }}>
            <div style={{ fontSize: 12, color: '#64748b' }}>Ошибок</div>
            <div
              style={{
                fontSize: 26,
                fontWeight: 700,
                marginTop: 4,
                color: stats.failures ? '#b91c1c' : '#166534',
              }}
            >
              {stats.failures ?? 0}
            </div>
          </Card>
          <Card style={{ padding: 14 }}>
            <div style={{ fontSize: 12, color: '#64748b' }}>Сотрудников</div>
            <div style={{ fontSize: 26, fontWeight: 700, marginTop: 4 }}>
              {stats.uniqueActors ?? 0}
            </div>
          </Card>
          <Card style={{ padding: 14, gridColumn: 'span 2' }}>
            <div style={{ fontSize: 12, color: '#64748b' }}>Топ действий</div>
            {(stats.topActions || []).length === 0 ? (
              <div style={{ fontSize: 13, color: '#64748b', marginTop: 6 }}>
                Пока нет данных
              </div>
            ) : (
              (stats.topActions || []).slice(0, 5).map((item) => (
                <div
                  key={item.action}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: 12,
                    fontSize: 13,
                    padding: '3px 0',
                  }}
                >
                  <span>{actionLabel(item.action)}</span>
                  <strong>{item.count}</strong>
                </div>
              ))
            )}
          </Card>
        </div>
      )}

      <Card style={{ marginBottom: 16 }}>
        <form
          onSubmit={applyFilters}
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
            gap: 10,
            alignItems: 'end',
          }}
        >
          <label style={{ fontSize: 12, color: '#475569' }}>
            Поиск
            <input
              value={filters.search}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, search: e.target.value }))
              }
              placeholder="ФИО, действие, IP"
              style={inputStyle}
            />
          </label>
          <label style={{ fontSize: 12, color: '#475569' }}>
            Действие
            <input
              value={filters.action}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, action: e.target.value }))
              }
              placeholder="users.update"
              style={inputStyle}
            />
          </label>
          <label style={{ fontSize: 12, color: '#475569' }}>
            Объект
            <input
              value={filters.entityType}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, entityType: e.target.value }))
              }
              placeholder="child, user, group"
              style={inputStyle}
            />
          </label>
          <label style={{ fontSize: 12, color: '#475569' }}>
            Результат
            <select
              value={filters.result}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, result: e.target.value }))
              }
              style={inputStyle}
            >
              <option value="">Все</option>
              <option value="success">Успешно</option>
              <option value="failure">Ошибка</option>
            </select>
          </label>
          <label style={{ fontSize: 12, color: '#475569' }}>
            С даты
            <input
              type="date"
              value={filters.from}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, from: e.target.value }))
              }
              style={inputStyle}
            />
          </label>
          <label style={{ fontSize: 12, color: '#475569' }}>
            По дату
            <input
              type="date"
              value={filters.to}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, to: e.target.value }))
              }
              style={inputStyle}
            />
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button type="submit" disabled={loading}>
              Применить
            </Button>
            <Button type="button" onClick={resetFilters} disabled={loading}>
              Сбросить
            </Button>
          </div>
        </form>
      </Card>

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
        ) : logs.length === 0 ? (
          <div style={{ padding: 20, color: '#64748b' }}>
            Записей пока нет.
          </div>
        ) : (
          <div className="table-scroll">
            <table
              className="data-table"
              style={{ width: '100%', borderCollapse: 'collapse' }}
            >
              <thead>
                <tr style={{ background: '#f0f2f5' }}>
                  <th>Когда</th>
                  <th>Кто</th>
                  <th>Действие</th>
                  <th>Объект</th>
                  <th>Результат</th>
                  <th>IP</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {logs.map((row) => (
                  <tr
                    key={row.id}
                    style={{ borderBottom: '1px solid #e2e8f0' }}
                  >
                    <td data-label="Когда">{formatDate(row.created_at)}</td>
                    <td data-label="Кто">
                      <div>{row.actor_name || 'Система'}</div>
                      <div style={{ color: '#64748b', fontSize: 12 }}>
                        {roleLabel(row.actor_role)}
                        {row.effective_role &&
                        row.effective_role !== row.actor_role
                          ? ` (как ${roleLabel(row.effective_role)})`
                          : ''}
                      </div>
                    </td>
                    <td data-label="Действие">
                      <div>{actionLabel(row)}</div>
                      <div style={{ color: '#64748b', fontSize: 12 }}>
                        {row.action}
                      </div>
                    </td>
                    <td data-label="Объект">
                      {[entityLabel(row.entity_type), row.entity_id]
                        .filter(Boolean)
                        .join(' / ') || '—'}
                    </td>
                    <td data-label="Результат">
                      <span
                        style={{
                          padding: '2px 8px',
                          borderRadius: 10,
                          fontSize: 12,
                          background:
                            row.result === 'success' ? '#dcfce7' : '#fee2e2',
                          color:
                            row.result === 'success' ? '#166534' : '#991b1b',
                        }}
                      >
                        {resultLabel(row.result)}
                      </span>
                    </td>
                    <td data-label="IP">{row.ip || '—'}</td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        onClick={() => setSelected(row)}
                        style={{
                          border: '1px solid #cbd5e1',
                          background: '#fff',
                          borderRadius: 7,
                          padding: '5px 10px',
                          cursor: 'pointer',
                          color: '#334155',
                        }}
                      >
                        Подробнее
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginTop: 12,
          color: '#64748b',
          fontSize: 13,
          gap: 12,
        }}
      >
        <span>
          Всего: {pagination.total}. Страница {pagination.page} из{' '}
          {pagination.pages}
        </span>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button
            type="button"
            disabled={loading || page <= 1}
            onClick={() => setPage((prev) => Math.max(1, prev - 1))}
          >
            Назад
          </Button>
          <Button
            type="button"
            disabled={loading || page >= pagination.pages}
            onClick={() => setPage((prev) => prev + 1)}
          >
            Вперёд
          </Button>
        </div>
      </div>

      {selected && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setSelected(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
            zIndex: 1000,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#fff',
              borderRadius: 14,
              padding: 20,
              width: 'min(760px, 100%)',
              maxHeight: '85vh',
              overflow: 'auto',
              boxShadow: '0 20px 60px rgba(15, 23, 42, 0.35)',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 12,
                alignItems: 'center',
              }}
            >
              <h2 style={{ margin: 0, fontSize: 18 }}>
                {actionLabel(selected)}
              </h2>
              <button
                type="button"
                onClick={() => setSelected(null)}
                style={{
                  border: 0,
                  background: 'transparent',
                  fontSize: 22,
                  cursor: 'pointer',
                  color: '#64748b',
                }}
                aria-label="Закрыть"
              >
                ×
              </button>
            </div>
            <p style={{ color: '#64748b', margin: '8px 0 14px' }}>
              {formatDate(selected.created_at)} ·{' '}
              {selected.actor_name || 'Система'} ·{' '}
              {roleLabel(selected.actor_role)}
            </p>
            <dl
              style={{
                display: 'grid',
                gridTemplateColumns: '160px 1fr',
                gap: '8px 12px',
                fontSize: 13,
                margin: 0,
              }}
            >
              <dt style={{ color: '#64748b' }}>Действие</dt>
              <dd style={{ margin: 0 }}>{selected.action}</dd>
              <dt style={{ color: '#64748b' }}>Объект</dt>
              <dd style={{ margin: 0 }}>
                {[entityLabel(selected.entity_type), selected.entity_id]
                  .filter(Boolean)
                  .join(' / ') || '—'}
              </dd>
              <dt style={{ color: '#64748b' }}>Результат</dt>
              <dd style={{ margin: 0 }}>
                {resultLabel(selected.result)}
                {selected.status_code ? ` (${selected.status_code})` : ''}
              </dd>
              <dt style={{ color: '#64748b' }}>IP</dt>
              <dd style={{ margin: 0 }}>{selected.ip || '—'}</dd>
              <dt style={{ color: '#64748b' }}>Request ID</dt>
              <dd style={{ margin: 0 }}>{selected.request_id || '—'}</dd>
              <dt style={{ color: '#64748b' }}>User-Agent</dt>
              <dd style={{ margin: 0, wordBreak: 'break-word' }}>
                {selected.user_agent || '—'}
              </dd>
              {selected.error_message && (
                <>
                  <dt style={{ color: '#64748b' }}>Ошибка</dt>
                  <dd style={{ margin: 0, color: '#991b1b' }}>
                    {selected.error_message}
                  </dd>
                </>
              )}
            </dl>

            <h3 style={{ margin: '18px 0 8px', fontSize: 15 }}>
              Изменения
            </h3>
            <pre
              style={{
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: 9,
                padding: 12,
                fontSize: 12,
                overflow: 'auto',
                maxHeight: 260,
              }}
            >
              {JSON.stringify(selected.changes || {}, null, 2)}
            </pre>

            <h3 style={{ margin: '18px 0 8px', fontSize: 15 }}>
              Метаданные
            </h3>
            <pre
              style={{
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: 9,
                padding: 12,
                fontSize: 12,
                overflow: 'auto',
                maxHeight: 220,
              }}
            >
              {JSON.stringify(selected.metadata || {}, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};

const inputStyle = {
  width: '100%',
  padding: '8px 10px',
  borderRadius: 8,
  border: '1px solid #cbd5e1',
  fontSize: 13,
  boxSizing: 'border-box',
  marginTop: 4,
  background: '#fff',
};

export default AuditLogsPage;
