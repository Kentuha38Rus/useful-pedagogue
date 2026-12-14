const {
  User,
  Child,
  Group,
  Branch,
  Course,
  Lesson,
  Attendance,
  ChildGroup,
  PushSubscription,
  Message,
  Notification,
  LessonResponse,
  UserConsent,
  Tenant,
  sequelize,
} = require('../models');
const { Op } = require('sequelize');
const bcrypt = require('bcryptjs');
const notificationService = require('../services/notificationService');
const ChatService = require('../services/chatService');
const auditQueryService = require('../services/auditQueryService');
const { computeSalaryReport } = require('../services/salaryService');
const { sendChatPush } = require('../utils/chatPush');
const {
  generateLessonsForGroup,
  cancelMismatchedFutureLessons,
  parseSchedule,
  WEEKS_AHEAD,
} = require('../jobs/recurringLessonsJob');
const { requireTenant } = require('../utils/helpers');
const {
  DEFAULT_TIMEZONE,
  isValidTimeZone,
  normalizeTimeZone,
  invalidateTenantTimezone,
  getTenantTimezone,
  getZonedNow,
  compareWallClock,
} = require('../utils/timezone');

const TEACHER_SHARE = 0.4;
const NOTIFY_COOLDOWN_MS = 5 * 60 * 1000;

const notifyCooldown = new Map(); // `${tenantId}:${date}` -> timestamp

const isValidDateString = (s) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
};

const toDateString = (date) => {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

// Понедельник — воскресенье текущей недели
const getCurrentWeekRange = (now = new Date()) => {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  monday.setDate(monday.getDate() - ((now.getDay() + 6) % 7));
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return { start: toDateString(monday), end: toDateString(sunday) };
};

const toNumberOrNull = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * Статус занятия. Сравниваем «настенное» время занятия с «сейчас» в поясе
 * центра (nowZoned), а не с часами сервера: сервер живёт в UTC.
 */
const computeLessonStatus = (lesson, attendanceCount, nowZoned) => {
  if (lesson.is_cancelled) return 'cancelled';
  if (attendanceCount > 0) return 'done';
  if (compareWallClock(lesson.date, lesson.endTime, nowZoned.date, nowZoned.time) < 0) {
    return 'no_mark';
  }
  return 'planned';
};

// ---------- Проверки конфликтов при работе с группами ----------

const DAY_NAMES_RU = {
  monday: 'понедельник',
  tuesday: 'вторник',
  wednesday: 'среда',
  thursday: 'четверг',
  friday: 'пятница',
  saturday: 'суббота',
  sunday: 'воскресенье',
};

const timeToMinutes = (value) => {
  const [hours, minutes] = String(value).split(':').map(Number);
  return (hours || 0) * 60 + (minutes || 0);
};

const formatSlot = (slot) =>
  `${String(slot.start).slice(0, 5)}–${String(slot.end).slice(0, 5)}`;

const dayLabel = (day) => DAY_NAMES_RU[day] || day;

const findSlotsOverlap = (first, second) => {
  for (const day of Object.keys(first)) {
    const secondSlots = second[day];
    if (!secondSlots || secondSlots.length === 0) continue;
    for (const a of first[day]) {
      for (const b of secondSlots) {
        if (
          timeToMinutes(a.start) < timeToMinutes(b.end) &&
          timeToMinutes(a.end) > timeToMinutes(b.start)
        ) {
          return { day, slot: a };
        }
      }
    }
  }
  return null;
};

// Проверяет, что в каждом дне время начала раньше времени окончания
const validateScheduleSlots = (schedule) => {
  const parsed = parseSchedule(schedule);
  if (!parsed) return null;
  for (const [day, slots] of Object.entries(parsed)) {
    for (const slot of slots) {
      if (timeToMinutes(slot.start) >= timeToMinutes(slot.end)) {
        return { day, slot };
      }
    }
  }
  return null;
};

const findGroupNameConflict = (tenantId, name, excludeGroupId, branchId = null) => {
  const trimmed = String(name || '').trim();
  if (!trimmed) return Promise.resolve(null);
  const where = { tenantId, name: { [Op.iLike]: trimmed } };
  // Названия групп уникальны внутри филиала (в разных филиалах можно повторять).
  if (branchId) where.branchId = branchId;
  if (excludeGroupId) where.id = { [Op.ne]: excludeGroupId };
  return Group.findOne({ where, attributes: ['id', 'name'] });
};

/**
 * Филиал для группы: проверяет, что он принадлежит центру.
 * Если branchId не передан — берёт первый филиал центра
 * (совместимость со старыми запросами).
 */
const resolveBranchForGroup = async (tenantId, branchId) => {
  if (branchId) {
    return Branch.findOne({ where: { id: branchId, tenantId } });
  }
  return Branch.findOne({
    where: { tenantId },
    order: [['createdAt', 'ASC']],
  });
};

const findTeacherScheduleConflict = async ({
  tenantId,
  teacherId,
  schedule,
  excludeGroupId,
}) => {
  const parsed = parseSchedule(schedule);
  if (!parsed) return null;

  const where = { tenantId, teacherId };
  if (excludeGroupId) where.id = { [Op.ne]: excludeGroupId };

  const groups = await Group.findAll({
    where,
    attributes: ['id', 'name', 'schedule'],
  });

  for (const group of groups) {
    const other = parseSchedule(group.schedule);
    if (!other) continue;
    const overlap = findSlotsOverlap(parsed, other);
    if (overlap) {
      return { groupName: group.name, day: overlap.day, slot: overlap.slot };
    }
  }
  return null;
};

const findChildScheduleConflict = async ({
  tenantId,
  childId,
  schedule,
  excludeGroupId,
}) => {
  const parsed = parseSchedule(schedule);
  if (!parsed) return null;

  const groupInclude = {
    model: Group,
    as: 'groups',
    through: { attributes: [] },
    attributes: ['id', 'name', 'schedule'],
  };
  if (excludeGroupId) {
    groupInclude.where = { id: { [Op.ne]: excludeGroupId } };
    groupInclude.required = false;
  }

  const child = await Child.findOne({
    where: { id: childId, tenantId },
    include: [groupInclude],
  });

  for (const group of child ? child.groups || [] : []) {
    const other = parseSchedule(group.schedule);
    if (!other) continue;
    const overlap = findSlotsOverlap(parsed, other);
    if (overlap) {
      return { groupName: group.name, day: overlap.day, slot: overlap.slot };
    }
  }
  return null;
};

const WEEKDAY_KEYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

const formatShortDate = (value) => {
  const text = String(value).slice(0, 10);
  const [year, month, day] = text.split('-');
  return year && month && day ? `${day}.${month}.${year}` : text;
};

// Проверяет уже созданные занятия преподавателя (включая замены).
// Нужно, чтобы новая группа не пересеклась с разовой заменой на будущую дату.
const findTeacherLessonConflict = async ({
  tenantId,
  teacherId,
  schedule,
  excludeGroupId,
}) => {
  const parsed = parseSchedule(schedule);
  if (!parsed) return null;

  // Начало диапазона — «сегодня» в поясе центра.
  const nowZoned = getZonedNow(await getTenantTimezone(tenantId));
  const start = new Date(`${nowZoned.date}T00:00:00`);
  const end = new Date(start);
  end.setDate(start.getDate() + WEEKS_AHEAD * 7);

  const where = {
    tenantId,
    date: { [Op.between]: [toDateString(start), toDateString(end)] },
    is_cancelled: false,
  };
  if (excludeGroupId) where.groupId = { [Op.ne]: excludeGroupId };

  const lessons = await Lesson.findAll({
    where,
    attributes: ['id', 'date', 'startTime', 'endTime', 'substituteTeacherId'],
    include: [
      { model: Group, as: 'group', attributes: ['id', 'name', 'teacherId'] },
    ],
  });

  for (const lesson of lessons) {
    const effectiveTeacherId =
      lesson.substituteTeacherId ||
      (lesson.group ? lesson.group.teacherId : null);
    if (String(effectiveTeacherId) !== String(teacherId)) continue;

    const date = new Date(`${String(lesson.date).slice(0, 10)}T00:00:00`);
    const dayKey = WEEKDAY_KEYS[date.getDay()];
    const slots = parsed[dayKey];
    if (!slots) continue;

    for (const slot of slots) {
      if (
        timeToMinutes(slot.start) < timeToMinutes(lesson.endTime) &&
        timeToMinutes(slot.end) > timeToMinutes(lesson.startTime)
      ) {
        return {
          groupName: lesson.group ? lesson.group.name : null,
          date: lesson.date,
          startTime: lesson.startTime,
          endTime: lesson.endTime,
        };
      }
    }
  }
  return null;
};

class AdminController {
  // ----- Статистика -----
  static async getStats(req, res, next) {
    try {
      const tid = requireTenant(req);
      const { date, branchId } = req.query;
      // «Сегодня» и статусы считаем в поясе центра, а не по часам сервера.
      const timezone = await getTenantTimezone(tid);
      const nowZoned = getZonedNow(timezone);
      const todayStr = isValidDateString(date) ? date : nowZoned.date;

      const [
        totalUsers,
        totalTeachers,
        totalParents,
        totalChildren,
        totalGroups,
        totalCourses,
      ] = await Promise.all([
        User.count({ where: { tenantId: tid } }),
        User.count({ where: { role: 'teacher', tenantId: tid } }),
        User.count({ where: { role: 'parent', tenantId: tid } }),
        Child.count({ where: { tenantId: tid } }),
        Group.count({ where: { tenantId: tid } }),
        Course.count({ where: { tenantId: tid } }),
      ]);

      const totalAdmins = Math.max(0, totalUsers - totalTeachers - totalParents);

      const todayLessons = await Lesson.count({
        where: { tenantId: tid, date: todayStr, is_cancelled: false },
      });

      const withGroups = await ChildGroup.findAll({
        attributes: ['childId'],
        where: { tenantId: tid },
        group: ['childId'],
        raw: true,
      });
      const childIdsWithGroups = withGroups.map((c) => c.childId);
      const unassignedWhere = { tenantId: tid };
      if (childIdsWithGroups.length > 0) {
        unassignedWhere.id = { [Op.notIn]: childIdsWithGroups };
      }

      const unassignedChildren = await Child.count({ where: unassignedWhere });

      const [
        teachersList,
        parentsList,
        childrenList,
        groupsList,
        coursesList,
        todayLessonsRaw,
        unassignedChildrenList,
      ] = await Promise.all([
        User.findAll({
          where: { role: 'teacher', tenantId: tid },
          attributes: ['id', 'name', 'username', 'email'],
          order: [['name', 'ASC']],
        }),
        User.findAll({
          where: { role: 'parent', tenantId: tid },
          attributes: ['id', 'name', 'username', 'email'],
          order: [['name', 'ASC']],
        }),
        Child.findAll({
          where: { tenantId: tid },
          attributes: ['id', 'name', 'surname', 'birthDate'],
          include: [
            { model: User, as: 'parent', attributes: ['id', 'name', 'email', 'phone'] },
          ],
          order: [['name', 'ASC']],
        }),
        Group.findAll({
          where: branchId ? { tenantId: tid, branchId } : { tenantId: tid },
          attributes: ['id', 'name', 'maxStudents'],
          include: [
            { model: Branch, as: 'branch', attributes: ['id', 'name'] },
            { model: User, as: 'teacher', attributes: ['id', 'name'] },
            { model: Course, as: 'course', attributes: ['id', 'name'] },
            {
              model: Child,
              as: 'children',
              through: { attributes: [] },
              attributes: ['id'],
            },
          ],
          order: [['name', 'ASC']],
        }),
        Course.findAll({
          where: { tenantId: tid },
          attributes: ['id', 'name', 'price'],
          order: [['name', 'ASC']],
        }),
        Lesson.findAll({
          where: { tenantId: tid, date: todayStr },
          attributes: ['id', 'date', 'startTime', 'endTime', 'topic', 'is_cancelled'],
          include: [
            {
              model: Group,
              as: 'group',
              attributes: ['id', 'name', 'branchId'],
              required: Boolean(branchId),
              where: branchId ? { branchId } : undefined,
              include: [
                { model: Branch, as: 'branch', attributes: ['id', 'name'] },
                { model: User, as: 'teacher', attributes: ['id', 'name'] },
                { model: Course, as: 'course', attributes: ['id', 'name'] },
                {
                  model: Child,
                  as: 'children',
                  through: { attributes: [] },
                  attributes: ['id', 'name', 'surname'],
                  include: [
                    { model: User, as: 'parent', attributes: ['id', 'name'] },
                  ],
                },
              ],
            },
            { model: User, as: 'substituteTeacher', attributes: ['id', 'name'] },
          ],
          order: [['startTime', 'ASC']],
        }),
        Child.findAll({
          where: unassignedWhere,
          attributes: ['id', 'name', 'surname', 'birthDate'],
          include: [
            { model: User, as: 'parent', attributes: ['id', 'name', 'email', 'phone'] },
          ],
          order: [['name', 'ASC']],
        }),
      ]);

      const lessonIds = todayLessonsRaw.map((l) => l.id);
      let attMap = new Map();
      if (lessonIds.length > 0) {
        const attCounts = await Attendance.findAll({
          where: { tenantId: tid, lessonId: { [Op.in]: lessonIds } },
          attributes: [
            'lessonId',
            [sequelize.fn('COUNT', sequelize.col('id')), 'cnt'],
          ],
          group: ['lessonId'],
          raw: true,
        });
        attMap = new Map(attCounts.map((r) => [r.lessonId, Number(r.cnt)]));
      }

      const todayLessonsMapped = todayLessonsRaw.map((l) => {
        const attCount = attMap.get(l.id) || 0;
        const status = computeLessonStatus(l, attCount, nowZoned);
        const group = l.group;
        const actualTeacher = l.substituteTeacher || (group ? group.teacher : null);
        const teacher = actualTeacher
          ? { id: actualTeacher.id, name: actualTeacher.name }
          : null;
        const children = ((group && group.children) || []).map((child) => ({
          id: child.id,
          name: [child.surname, child.name].filter(Boolean).join(' ') || 'Без имени',
          parentName: child.parent ? child.parent.name : null,
        }));

        return {
          id: l.id,
          startTime: l.startTime,
          endTime: l.endTime,
          topic: l.topic,
          groupId: group ? group.id : null,
          groupName: group ? group.name : null,
          branchId: group ? group.branchId : null,
          branchName: group && group.branch ? group.branch.name : null,
          teacherName: teacher ? teacher.name : null,
          substituteTeacherName: l.substituteTeacher
            ? l.substituteTeacher.name
            : null,
          isSubstituted: Boolean(l.substituteTeacher),
          courseName: group && group.course ? group.course.name : null,
          status,
          participants: { teacher, children },
        };
      });

      const cooldownKey = `${tid}:${todayStr}`;
      const lastNotifyAt = notifyCooldown.get(cooldownKey) || 0;
      const elapsed = Date.now() - lastNotifyAt;
      const notifyCooldownSec = lastNotifyAt
        ? Math.max(0, Math.ceil((NOTIFY_COOLDOWN_MS - elapsed) / 1000))
        : 0;

      res.status(200).json({
        totalUsers,
        totalAdmins,
        totalTeachers,
        totalParents,
        totalChildren,
        totalGroups,
        totalCourses,
        todayLessons,
        today: todayStr,
        unassignedChildren,
        notifyCooldownSec,
        details: {
          teachers: teachersList,
          parents: parentsList,
          children: childrenList,
          groups: groupsList.map((g) => ({
            id: g.id,
            name: g.name,
            branchName: g.branch ? g.branch.name : null,
            teacherName: g.teacher ? g.teacher.name : null,
            courseName: g.course ? g.course.name : null,
            childrenCount: (g.children || []).length,
            maxStudents: g.maxStudents,
          })),
          courses: coursesList.map((c) => ({
            id: c.id,
            name: c.name,
            price: toNumberOrNull(c.price),
          })),
          todayLessons: todayLessonsMapped,
          unassignedChildren: unassignedChildrenList,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  // ----- Настройки центра -----
  // Часовой пояс влияет на автонапоминания, статусы занятий и «сегодня».
  static async getSettings(req, res, next) {
    try {
      const tid = requireTenant(req);
      const tenant = await Tenant.findByPk(tid, {
        attributes: ['id', 'name', 'settings'],
      });
      if (!tenant) return res.status(404).json({ message: 'Центр не найден' });

      const timezone = normalizeTimeZone(
        tenant.settings && tenant.settings.timezone
      );

      res.json({
        timezone,
        defaultTimezone: DEFAULT_TIMEZONE,
        nowLocal: getZonedNow(timezone),
        serverTime: new Date().toISOString(),
      });
    } catch (error) {
      next(error);
    }
  }

  static async updateSettings(req, res, next) {
    try {
      const tid = requireTenant(req);
      const { timezone } = req.body || {};

      if (!isValidTimeZone(timezone)) {
        return res.status(400).json({ message: 'Неизвестный часовой пояс' });
      }

      const tenant = await Tenant.findByPk(tid);
      if (!tenant) return res.status(404).json({ message: 'Центр не найден' });

      await tenant.update({
        settings: { ...(tenant.settings || {}), timezone },
      });
      invalidateTenantTimezone(tid);

      res.json({
        success: true,
        timezone,
        nowLocal: getZonedNow(timezone),
      });
    } catch (error) {
      next(error);
    }
  }

  // ----- Уведомление по сегодняшним занятиям -----
  static async notifyTodayLessons(req, res, next) {
    const trace = [];
    try {
      const tid = requireTenant(req);
      const { date, title, body } = req.body || {};
      const timezone = await getTenantTimezone(tid);
      const todayStr = isValidDateString(date) ? date : getZonedNow(timezone).date;
      trace.push(`date=${todayStr}`);

      const cooldownKey = `${tid}:${todayStr}`;
      const now = Date.now();
      const lastAt = notifyCooldown.get(cooldownKey) || 0;
      if (lastAt && now - lastAt < NOTIFY_COOLDOWN_MS) {
        const retryAfterSec = Math.ceil((NOTIFY_COOLDOWN_MS - (now - lastAt)) / 1000);
        trace.push(`cooldown active, retryAfter=${retryAfterSec}s`);
        return res.status(429).json({
          message: `Повторная отправка возможна через ${retryAfterSec} сек.`,
          retryAfterSec,
          trace,
        });
      }

      let lessons;
      try {
        lessons = await Lesson.findAll({
          where: { tenantId: tid, date: todayStr, is_cancelled: false },
          attributes: ['id'],
          include: [
            {
              model: Group,
              as: 'group',
              attributes: ['id', 'name'],
              include: [
                { model: User, as: 'teacher', attributes: ['id', 'name', 'role'] },
                {
                  model: Child,
                  as: 'children',
                  through: { attributes: [] },
                  attributes: ['id'],
                  include: [
                    { model: User, as: 'parent', attributes: ['id', 'name', 'role'] },
                  ],
                },
              ],
            },
          ],
        });
        trace.push(`lessons=${lessons.length}`);
      } catch (e) {
        trace.push(`lessons query failed: ${e.message}`);
        console.error('[notifyTodayLessons] lessons query:', e);
        return res.status(500).json({
          error: 'Не удалось загрузить занятия',
          message: e.message,
          trace,
        });
      }

      if (!lessons.length) {
        return res.status(200).json({
          success: true,
          date: todayStr,
          lessonsCount: 0,
          totalRecipients: 0,
          subscriptions: 0,
          socketEmitted: 0,
          chatCreated: 0,
          message: 'Сегодня занятий нет — уведомления не отправлены.',
          trace,
        });
      }

      const recipientMap = new Map();
      for (const lesson of lessons) {
        const group = lesson.group;
        if (!group) continue;
        if (group.teacher) {
          recipientMap.set(group.teacher.id, {
            id: group.teacher.id,
            name: group.teacher.name,
            role: 'teacher',
          });
        }
        for (const child of group.children || []) {
          if (child.parent) {
            recipientMap.set(child.parent.id, {
              id: child.parent.id,
              name: child.parent.name,
              role: 'parent',
            });
          }
        }
      }
      const recipients = Array.from(recipientMap.values());
      const userIds = recipients.map((r) => r.id);
      trace.push(`recipients=${recipients.length}`);

      if (userIds.length === 0) {
        return res.status(200).json({
          success: true,
          date: todayStr,
          lessonsCount: lessons.length,
          totalRecipients: 0,
          subscriptions: 0,
          socketEmitted: 0,
          chatCreated: 0,
          message: 'По сегодняшним занятиям нет ни родителей, ни преподавателей для уведомления.',
          trace,
        });
      }

      const finalTitle = (title && String(title).trim()) || 'Напоминание о занятии';
      const finalBody =
        (body && String(body).trim()) ||
        `Сегодня запланировано занятий: ${lessons.length}. Пожалуйста, проверьте расписание.`;

      const payload = {
        title: finalTitle,
        body: finalBody,
        data: { type: 'lesson-today', date: todayStr },
      };

      const io = req.app.get('io');

      let pushResults = [];
      let pushError = null;
      let subscriptionsCount = 0;
      try {
        const subscriptions = await PushSubscription.findAll({
          where: { tenant_id: tid, user_id: userIds },
        });
        subscriptionsCount = subscriptions.length;
        if (subscriptions.length > 0) {
          pushResults = await notificationService.sendPushNotifications(subscriptions, payload);
        }
        trace.push(`push: subs=${subscriptionsCount}`);
      } catch (e) {
        pushError = e.message;
        trace.push(`push failed: ${e.message}`);
        console.error('[notifyTodayLessons] push error:', e);
      }

      let socketEmitted = 0;
      try {
        if (io) {
          for (const uid of userIds) {
            io.to(`tenant:${tid}:user:${uid}`).emit('notification', {
              ...payload,
              createdAt: new Date().toISOString(),
            });
            socketEmitted += 1;
          }
          trace.push(`socket notification: emitted to ${socketEmitted}`);
        } else {
          trace.push('socket: io not available');
        }
      } catch (e) {
        trace.push(`socket notification failed: ${e.message}`);
        console.error('[notifyTodayLessons] socket error:', e);
      }

      let chatCreated = 0;
      try {
        const adminId = req.user.id;
        const chatText = `${finalTitle}\n${finalBody}`;

        for (const recipient of recipients) {
          try {
            const chatId = ChatService.getChatId(adminId, recipient.id);

            const message = await Message.create({
              tenant_id: tid,
              chat_id: chatId,
              sender_id: adminId,
              content: chatText,
            });

            const messageWithSender = await Message.findOne({
              where: { id: message.id, tenant_id: tid },
              include: [
                { model: User, as: 'sender', attributes: ['id', 'name', 'role'] },
              ],
            });

            if (io) {
              io.to(`tenant:${tid}:user:${recipient.id}`).emit('new_message', messageWithSender);
              io.to(ChatService.chatRoom(tid, chatId)).emit('new_message', messageWithSender);
            }

            chatCreated += 1;
          } catch (e) {
            trace.push(`chat err for ${recipient.id}: ${e.message}`);
            console.error('[notifyTodayLessons] chat message error:', e);
          }
        }
        trace.push(`chat messages created: ${chatCreated}`);
      } catch (e) {
        trace.push(`chat block failed: ${e.message}`);
        console.error('[notifyTodayLessons] chat block error:', e);
      }

      notifyCooldown.set(cooldownKey, now);

      res.status(200).json({
        success: true,
        date: todayStr,
        lessonsCount: lessons.length,
        totalRecipients: recipients.length,
        subscriptions: subscriptionsCount,
        pushResults,
        pushError,
        socketEmitted,
        chatCreated,
        cooldownSec: Math.ceil(NOTIFY_COOLDOWN_MS / 1000),
        message: `Уведомление отправлено ${recipients.length} получател(ям), сообщений в чат: ${chatCreated}.`,
        trace,
      });
    } catch (error) {
      console.error('[notifyTodayLessons] unexpected:', error);
      next(error);
    }
  }

  // ----- Отчёт по зарплате -----
  static async getSalaryReport(req, res, next) {
    try {
      const tid = requireTenant(req);
      const { from, to } = req.query;
      const data = await computeSalaryReport(tid, from, to);
      res.status(200).json({ ...data, generatedAt: new Date().toISOString() });
    } catch (error) {
      next(error);
    }
  }

  // ----- Пользователи -----
  static async getAllUsers(req, res, next) {
    try {
      const tid = requireTenant(req);
      const { page = 1, limit = 20, role, search } = req.query;
      const offset = (page - 1) * limit;
      const where = { tenantId: tid };
      if (role) where.role = role;
      if (search) {
        where[Op.or] = [
          { name: { [Op.iLike]: `%${search}%` } },
          { username: { [Op.iLike]: `%${search}%` } },
          { email: { [Op.iLike]: `%${search}%` } },
        ];
      }

      const { count, rows } = await User.findAndCountAll({
        where,
        attributes: { exclude: ['passwordHash'] },
        include: [
          {
            model: Child,
            as: 'children',
            attributes: ['id', 'name', 'birthDate'],
            include: [
              {
                model: Group,
                as: 'groups',
                through: { attributes: [] },
                attributes: ['id', 'name'],
              },
            ],
          },
        ],
        order: [['createdAt', 'DESC']],
        limit: parseInt(limit),
        offset: parseInt(offset),
        distinct: true,
      });

      res.status(200).json({
        total: count,
        page: parseInt(page),
        totalPages: Math.ceil(count / limit),
        users: rows,
      });
    } catch (error) {
      next(error);
    }
  }

  // ----- Журнал действий -----
  static async getAuditLogs(req, res, next) {
    try {
      const tid = requireTenant(req);
      const result = await auditQueryService.listAuditLogs(req.query, tid);
      res.status(200).json({ success: true, ...result });
    } catch (error) {
      next(error);
    }
  }

  static async getAuditStats(req, res, next) {
    try {
      const tid = requireTenant(req);
      const stats = await auditQueryService.getAuditStats(req.query, tid);
      res.status(200).json({ success: true, ...stats });
    } catch (error) {
      next(error);
    }
  }

  // ----- Реестр электронных согласий -----
  static async getConsents(req, res, next) {
    try {
      const tid = requireTenant(req);
      const consents = await UserConsent.findAll({
        where: { tenantId: tid },
        include: [
          {
            model: User,
            as: 'user',
            attributes: ['id', 'name', 'role', 'username'],
          },
        ],
        order: [['createdAt', 'DESC']],
      });

      const userIds = [...new Set(consents.map((item) => item.userId))];
      const subscriptions = userIds.length
        ? await PushSubscription.findAll({
            where: { user_id: userIds, tenant_id: tid },
            attributes: ['user_id'],
            raw: true,
          })
        : [];
      const subscribedUserIds = new Set(
        subscriptions.map((item) => String(item.user_id))
      );

      res.status(200).json(
        consents.map((item) => ({
          ...item.toJSON(),
          hasPushSubscription: subscribedUserIds.has(String(item.userId)),
        }))
      );
    } catch (error) {
      next(error);
    }
  }

  static async getUserDetails(req, res, next) {    try {
      const tid = requireTenant(req);
      const { id } = req.params;
      const user = await User.findOne({
        where: { id, tenantId: tid },
        attributes: { exclude: ['passwordHash'] },
        include: [
          {
            model: Child,
            as: 'children',
            include: [
              {
                model: Group,
                as: 'groups',
                through: { attributes: [] },
                include: [{ model: Course, as: 'course' }],
              },
              { model: Attendance, as: 'attendances' },
            ],
          },
          {
            model: Group,
            as: 'groups',
            include: [
              { model: Course, as: 'course' },
              { model: Child, as: 'children', through: { attributes: [] } },
            ],
          },
        ],
      });
      if (!user) return res.status(404).json({ message: 'User not found' });

      const plain = user.toJSON();

      // Расписание учителя на месяц: свои занятия + занятия, где он замена
      if (user.role === 'teacher') {
        const groupIds = (plain.groups || []).map((group) => group.id);
        const lessonAttributes = [
          'id',
          'groupId',
          'date',
          'startTime',
          'endTime',
          'topic',
          'substituteTeacherId',
        ];

        const ownLessons = groupIds.length
          ? await Lesson.findAll({
              where: {
                tenantId: tid,
                groupId: { [Op.in]: groupIds },
                is_cancelled: false,
                // Занятия, которые не отданы другому преподавателю
                [Op.or]: [
                  { substituteTeacherId: null },
                  { substituteTeacherId: user.id },
                ],
              },
              attributes: lessonAttributes,
              include: [
                { model: User, as: 'substituteTeacher', attributes: ['id', 'name'] },
              ],
              order: [['date', 'ASC'], ['startTime', 'ASC']],
            })
          : [];

        const lessonsByGroup = {};
        ownLessons.forEach((lesson) => {
          const group = (plain.groups || []).find((g) => g.id === lesson.groupId);
          if (!lessonsByGroup[lesson.groupId]) lessonsByGroup[lesson.groupId] = [];
          lessonsByGroup[lesson.groupId].push({
            id: lesson.id,
            date: lesson.date,
            startTime: lesson.startTime,
            endTime: lesson.endTime,
            topic: lesson.topic,
            groupTeacherId: group ? group.teacherId : null,
            groupTeacherName: user.name,
            substituteTeacherId: lesson.substituteTeacherId,
            substituteTeacherName: lesson.substituteTeacher
              ? lesson.substituteTeacher.name
              : null,
          });
        });

        plain.groups = (plain.groups || []).map((group) => ({
          ...group,
          lessons: lessonsByGroup[group.id] || [],
        }));

        // Занятия в чужих группах, где этот преподаватель назначен заменой
        const substituted = await Lesson.findAll({
          where: {
            tenantId: tid,
            substituteTeacherId: user.id,
            is_cancelled: false,
          },
          attributes: lessonAttributes,
          include: [
            {
              model: Group,
              as: 'group',
              attributes: ['id', 'name', 'teacherId'],
              include: [
                { model: Course, as: 'course', attributes: ['id', 'name'] },
                { model: User, as: 'teacher', attributes: ['id', 'name'] },
              ],
            },
          ],
          order: [['date', 'ASC'], ['startTime', 'ASC']],
        });

        plain.substituteLessons = substituted
          .filter((lesson) => !groupIds.includes(lesson.groupId))
          .map((lesson) => ({
            id: lesson.id,
            date: lesson.date,
            startTime: lesson.startTime,
            endTime: lesson.endTime,
            topic: lesson.topic,
            groupId: lesson.groupId,
            groupName: lesson.group ? lesson.group.name : null,
            courseName:
              lesson.group && lesson.group.course ? lesson.group.course.name : null,
            groupTeacherId: lesson.group ? lesson.group.teacherId : null,
            groupTeacherName:
              lesson.group && lesson.group.teacher ? lesson.group.teacher.name : null,
            substituteTeacherId: lesson.substituteTeacherId,
            substituteTeacherName: user.name,
          }));
      }

      res.status(200).json(plain);
    } catch (error) {
      next(error);
    }
  }

  static async updateUserRole(req, res, next) {
    try {
      const tid = requireTenant(req);
      const { id } = req.params;
      const { role } = req.body;
      if (!['admin', 'teacher', 'parent'].includes(role)) {
        return res.status(400).json({ message: 'Invalid role' });
      }
      const user = await User.findOne({ where: { id, tenantId: tid } });
      if (!user) return res.status(404).json({ message: 'User not found' });
      user.role = role;
      await user.save();
      res.status(200).json({
        message: 'Role updated',
        user: { id: user.id, role: user.role },
      });
    } catch (error) {
      next(error);
    }
  }

  static async updateUser(req, res, next) {
    try {
      const tid = requireTenant(req);
      const { id } = req.params;
      const user = await User.findOne({ where: { id, tenantId: tid } });
      if (!user) {
        return res.status(404).json({ message: 'Пользователь не найден' });
      }

      const { name, username, email, phone, role, password } = req.body || {};
      const updates = {};

      if (name !== undefined) {
        const cleanName = name === null ? '' : String(name).trim();
        if (!cleanName) {
          return res.status(400).json({ message: 'Имя не может быть пустым' });
        }
        updates.name = cleanName;
      }

      if (username !== undefined) {
        const cleanUsername =
          username === null ? '' : String(username).trim();
        if (cleanUsername.length < 3 || cleanUsername.length > 50) {
          return res.status(400).json({
            message: 'Логин должен быть от 3 до 50 символов',
          });
        }
        const conflict = await User.findOne({
          where: {
            id: { [Op.ne]: id },
            [Op.or]: [
              { username: { [Op.iLike]: cleanUsername } },
              { email: { [Op.iLike]: cleanUsername } },
            ],
          },
        });
        if (conflict) {
          return res.status(400).json({ message: 'Такой логин уже занят' });
        }
        updates.username = cleanUsername;
      }

      if (email !== undefined) {
        const cleanEmail = String(email || '').trim().toLowerCase();
        if (cleanEmail) {
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
            return res.status(400).json({ message: 'Некорректный email' });
          }
          const conflict = await User.findOne({
            where: {
              id: { [Op.ne]: id },
              [Op.or]: [
                { email: { [Op.iLike]: cleanEmail } },
                { username: { [Op.iLike]: cleanEmail } },
              ],
            },
          });
          if (conflict) {
            return res
              .status(400)
              .json({ message: 'Этот email уже используется' });
          }
          updates.email = cleanEmail;
        } else {
          updates.email = null;
        }
      }

      if (phone !== undefined) {
        updates.phone = String(phone || '').trim() || null;
      }

      if (role !== undefined) {
        if (!['admin', 'teacher', 'parent'].includes(role)) {
          return res.status(400).json({ message: 'Недопустимая роль' });
        }
        updates.role = role;
      }

      if (
        password !== undefined &&
        password !== null &&
        String(password).length > 0
      ) {
        updates.passwordHash = await bcrypt.hash(String(password), 12);
      }

      await user.update(updates);

      const { passwordHash: _, ...userData } = user.toJSON();
      res.status(200).json(userData);
    } catch (error) {
      if (error?.name === 'SequelizeUniqueConstraintError') {
        return res
          .status(409)
          .json({ message: 'Логин или email уже используются' });
      }
      if (error?.name === 'SequelizeValidationError') {
        return res.status(400).json({
          message: error.errors?.[0]?.message || 'Некорректные данные',
        });
      }
      next(error);
    }
  }

  static async createUser(req, res, next) {
    try {
      const tid = requireTenant(req);
      const { username, email, password, name, phone, role } = req.body;
      const cleanUsername = username ? String(username).trim() : '';
      const cleanEmail = email ? String(email).trim().toLowerCase() : null;

      if (!cleanUsername || !password || !name) {
        return res.status(400).json({ message: 'Username, password and name are required' });
      }
      if (!['admin', 'teacher', 'parent'].includes(role)) {
        return res.status(400).json({ message: 'Invalid role' });
      }

      const existingUsername = await User.findOne({
        where: { username: { [Op.iLike]: cleanUsername } },
      });
      if (existingUsername)
        return res.status(400).json({ message: 'Username already taken' });

      if (cleanEmail) {
        const existingEmail = await User.findOne({
          where: { email: { [Op.iLike]: cleanEmail } },
        });
        if (existingEmail)
          return res.status(400).json({ message: 'Email already in use' });
      }

      const passwordHash = await bcrypt.hash(password, 12);
      const user = await User.create({
        tenantId: tid,
        username: cleanUsername,
        email: cleanEmail,
        passwordHash,
        name,
        phone: phone || null,
        role,
      });
      const { passwordHash: _, ...userData } = user.toJSON();
      res.status(201).json(userData);
    } catch (error) {
      next(error);
    }
  }

  static async deleteUser(req, res, next) {
    try {
      const tid = requireTenant(req);
      const { id } = req.params;
      const user = await User.findOne({ where: { id, tenantId: tid } });
      if (!user) return res.status(404).json({ message: 'User not found' });

      if (user.id === req.user.id) {
        return res.status(400).json({ message: 'Cannot delete your own account' });
      }

      await sequelize.transaction(async (t) => {
        const opts = { transaction: t };

        await Message.destroy({ where: { tenant_id: tid, sender_id: user.id } }, opts);
        await PushSubscription.destroy({ where: { tenant_id: tid, user_id: user.id } }, opts);
        await Notification.destroy({ where: { tenant_id: tid, user_id: user.id } }, opts);
        await LessonResponse.destroy({ where: { tenant_id: tid, parent_id: user.id } }, opts);
        await LessonResponse.destroy({ where: { tenant_id: tid, admin_id: user.id } }, opts);
        await Group.destroy({ where: { tenantId: tid, teacherId: user.id } }, opts);
        await Child.destroy({ where: { tenantId: tid, parentId: user.id } }, opts);
        await user.destroy(opts);
      });

      res.status(204).send();
    } catch (error) {
      if (error?.name === 'SequelizeForeignKeyConstraintError') {
        return res.status(409).json({
          message: 'Не удалось удалить: остались связанные записи. Обновите страницу и попробуйте снова.',
          detail: error.parent?.detail || error.message,
        });
      }
      next(error);
    }
  }

  // ----- Группы -----
  static async getAllGroups(req, res, next) {
    try {
      const tid = requireTenant(req);
      const { branchId } = req.query;
      const where = { tenantId: tid };
      if (branchId) where.branchId = branchId;

      const groups = await Group.findAll({
        where,
        include: [
          { model: Branch, as: 'branch', attributes: ['id', 'name'] },
          { model: User, as: 'teacher', attributes: ['id', 'name', 'email'] },
          { model: Course, as: 'course', attributes: ['id', 'name', 'price'] },
          {
            model: Child,
            as: 'children',
            through: { attributes: [] },
            attributes: ['id', 'name', 'surname'],
          },
          {
            model: Lesson,
            as: 'lessons',
            where: { is_cancelled: false },
            required: false,
          },
        ],
        order: [['createdAt', 'DESC']],
      });
      res.status(200).json(groups);
    } catch (error) {
      next(error);
    }
  }

  // Карточка группы: состав, преподаватель и занятия текущей недели
  static async getGroupDetails(req, res, next) {
    try {
      const tid = requireTenant(req);
      const { id } = req.params;

      const group = await Group.findOne({
        where: { id, tenantId: tid },
        include: [
          {
            model: Branch,
            as: 'branch',
            attributes: ['id', 'name', 'address', 'phone'],
          },
          { model: User, as: 'teacher', attributes: ['id', 'name', 'email', 'phone'] },
          { model: Course, as: 'course', attributes: ['id', 'name', 'price'] },
          {
            model: Child,
            as: 'children',
            through: { attributes: [] },
            attributes: ['id', 'name', 'surname', 'birthDate'],
            include: [
              {
                model: User,
                as: 'parent',
                attributes: ['id', 'name', 'email', 'phone'],
              },
            ],
          },
        ],
      });
      if (!group) return res.status(404).json({ message: 'Group not found' });

      // Клиент передаёт свою локальную дату, чтобы неделя считалась по его часовому поясу.
      // Если не передал — берём «сегодня» в поясе центра.
      const { date } = req.query;
      const fallbackDate = getZonedNow(await getTenantTimezone(tid)).date;
      const baseDate = new Date(
        `${isValidDateString(date) ? date : fallbackDate}T00:00:00`
      );
      const { start, end } = getCurrentWeekRange(baseDate);
      const lessons = await Lesson.findAll({
        where: {
          tenantId: tid,
          groupId: id,
          date: { [Op.between]: [start, end] },
        },
        attributes: [
          'id',
          'date',
          'startTime',
          'endTime',
          'topic',
          'is_cancelled',
          'substituteTeacherId',
        ],
        include: [
          { model: User, as: 'substituteTeacher', attributes: ['id', 'name'] },
        ],
        order: [['date', 'ASC'], ['startTime', 'ASC']],
      });

      const lessonIds = lessons.map((lesson) => lesson.id);
      let attendanceMap = new Map();
      if (lessonIds.length > 0) {
        const rows = await Attendance.findAll({
          where: { tenantId: tid, lessonId: { [Op.in]: lessonIds } },
          attributes: [
            'lessonId',
            [sequelize.fn('COUNT', sequelize.col('id')), 'cnt'],
          ],
          group: ['lessonId'],
          raw: true,
        });
        attendanceMap = new Map(rows.map((row) => [row.lessonId, Number(row.cnt)]));
      }

      const timezone = await getTenantTimezone(tid);
      const nowZoned = getZonedNow(timezone);
      const weekLessons = lessons.map((lesson) => {
        const attendanceCount = attendanceMap.get(lesson.id) || 0;
        return {
          id: lesson.id,
          date: lesson.date,
          startTime: lesson.startTime,
          endTime: lesson.endTime,
          topic: lesson.topic,
          attendanceCount,
          status: computeLessonStatus(lesson, attendanceCount, nowZoned),
          substituteTeacherId: lesson.substituteTeacherId,
          substituteTeacherName: lesson.substituteTeacher
            ? lesson.substituteTeacher.name
            : null,
          teacherName: lesson.substituteTeacher
            ? lesson.substituteTeacher.name
            : group.teacher
            ? group.teacher.name
            : null,
        };
      });

      res.status(200).json({
        id: group.id,
        name: group.name,
        maxStudents: group.maxStudents,
        course: group.course
          ? {
              id: group.course.id,
              name: group.course.name,
              price: group.course.price,
            }
          : null,
        teacher: group.teacher
          ? {
              id: group.teacher.id,
              name: group.teacher.name,
              email: group.teacher.email,
              phone: group.teacher.phone,
            }
          : null,
        children: (group.children || []).map((child) => ({
          id: child.id,
          name: child.name,
          surname: child.surname,
          birthDate: child.birthDate,
          parent: child.parent
            ? {
                id: child.parent.id,
                name: child.parent.name,
                email: child.parent.email,
                phone: child.parent.phone,
              }
            : null,
        })),
        weekStart: start,
        weekEnd: end,
        lessons: weekLessons,
      });
    } catch (error) {
      next(error);
    }
  }

  static async createGroup(req, res, next) {
    try {
      const tid = requireTenant(req);
      const { courseId, teacherId, name, schedule, maxStudents, lessons, branchId } = req.body;

      const course = await Course.findOne({ where: { id: courseId, tenantId: tid } });
      if (!course) return res.status(400).json({ message: 'Course not found' });
      const teacher = await User.findOne({ where: { id: teacherId, tenantId: tid } });
      if (!teacher || teacher.role !== 'teacher')
        return res.status(400).json({ message: 'Invalid teacher' });

      const branch = await resolveBranchForGroup(tid, branchId);
      if (!branch) {
        return res.status(400).json({
          message: branchId
            ? 'Филиал не найден'
            : 'Сначала создайте филиал в разделе «Филиалы»',
        });
      }

      const groupName = String(name || '').trim();
      if (!groupName) {
        return res.status(400).json({ message: 'Укажите название группы' });
      }

      const nameConflict = await findGroupNameConflict(tid, groupName, null, branch.id);
      if (nameConflict) {
        return res.status(409).json({
          message: `Группа с названием «${groupName}» уже есть в филиале «${branch.name}»`,
        });
      }

      const scheduleError = validateScheduleSlots(schedule);
      if (scheduleError) {
        return res.status(400).json({
          message: `Проверьте расписание: ${dayLabel(scheduleError.day)}, ${formatSlot(
            scheduleError.slot
          )} — время начала позже окончания`,
        });
      }

      const teacherConflict = await findTeacherScheduleConflict({
        tenantId: tid,
        teacherId,
        schedule,
      });
      if (teacherConflict) {
        return res.status(409).json({
          message:
            `Конфликт: преподаватель уже ведёт группу «${teacherConflict.groupName}» ` +
            `в ${dayLabel(teacherConflict.day)}, ${formatSlot(teacherConflict.slot)}`,
        });
      }

      const teacherLessonConflict = await findTeacherLessonConflict({
        tenantId: tid,
        teacherId,
        schedule,
      });
      if (teacherLessonConflict) {
        return res.status(409).json({
          message:
            `Конфликт: у преподавателя уже есть занятие` +
            `${teacherLessonConflict.groupName ? ` в группе «${teacherLessonConflict.groupName}»` : ''} ` +
            `${formatShortDate(teacherLessonConflict.date)} ` +
            `${String(teacherLessonConflict.startTime).slice(0, 5)}–` +
            `${String(teacherLessonConflict.endTime).slice(0, 5)}`,
        });
      }

      const group = await Group.create({
        tenantId: tid,
        branchId: branch.id,
        courseId,
        teacherId,
        name: groupName,
        schedule: schedule || null,
        maxStudents: maxStudents || 10,
      });

      if (Array.isArray(lessons) && lessons.length > 0) {
        const lessonData = lessons.map((l) => ({
          tenantId: tid,
          groupId: group.id,
          date: l.date,
          startTime: l.startTime,
          endTime: l.endTime,
          topic: l.topic || null,
          priceSnapshot:
            course.price === null || course.price === undefined
              ? null
              : Number(course.price),
        }));
        try {
          await Lesson.bulkCreate(lessonData, { ignoreDuplicates: true });
        } catch (e) {
          console.error('[createGroup] bulkCreate lessons:', e.message);
        }
      }

      const gen = await generateLessonsForGroup(group);
      console.log(
        `[createGroup] group=${group.id} generated: created=${gen.created}, skipped=${gen.skipped}`
      );

      const createdGroup = await Group.findOne({
        where: { id: group.id, tenantId: tid },
        include: [
          { model: User, as: 'teacher', attributes: ['id', 'name', 'email'] },
          { model: Course, as: 'course', attributes: ['id', 'name', 'price'] },
          { model: Branch, as: 'branch', attributes: ['id', 'name'] },
          { model: Child, as: 'children', through: { attributes: [] } },
          {
            model: Lesson,
            as: 'lessons',
            where: { is_cancelled: false },
            required: false,
          },
        ],
      });
      res.status(201).json(createdGroup);
    } catch (error) {
      next(error);
    }
  }

  static async updateGroup(req, res, next) {
    try {
      const tid = requireTenant(req);
      const { id } = req.params;
      const group = await Group.findOne({ where: { id, tenantId: tid } });
      if (!group) return res.status(404).json({ message: 'Group not found' });

      const { courseId, teacherId, name, schedule, maxStudents, lessons, branchId } = req.body;

      let nextBranch = null;
      if (branchId) {
        nextBranch = await Branch.findOne({ where: { id: branchId, tenantId: tid } });
        if (!nextBranch) {
          return res.status(400).json({ message: 'Филиал не найден' });
        }
      } else if (group.branchId) {
        nextBranch = await Branch.findOne({
          where: { id: group.branchId, tenantId: tid },
        });
      }
      const nextBranchId = nextBranch ? nextBranch.id : group.branchId;

      if (courseId) {
        const course = await Course.findOne({ where: { id: courseId, tenantId: tid } });
        if (!course) return res.status(400).json({ message: 'Course not found' });
      }
      if (teacherId) {
        const teacher = await User.findOne({ where: { id: teacherId, tenantId: tid } });
        if (!teacher || teacher.role !== 'teacher')
          return res.status(400).json({ message: 'Invalid teacher' });
      }

      const nextName = name !== undefined ? String(name || '').trim() : group.name;
      if (!nextName) {
        return res.status(400).json({ message: 'Укажите название группы' });
      }

      const nameConflict = await findGroupNameConflict(
        tid,
        nextName,
        group.id,
        nextBranchId
      );
      if (nameConflict) {
        return res.status(409).json({
          message: nextBranch
            ? `Группа с названием «${nextName}» уже есть в филиале «${nextBranch.name}»`
            : `Группа с названием «${nextName}» уже существует`,
        });
      }

      const newSchedule = schedule !== undefined ? schedule : group.schedule;
      const scheduleError = validateScheduleSlots(newSchedule);
      if (scheduleError) {
        return res.status(400).json({
          message: `Проверьте расписание: ${dayLabel(scheduleError.day)}, ${formatSlot(
            scheduleError.slot
          )} — время начала позже окончания`,
        });
      }

      const nextTeacherId = teacherId || group.teacherId;
      const teacherConflict = await findTeacherScheduleConflict({
        tenantId: tid,
        teacherId: nextTeacherId,
        schedule: newSchedule,
        excludeGroupId: group.id,
      });
      if (teacherConflict) {
        return res.status(409).json({
          message:
            `Конфликт: преподаватель уже ведёт группу «${teacherConflict.groupName}» ` +
            `в ${dayLabel(teacherConflict.day)}, ${formatSlot(teacherConflict.slot)}`,
        });
      }

      const teacherLessonConflict = await findTeacherLessonConflict({
        tenantId: tid,
        teacherId: nextTeacherId,
        schedule: newSchedule,
        excludeGroupId: group.id,
      });
      if (teacherLessonConflict) {
        return res.status(409).json({
          message:
            `Конфликт: у преподавателя уже есть занятие` +
            `${teacherLessonConflict.groupName ? ` в группе «${teacherLessonConflict.groupName}»` : ''} ` +
            `${formatShortDate(teacherLessonConflict.date)} ` +
            `${String(teacherLessonConflict.startTime).slice(0, 5)}–` +
            `${String(teacherLessonConflict.endTime).slice(0, 5)}`,
        });
      }

      // Если расписание меняется, проверяем, что у детей не появится накладка
      if (schedule !== undefined) {
        const links = await ChildGroup.findAll({
          where: { groupId: id, tenantId: tid },
          attributes: ['childId'],
        });

        for (const link of links) {
          const childConflict = await findChildScheduleConflict({
            tenantId: tid,
            childId: link.childId,
            schedule: newSchedule,
            excludeGroupId: id,
          });
          if (childConflict) {
            const child = await Child.findOne({
              where: { id: link.childId, tenantId: tid },
              attributes: ['id', 'name', 'surname'],
            });
            return res.status(409).json({
              message:
                `Конфликт: у ребёнка ${
                  child
                    ? [child.surname, child.name].filter(Boolean).join(' ')
                    : link.childId
                } уже есть группа «${childConflict.groupName}» ` +
                `в ${dayLabel(childConflict.day)}, ${formatSlot(childConflict.slot)}`,
            });
          }
        }
      }

      if (maxStudents) {
        const currentCount = await ChildGroup.count({
          where: { groupId: id, tenantId: tid },
        });
        if (maxStudents < currentCount) {
          return res.status(400).json({
            message: `В группе уже ${currentCount} детей — лимит не может быть меньше`,
          });
        }
      }

      const tempGroup = { ...group.toJSON(), schedule: newSchedule };
      const cancelRes = await cancelMismatchedFutureLessons(tempGroup);
      if (cancelRes.cancelled) {
        console.log(
          `[updateGroup] group=${group.id} cancelled ${cancelRes.cancelled} mismatched lessons`
        );
      }

      await group.update({
        branchId: nextBranchId,
        courseId: courseId || group.courseId,
        teacherId: nextTeacherId,
        name: nextName,
        schedule: newSchedule,
        maxStudents: maxStudents || group.maxStudents,
      });

      if (Array.isArray(lessons) && lessons.length > 0) {
        const lessonCourse = await Course.findOne({
          where: { id: courseId || group.courseId, tenantId: tid },
          attributes: ['id', 'price'],
        });
        const lessonData = lessons.map((l) => ({
          tenantId: tid,
          groupId: group.id,
          date: l.date,
          startTime: l.startTime,
          endTime: l.endTime,
          topic: l.topic || null,
          priceSnapshot:
            lessonCourse &&
            lessonCourse.price !== null &&
            lessonCourse.price !== undefined
              ? Number(lessonCourse.price)
              : null,
        }));
        try {
          await Lesson.bulkCreate(lessonData, { ignoreDuplicates: true });
        } catch (e) {
          console.error('[updateGroup] bulkCreate lessons:', e.message);
        }
      }

      const gen = await generateLessonsForGroup(group);
      console.log(
        `[updateGroup] group=${group.id} generated: created=${gen.created}, skipped=${gen.skipped}`
      );

      const updated = await Group.findOne({
        where: { id, tenantId: tid },
        include: [
          { model: User, as: 'teacher', attributes: ['id', 'name', 'email'] },
          { model: Course, as: 'course', attributes: ['id', 'name', 'price'] },
          { model: Branch, as: 'branch', attributes: ['id', 'name'] },
          { model: Child, as: 'children', through: { attributes: [] } },
          {
            model: Lesson,
            as: 'lessons',
            where: { is_cancelled: false },
            required: false,
          },
        ],
      });
      res.status(200).json(updated);
    } catch (error) {
      next(error);
    }
  }

  static async deleteGroup(req, res, next) {
    try {
      const tid = requireTenant(req);
      const { id } = req.params;
      const group = await Group.findOne({ where: { id, tenantId: tid } });
      if (!group) return res.status(404).json({ message: 'Group not found' });
      await group.destroy();
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }

  // Замена преподавателя на конкретном занятии (без изменения группы)
  static async substituteLessonTeacher(req, res, next) {
    try {
      const tid = requireTenant(req);
      const { id } = req.params;
      const rawTeacherId = req.body ? req.body.teacherId : undefined;

      const lesson = await Lesson.findOne({
        where: { id, tenantId: tid },
        include: [
          {
            model: Group,
            as: 'group',
            attributes: ['id', 'name', 'teacherId'],
            include: [{ model: User, as: 'teacher', attributes: ['id', 'name'] }],
          },
        ],
      });
      if (!lesson) return res.status(404).json({ message: 'Lesson not found' });

      // null / пустая строка — вернуть основного преподавателя
      if (rawTeacherId === null || rawTeacherId === undefined || rawTeacherId === '') {
        await lesson.update({ substituteTeacherId: null });
        return res.json({
          id: lesson.id,
          substituteTeacherId: null,
          substituteTeacher: null,
          message: 'На занятии снова основной преподаватель',
        });
      }

      const teacher = await User.findOne({
        where: { id: rawTeacherId, tenantId: tid },
      });
      if (!teacher || teacher.role !== 'teacher') {
        return res.status(400).json({ message: 'Выберите преподавателя' });
      }

      if (String(teacher.id) === String(lesson.group.teacherId)) {
        await lesson.update({ substituteTeacherId: null });
        return res.json({
          id: lesson.id,
          substituteTeacherId: null,
          substituteTeacher: null,
          message: 'На занятии снова основной преподаватель',
        });
      }

      const overlapping = await Lesson.findAll({
        where: {
          tenantId: tid,
          id: { [Op.ne]: lesson.id },
          date: lesson.date,
          is_cancelled: false,
          startTime: { [Op.lt]: lesson.endTime },
          endTime: { [Op.gt]: lesson.startTime },
        },
        attributes: ['id', 'substituteTeacherId'],
        include: [
          { model: Group, as: 'group', attributes: ['id', 'name', 'teacherId'] },
        ],
      });

      const busyLesson = overlapping.find((item) => {
        const effectiveTeacherId =
          item.substituteTeacherId || (item.group ? item.group.teacherId : null);
        return String(effectiveTeacherId) === String(teacher.id);
      });

      if (busyLesson) {
        return res.status(409).json({
          message:
            `Конфликт: у преподавателя ${teacher.name} уже есть занятие ` +
            `${busyLesson.group ? `в группе «${busyLesson.group.name}» ` : ''}` +
            'в это время',
        });
      }

      await lesson.update({ substituteTeacherId: teacher.id });

      res.json({
        id: lesson.id,
        substituteTeacherId: teacher.id,
        substituteTeacher: { id: teacher.id, name: teacher.name },
        message: `На занятии будет ${teacher.name}`,
      });
    } catch (error) {
      next(error);
    }
  }

  // ----- Курсы -----
  static async getAllCourses(req, res, next) {
    try {
      const tid = requireTenant(req);
      const courses = await Course.findAll({
        where: { tenantId: tid },
        include: [
          {
            model: Group,
            as: 'groups',
            include: [{ model: User, as: 'teacher' }],
          },
        ],
        order: [['createdAt', 'DESC']],
      });
      res.status(200).json(courses);
    } catch (error) {
      next(error);
    }
  }

  static async createCourse(req, res, next) {
    try {
      const tid = requireTenant(req);
      const course = await Course.create({ ...req.body, tenantId: tid });
      res.status(201).json(course);
    } catch (error) {
      next(error);
    }
  }

  static async updateCourse(req, res, next) {
    try {
      const tid = requireTenant(req);
      const { id } = req.params;
      const course = await Course.findOne({ where: { id, tenantId: tid } });
      if (!course) return res.status(404).json({ message: 'Course not found' });

      const body = req.body || {};
      const hasPrice = Object.prototype.hasOwnProperty.call(body, 'price');
      let nextPrice = course.price;

      if (hasPrice) {
        const parsed = Number(body.price);
        if (!Number.isFinite(parsed) || parsed < 0) {
          return res.status(400).json({ message: 'Цена должна быть неотрицательным числом' });
        }
        nextPrice = parsed;
      }

      if (body.name !== undefined && !String(body.name).trim()) {
        return res.status(400).json({ message: 'Название курса не может быть пустым' });
      }

      const oldPrice = course.price;
      const priceChanged = Number(oldPrice) !== Number(nextPrice);

      if (priceChanged && hasPrice) {
        const timezone = await getTenantTimezone(tid);
        const todayStr = getZonedNow(timezone).date;

        // Прошедшие занятия без зафиксированной цены остаются по старой цене
        await Lesson.update(
          { priceSnapshot: oldPrice },
          {
            where: {
              tenantId: tid,
              date: { [Op.lt]: todayStr },
              priceSnapshot: null,
            },
          }
        );

        // Сегодняшние и будущие занятия получают новую цену
        await Lesson.update(
          { priceSnapshot: nextPrice },
          { where: { tenantId: tid, date: { [Op.gte]: todayStr } } }
        );
      }

      const updates = {};
      if (body.name !== undefined) updates.name = String(body.name).trim();
      if (body.description !== undefined) updates.description = body.description;
      if (hasPrice) updates.price = nextPrice;

      await course.update(updates);
      res.status(200).json(course);
    } catch (error) {
      next(error);
    }
  }

  static async deleteCourse(req, res, next) {
    try {
      const tid = requireTenant(req);
      const { id } = req.params;
      const course = await Course.findOne({ where: { id, tenantId: tid } });
      if (!course) return res.status(404).json({ message: 'Course not found' });
      await course.destroy();
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }

  // ----- Платежи (заглушка) -----
  static async getPayments(req, res, next) {
    try {
      const tid = requireTenant(req);
      const children = await Child.findAll({
        where: { tenantId: tid },
        include: [
          {
            model: Group,
            as: 'groups',
            through: { attributes: [] },
            include: [{ model: Course, as: 'course' }],
          },
          { model: User, as: 'parent', attributes: ['id', 'name', 'email'] },
        ],
      });
      const payments = [];
      children.forEach((child) => {
        const parentName = child.parent ? child.parent.name : null;
        (child.groups || []).forEach((group) => {
          payments.push({
            childId: child.id,
            childName: child.name,
            parentName,
            groupName: group.name,
            courseName: group.course ? group.course.name : null,
            price: group.course ? group.course.price : 0,
            status: 'pending',
          });
        });
        if (!child.groups || child.groups.length === 0) {
          payments.push({
            childId: child.id,
            childName: child.name,
            parentName,
            groupName: null,
            courseName: null,
            price: 0,
            status: 'no_group',
          });
        }
      });
      res.status(200).json(payments);
    } catch (error) {
      next(error);
    }
  }

  // ----- Массовая рассылка в отдельные чаты «Рассылки» -----
  static async broadcastMessage(req, res, next) {
    try {
      const tid = requireTenant(req);
      const adminId = req.user.id;
      const { role, userIds, content } = req.body || {};
      const cleanContent = String(content || '').trim();

      if (!['teacher', 'parent'].includes(role)) {
        return res.status(400).json({ error: 'role must be teacher or parent' });
      }
      if (!cleanContent) {
        return res.status(400).json({ error: 'Введите текст рассылки' });
      }

      const selectedIds = Array.isArray(userIds)
        ? userIds.map(String).filter(Boolean)
        : [];

      const where = { tenantId: tid, role };
      if (selectedIds.length) {
        where.id = { [Op.in]: selectedIds };
      }

      const users = await User.findAll({
        where,
        attributes: ['id', 'name', 'role'],
      });

      if (!users.length) {
        return res.status(400).json({ error: 'Нет получателей для рассылки' });
      }

      const io = req.app.get('io');
      let created = 0;

      for (const user of users) {
        try {
          const chatId = `broadcast_${user.id}`;
          const message = await Message.create({
            tenant_id: tid,
            chat_id: chatId,
            sender_id: adminId,
            content: cleanContent,
            is_system: false,
          });

          const messageWithSender = await Message.findOne({
            where: { id: message.id, tenant_id: tid },
            include: [
              { model: User, as: 'sender', attributes: ['id', 'name', 'role'] },
            ],
          });

          if (io) {
            io.to(`tenant:${tid}:user:${user.id}`).emit('new_message', messageWithSender);
            io.to(ChatService.chatRoom(tid, chatId)).emit('new_message', messageWithSender);
          }

          await sendChatPush({
            io,
            receiver: user,
            sender: req.user,
            chatId,
            content: cleanContent,
            tenantId: tid,
          });

          created += 1;
        } catch (e) {
          console.error(
            `[broadcast] error for user ${user.id}:`,
            e.message
          );
        }
      }

      const audience = role === 'teacher' ? 'преподавателям' : 'родителям';
      res.status(200).json({
        success: true,
        role,
        created,
        total: users.length,
        message: `Рассылка ${audience}: отправлено ${created} из ${users.length}.`,
      });
    } catch (error) {
      next(error);
    }
  }

  // ----- Филиалы -----
  static async getAllBranches(req, res, next) {
    try {
      const tid = requireTenant(req);
      const branches = await Branch.findAll({
        where: { tenantId: tid },
        attributes: ['id', 'name', 'address', 'phone', 'isActive', 'createdAt'],
        order: [['createdAt', 'ASC']],
      });

      const counts = await Group.findAll({
        where: { tenantId: tid },
        attributes: [
          'branchId',
          [sequelize.fn('COUNT', sequelize.col('id')), 'cnt'],
        ],
        group: ['branchId'],
        raw: true,
      });
      const countMap = new Map(
        counts.map((row) => [row.branchId, Number(row.cnt)])
      );

      res.status(200).json(
        branches.map((branch) => ({
          ...branch.toJSON(),
          groupsCount: countMap.get(branch.id) || 0,
        }))
      );
    } catch (error) {
      next(error);
    }
  }

  static async createBranch(req, res, next) {
    try {
      const tid = requireTenant(req);
      const { name, address, phone } = req.body || {};
      const branchName = String(name || '').trim();
      if (!branchName) {
        return res.status(400).json({ message: 'Укажите название филиала' });
      }

      const existing = await Branch.findOne({
        where: { tenantId: tid, name: { [Op.iLike]: branchName } },
      });
      if (existing) {
        return res.status(409).json({ message: 'Филиал с таким названием уже есть' });
      }

      const branch = await Branch.create({
        tenantId: tid,
        name: branchName,
        address: address ? String(address).trim() : null,
        phone: phone ? String(phone).trim() : null,
        isActive: true,
      });

      res.status(201).json({ ...branch.toJSON(), groupsCount: 0 });
    } catch (error) {
      next(error);
    }
  }

  static async updateBranch(req, res, next) {
    try {
      const tid = requireTenant(req);
      const { id } = req.params;
      const branch = await Branch.findOne({ where: { id, tenantId: tid } });
      if (!branch) return res.status(404).json({ message: 'Филиал не найден' });

      const { name, address, phone, isActive } = req.body || {};

      if (name !== undefined) {
        const nextName = String(name || '').trim();
        if (!nextName) {
          return res.status(400).json({ message: 'Укажите название филиала' });
        }
        const conflict = await Branch.findOne({
          where: {
            tenantId: tid,
            name: { [Op.iLike]: nextName },
            id: { [Op.ne]: id },
          },
        });
        if (conflict) {
          return res.status(409).json({ message: 'Филиал с таким названием уже есть' });
        }
        branch.name = nextName;
      }

      if (address !== undefined) {
        branch.address = address ? String(address).trim() : null;
      }
      if (phone !== undefined) {
        branch.phone = phone ? String(phone).trim() : null;
      }
      if (isActive !== undefined) {
        branch.isActive = Boolean(isActive);
      }

      await branch.save();
      res.status(200).json(branch);
    } catch (error) {
      next(error);
    }
  }

  static async deleteBranch(req, res, next) {
    try {
      const tid = requireTenant(req);
      const { id } = req.params;
      const branch = await Branch.findOne({ where: { id, tenantId: tid } });
      if (!branch) return res.status(404).json({ message: 'Филиал не найден' });

      const groupsCount = await Group.count({
        where: { tenantId: tid, branchId: id },
      });
      if (groupsCount > 0) {
        return res.status(409).json({
          message:
            `В филиале «${branch.name}» ${groupsCount} групп. ` +
            'Сначала перенесите их в другой филиал.',
        });
      }

      const total = await Branch.count({ where: { tenantId: tid } });
      if (total <= 1) {
        return res.status(409).json({
          message: 'В центре должен остаться хотя бы один филиал',
        });
      }

      await branch.destroy();
      res.status(200).json({ success: true, id });
    } catch (error) {
      next(error);
    }
  }

  // ----- Управление группами детей -----
  static async getAvailableChildren(req, res, next) {
    try {
      const tid = requireTenant(req);
      const children = await Child.findAll({
        where: { tenantId: tid },
        include: [
          { model: User, as: 'parent', attributes: ['id', 'name', 'email'] },
          {
            model: Group,
            as: 'groups',
            through: { attributes: [] },
            attributes: ['id', 'name'],
          },
        ],
        order: [['name', 'ASC']],
      });
      res.status(200).json(children);
    } catch (error) {
      next(error);
    }
  }

  static async addChildToGroup(req, res, next) {
    try {
      const tid = requireTenant(req);
      const { childId, groupId } = req.body;
      if (!childId || !groupId)
        return res.status(400).json({ message: 'childId and groupId are required' });

      const child = await Child.findOne({ where: { id: childId, tenantId: tid } });
      if (!child) return res.status(404).json({ message: 'Child not found' });

      const group = await Group.findOne({ where: { id: groupId, tenantId: tid } });
      if (!group) return res.status(404).json({ message: 'Group not found' });

      const existing = await ChildGroup.findOne({
        where: { childId, groupId, tenantId: tid },
      });
      if (existing)
        return res.status(400).json({ message: 'Child is already in this group' });

      const currentCount = await ChildGroup.count({
        where: { groupId, tenantId: tid },
      });
      if (currentCount >= group.maxStudents) {
        return res.status(400).json({
          message:
            `В группе нет свободных мест (${currentCount} из ${group.maxStudents}). ` +
            'Увеличьте лимит группы или выберите другую группу.',
        });
      }

      const scheduleConflict = await findChildScheduleConflict({
        tenantId: tid,
        childId,
        schedule: group.schedule,
        excludeGroupId: groupId,
      });
      if (scheduleConflict) {
        return res.status(409).json({
          message:
            `Конфликт: ребёнок уже занимается в группе «${scheduleConflict.groupName}» ` +
            `в ${dayLabel(scheduleConflict.day)}, ${formatSlot(scheduleConflict.slot)}`,
        });
      }

      await ChildGroup.create({ tenantId: tid, childId, groupId });

      const updatedChild = await Child.findOne({
        where: { id: childId, tenantId: tid },
        include: [
          { model: Group, as: 'groups', through: { attributes: [] } },
          { model: User, as: 'parent', attributes: ['id', 'name', 'email'] },
        ],
      });
      res.status(200).json(updatedChild);
    } catch (error) {
      next(error);
    }
  }

  static async removeChildFromGroup(req, res, next) {
    try {
      const tid = requireTenant(req);
      const { childId, groupId } = req.body;
      if (!childId || !groupId)
        return res.status(400).json({ message: 'childId and groupId are required' });

      const link = await ChildGroup.findOne({
        where: { childId, groupId, tenantId: tid },
      });
      if (!link) return res.status(404).json({ message: 'Link not found' });

      await link.destroy();
      res.status(200).json({ message: 'Child removed from group' });
    } catch (error) {
      next(error);
    }
  }
}

module.exports = AdminController;