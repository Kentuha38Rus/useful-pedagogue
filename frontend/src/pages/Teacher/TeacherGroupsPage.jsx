import React, { useEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import api from '../../utils/api';
import Card from '../../components/common/Card';
import PhosphorIcon from '../../components/icons/PhosphorIcon';
import styles from './TeacherGroupsPage.module.scss';

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

const pad2 = (value) => String(value).padStart(2, '0');
const dateKey = (year, month, day) =>
  `${year}-${pad2(month + 1)}-${pad2(day)}`;
const todayKey = () => {
  const now = new Date();
  return dateKey(now.getFullYear(), now.getMonth(), now.getDate());
};
const dateFromKey = (key) => new Date(`${key}T00:00:00`);

const STATUS_OPTIONS = [
  { value: 'present', label: 'Был', icon: 'checkCircle' },
  { value: 'late', label: 'Опоздал', icon: 'clock' },
  { value: 'absent', label: 'Нет', icon: 'xCircle' },
];

const TeacherGroupsPage = () => {
  const [groups, setGroups] = useState([]);
  const [selectedGroup, setSelectedGroup] = useState(null);
  const [children, setChildren] = useState([]);
  const [lessons, setLessons] = useState([]);
  const [loading, setLoading] = useState(false);
  const [attendanceStatus, setAttendanceStatus] = useState({});
  const [monthDate, setMonthDate] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState(todayKey());
  const [message, setMessage] = useState('');
  const [savingLesson, setSavingLesson] = useState(null);
  const { user } = useSelector((state) => state.auth);

  useEffect(() => {
    fetchGroups();
  }, []);

  const fetchGroups = async () => {
    try {
      const res = await api.get('/groups/teacher');
      setGroups(res.data || []);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchGroupDetails = async (groupId) => {
    setLoading(true);
    setMessage('');
    try {
      const [childrenRes, lessonsRes] = await Promise.all([
        api.get(`/groups/${groupId}/children`),
        api.get(`/schedule/group/${groupId}`),
      ]);
      const group = groups.find((item) => item.id === groupId) || null;
      const lessonList = lessonsRes.data || [];
      setChildren(childrenRes.data || []);
      setLessons(lessonList);
      setSelectedGroup(group);

      const statuses = {};
      lessonList.forEach((lesson) => {
        const map = {};
        (lesson.attendances || []).forEach((attendance) => {
          if (attendance.status) map[attendance.childId] = attendance.status;
        });
        statuses[lesson.id] = map;
      });
      setAttendanceStatus(statuses);

      const dates = lessonList.map((lesson) =>
        String(lesson.date).slice(0, 10)
      );
      const initialDate = dates.includes(todayKey())
        ? todayKey()
        : dates[0] || todayKey();
      setSelectedDate(initialDate);
      const initial = dateFromKey(initialDate);
      setMonthDate(new Date(initial.getFullYear(), initial.getMonth(), 1));
    } catch (err) {
      console.error(err);
      setMessage('Не удалось загрузить группу');
    } finally {
      setLoading(false);
    }
  };

  const lessonsByDate = useMemo(() => {
    const map = {};
    lessons.forEach((lesson) => {
      const key = String(lesson.date).slice(0, 10);
      if (!map[key]) map[key] = [];
      map[key].push(lesson);
    });
    return map;
  }, [lessons]);

  const isLessonCompleted = (lesson) => {
    if (!children.length) return false;
    const statuses = attendanceStatus[lesson.id] || {};
    return children.every((child) => Boolean(statuses[child.id]));
  };

  const year = monthDate.getFullYear();
  const month = monthDate.getMonth();
  const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < firstWeekday; i += 1) cells.push(null);
  for (let day = 1; day <= daysInMonth; day += 1) cells.push(day);

  const selectedLessons = lessonsByDate[selectedDate] || [];

  const changeMonth = (delta) => {
    setMonthDate(new Date(year, month + delta, 1));
    setSelectedDate('');
  };

  const handleStatusChange = (lessonId, childId, status) => {
    setAttendanceStatus((prev) => ({
      ...prev,
      [lessonId]: {
        ...(prev[lessonId] || {}),
        [childId]: status,
      },
    }));
  };

  const saveAttendance = async (lessonId) => {
    const statusMap = attendanceStatus[lessonId] || {};
    const attendances = Object.entries(statusMap).map(([childId, status]) => ({
      childId,
      status,
    }));
    setSavingLesson(lessonId);
    setMessage('');
    try {
      await api.patch(`/schedule/lessons/${lessonId}/attendance`, {
        attendances,
      });
      setMessage('Посещаемость сохранена');
    } catch (err) {
      console.error(err);
      setMessage('Не удалось сохранить посещаемость');
    } finally {
      setSavingLesson(null);
    }
  };

  if (!user || user.role !== 'teacher') {
    return <div>Доступ запрещён</div>;
  }

  return (
    <div className={styles.teacherPage}>
      <div className={styles.pageHead}>
        <div className={styles.pageTitle}>
          <PhosphorIcon name="usersThree" size={28} />
          <h1>Управление группами</h1>
        </div>
        {selectedGroup && (
          <button
            type="button"
            className={styles.backBtn}
            onClick={() => setSelectedGroup(null)}
          >
            <PhosphorIcon
              name="caretRight"
              size={16}
              style={{ transform: 'rotate(180deg)' }}
            />
            К группам
          </button>
        )}
      </div>

      {!selectedGroup && (
        <div className={styles.groupsList}>
          {groups.map((group) => (
            <Card
              key={group.id}
              className={styles.groupCard}
              onClick={() => fetchGroupDetails(group.id)}
            >
              <div className={styles.groupTop}>
                <span className={styles.groupIcon}>
                  <PhosphorIcon name="users" size={24} />
                </span>
                <div>
                  <h3>{group.name}</h3>
                  <p>{group.course?.name || 'Курс не указан'}</p>
                </div>
              </div>
              <div className={styles.groupMeta}>
                <span>Учеников: {group.children?.length || 0}</span>
                <PhosphorIcon name="caretRight" size={16} />
              </div>
            </Card>
          ))}
          {groups.length === 0 && (
            <Card className={styles.emptyCard}>Групп пока нет</Card>
          )}
        </div>
      )}

      {selectedGroup && (
        <div className={styles.groupDetails}>
          <div className={styles.groupHeader}>
            <div>
              <h2>{selectedGroup.name}</h2>
              <p>
                {selectedGroup.course?.name || 'Курс не указан'} · детей:{' '}
                {children.length}
              </p>
            </div>
            {loading && <span className={styles.loading}>Загрузка...</span>}
          </div>

          <Card className={styles.calendarCard}>
            <div className={styles.calendarHead}>
              <button
                type="button"
                className={styles.monthNav}
                aria-label="Предыдущий месяц"
                onClick={() => changeMonth(-1)}
              >
                <PhosphorIcon
                  name="caretRight"
                  size={18}
                  style={{ transform: 'rotate(180deg)' }}
                />
              </button>
              <strong>
                {monthDate.toLocaleDateString('ru-RU', {
                  month: 'long',
                  year: 'numeric',
                })}
              </strong>
              <button
                type="button"
                className={styles.monthNav}
                aria-label="Следующий месяц"
                onClick={() => changeMonth(1)}
              >
                <PhosphorIcon name="caretRight" size={18} />
              </button>
            </div>

            <div className={styles.weekdays}>
              {WEEKDAYS.map((day) => (
                <span key={day}>{day}</span>
              ))}
            </div>

            <div className={styles.calendarGrid}>
              {cells.map((day, index) => {
                if (!day) {
                  return <span key={`empty-${index}`} />;
                }
                const key = dateKey(year, month, day);
                const dayLessons = lessonsByDate[key] || [];
                const hasLessons = dayLessons.length > 0;
                const allCompleted =
                  hasLessons && dayLessons.every(isLessonCompleted);
                return (
                  <button
                    type="button"
                    key={key}
                    className={[
                      styles.day,
                      hasLessons ? styles.dayWithLesson : '',
                      allCompleted ? styles.dayCompleted : '',
                      selectedDate === key ? styles.daySelected : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onClick={() => setSelectedDate(key)}
                  >
                    {day}
                    {hasLessons && <span className={styles.dot} />}
                  </button>
                );
              })}
            </div>
          </Card>

          {message && <div className={styles.message}>{message}</div>}

          {!loading && selectedLessons.length === 0 && (
            <Card className={styles.emptyCard}>
              На выбранную дату занятий нет. Выберите день с точкой.
            </Card>
          )}

          {selectedLessons.map((lesson) => {
            const completed = isLessonCompleted(lesson);
            const statuses = attendanceStatus[lesson.id] || {};
            return (
              <Card
                key={lesson.id}
                className={`${styles.lessonCard} ${
                  completed ? styles.lessonCompleted : ''
                }`}
              >
                <div className={styles.lessonHead}>
                  <div>
                    <div className={styles.lessonTime}>
                      {String(lesson.startTime).slice(0, 5)}–
                      {String(lesson.endTime).slice(0, 5)}
                    </div>
                    <div className={styles.lessonTopic}>
                      {lesson.topic || 'Занятие'}
                    </div>
                  </div>
                  <span
                    className={`${styles.statusBadge} ${
                      completed ? styles.statusDone : styles.statusPending
                    }`}
                  >
                    <PhosphorIcon
                      name={completed ? 'checkCircle' : 'clock'}
                      size={14}
                    />
                    {completed ? 'Проведено' : 'Не отмечено'}
                  </span>
                </div>

                <div className={styles.attendanceList}>
                  {children.map((child) => (
                    <div key={child.id} className={styles.attendanceRow}>
                      <span className={styles.childName}>{child.name}</span>
                      <div className={styles.statusButtons}>
                        {STATUS_OPTIONS.map((option) => (
                          <button
                            key={option.value}
                            type="button"
                            className={`${styles.statusBtn} ${
                              statuses[child.id] === option.value
                                ? styles.statusBtnActive
                                : ''
                            }`}
                            onClick={() =>
                              handleStatusChange(
                                lesson.id,
                                child.id,
                                option.value
                              )
                            }
                          >
                            <PhosphorIcon
                              name={option.icon}
                              size={14}
                              color={
                                statuses[child.id] === option.value
                                  ? '#A9C9EA'
                                  : '#3F4A56'
                              }
                            />
                            {option.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  className={styles.saveBtn}
                  disabled={savingLesson === lesson.id}
                  onClick={() => saveAttendance(lesson.id)}
                >
                  {savingLesson === lesson.id
                    ? 'Сохраняем...'
                    : 'Сохранить посещаемость'}
                </button>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default TeacherGroupsPage;
