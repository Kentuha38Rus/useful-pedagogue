const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const QRCode = require('qrcode');
const authService = require('../services/authService');
const twoFactorService = require('../services/twoFactorService');
const redis = require('../config/redis');
const { refreshSecret, algorithm } = require('../config/jwt');
const { Tenant, User, UserConsent } = require('../models');

const PRIVILEGED_ROLES = ['admin', 'platform_admin'];

const isPrivileged = (role) => PRIVILEGED_ROLES.includes(role);

const publicUser = (user) => ({
  id: user.id,
  username: user.username,
  email: user.email,
  name: user.name,
  role: user.role,
  tenantId: user.tenantId,
  tenantSlug: user.tenant ? user.tenant.slug : null,
  tenantName: user.tenant ? user.tenant.name : null,
  isPlatformAdmin: user.role === 'platform_admin',
  hasConsented: Boolean(user.hasConsented),
  twoFactorEnabled: Boolean(user.twoFactorEnabled),
});

const issueSession = (res, user) => {
  const tokens = authService.generateTokens(user);
  setRefreshTokenCookie(res, tokens.refreshToken);
  return { accessToken: tokens.accessToken, user: publicUser(user) };
};

const challengeError = (res, message = 'Сессия подтверждения истекла. Войдите заново.') =>
  res.status(401).json({ success: false, message });

const setRefreshTokenCookie = (res, refreshToken) => {
  res.cookie('refreshToken', refreshToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 7 * 24 * 60 * 60 * 1000 // 7 дней
  });
};

exports.register = async (req, res, next) => {
  try {
    const user = await authService.register(req.body);
    const tenant = await Tenant.findByPk(user.tenantId, { attributes: ['id', 'slug', 'name'] });
    res.status(201).json({
      success: true,
      user: {
        id: user.id, username: user.username, email: user.email, name: user.name,
        role: user.role, tenantId: user.tenantId,
        tenantSlug: tenant ? tenant.slug : null, tenantName: tenant ? tenant.name : null,
        hasConsented: Boolean(user.hasConsented),
      },
    });
  } catch (error) { next(error); }
};

exports.login = async (req, res, next) => {
  try {
    const identifier = req.body.identifier || req.body.email || req.body.username;
    const { password } = req.body;
    const client = req.body.client === 'admin-panel' ? 'admin-panel' : 'pwa';

    if (!identifier || !password) {
      return res.status(400).json({ success: false, message: 'Identifier and password are required' });
    }

    const { user } = await authService.login(identifier, password);

    // Админ Центра не должен обходить 2FA через PWA — только админ-панель.
    if (user.role === 'admin' && client !== 'admin-panel') {
      return res.status(403).json({
        success: false,
        code: 'USE_ADMIN_PANEL',
        message: 'Вход администратора разрешён только через админ-панель.',
      });
    }

    if (isPrivileged(user.role)) {
      if (!twoFactorService.isEncryptionConfigured()) {
        return res.status(503).json({
          success: false,
          code: 'TWO_FACTOR_NOT_CONFIGURED',
          message: '2FA не настроена на сервере. Обратитесь к владельцу платформы.',
        });
      }

      const mode = user.twoFactorEnabled ? 'verify' : 'setup';
      const challengeToken = await twoFactorService.createChallenge({
        userId: user.id,
        tenantId: user.tenantId,
        role: user.role,
        mode,
        client,
      });

      return res.json({
        success: true,
        requires2FA: true,
        mode,
        challengeToken,
        user: publicUser(user),
      });
    }

    res.json({ success: true, ...issueSession(res, user) });
  } catch (error) { next(error); }
};

exports.refresh = async (req, res, next) => {
  try {
    // Берем токен из cookie, либо из body (для обратной совместимости)
    const refreshToken = req.cookies?.refreshToken || req.body.refreshToken;
    
    // authService.refreshAccessToken теперь возвращает ОБА токена
    const newTokens = await authService.refreshAccessToken(refreshToken);
    
    // Обновляем cookie с новым refreshToken
    setRefreshTokenCookie(res, newTokens.refreshToken);
    
    res.json({ success: true, accessToken: newTokens.accessToken });
  } catch (error) { next(error); }
};

exports.logout = async (req, res, next) => {
  try {
    const refreshToken = req.cookies?.refreshToken || req.body?.refreshToken;

    if (refreshToken) {
      try {
        const decoded = jwt.verify(refreshToken, refreshSecret, { algorithms: [algorithm] });
        const ttl = Math.max(0, (decoded.exp || 0) - Math.floor(Date.now() / 1000));
        if (ttl > 0 && decoded.jti) {
          await redis.set(`bl:${decoded.jti}`, '1', { EX: ttl });
        }
      } catch (_) {}
    }

    res.clearCookie('refreshToken');
    res.json({ success: true, message: 'Logged out successfully' });
  } catch (error) { next(error); }
};

// POST /api/auth/consent
// Фиксирует электронное согласие пользователя и его выбор по push.
exports.consent = async (req, res, next) => {
  try {
    const user = req.user;

    if (!user?.tenantId) {
      return res.status(400).json({
        success: false,
        message: 'Consent is available only inside a tenant',
      });
    }

    const agreedToPush =
      req.body?.agreedToPush === true || req.body?.agreedToPush === 'true';

    const forwarded = req.headers['x-forwarded-for'];
    const ipAddress = String(
      (Array.isArray(forwarded) ? forwarded[0] : forwarded) || req.ip || ''
    )
      .split(',')[0]
      .trim()
      .slice(0, 45);

    const userAgent = String(req.headers['user-agent'] || '').slice(0, 512);

    const consentVersion = process.env.CONSENT_VERSION || '1.0';

    const latest = await UserConsent.findOne({
      where: { userId: user.id, tenantId: user.tenantId },
      order: [['createdAt', 'DESC']],
    });

    // Одинаковое решение не создаёт новую запись: иначе окно согласия
    // и переключатель push пишут два «Да» подряд.
    if (
      latest &&
      latest.consentVersion === consentVersion &&
      Boolean(latest.agreedToPush) === agreedToPush
    ) {
      await latest.update({
        ipAddress: ipAddress || null,
        userAgent: userAgent || null,
      });
      await user.update({ hasConsented: true });

      return res.status(200).json({
        success: true,
        hasConsented: true,
        agreedToPush,
        consentId: latest.id,
        duplicate: true,
      });
    }

    const record = await UserConsent.create({
      userId: user.id,
      tenantId: user.tenantId,
      consentVersion,
      ipAddress: ipAddress || null,
      userAgent: userAgent || null,
      agreedToPush,
    });

    await user.update({ hasConsented: true });

    res.status(201).json({
      success: true,
      hasConsented: true,
      agreedToPush,
      consentId: record.id,
    });
  } catch (error) {
    next(error);
  }
};

const challengeUser = async (challenge) => {
  if (!challenge?.userId) return null;
  const user = await User.findByPk(challenge.userId, {
    include: [{ model: Tenant, as: 'tenant', attributes: ['id', 'slug', 'name'], required: false }],
  });
  if (!user || !isPrivileged(user.role)) return null;
  return user;
};

// POST /api/auth/2fa/setup — выдать секрет и QR для Яндекс Ключа.
exports.setupTwoFactor = async (req, res, next) => {
  try {
    const challenge = await twoFactorService.getChallenge(req.body?.challengeToken);
    if (!challenge || challenge.mode !== 'setup') {
      return challengeError(res, 'Настройка 2FA недоступна. Войдите заново.');
    }
    if (!twoFactorService.isEncryptionConfigured()) {
      return res.status(503).json({ success: false, message: '2FA не настроена на сервере.' });
    }

    const user = await challengeUser(challenge);
    if (!user) return challengeError(res);

    const secret = twoFactorService.generateSecret();
    const encrypted = twoFactorService.encryptSecret(secret);
    await twoFactorService.updateChallenge(req.body.challengeToken, {
      ...challenge,
      setupSecret: encrypted,
    });

    const otpauth = twoFactorService.keyUri(
      secret,
      user.email || user.username || user.name
    );
    const qrDataUrl = await QRCode.toDataURL(otpauth, {
      margin: 1,
      width: 280,
      color: { dark: '#1f3a5f', light: '#ffffff' },
    });

    res.json({ success: true, secret, otpauth, qrDataUrl });
  } catch (error) {
    next(error);
  }
};

// POST /api/auth/2fa/enable — подтвердить код и выдать коды восстановления.
exports.enableTwoFactor = async (req, res, next) => {
  try {
    const { challengeToken, code } = req.body || {};
    const challenge = await twoFactorService.getChallenge(challengeToken);
    if (!challenge || challenge.mode !== 'setup' || !challenge.setupSecret) {
      return challengeError(res, 'Сначала получите QR-код для настройки 2FA.');
    }
    if (!(await twoFactorService.checkRateLimit(challenge.userId))) {
      return res.status(429).json({ success: false, message: 'Слишком много попыток. Повторите позже.' });
    }

    const secret = twoFactorService.decryptSecret(challenge.setupSecret);
    if (!twoFactorService.verifyTotp(secret, code)) {
      await twoFactorService.incrementAttempts(challenge.userId);
      return res.status(401).json({ success: false, message: 'Неверный код. Проверьте время на телефоне.' });
    }

    const user = await challengeUser(challenge);
    if (!user) return challengeError(res);

    const recoveryCodes = twoFactorService.generateRecoveryCodes();
    const hashes = await twoFactorService.hashRecoveryCodes(recoveryCodes);

    await user.update({
      twoFactorEnabled: true,
      twoFactorSecret: twoFactorService.encryptSecret(secret),
      twoFactorRecoveryCodes: hashes,
      twoFactorConfirmedAt: new Date(),
      twoFactorLastUsedAt: new Date(),
    });

    await twoFactorService.resetAttempts(user.id);
    await twoFactorService.deleteChallenge(challengeToken);

    res.json({
      success: true,
      recoveryCodes,
      ...issueSession(res, user),
    });
  } catch (error) {
    next(error);
  }
};

// POST /api/auth/2fa/verify — вход по TOTP-коду.
exports.verifyTwoFactor = async (req, res, next) => {
  try {
    const { challengeToken, code } = req.body || {};
    const challenge = await twoFactorService.getChallenge(challengeToken);
    if (!challenge || challenge.mode !== 'verify') {
      return challengeError(res);
    }
    if (!(await twoFactorService.checkRateLimit(challenge.userId))) {
      return res.status(429).json({ success: false, message: 'Слишком много попыток. Повторите позже.' });
    }

    const user = await challengeUser(challenge);
    if (!user || !user.twoFactorEnabled || !user.twoFactorSecret) {
      return challengeError(res);
    }

    const secret = twoFactorService.decryptSecret(user.twoFactorSecret);
    if (!twoFactorService.verifyTotp(secret, code)) {
      await twoFactorService.incrementAttempts(user.id);
      return res.status(401).json({ success: false, message: 'Неверный код. Проверьте время на телефоне.' });
    }

    await twoFactorService.resetAttempts(user.id);
    await user.update({ twoFactorLastUsedAt: new Date() });
    await twoFactorService.deleteChallenge(challengeToken);

    res.json({ success: true, ...issueSession(res, user) });
  } catch (error) {
    next(error);
  }
};

// POST /api/auth/2fa/recovery — вход по одноразовому коду восстановления.
exports.recoveryTwoFactor = async (req, res, next) => {
  try {
    const { challengeToken, code } = req.body || {};
    const challenge = await twoFactorService.getChallenge(challengeToken);
    if (!challenge || challenge.mode !== 'verify') {
      return challengeError(res);
    }
    if (!(await twoFactorService.checkRateLimit(challenge.userId))) {
      return res.status(429).json({ success: false, message: 'Слишком много попыток. Повторите позже.' });
    }

    const user = await challengeUser(challenge);
    if (!user || !user.twoFactorEnabled) {
      return challengeError(res);
    }

    const valid = await twoFactorService.verifyRecoveryCode(user, code);
    if (!valid) {
      await twoFactorService.incrementAttempts(user.id);
      return res.status(401).json({ success: false, message: 'Неверный код восстановления.' });
    }

    await twoFactorService.resetAttempts(user.id);
    await user.update({ twoFactorLastUsedAt: new Date() });
    await twoFactorService.deleteChallenge(challengeToken);

    res.json({ success: true, usedRecoveryCode: true, ...issueSession(res, user) });
  } catch (error) {
    next(error);
  }
};

// GET /api/auth/2fa/status — состояние 2FA для настроек админки.
exports.getTwoFactorStatus = async (req, res, next) => {
  try {
    const user = req.user;
    const left = Array.isArray(user.twoFactorRecoveryCodes)
      ? user.twoFactorRecoveryCodes.length
      : 0;
    res.json({
      enabled: Boolean(user.twoFactorEnabled),
      confirmedAt: user.twoFactorConfirmedAt,
      lastUsedAt: user.twoFactorLastUsedAt,
      recoveryCodesLeft: left,
    });
  } catch (error) {
    next(error);
  }
};

// POST /api/auth/2fa/disable — отключить 2FA (пароль + текущий код).
exports.disableTwoFactor = async (req, res, next) => {
  try {
    const { password, code } = req.body || {};
    const user = req.user;
    if (!user.twoFactorEnabled) {
      return res.status(400).json({ success: false, message: '2FA уже отключена.' });
    }
    const passwordOk = await bcrypt.compare(String(password || ''), user.passwordHash);
    if (!passwordOk) {
      return res.status(401).json({ success: false, message: 'Неверный пароль.' });
    }
    if (!(await twoFactorService.checkRateLimit(user.id))) {
      return res.status(429).json({ success: false, message: 'Слишком много попыток.' });
    }
    const secret = twoFactorService.decryptSecret(user.twoFactorSecret);
    if (!twoFactorService.verifyTotp(secret, code)) {
      await twoFactorService.incrementAttempts(user.id);
      return res.status(401).json({ success: false, message: 'Неверный код.' });
    }

    await user.update({
      twoFactorEnabled: false,
      twoFactorSecret: null,
      twoFactorRecoveryCodes: [],
      twoFactorConfirmedAt: null,
      twoFactorLastUsedAt: null,
    });
    await twoFactorService.resetAttempts(user.id);
    res.json({ success: true, twoFactorEnabled: false });
  } catch (error) {
    next(error);
  }
};

// POST /api/auth/2fa/recovery-codes — перевыпустить коды восстановления.
exports.regenerateRecoveryCodes = async (req, res, next) => {
  try {
    const { password, code } = req.body || {};
    const user = req.user;
    if (!user.twoFactorEnabled) {
      return res.status(400).json({ success: false, message: '2FA не включена.' });
    }
    const passwordOk = await bcrypt.compare(String(password || ''), user.passwordHash);
    if (!passwordOk) {
      return res.status(401).json({ success: false, message: 'Неверный пароль.' });
    }
    if (!(await twoFactorService.checkRateLimit(user.id))) {
      return res.status(429).json({ success: false, message: 'Слишком много попыток.' });
    }
    const secret = twoFactorService.decryptSecret(user.twoFactorSecret);
    if (!twoFactorService.verifyTotp(secret, code)) {
      await twoFactorService.incrementAttempts(user.id);
      return res.status(401).json({ success: false, message: 'Неверный код.' });
    }

    const recoveryCodes = twoFactorService.generateRecoveryCodes();
    const hashes = await twoFactorService.hashRecoveryCodes(recoveryCodes);
    await user.update({ twoFactorRecoveryCodes: hashes });
    await twoFactorService.resetAttempts(user.id);
    res.json({ success: true, recoveryCodes });
  } catch (error) {
    next(error);
  }
};