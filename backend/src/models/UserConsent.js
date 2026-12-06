const { DataTypes } = require('sequelize');

module.exports = (sequelize) => {
  const UserConsent = sequelize.define('UserConsent', {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    userId: {
      type: DataTypes.UUID,
      allowNull: false,
      references: { model: 'Users', key: 'id' },
    },
    tenantId: {
      type: DataTypes.UUID,
      allowNull: false,
      references: { model: 'tenants', key: 'id' },
    },
    consentVersion: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: '1.0',
    },
    ipAddress: {
      type: DataTypes.STRING(45),
      allowNull: true,
    },
    userAgent: {
      type: DataTypes.STRING(512),
      allowNull: true,
    },
    agreedToPush: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
  }, {
    tableName: 'UserConsents',
    timestamps: true,
    indexes: [
      { fields: ['userId'], name: 'user_consents_user_id_idx' },
      { fields: ['tenantId'], name: 'user_consents_tenant_id_idx' },
      { fields: ['createdAt'], name: 'user_consents_created_at_idx' },
      { fields: ['tenantId', 'createdAt'], name: 'user_consents_tenant_created_idx' },
    ],
  });

  return UserConsent;
};
