import React, { useEffect, useMemo, useState } from 'react';
import api from '../../utils/api';
import Card from '../../components/common/Card';

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const pad2 = (value) => String(value).padStart(2, '0');
const keyOf = (year, month, day) =>
  `${year}-${pad2(month + 1)}-${pad2(day)}`;
const todayKey = () => {
  const now = new Date();
  return keyOf(now.getFullYear(), now.getMonth(), now.getDate());
};
const money = (value) =>
  Number(value || 0).toLocaleString('ru-RU', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });

const FinanceDayCalendar = ({ daily = [], branchId = '' }) => {
  const now = new Date();
  const [monthDate, setMonthDate] = useState(
    new Date(now.getFullYear(), now.getMonth(), 1)
  );
  const [selectedDate, setSelectedDate] = useState(todayKey());
  const [day, setDay] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const dailyByDate = useMemo(() => {
    const map = {};
    (daily || []).forEach((row) => {
      map[String(row.date).slice(0, 10)] = row;
    });
    return map;
  }, [daily]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!selectedDate) return;
      setLoading(true);
      setError('');
      try {
        const { data } = await api.get('/admin/finance/day', {
          params: {
            date: selectedDate,
            ...(branchId ? { branchId } : {}),
          },
        });
        if (!cancelled) setDay(data);
      } catch (e) {
        if (!cancelled) {
          setError(
            e.response?.data?.message || 'Не удалось загрузить день'
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [selectedDate, branchId]);

  const year = monthDate.getFullYear();
  const month = monthDate.getMonth();
  const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < firstWeekday; i += 1) cells.push(null);
  for (let i = 1; i <= daysInMonth; i += 1) cells.push(i);

  const changeMonth = (delta) => {
    setMonthDate(new Date(year, month + delta, 1));
    setSelectedDate('');
  };

  return (
    <Card style={{ padding: 16, marginBottom: 16 }}>
      <h3 style={{ marginTop: 0 }}>Календарь доходов и расходов</h3>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(260px, 340px) 1fr',
          gap: 16,
        }}
        className="finance-day-layout"
      >
        <div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 8,
            }}
          >
            <button
              type="button"
              onClick={() => changeMonth(-1)}
              style={navStyle}
              aria-label="Предыдущий месяц"
            >
              ‹
            </button>
            <strong style={{ textTransform: 'capitalize' }}>
              {monthDate.toLocaleDateString('ru-RU', {
                month: 'long',
                year: 'numeric',
              })}
            </strong>
            <button
              type="button"
              onClick={() => changeMonth(1)}
              style={navStyle}
              aria-label="Следующий месяц"
            >
              ›
            </button>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(7, 1fr)',
              gap: 4,
            }}
          >
            {WEEKDAYS.map((dayName) => (
              <span
                key={dayName}
                style={{
                  textAlign: 'center',
                  fontSize: 11,
                  fontWeight: 700,
                  color: '#64748b',
                }}
              >
                {dayName}
              </span>
            ))}
            {cells.map((dayNumber, index) => {
              if (!dayNumber) {
                return <span key={`empty-${index}`} />;
              }
              const date = keyOf(year, month, dayNumber);
              const total = dailyByDate[date];
              const isSelected = date === selectedDate;
              const isToday = date === todayKey();
              return (
                <button
                  key={date}
                  type="button"
                  onClick={() => setSelectedDate(date)}
                  style={{
                    position: 'relative',
                    minHeight: 38,
                    border: isToday
                      ? '1px solid #4f8fc9'
                      : '1px solid transparent',
                    borderRadius: 8,
                    background: isSelected
                      ? '#3F4A56'
                      : total
                      ? '#eaf3fb'
                      : '#f8fafc',
                    color: isSelected ? '#fff' : '#334155',
                    fontWeight: total ? 700 : 400,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {dayNumber}
                  {total && (
                    <span
                      style={{
                        position: 'absolute',
                        bottom: 4,
                        width: 5,
                        height: 5,
                        borderRadius: '50%',
                        background: isSelected ? '#A9C9EA' : '#4f8fc9',
                      }}
                    />
                  )}
                </button>
              );
            })}
          </div>
          <div style={{ fontSize: 12, color: '#64748b', marginTop: 8 }}>
            Нажмите на дату — покажу доход, расход и занятия.
          </div>
        </div>

        <div style={{ minWidth: 0 }}>
          {!selectedDate && (
            <div style={{ color: '#64748b' }}>Выберите дату</div>
          )}
          {loading && <div style={{ color: '#64748b' }}>Загрузка...</div>}
          {error && <div style={{ color: '#b91c1c' }}>{error}</div>}
          {day && !loading && (
            <>
              <h4 style={{ margin: '0 0 8px' }}>
                {new Date(`${day.date}T00:00:00`).toLocaleDateString(
                  'ru-RU',
                  { day: 'numeric', month: 'long', year: 'numeric' }
                )}
              </h4>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
                  gap: 8,
                  marginBottom: 10,
                }}
              >
                <DayStat label="Доход" value={day.totals.income} color="#15803d" />
                <DayStat label="Расход" value={day.totals.expense} color="#b91c1c" />
                <DayStat
                  label="Прибыль"
                  value={day.totals.profit}
                  color={day.totals.profit >= 0 ? '#15803d' : '#b91c1c'}
                />
              </div>

              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>
                Операции
              </div>
              {day.transactions.length === 0 ? (
                <div style={{ color: '#64748b', fontSize: 13 }}>
                  Операций за день нет
                </div>
              ) : (
                day.transactions.map((tx) => (
                  <div
                    key={tx.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '5px 0',
                      borderBottom: '1px solid #edf2f8',
                      fontSize: 13,
                    }}
                  >
                    <span>
                      {tx.categoryName}
                      {tx.comment ? ` · ${tx.comment}` : ''}
                    </span>
                    <strong
                      style={{
                        color: tx.type === 'income' ? '#15803d' : '#b91c1c',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {tx.type === 'income' ? '+' : '−'}
                      {money(tx.amount)} ₽
                    </strong>
                  </div>
                ))
              )}

              <div
                style={{
                  fontSize: 13,
                  fontWeight: 700,
                  margin: '12px 0 4px',
                }}
              >
                Занятия
              </div>
              {day.lessons.length === 0 ? (
                <div style={{ color: '#64748b', fontSize: 13 }}>
                  Занятий за день нет
                </div>
              ) : (
                day.lessons.map((lesson) => (
                  <div
                    key={lesson.id}
                    style={{
                      border: '1px solid #dbe4ef',
                      borderRadius: 10,
                      padding: 8,
                      marginBottom: 8,
                      fontSize: 13,
                    }}
                  >
                    <div style={{ fontWeight: 700 }}>
                      {String(lesson.startTime || '').slice(0, 5)}–
                      {String(lesson.endTime || '').slice(0, 5)} ·{' '}
                      {lesson.groupName}
                    </div>
                    <div style={{ color: '#64748b' }}>
                      {lesson.courseName} · {lesson.teacherName} ·{' '}
                      {lesson.branchName}
                    </div>
                    <div style={{ marginTop: 4 }}>
                      Были: {lesson.presentCount} · Нет: {lesson.absentCount} ·
                      Расчётно: {money(lesson.revenue)} ₽
                    </div>
                    {lesson.students.length > 0 && (
                      <div style={{ marginTop: 3, color: '#475569' }}>
                        {lesson.students
                          .map(
                            (student) =>
                              `${student.name} (${
                                student.status === 'present' ? 'был' : 'нет'
                              })`
                          )
                          .join(', ')}
                      </div>
                    )}
                  </div>
                ))
              )}
            </>
          )}
        </div>
      </div>
      <style>{`
        @media (max-width: 768px) {
          .finance-day-layout {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>
    </Card>
  );
};

const navStyle = {
  width: 32,
  height: 32,
  border: '1px solid #dbe4ef',
  borderRadius: 8,
  background: '#f4f7fb',
  color: '#2c3e50',
  cursor: 'pointer',
  fontSize: 18,
};

const DayStat = ({ label, value, color }) => (
  <div
    style={{
      background: '#f8fafc',
      borderRadius: 8,
      padding: 8,
    }}
  >
    <div style={{ fontSize: 11, color: '#64748b' }}>{label}</div>
    <div style={{ fontWeight: 700, color }}>{money(value)} ₽</div>
  </div>
);

export default FinanceDayCalendar;
