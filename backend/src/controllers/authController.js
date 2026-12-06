const jwt = require('jsonwebtoken');
const authService = require('../services/authService');
const redis = require('../config/redis');
const { refreshSecret, algorithm } = require('../config/jwt');
const { Tenant, UserConsent } = require('../models');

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

    if (!identifier || !password) {
      return res.status(400).json({ success: false, message: 'Identifier and password are required' });
    }

    const { user, tokens } = await authService.login(identifier, password);

    // Ставим refreshToken в httpOnly cookie
    setRefreshTokenCookie(res, tokens.refreshToken);

    res.json({
      success: true,
      user: {
        id: user.id, username: user.username, email: user.email, name: user.name,
        role: user.role, tenantId: user.tenantId,
        tenantSlug: user.tenant ? user.tenant.slug : null, tenantName: user.tenant ? user.tenant.name : null,
        isPlatformAdmin: user.role === 'platform_admin',
        hasConsented: Boolean(user.hasConsented),
      },
      accessToken: tokens.accessToken, // Возвращаем только accessToken
    });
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

    const record = await UserConsent.create({
      userId: user.id,
      tenantId: user.tenantId,
      consentVersion: process.env.CONSENT_VERSION || '1.0',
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