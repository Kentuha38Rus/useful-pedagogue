'use strict';

/**
 * Раньше зарплата автоматически записывалась датой конца месяца.
 * Из-за этого расход попадал в будущее (например, 31 декабря).
 * Переносим только будущие зарплатные операции на текущую дату.
 *
 * Исторические зарплаты в прошлых месяцах не трогаем.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(
      `UPDATE "finance_transactions"
          SET "occurredAt" = CURRENT_DATE
        WHERE "source" = 'salary'
          AND "occurredAt" > CURRENT_DATE`
    );
  },

  async down() {
    // Дата не восстанавливается: исходное значение было ошибочным.
  },
};
