'use strict';

/**
 * Удаляем соседние дубли согласий с одинаковым решением по push.
 * Например: «Да», «Да» подряд — остаётся первая запись.
 * Изменения «Да» → «Нет» → «Да» сохраняются.
 *
 * Миграция необратима (удалённые строки не восстанавливаются),
 * поэтому применять только после бэкапа.
 */

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      WITH ordered AS (
        SELECT
          id,
          LAG("agreedToPush") OVER (
            PARTITION BY "userId", "tenantId", "consentVersion"
            ORDER BY "createdAt", id
          ) AS previous_state
        FROM "UserConsents"
      )
      DELETE FROM "UserConsents" uc
      USING ordered o
      WHERE uc.id = o.id
        AND o.previous_state IS NOT NULL
        AND o.previous_state = uc."agreedToPush";
    `);
  },

  async down() {
    // Удалённые дубликаты восстановить нельзя.
  },
};
