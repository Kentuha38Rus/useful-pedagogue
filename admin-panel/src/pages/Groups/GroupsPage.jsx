import React, { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  fetchGroups,
  fetchBranches,
  createGroup,
  updateGroup,
  deleteGroup,
  fetchCourses,
  fetchTeachers,
  removeChildFromGroup,
} from '../../store/slices/adminSlice';
import Card from '../../components/common/Card';
import Button from '../../components/common/Button';
import Input from '../../components/common/Input';
import AddChildModal from '../../components/common/AddChildModal';
import MonthCalendar from '../../components/common/MonthCalendar';

// Порядок дней как в JS getDay()
const DAYS = [
  { key: 'monday',    label: 'Понедельник' },
  { key: 'tuesday',   label: 'Вторник' },
  { key: 'wednesday', label: 'Среда' },
  { key: 'thursday',  label: 'Четверг' },
  { key: 'friday',    label: 'Пятница' },
  { key: 'saturday',  label: 'Суббота' },
  { key: 'sunday',    label: 'Воскресенье' },
];

const emptySchedule = () => {
  const obj = {};
  DAYS.forEach((d) => (obj[d.key] = null));
  return obj;
};

const pad2 = (n) => String(n).padStart(2, '0');

const toLocalDateStr = (date) => {
  const y = date.getFullYear();
  const m = pad2(date.getMonth() + 1);
  const d = pad2(date.getDate());
  return `${y}-${m}-${d}`;
};

const formatDayTime = (start, end) => {
  const s = String(start || '').slice(0, 5);
  const e = String(end || '').slice(0, 5);
  return `${s}–${e}`;
};

const formatDateRu = (dateStr) => {
  if (!dateStr) return '';
  const d = new Date(dateStr + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    weekday: 'short',
  });
};

/**
 * Список занятий группы:
 *   - всегда показывает сегодня и завтра;
 *   - все будущие занятия — в календаре по кнопке;
 *   - прошедшие не показываются.
 */
const GroupLessonsList = ({ lessons, groupName, courseName }) => {
  const [showCalendar, setShowCalendar] = useState(false);

  if (!lessons || !Array.isArray(lessons) || lessons.length === 0) {
    return null;
  }

  const now = new Date();
  const todayStr = toLocalDateStr(now);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = toLocalDateStr(tomorrow);

  // Только сегодня и в будущем
  const upcoming = lessons
    .filter((l) => l.date >= todayStr)
    .slice()
    .sort((a, b) =>
      `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`)
    );

  if (upcoming.length === 0) {
    return (
      <div style={{ marginTop: 10, fontSize: 13, color: '#64748b' }}>
        Ближайших занятий нет
      </div>
    );
  }

  const nearLessons = upcoming.filter((l) => l.date <= tomorrowStr);

  const renderItem = (lesson, idx) => (
    <li key={`${lesson.id || idx}-${lesson.date}-${lesson.startTime}`}>
      <strong>{formatDateRu(lesson.date)}</strong>{' '}
      {formatDayTime(lesson.startTime, lesson.endTime)}
      {lesson.topic && ` (${lesson.topic})`}
    </li>
  );

  const calendarLessons = upcoming.map((lesson) => ({
    ...lesson,
    groupName: groupName || 'Группа',
    courseName: courseName || null,
  }));
  const initialMonth = String(upcoming[0]?.date || '').slice(0, 7);

  return (
    <div style={{ marginTop: 10 }}>
      <div style={{ fontSize: 13, fontWeight: 600 }}>
        Занятия (сегодня и завтра):
      </div>

      {nearLessons.length === 0 ? (
        <div style={{ fontSize: 13, color: '#64748b', marginTop: 4 }}>
          На сегодня и завтра занятий нет.
        </div>
      ) : (
        <ul style={{ margin: '4px 0 8px', paddingLeft: 20 }}>
          {nearLessons.map(renderItem)}
        </ul>
      )}

      <button
        type="button"
        onClick={() => setShowCalendar((v) => !v)}
        style={{
          border: 'none',
          background: 'transparent',
          color: '#2563eb',
          cursor: 'pointer',
          padding: 0,
          fontSize: 13,
          textDecoration: 'underline',
        }}
      >
        {showCalendar
          ? 'Скрыть календарь'
          : `Показать календарь будущих занятий (${upcoming.length})`}
      </button>

      {showCalendar && (
        <div style={{ marginTop: 10 }}>
          <MonthCalendar
            lessons={calendarLessons}
            initialMonth={initialMonth}
          />
        </div>
      )}
    </div>
  );
};

const GroupsPage = () => {
  const dispatch = useDispatch();
  const { groups, courses, teachers, branches, loading } = useSelector(
    (state) => state.admin
  );
  const [showForm, setShowForm] = useState(false);
  const [editingGroup, setEditingGroup] = useState(null);
  const [showAddChildModal, setShowAddChildModal] = useState(false);
  const [selectedGroupId, setSelectedGroupId] = useState(null);
  const [formError, setFormError] = useState('');
  const [expandedGroups, setExpandedGroups] = useState({});
  const [branchFilter, setBranchFilter] = useState('');

  const [formData, setFormData] = useState({
    name: '',
    branchId: '',
    courseId: '',
    teacherId: '',
    maxStudents: '',
    schedule: emptySchedule(),
  });

  useEffect(() => {
    dispatch(fetchBranches());
    dispatch(fetchCourses());
    dispatch(fetchTeachers());
  }, [dispatch]);

  useEffect(() => {
    dispatch(fetchGroups({ branchId: branchFilter || undefined }));
  }, [dispatch, branchFilter]);

  const parseScheduleFromGroup = (raw) => {
    const result = emptySchedule();
    if (!raw) return result;
    let obj = raw;
    if (typeof raw === 'string') {
      try {
        obj = JSON.parse(raw);
      } catch {
        return result;
      }
    }
    if (!obj || typeof obj !== 'object') return result;

    for (const d of DAYS) {
      const value = obj[d.key];
      if (!value) continue;
      const first = Array.isArray(value) ? value[0] : value;
      const m = String(first).match(/^\s*(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})/);
      if (m) {
        result[d.key] = { start: m[1], end: m[2] };
      }
    }
    return result;
  };

  const buildSchedulePayload = (scheduleObj) => {
    const result = {};
    for (const d of DAYS) {
      const val = scheduleObj[d.key];
      if (val && val.start && val.end) {
        result[d.key] = `${val.start}-${val.end}`;
      }
    }
    return Object.keys(result).length ? result : null;
  };

  const handleEdit = (group) => {
    setEditingGroup(group);
    setFormError('');
    setFormData({
      name: group.name || '',
      branchId: group.branchId || '',
      courseId: group.courseId || '',
      teacherId: group.teacherId || '',
      maxStudents: group.maxStudents ?? '',
      schedule: parseScheduleFromGroup(group.schedule),
    });
    setShowForm(true);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingGroup(null);
    setFormError('');
    setFormData({
      name: '',
      branchId: '',
      courseId: '',
      teacherId: '',
      maxStudents: '',
      schedule: emptySchedule(),
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');

    if (!formData.branchId) {
      setFormError('Выберите филиал');
      return;
    }

    const maxStudents =
      formData.maxStudents === '' ? undefined : Number(formData.maxStudents);
    const payload = {
      name: formData.name,
      branchId: formData.branchId,
      courseId: formData.courseId,
      teacherId: formData.teacherId,
      maxStudents,
      schedule: buildSchedulePayload(formData.schedule),
    };
    try {
      if (editingGroup) {
        await dispatch(
          updateGroup({ id: editingGroup.id, groupData: payload })
        ).unwrap();
      } else {
        await dispatch(createGroup(payload)).unwrap();
      }
      closeForm();
      dispatch(fetchGroups({ branchId: branchFilter || undefined }));
    } catch (error) {
      console.error('Ошибка сохранения группы:', error);
      setFormError(
        typeof error === 'string'
          ? error
          : error?.message || 'Не удалось сохранить группу'
      );
    }
  };

  const handleDelete = (id) => {
    if (confirm('Удалить группу?')) dispatch(deleteGroup(id));
  };

  const handleOpenAddChild = (groupId) => {
    setSelectedGroupId(groupId);
    setShowAddChildModal(true);
  };

  const handleChildAdded = () => {
    dispatch(fetchGroups({ branchId: branchFilter || undefined }));
  };

  const handleRemoveChild = async (groupId, child) => {
    const childName =
      [child.surname, child.name].filter(Boolean).join(' ') ||
      child.name ||
      'ребёнка';
    if (!window.confirm(`Удалить ребёнка «${childName}» из группы?`)) return;
    try {
      await dispatch(removeChildFromGroup({ childId: child.id, groupId })).unwrap();
      dispatch(fetchGroups({ branchId: branchFilter || undefined }));
    } catch (err) {
      alert(
        typeof err === 'string'
          ? err
          : err?.response?.data?.message ||
              err?.message ||
              'Не удалось удалить ребёнка из группы'
      );
    }
  };

  const toggleGroup = (groupId) => {
    setExpandedGroups((prev) => ({
      ...prev,
      [groupId]: !prev[groupId],
    }));
  };

  const setDaySlot = (day, value) => {
    setFormData((prev) => ({
      ...prev,
      schedule: { ...prev.schedule, [day]: value },
    }));
  };

  const toggleDay = (day) => {
    setFormData((prev) => {
      const current = prev.schedule[day];
      return {
        ...prev,
        schedule: {
          ...prev.schedule,
          [day]: current ? null : { start: '10:00', end: '11:00' },
        },
      };
    });
  };

  return (
    <div>
      <div className="page-head" data-tour="groups-header">
        <h1>Группы</h1>
        <Button
          type="button"
          onClick={() => {
            if (showForm) closeForm();
            else {
              setEditingGroup(null);
              setFormError('');
              setFormData({
                name: '',
                branchId: branchFilter || branches[0]?.id || '',
                courseId: '',
                teacherId: '',
                maxStudents: '',
                schedule: emptySchedule(),
              });
              setShowForm(true);
            }
          }}
        >
          {showForm ? 'Отмена' : '+ Создать группу'}
        </Button>
      </div>

      {showForm && (
        <Card style={{ marginBottom: '20px', padding: '20px' }}>
          <form onSubmit={handleSubmit}>
            <h3>{editingGroup ? 'Редактировать группу' : 'Создать группу'}</h3>

            {formError && (
              <div
                style={{
                  background: '#fee2e2',
                  color: '#7f1d1d',
                  border: '1px solid #fecaca',
                  borderRadius: 8,
                  padding: '8px 10px',
                  marginBottom: 12,
                  fontSize: 13,
                  lineHeight: 1.4,
                }}
              >
                ⚠️ {formError}
              </div>
            )}

            <Input
              placeholder="Название группы"
              value={formData.name}
              onChange={(e) =>
                setFormData((prev) => ({ ...prev, name: e.target.value }))
              }
              required
            />

            <select
              value={formData.branchId}
              onChange={(e) =>
                setFormData((prev) => ({ ...prev, branchId: e.target.value }))
              }
              required
              style={{ width: '100%', padding: '8px', marginBottom: '10px' }}
            >
              <option value="">Выберите филиал</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>

            <select
              value={formData.courseId}
              onChange={(e) =>
                setFormData((prev) => ({ ...prev, courseId: e.target.value }))
              }
              required
              style={{ width: '100%', padding: '8px', marginBottom: '10px' }}
            >
              <option value="">Выберите курс</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>

            <select
              value={formData.teacherId}
              onChange={(e) =>
                setFormData((prev) => ({ ...prev, teacherId: e.target.value }))
              }
              required
              style={{ width: '100%', padding: '8px', marginBottom: '10px' }}
            >
              <option value="">Выберите преподавателя</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.email})
                </option>
              ))}
            </select>

            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 4 }}>
              Количество детей в группе
            </label>
            <Input
              type="number"
              min={1}
              placeholder="Максимум детей в группе"
              value={formData.maxStudents}
              onChange={(e) =>
                setFormData((prev) => ({
                  ...prev,
                  maxStudents: e.target.value,
                }))
              }
            />
            <div style={{ fontSize: 12, color: '#64748b', marginTop: -4, marginBottom: 12 }}>
              Подсказка: это максимальное число детей в группе. Когда группа заполнится,
              добавить нового ребёнка не получится — увеличьте лимит или создайте ещё одну группу.
            </div>

            {/* Редактор недельного шаблона */}
            <div style={{ margin: '16px 0', padding: 12, background: '#f8fafc', borderRadius: 8 }}>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>
                Расписание на неделю
              </div>
              <div style={{ fontSize: 12, color: '#64748b', marginBottom: 10 }}>
                Занятия будут созданы автоматически на 4 недели вперёд и продлеваться каждую ночь.
              </div>

              {DAYS.map((d) => {
                const slot = formData.schedule[d.key];
                return (
                  <div
                    key={d.key}
                    className="schedule-row"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '6px 0',
                      borderBottom: '1px solid #e2e8f0',
                    }}
                  >
                    <label style={{ minWidth: 140, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={!!slot}
                        onChange={() => toggleDay(d.key)}
                        style={{ marginRight: 8 }}
                      />
                      {d.label}
                    </label>
                    {slot && (
                      <>
                        <input
                          type="time"
                          value={slot.start}
                          onChange={(e) =>
                            setDaySlot(d.key, { ...slot, start: e.target.value })
                          }
                          style={{ padding: 4, borderRadius: 6, border: '1px solid #cbd5e1' }}
                        />
                        <span>—</span>
                        <input
                          type="time"
                          value={slot.end}
                          onChange={(e) =>
                            setDaySlot(d.key, { ...slot, end: e.target.value })
                          }
                          style={{ padding: 4, borderRadius: 6, border: '1px solid #cbd5e1' }}
                        />
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            <Button type="submit">
              {editingGroup ? 'Обновить' : 'Сохранить'}
            </Button>
          </form>
        </Card>
      )}

      {loading ? (
        <div>Загрузка...</div>
      ) : (
        <>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              marginBottom: 12,
              flexWrap: 'wrap',
            }}
          >
            <span style={{ fontSize: 13, color: '#64748b' }}>Филиал:</span>
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              style={{
                padding: '6px 10px',
                borderRadius: 8,
                border: '1px solid #cbd5e1',
                background: '#fff',
              }}
            >
              <option value="">Все филиалы</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>

          <div data-tour="groups-list" style={{ display: 'grid', gap: '15px' }}>
          {groups.map((group) => {
            const isExpanded = Boolean(expandedGroups[group.id]);
            return (
              <Card key={group.id} data-tour="group-card" style={{ padding: 0, overflow: 'hidden' }}>
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={isExpanded}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: '12px 15px',
                    border: 'none',
                    background: 'transparent',
                    cursor: 'pointer',
                    textAlign: 'left',
                    font: 'inherit',
                    color: 'inherit',
                  }}
                >
                  <span>
                    <span
                      style={{ display: 'block', fontWeight: 600, fontSize: 15 }}
                    >
                      {group.name}
                    </span>
                    <span
                      style={{
                        display: 'block',
                        fontSize: 12,
                        color: '#2563eb',
                        marginTop: 2,
                      }}
                    >
                      🏢 {group.branch?.name || 'Филиал не указан'}
                    </span>
                    <span
                      style={{
                        display: 'block',
                        fontSize: 12,
                        color: '#64748b',
                        marginTop: 2,
                      }}
                    >
                      Курс: {group.course?.name || '—'} · Преподаватель:{' '}
                      {group.teacher?.name || '—'} · Детей:{' '}
                      {group.children?.length || 0} / {group.maxStudents}
                    </span>
                  </span>
                  <span style={{ fontSize: 14, color: '#64748b', flexShrink: 0 }}>
                    {isExpanded ? '▾' : '▸'}
                  </span>
                </button>

                {isExpanded && (
                  <div style={{ padding: '0 15px 15px' }}>
                    <div>
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: 600,
                          marginBottom: 4,
                        }}
                      >
                        Дети в группе:
                      </div>
                      {group.children?.length ? (
                        <ul
                          style={{
                            margin: 0,
                            padding: 0,
                            listStyle: 'none',
                            display: 'grid',
                            gap: 4,
                          }}
                        >
                          {group.children.map((child) => (
                            <li
                              key={child.id}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 8,
                                background: '#f8fafc',
                                border: '1px solid #e2e8f0',
                                borderRadius: 6,
                                padding: '4px 8px',
                                fontSize: 13,
                              }}
                            >
                              <span>
                                {[child.surname, child.name]
                                  .filter(Boolean)
                                  .join(' ') || child.name}
                              </span>
                              <Button
                                type="button"
                                variant="danger"
                                size="small"
                                onClick={() => handleRemoveChild(group.id, child)}
                              >
                                Удалить
                              </Button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div style={{ fontSize: 13, color: '#64748b' }}>
                          Пока нет детей
                        </div>
                      )}
                    </div>

                    <GroupLessonsList
                      lessons={group.lessons}
                      groupName={group.name}
                      courseName={group.course?.name}
                    />
                    <div className="card-actions">
                      <Button
                        type="button"
                        variant="primary"
                        onClick={() => handleOpenAddChild(group.id)}
                      >
                        Добавить ребенка
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => handleEdit(group)}
                      >
                        Редактировать
                      </Button>
                      <Button
                        type="button"
                        variant="danger"
                        onClick={() => handleDelete(group.id)}
                      >
                        Удалить
                      </Button>
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
          </div>
        </>
      )}

      <AddChildModal
        isOpen={showAddChildModal}
        onClose={() => setShowAddChildModal(false)}
        groupId={selectedGroupId}
        onChildAdded={handleChildAdded}
      />
    </div>
  );
};

export default GroupsPage;