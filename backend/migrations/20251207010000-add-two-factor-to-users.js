'use strict';

/**
 * Двухфакторная аутентификация администраторов (TOTP).
 * Секрет хранится в зашифрованном виде; коды восстановления — хешами.
 */

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('Users', 'twoFactorEnabled', {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    });
    await queryInterface.addColumn('Users', 'twoFactorSecret', {
      type: Sequelize.TEXT,
      allowNull: true,
    });
    await queryInterface.addColumn('Users', 'twoFactorRecoveryCodes', {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: [],
    });
    await queryInterface.addColumn('Users', 'twoFactorConfirmedAt', {
      type: Sequelize.DATE,
      allowNull: true,
    });
    await queryInterface.addColumn('Users', 'twoFactorLastUsedAt', {
      type: Sequelize.DATE,
      allowNull: true,
    });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('Users', 'twoFactorLastUsedAt');
    await queryInterface.removeColumn('Users', 'twoFactorConfirmedAt');
    await queryInterface.removeColumn('Users', 'twoFactorRecoveryCodes');
    await queryInterface.removeColumn('Users', 'twoFactorSecret');
    await queryInterface.removeColumn('Users', 'twoFactorEnabled');
  },
};
