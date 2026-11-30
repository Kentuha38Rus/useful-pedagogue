'use strict';

/**
 * Цена занятия на момент его создания/изменения цены курса.
 * Нужна, чтобы прошедшие занятия не пересчитывались после изменения
 * стоимости курса: зарплата берёт зафиксированную цену, а не текущую.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('Lessons', 'priceSnapshot', {
      type: Sequelize.DECIMAL(10, 2),
      allowNull: true,
    });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('Lessons', 'priceSnapshot');
  },
};
