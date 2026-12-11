'use strict';

/**
 * Раньше начисление было одно на ребёнка+группу+месяц.
 * Для расчёта по занятиям нужна уникальность по конкретному занятию,
 * иначе месяц можно записать только одним начислением.
 */
module.exports = {
  async up(queryInterface) {
    const q = queryInterface.sequelize;

    await q.query(`DROP INDEX IF EXISTS fin_charges_child_group_period_uniq`);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS fin_charges_child_group_period_lesson_uniq
         ON finance_charges ("tenantId", "childId", "groupId", "period", "lessonId")
        WHERE "lessonId" IS NOT NULL`
    );
  },

  async down(queryInterface) {
    const q = queryInterface.sequelize;
    await q.query(
      `DROP INDEX IF EXISTS fin_charges_child_group_period_lesson_uniq`
    );
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS fin_charges_child_group_period_uniq
         ON finance_charges ("tenantId", "childId", "groupId", "period")`
    );
  },
};
