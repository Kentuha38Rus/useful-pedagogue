const { DataTypes } = require('sequelize');

module.exports = (sequelize) => {
  const AuditLog = sequelize.define(
    'AuditLog',
    {
      id: {
        type: DataTypes.BIGINT,
        primaryKey: true,
        autoIncrement: true,
      },
      tenant_id: {
        type: DataTypes.UUID,
        allowNull: true,
      },
      tenant_name: {
        type: DataTypes.STRING(255),
        allowNull: true,
      },
      actor_id: {
        type: DataTypes.UUID,
        allowNull: true,
      },
      actor_name: {
        type: DataTypes.STRING(255),
        allowNull: true,
      },
      actor_role: {
        type: DataTypes.STRING(32),
        allowNull: true,
      },
      effective_role: {
        type: DataTypes.STRING(32),
        allowNull: true,
      },
      action: {
        type: DataTypes.STRING(128),
        allowNull: false,
      },
      entity_type: {
        type: DataTypes.STRING(64),
        allowNull: true,
      },
      entity_id: {
        type: DataTypes.STRING(64),
        allowNull: true,
      },
      entity_label: {
        type: DataTypes.STRING(255),
        allowNull: true,
      },
      result: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'success',
      },
      status_code: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      ip: {
        type: DataTypes.STRING(45),
        allowNull: true,
      },
      user_agent: {
        type: DataTypes.STRING(512),
        allowNull: true,
      },
      request_id: {
        type: DataTypes.STRING(64),
        allowNull: true,
      },
      changes: {
        type: DataTypes.JSONB,
        allowNull: true,
      },
      metadata: {
        type: DataTypes.JSONB,
        allowNull: true,
      },
      error_message: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      created_at: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
    },
    {
      tableName: 'audit_logs',
      timestamps: true,
      createdAt: 'created_at',
      updatedAt: false,
      indexes: [
        { fields: ['tenant_id', 'created_at'] },
        { fields: ['actor_id', 'created_at'] },
        { fields: ['action', 'created_at'] },
        { fields: ['entity_type', 'entity_id'] },
        { fields: ['created_at'] },
        { fields: ['request_id'] },
      ],
    }
  );

  return AuditLog;
};
