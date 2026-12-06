'use strict';

/**
 * Электронные согласия (152-ФЗ) и флаг hasConsented у пользователя.
 * Миграция только добавляет структуру; данные не затрагиваются.
 */

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('Users', 'hasConsented', {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    });

    await queryInterface.createTable('UserConsents', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
      },
      userId: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'Users', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      tenantId: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'tenants', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      consentVersion: {
        type: Sequelize.STRING(20),
        allowNull: false,
        defaultValue: '1.0',
      },
      ipAddress: {
        type: Sequelize.STRING(45),
        allowNull: true,
      },
      userAgent: {
        type: Sequelize.STRING(512),
        allowNull: true,
      },
      agreedToPush: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      createdAt: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn('NOW'),
      },
      updatedAt: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn('NOW'),
      },
    });

    await queryInterface.addIndex('UserConsents', ['userId'], {
      name: 'user_consents_user_id_idx',
    });
    await queryInterface.addIndex('UserConsents', ['tenantId'], {
      name: 'user_consents_tenant_id_idx',
    });
    await queryInterface.addIndex('UserConsents', ['createdAt'], {
      name: 'user_consents_created_at_idx',
    });
    await queryInterface.addIndex('UserConsents', ['tenantId', 'createdAt'], {
      name: 'user_consents_tenant_created_idx',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('UserConsents');
    await queryInterface.removeColumn('Users', 'hasConsented');
  },
};
