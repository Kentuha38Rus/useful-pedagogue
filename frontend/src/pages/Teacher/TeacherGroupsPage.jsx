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

const STATUS_OPTIONS = [
  { value: 'present', label: 'Был', icon: 'checkCircle' },
  { value: 'late', label: 'Опоздал', icon: 'clock' },
  { value: 'absent', label: 'Нет', icon: 'xCircle' },
];

const TeacherGroupsPage = () => {
  const [groups, setGroups] = useState([]);
  const [childrenByGroup, setChildrenByGroup] = useState({});
  const [lessons, setLessons] = useState([]);
  const [loading, setLoading] = useState(true);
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
    fetchAllGroups();
  }, []);

  const fetchAllGroups = async () => {
    setLoading(true);
    setMessage('');
    try {
      const res = await api.get('/groups/teacher');
      const list = res.data || [];
      setGroups(list);
      if (list.length === 0) {
        setLessons([]);
        setChildrenByGroup({});
        setAttendanceStatus({});
        return;
      }

      // Загружаем детей и занятия сразу по всем группам преподавателя.
      const details = await Promise.all(
        list.map(async (group) => {
          const [childrenRes, lessonsRes] = await Promise.all([
            api.get(`/groups/${group.id}/children`),
            api.get(`/schedule/group/${group.id}`),
          ]);
          return {
            group,
            children: childrenRes.data || [],
            lessons: lessonsRes.data || [],
          };
        })
      );

      const nextChildren = {};
      const allLessons = [];
      const statuses = {};

      for (const detail of details) {
        nextChildren[detail.group.id] = detail.children;
        for (const lesson of detail.lessons) {
          const group = lesson.group || detail.group;
          allLessons.push({
            ...lesson,
            group,
            groupId: lesson.groupId || detail.group.id,
          });
          const map = {};
          (lesson.attendances || []).forEach((attendance) => {
            if (attendance.status) {
              map[attendance.childId] = attendance.status;
            }
          });
          statuses[lesson.id] = map;
        }
      }

      allLessons.sort((a, b) =>
        `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`)
      );
      setChildrenByGroup(nextChildren);
      setLessons(allLessons);
      setAttendanceStatus(statuses);

      const dates = allLessons.map((lesson) => String(lesson.date).slice(0, 10));
      const now = new Date();
      const currentMonth = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
      const currentMonthDates = dates.filter((date) =>
        date.startsWith(currentMonth)
      );
      const initialDate = dates.includes(todayKey())
        ? todayKey()
        : currentMonthDates[0] || todayKey();
      setSelectedDate(initialDate);
      setMonthDate(new Date(now.getFullYear(), now.getMonth(), 1));
    } catch (err) {
      console.error(err);
      setMessage('Не удалось загрузить занятия');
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

  const childrenForLesson = (lesson) =>
    childrenByGroup[lesson.groupId] || [];

  const isLessonCompleted = (lesson) => {
    const children = childrenForLesson(lesson);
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
  const groupCount = groups.length;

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
      </div>

      {loading && (
        <div className={styles.loading}>Загружаем календарь...</div>
      )}

      {!loading && groupCount === 0 && (
        <Card className={styles.emptyCard}>Групп пока нет</Card>
      )}

      {!loading && groupCount > 0 && (
        <div className={styles.groupDetails}>
          <div className={styles.groupHeader}>
            <div>
              <h2>Все группы</h2>
              <p>
                {groupCount}{' '}
                {groupCount === 1 ? 'группа' : groupCount < 5 ? 'группы' : 'групп'}{' '}
                · занятий: {lessons.length}
              </p>
            </div>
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

          {selectedLessons.length === 0 && (
            <Card className={styles.emptyCard}>
              На выбранную дату занятий нет. Выберите день с точкой.
            </Card>
          )}

          {selectedLessons.map((lesson) => {
            const completed = isLessonCompleted(lesson);
            const statuses = attendanceStatus[lesson.id] || {};
            const lessonChildren = childrenForLesson(lesson);
            const groupName = lesson.group?.name || 'Группа';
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
                      <span className={styles.lessonGroup}>{groupName}</span>
                      {' · '}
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
                  {lessonChildren.map((child) => (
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
