const { DataTypes } = require('sequelize');

module.exports = (sequelize) => {
  const User = sequelize.define('User', {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    tenantId: {
      type: DataTypes.UUID,
      allowNull: true,   // NULL разрешён ТОЛЬКО для role='platform_admin'
      // field по умолчанию = 'tenantId' — совпадает с колонкой в миграции
    },
    username: {
      type: DataTypes.STRING,
      allowNull: true,   // теперь может быть null (если регистрируются только по email)
      unique: true,
      validate: {
        len: [3, 50],
      },
    },
    email: {
      type: DataTypes.STRING,
      allowNull: true,
      unique: true,      // глобально уникален (по решению)
      validate: { isEmail: true },
    },
    passwordHash: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    name: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    phone: {
      type: DataTypes.STRING,
      allowNull: true,
    },
    role: {
      type: DataTypes.ENUM('admin', 'teacher', 'parent', 'platform_admin'),
      allowNull: false,
      defaultValue: 'parent',
    },
    hiddenChats: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    hasConsented: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    twoFactorEnabled: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    twoFactorSecret: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    twoFactorRecoveryCodes: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: [],
    },
    twoFactorConfirmedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    twoFactorLastUsedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  }, {
    timestamps: true,
    hooks: {
      beforeCreate: (user) => {
        if (user.email) user.email = user.email.toLowerCase().trim();
        if (user.username) user.username = user.username.toLowerCase().trim();
      },
      beforeUpdate: (user) => {
        if (user.changed('email') && user.email) {
          user.email = user.email.toLowerCase().trim();
        }
        if (user.changed('username') && user.username) {
          user.username = user.username.toLowerCase().trim();
        }
      },
    },
  });

  // Никогда не отдаём секрет TOTP и хеши кодов восстановления наружу.
  User.prototype.toJSON = function toJSON() {
    // plain: true обязателен — иначе включённые группы/дети остаются
    // Sequelize-моделями и дают цикл при сборке карточки учителя.
    const values = this.get({ plain: true });
    delete values.passwordHash;
    delete values.twoFactorSecret;
    delete values.twoFactorRecoveryCodes;
    return values;
  };

  return User;
};