'use strict';

/**
 * Ручной долг по занятию: у начисления появляется признак
 * auto/manual и привязка к конкретному занятию.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('finance_charges', 'source', {
      type: Sequelize.STRING(20),
      allowNull: false,
      defaultValue: 'auto',
    });

    await queryInterface.addColumn('finance_charges', 'lessonId', {
      type: Sequelize.UUID,
      allowNull: true,
    });

    await queryInterface.addConstraint('finance_charges', {
      fields: ['lessonId'],
      type: 'foreign key',
      name: 'fk_finance_charges_lesson',
      references: { table: 'Lessons', field: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
    });
  },

  async down(queryInterface) {
    await queryInterface
      .removeConstraint('finance_charges', 'fk_finance_charges_lesson')
      .catch(() => {});
    await queryInterface.removeColumn('finance_charges', 'lessonId');
    await queryInterface.removeColumn('finance_charges', 'source');
  },
};
