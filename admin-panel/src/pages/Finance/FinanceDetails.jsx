import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import api from '../../utils/api';
import Card from '../../components/common/Card';
import Button from '../../components/common/Button';

const money = (value) =>
  new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(
    Number(value) || 0
  );

const COLORS = ['#3F4A56', '#4f8fc9', '#A9C9EA', '#7aa7cc', '#64748b', '#94a3b8'];

const Kpi = ({ label, value, suffix = '₽', color = '#2c3e50' }) => (
  <Card style={{ padding: 12 }}>
    <div style={{ fontSize: 12, color: '#64748b' }}>{label}</div>
    <div style={{ fontSize: 20, fontWeight: 700, color }}>
      {value}
      {suffix ? ` ${suffix}` : ''}
    </div>
  </Card>
);

const FinanceDetails = ({ range, branchId }) => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [courseId, setCourseId] = useState('');
  const [childId, setChildId] = useState('');
  const [expandedChild, setExpandedChild] = useState('');
  const [exporting, setExporting] = useState(false);

  const params = useMemo(
    () => ({
      from: range.from,
      to: range.to,
      ...(branchId ? { branchId } : {}),
      ...(courseId ? { courseId } : {}),
      ...(childId ? { childId } : {}),
    }),
    [range.from, range.to, branchId, courseId, childId]
  );

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const { data: next } = await api.get('/admin/finance/analytics', {
        params,
      });
      setData(next);
    } catch (e) {
      setError(
        e.response?.data?.message || 'Не удалось загрузить детализацию'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const exportXlsx = async () => {
    setExporting(true);
    try {
      const response = await api.get('/admin/finance/analytics/export', {
        params,
        responseType: 'blob',
      });
      const blob = new Blob([response.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `finance-${range.from}-${range.to}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError('Не удалось выгрузить Excel');
    } finally {
      setExporting(false);
    }
  };

  const totals = data?.totals || {};
  const details = data?.details || [];
  const visibleDetails = expandedChild
    ? details.filter((row) => String(row.childId) === String(expandedChild))
    : details.slice(0, 150);

  if (loading && !data) {
    return <div style={{ color: '#64748b' }}>Загрузка детализации...</div>;
  }

  if (error && !data) {
    return <div style={{ color: '#b91c1c' }}>{error}</div>;
  }

  return (
    <div>
      <div
        style={{
          display: 'flex',
          gap: 8,
          flexWrap: 'wrap',
          alignItems: 'center',
          marginBottom: 14,
        }}
      >
        <select
          value={courseId}
          onChange={(e) => {
            setCourseId(e.target.value);
            setExpandedChild('');
          }}
          style={{ padding: 9, borderRadius: 8, border: '1px solid #dbe4ef' }}
        >
          <option value="">Все курсы</option>
          {(data?.courses || []).map((course) => (
            <option key={course.id} value={course.id}>
              {course.name}
            </option>
          ))}
        </select>

        <select
          value={childId}
          onChange={(e) => {
            setChildId(e.target.value);
            setExpandedChild('');
          }}
          style={{ padding: 9, borderRadius: 8, border: '1px solid #dbe4ef' }}
        >
          <option value="">Все дети</option>
          {(data?.children || []).map((child) => (
            <option key={child.id} value={child.id}>
              {child.name}
            </option>
          ))}
        </select>

        <span style={{ fontSize: 12, color: '#94a3b8' }}>
          {range.from} — {range.to}
        </span>

        <Button
          variant="secondary"
          onClick={exportXlsx}
          disabled={exporting || !data}
        >
          {exporting ? 'Выгружаем...' : 'Скачать Excel'}
        </Button>
      </div>

      {error && (
        <div style={{ color: '#b91c1c', marginBottom: 10 }}>{error}</div>
      )}

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
          gap: 10,
          marginBottom: 16,
        }}
      >
        <Kpi label="Доходы" value={money(totals.income)} color="#15803d" />
        <Kpi label="Расходы" value={money(totals.expense)} color="#b91c1c" />
        <Kpi
          label="Прибыль"
          value={money(totals.profit)}
          color={Number(totals.profit) >= 0 ? '#15803d' : '#b91c1c'}
        />
        <Kpi label="Начислено детям" value={money(totals.charged)} />
        <Kpi label="Оплачено" value={money(totals.paid)} color="#4f8fc9" />
        <Kpi label="Долг родителей" value={money(totals.debt)} color="#b91c1c" />
        <Kpi
          label="Сбор оплат"
          value={money(totals.collectionRate)}
          suffix="%"
          color="#4f8fc9"
        />
        <Kpi label="Занятий" value={money(totals.lessons)} suffix="" />
        <Kpi
          label="Средний доход с занятия"
          value={money(totals.averageLessonIncome)}
        />
        {Number(totals.unallocatedPayments) > 0 && (
          <Kpi
            label="Не распределено оплат"
            value={money(totals.unallocatedPayments)}
            color="#b45309"
          />
        )}
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
          gap: 16,
          marginBottom: 16,
        }}
      >
        <Card style={{ padding: 16 }}>
          <h3 style={{ marginTop: 0 }}>Начисления и оплаты по курсам</h3>
          <div style={{ width: '100%', height: 280 }}>
            <ResponsiveContainer>
              <BarChart data={(data?.byCourse || []).slice(0, 8)}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="courseName" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(value) => `${money(value)} ₽`} />
                <Legend />
                <Bar dataKey="charged" name="Начислено" fill="#3F4A56" />
                <Bar dataKey="paid" name="Оплачено" fill="#A9C9EA" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card style={{ padding: 16 }}>
          <h3 style={{ marginTop: 0 }}>Топ детей по оплатам</h3>
          <div style={{ width: '100%', height: 280 }}>
            <ResponsiveContainer>
              <BarChart
                data={(data?.byChild || []).slice(0, 10)}
                layout="vertical"
                margin={{ left: 10, right: 20 }}
              >
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis type="number" tick={{ fontSize: 11 }} />
                <YAxis
                  type="category"
                  dataKey="childName"
                  width={120}
                  tick={{ fontSize: 11 }}
                />
                <Tooltip formatter={(value) => `${money(value)} ₽`} />
                <Legend />
                <Bar dataKey="paid" name="Оплачено" fill="#4f8fc9" />
                <Bar dataKey="debt" name="Долг" fill="#b91c1c" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
          gap: 16,
          marginBottom: 16,
        }}
      >
        <Card style={{ padding: 16 }}>
          <h3 style={{ marginTop: 0 }}>Структура расходов</h3>
          {(data?.byCategory?.expense || []).length === 0 ? (
            <div style={{ color: '#64748b' }}>Расходов нет</div>
          ) : (
            <div style={{ width: '100%', height: 280 }}>
              <ResponsiveContainer>
                <PieChart>
                  <Pie
                    data={data.byCategory.expense}
                    dataKey="amount"
                    nameKey="name"
                    innerRadius={55}
                    outerRadius={95}
                    paddingAngle={2}
                  >
                    {data.byCategory.expense.map((entry, index) => (
                      <Cell
                        key={entry.name}
                        fill={COLORS[index % COLORS.length]}
                      />
                    ))}
                  </Pie>
                  <Tooltip formatter={(value) => `${money(value)} ₽`} />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card style={{ padding: 16 }}>
          <h3 style={{ marginTop: 0 }}>Расходы по источникам</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {(data?.bySource || []).map((source) => (
              <div
                key={source.source}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '8px 0',
                  borderBottom: '1px solid #edf2f8',
                }}
              >
                <span>{source.label}</span>
                <strong>{money(source.amount)} ₽</strong>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card style={{ padding: 16, marginBottom: 16 }}>
        <h3 style={{ marginTop: 0 }}>Дети: начислено, оплачено, долг</h3>
        <div className="table-scroll">
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              tableLayout: 'fixed',
              minWidth: 640,
            }}
          >
            <colgroup>
              <col style={{ width: '28%' }} />
              <col style={{ width: '11%' }} />
              <col style={{ width: '11%' }} />
              <col style={{ width: '16%' }} />
              <col style={{ width: '16%' }} />
              <col style={{ width: '18%' }} />
            </colgroup>
            <thead>
              <tr>
                <th style={{ textAlign: 'left' }}>Ребёнок</th>
                <th style={{ textAlign: 'center' }}>Курсов</th>
                <th style={{ textAlign: 'center' }}>Занятий</th>
                <th style={{ textAlign: 'right' }}>Начислено</th>
                <th style={{ textAlign: 'right' }}>Оплачено</th>
                <th style={{ textAlign: 'right' }}>Долг</th>
              </tr>
            </thead>
            <tbody>
              {(data?.byChild || []).map((child) => (
                <tr
                  key={child.childId}
                  onClick={() =>
                    setExpandedChild(
                      expandedChild === child.childId ? '' : child.childId
                    )
                  }
                  style={{ cursor: 'pointer' }}
                >
                  <td style={{ textAlign: 'left' }}>
                    <strong>{child.childName}</strong>
                    {expandedChild === child.childId && (
                      <div style={{ fontSize: 11, color: '#64748b' }}>
                        Показаны занятия ниже
                      </div>
                    )}
                  </td>
                  <td style={{ textAlign: 'center' }}>{child.courses}</td>
                  <td style={{ textAlign: 'center' }}>{child.lessons}</td>
                  <td style={{ textAlign: 'right' }}>
                    {money(child.charged)} ₽
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    {money(child.paid)} ₽
                  </td>
                  <td
                    style={{
                      textAlign: 'right',
                      color: child.debt > 0 ? '#b91c1c' : '#15803d',
                    }}
                  >
                    {money(child.debt)} ₽
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card style={{ padding: 16, marginBottom: 16 }}>
        <h3 style={{ marginTop: 0 }}>
          {expandedChild
            ? `Занятия ребёнка: ${
                data?.byChild.find((item) => item.childId === expandedChild)
                  ?.childName || ''
              }`
            : 'Детализация по занятиям'}
        </h3>
        {expandedChild && (
          <button
            type="button"
            onClick={() => setExpandedChild('')}
            style={{
              border: 'none',
              background: 'transparent',
              color: '#4f8fc9',
              cursor: 'pointer',
              marginBottom: 8,
              padding: 0,
            }}
          >
            Показать всех детей
          </button>
        )}
        <div className="table-scroll">
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              tableLayout: 'fixed',
              minWidth: 900,
            }}
          >
            <colgroup>
              <col style={{ width: '9%' }} />
              <col style={{ width: '17%' }} />
              <col style={{ width: '19%' }} />
              <col style={{ width: '16%' }} />
              <col style={{ width: '12%' }} />
              <col style={{ width: '9%' }} />
              <col style={{ width: '9%' }} />
              <col style={{ width: '9%' }} />
            </colgroup>
            <thead>
              <tr>
                <th style={{ textAlign: 'left' }}>Дата</th>
                <th style={{ textAlign: 'left' }}>Ребёнок</th>
                <th style={{ textAlign: 'left' }}>Курс</th>
                <th style={{ textAlign: 'left' }}>Группа</th>
                <th style={{ textAlign: 'center' }}>Посещение</th>
                <th style={{ textAlign: 'right' }}>Начислено</th>
                <th style={{ textAlign: 'right' }}>Оплачено</th>
                <th style={{ textAlign: 'right' }}>Долг</th>
              </tr>
            </thead>
            <tbody>
              {visibleDetails.map((row, index) => (
                <tr key={`${row.chargeId}-${row.lessonId || index}`}>
                  <td style={{ textAlign: 'left' }}>{row.date || '—'}</td>
                  <td style={{ textAlign: 'left' }}>{row.childName}</td>
                  <td style={{ textAlign: 'left' }}>{row.courseName}</td>
                  <td style={{ textAlign: 'left' }}>{row.groupName}</td>
                  <td style={{ textAlign: 'center' }}>{row.attendanceLabel}</td>
                  <td style={{ textAlign: 'right' }}>
                    {money(row.charged)} ₽
                  </td>
                  <td style={{ textAlign: 'right' }}>{money(row.paid)} ₽</td>
                  <td
                    style={{
                      textAlign: 'right',
                      color: row.debt > 0 ? '#b91c1c' : '#15803d',
                    }}
                  >
                    {money(row.debt)} ₽
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!expandedChild && details.length > visibleDetails.length && (
          <div style={{ fontSize: 12, color: '#64748b', marginTop: 8 }}>
            Показаны первые {visibleDetails.length} из {details.length} строк.
            Выберите ребёнка или экспортируйте полный отчёт в Excel.
          </div>
        )}
      </Card>

      <Card style={{ padding: 16 }}>
        <h3 style={{ marginTop: 0 }}>Операции</h3>
        <div className="table-scroll">
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              tableLayout: 'fixed',
              minWidth: 900,
            }}
          >
            <colgroup>
              <col style={{ width: '9%' }} />
              <col style={{ width: '7%' }} />
              <col style={{ width: '17%' }} />
              <col style={{ width: '10%' }} />
              <col style={{ width: '16%' }} />
              <col style={{ width: '21%' }} />
              <col style={{ width: '20%' }} />
            </colgroup>
            <thead>
              <tr>
                <th style={{ textAlign: 'left' }}>Дата</th>
                <th style={{ textAlign: 'center' }}>Тип</th>
                <th style={{ textAlign: 'left' }}>Статья</th>
                <th style={{ textAlign: 'right' }}>Сумма</th>
                <th style={{ textAlign: 'left' }}>Источник</th>
                <th style={{ textAlign: 'left' }}>Ребёнок / курс</th>
                <th style={{ textAlign: 'left' }}>Комментарий</th>
              </tr>
            </thead>
            <tbody>
              {(data?.operations || []).slice(0, 200).map((operation) => (
                <tr key={operation.id}>
                  <td style={{ textAlign: 'left' }}>{operation.date}</td>
                  <td style={{ textAlign: 'center' }}>
                    {operation.type === 'income' ? 'Доход' : 'Расход'}
                  </td>
                  <td style={{ textAlign: 'left' }}>
                    {operation.categoryName}
                  </td>
                  <td
                    style={{
                      textAlign: 'right',
                      color:
                        operation.type === 'income' ? '#15803d' : '#b91c1c',
                      fontWeight: 600,
                    }}
                  >
                    {operation.type === 'income' ? '+' : '−'}
                    {money(operation.amount)} ₽
                  </td>
                  <td style={{ textAlign: 'left' }}>{operation.sourceLabel}</td>
                  <td style={{ textAlign: 'left' }}>
                    {[operation.childName, operation.courseName]
                      .filter(Boolean)
                      .join(' · ') || '—'}
                  </td>
                  <td style={{ textAlign: 'left' }}>
                    {operation.comment || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};

export default FinanceDetails;
