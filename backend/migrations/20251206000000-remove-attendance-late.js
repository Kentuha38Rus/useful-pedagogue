'use strict';

/**
 * Убирает статус «опоздал» из посещаемости.
 * Старые отметки late становятся present, чтобы посещение не потерялось.
 */
module.exports = {
  async up(queryInterface) {
    const q = queryInterface.sequelize;

    await q.query(
      `UPDATE "Attendances" SET status = 'present' WHERE status = 'late'`
    );
    await q.query(
      `ALTER TABLE "Attendances" ALTER COLUMN status DROP DEFAULT`
    );
    await q.query(
      `ALTER TYPE "enum_Attendances_status" RENAME TO "enum_Attendances_status_old"`
    );
    await q.query(
      `CREATE TYPE "enum_Attendances_status" AS ENUM ('present', 'absent')`
    );
    await q.query(
      `ALTER TABLE "Attendances"
       ALTER COLUMN status TYPE "enum_Attendances_status"
       USING status::text::"enum_Attendances_status"`
    );
    await q.query(
      `ALTER TABLE "Attendances" ALTER COLUMN status SET DEFAULT 'absent'`
    );
    await q.query(`DROP TYPE "enum_Attendances_status_old"`);
  },

  async down(queryInterface) {
    const q = queryInterface.sequelize;

    await q.query(
      `ALTER TABLE "Attendances" ALTER COLUMN status DROP DEFAULT`
    );
    await q.query(
      `ALTER TYPE "enum_Attendances_status" RENAME TO "enum_Attendances_status_new"`
    );
    await q.query(
      `CREATE TYPE "enum_Attendances_status" AS ENUM ('present', 'absent', 'late')`
    );
    await q.query(
      `ALTER TABLE "Attendances"
       ALTER COLUMN status TYPE "enum_Attendances_status"
       USING status::text::"enum_Attendances_status"`
    );
    await q.query(
      `ALTER TABLE "Attendances" ALTER COLUMN status SET DEFAULT 'absent'`
    );
    await q.query(`DROP TYPE "enum_Attendances_status_new"`);
  },
};
