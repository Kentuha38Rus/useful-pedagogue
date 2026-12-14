import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../utils/api';
import { getErrorMessage } from '../../utils/errors';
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

const AuditLogPage = () => {
  const [logs, setLogs] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [stats, setStats] = useState(null);
  const [filters, setFilters] = useState({
    search: '',
    action: '',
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
      const { data } = await api.get('/platform/audit-logs', { params });
      setLogs(Array.isArray(data?.data) ? data.data : []);
      setPagination(
        data?.pagination || { page: 1, pages: 1, total: 0 }
      );
      try {
        const statsResponse = await api.get('/platform/audit-logs/stats', { params });
        setStats(statsResponse.data);
      } catch (_) {
        setStats(null);
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Не удалось загрузить журнал'));
    } finally {
      setLoading(false);
    }
  }, [applied, page]);

  useEffect(() => {
    load();
  }, [load]);

  const apply = (event) => {
    event.preventDefault();
    setPage(1);
    setApplied({ ...filters });
  };

  const reset = () => {
    const empty = { search: '', action: '', result: '', from: '', to: '' };
    setFilters(empty);
    setApplied(empty);
    setPage(1);
  };

  const downloadCsv = () => {
    const headers = [
      'Дата',
      'Центр',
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
          row.tenant_name || '',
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
    link.download = `platform_audit_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        background: '#f5f7fb',
        padding: '24px',
        fontFamily: 'Inter, sans-serif',
      }}
    >
      <div
        style={{
          maxWidth: 1280,
          margin: '0 auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
            alignItems: 'center',
          }}
        >
          <div>
            <h1 style={{ margin: 0, fontSize: 24 }}>Журнал действий платформы</h1>
            <p style={{ margin: '6px 0 0', color: '#64748b', fontSize: 13 }}>
              Все действия администраторов и поддержки по всем Центрам.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Link
              to="/platform"
              style={{
                padding: '9px 14px',
                borderRadius: 8,
                border: '1px solid #cbd5e1',
                color: '#334155',
                textDecoration: 'none',
                background: '#fff',
                fontSize: 13,
              }}
            >
              ← К Центрам
            </Link>
            <button
              type="button"
              onClick={downloadCsv}
              disabled={!logs.length}
              style={{
                padding: '9px 14px',
                borderRadius: 8,
                border: '1px solid #3F4A56',
                background: '#3F4A56',
                color: '#A9C9EA',
                cursor: logs.length ? 'pointer' : 'not-allowed',
                fontSize: 13,
              }}
            >
              Скачать CSV
            </button>
          </div>
        </div>

        <form
          onSubmit={apply}
          style={{
            background: '#fff',
            border: '1px solid #e2e8f0',
            borderRadius: 12,
            padding: 14,
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
            gap: 10,
            alignItems: 'end',
          }}
        >
          <label style={labelStyle}>
            Поиск
            <input
              style={inputStyle}
              value={filters.search}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, search: e.target.value }))
              }
              placeholder="ФИО, действие, IP"
            />
          </label>
          <label style={labelStyle}>
            Действие
            <input
              style={inputStyle}
              value={filters.action}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, action: e.target.value }))
              }
            />
          </label>
          <label style={labelStyle}>
            Результат
            <select
              style={inputStyle}
              value={filters.result}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, result: e.target.value }))
              }
            >
              <option value="">Все</option>
              <option value="success">Успешно</option>
              <option value="failure">Ошибка</option>
            </select>
          </label>
          <label style={labelStyle}>
            С даты
            <input
              type="date"
              style={inputStyle}
              value={filters.from}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, from: e.target.value }))
              }
            />
          </label>
          <label style={labelStyle}>
            По дату
            <input
              type="date"
              style={inputStyle}
              value={filters.to}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, to: e.target.value }))
              }
            />
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" style={buttonStyle}>
              Применить
            </button>
            <button type="button" onClick={reset} style={buttonGhostStyle}>
              Сбросить
            </button>
          </div>
        </form>

        {error && <div style={errorStyle}>{error}</div>}

        {stats && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
              gap: 12,
            }}
          >
            <div style={statCardStyle}>
              <div style={statLabelStyle}>Всего событий</div>
              <div style={statValueStyle}>{stats.total ?? 0}</div>
            </div>
            <div style={statCardStyle}>
              <div style={statLabelStyle}>Ошибок</div>
              <div
                style={{
                  ...statValueStyle,
                  color: stats.failures ? '#b91c1c' : '#166534',
                }}
              >
                {stats.failures ?? 0}
              </div>
            </div>
            <div style={statCardStyle}>
              <div style={statLabelStyle}>Сотрудников</div>
              <div style={statValueStyle}>{stats.uniqueActors ?? 0}</div>
            </div>
            <div style={{ ...statCardStyle, gridColumn: 'span 2' }}>
              <div style={statLabelStyle}>Топ действий</div>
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
            </div>
          </div>
        )}

        <div
          style={{
            background: '#fff',
            border: '1px solid #e2e8f0',
            borderRadius: 12,
            overflow: 'hidden',
          }}
        >
          {loading ? (
            <div style={{ padding: 20, color: '#64748b' }}>Загрузка...</div>
          ) : logs.length === 0 ? (
            <div style={{ padding: 20, color: '#64748b' }}>Записей нет.</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  fontSize: 13,
                }}
              >
                <thead>
                  <tr style={{ background: '#f8fafc', textAlign: 'left' }}>
                    <th style={thStyle}>Когда</th>
                    <th style={thStyle}>Центр</th>
                    <th style={thStyle}>Кто</th>
                    <th style={thStyle}>Действие</th>
                    <th style={thStyle}>Объект</th>
                    <th style={thStyle}>Результат</th>
                    <th style={thStyle}>IP</th>
                    <th style={thStyle} />
                  </tr>
                </thead>
                <tbody>
                  {logs.map((row) => (
                    <tr key={row.id} style={{ borderTop: '1px solid #e2e8f0' }}>
                      <td style={tdStyle}>{formatDate(row.created_at)}</td>
                      <td style={tdStyle}>{row.tenant_name || '—'}</td>
                      <td style={tdStyle}>
                        <div>{row.actor_name || 'Система'}</div>
                        <div style={{ color: '#64748b', fontSize: 11 }}>
                          {roleLabel(row.actor_role)}
                        </div>
                      </td>
                      <td style={tdStyle}>
                        <div>
                          {actionLabel(row)}
                        </div>
                        <div style={{ color: '#64748b', fontSize: 11 }}>
                          {row.action}
                        </div>
                      </td>
                      <td style={tdStyle}>
                        {[entityLabel(row.entity_type), row.entity_id]
                          .filter(Boolean)
                          .join(' / ') || '—'}
                      </td>
                      <td style={tdStyle}>
                        <span
                          style={{
                            padding: '2px 8px',
                            borderRadius: 10,
                            fontSize: 11,
                            background:
                              row.result === 'success' ? '#dcfce7' : '#fee2e2',
                            color:
                              row.result === 'success' ? '#166534' : '#991b1b',
                          }}
                        >
                          {resultLabel(row.result)}
                        </span>
                      </td>
                      <td style={tdStyle}>{row.ip || '—'}</td>
                      <td style={{ ...tdStyle, textAlign: 'right' }}>
                        <button
                          type="button"
                          onClick={() => setSelected(row)}
                          style={buttonGhostStyle}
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
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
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
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((prev) => Math.max(1, prev - 1))}
              style={buttonGhostStyle}
            >
              Назад
            </button>
            <button
              type="button"
              disabled={page >= pagination.pages || loading}
              onClick={() => setPage((prev) => prev + 1)}
              style={buttonGhostStyle}
            >
              Вперёд
            </button>
          </div>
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
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
              }}
            >
              <h2 style={{ margin: 0, fontSize: 18 }}>
                {actionLabel(selected)}
              </h2>
              <button
                type="button"
                onClick={() => setSelected(null)}
                style={buttonGhostStyle}
              >
                Закрыть
              </button>
            </div>
            <p style={{ color: '#64748b', fontSize: 13 }}>
              {formatDate(selected.created_at)} · {selected.tenant_name || '—'} ·{' '}
              {selected.actor_name || 'Система'} ·{' '}
              {roleLabel(selected.actor_role)}
            </p>
            <pre
              style={{
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: 9,
                padding: 12,
                fontSize: 12,
                overflow: 'auto',
              }}
            >
              {JSON.stringify(
                {
                  action: selected.action,
                  entity: [entityLabel(selected.entity_type), selected.entity_id]
                    .filter(Boolean)
                    .join(' / '),
                  result: selected.result,
                  status_code: selected.status_code,
                  ip: selected.ip,
                  request_id: selected.request_id,
                  user_agent: selected.user_agent,
                  changes: selected.changes,
                  metadata: selected.metadata,
                  error_message: selected.error_message,
                },
                null,
                2
              )}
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
const labelStyle = { fontSize: 12, color: '#475569' };
const buttonStyle = {
  padding: '9px 14px',
  borderRadius: 8,
  border: '1px solid #3F4A56',
  background: '#3F4A56',
  color: '#A9C9EA',
  cursor: 'pointer',
  fontSize: 13,
};
const buttonGhostStyle = {
  padding: '7px 12px',
  borderRadius: 8,
  border: '1px solid #cbd5e1',
  background: '#fff',
  color: '#334155',
  cursor: 'pointer',
  fontSize: 12,
};
const errorStyle = {
  padding: '10px 12px',
  borderRadius: 9,
  background: '#fee2e2',
  color: '#991b1b',
  fontSize: 13,
};
const thStyle = { padding: '10px 12px', fontSize: 12, color: '#475569' };
const tdStyle = { padding: '10px 12px', verticalAlign: 'top' };
const statCardStyle = {
  background: '#fff',
  border: '1px solid #e2e8f0',
  borderRadius: 12,
  padding: 14,
};
const statLabelStyle = { fontSize: 12, color: '#64748b' };
const statValueStyle = { fontSize: 26, fontWeight: 700, marginTop: 4 };

export default AuditLogPage;
