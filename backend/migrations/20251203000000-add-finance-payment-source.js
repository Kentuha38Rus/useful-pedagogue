'use strict';

/**
 * Признак оплаты: manual — внёс администратор, attendance — автоплатёж
 * по отмеченной посещаемости.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable('finance_payments');
    if (table.source) return;

    await queryInterface.addColumn('finance_payments', 'source', {
      type: Sequelize.STRING(20),
      allowNull: false,
      defaultValue: 'manual',
    });
  },

  async down(queryInterface) {
    const table = await queryInterface.describeTable('finance_payments');
    if (!table.source) return;

    await queryInterface.removeColumn('finance_payments', 'source');
  },
};
