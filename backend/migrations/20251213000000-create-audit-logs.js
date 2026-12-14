'use strict';

/**
 * Журнал действий (аудит).
 *
 * append-only: приложение только добавляет записи. Поля tenant_id/actor_id
 * намеренно без FK: запись должна сохраняться после удаления пользователя
 * или тенанта, а имя/роль на момент действия хранятся снимком.
 */

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('audit_logs', {
      id: {
        type: Sequelize.BIGINT,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      tenant_id: {
        type: Sequelize.UUID,
        allowNull: true,
      },
      tenant_name: {
        type: Sequelize.STRING(255),
        allowNull: true,
      },
      actor_id: {
        type: Sequelize.UUID,
        allowNull: true,
      },
      actor_name: {
        type: Sequelize.STRING(255),
        allowNull: true,
      },
      actor_role: {
        type: Sequelize.STRING(32),
        allowNull: true,
      },
      effective_role: {
        type: Sequelize.STRING(32),
        allowNull: true,
      },
      action: {
        type: Sequelize.STRING(128),
        allowNull: false,
      },
      entity_type: {
        type: Sequelize.STRING(64),
        allowNull: true,
      },
      entity_id: {
        type: Sequelize.STRING(64),
        allowNull: true,
      },
      entity_label: {
        type: Sequelize.STRING(255),
        allowNull: true,
      },
      result: {
        type: Sequelize.STRING(16),
        allowNull: false,
        defaultValue: 'success',
      },
      status_code: {
        type: Sequelize.INTEGER,
        allowNull: true,
      },
      ip: {
        type: Sequelize.STRING(45),
        allowNull: true,
      },
      user_agent: {
        type: Sequelize.STRING(512),
        allowNull: true,
      },
      request_id: {
        type: Sequelize.STRING(64),
        allowNull: true,
      },
      changes: {
        type: Sequelize.JSONB,
        allowNull: true,
      },
      metadata: {
        type: Sequelize.JSONB,
        allowNull: true,
      },
      error_message: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn('NOW'),
      },
    });

    await queryInterface.addIndex('audit_logs', ['tenant_id', 'created_at'], {
      name: 'audit_logs_tenant_created_idx',
    });
    await queryInterface.addIndex('audit_logs', ['actor_id', 'created_at'], {
      name: 'audit_logs_actor_created_idx',
    });
    await queryInterface.addIndex('audit_logs', ['action', 'created_at'], {
      name: 'audit_logs_action_created_idx',
    });
    await queryInterface.addIndex('audit_logs', ['entity_type', 'entity_id'], {
      name: 'audit_logs_entity_idx',
    });
    await queryInterface.addIndex('audit_logs', ['created_at'], {
      name: 'audit_logs_created_idx',
    });
    await queryInterface.addIndex('audit_logs', ['request_id'], {
      name: 'audit_logs_request_id_idx',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('audit_logs');
  },
};
