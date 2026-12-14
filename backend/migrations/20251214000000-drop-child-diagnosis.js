'use strict';

module.exports = {
  up: async (queryInterface) => {
    await queryInterface.removeColumn('Children', 'diagnosis');
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('Children', 'diagnosis', {
      type: Sequelize.TEXT,
      allowNull: true,
    });
  },
};
