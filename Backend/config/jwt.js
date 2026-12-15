const WEAK_JWT_SECRETS = new Set([
  'your_jwt_secret_key_here',
  'rajalakshmy_crm_secret_key_2026',
  'rajalakshmy_associates_crm_secure_jwt_token_2026',
  'secret',
  'changeme'
]);

const getJwtSecret = () => {
  const secret = String(process.env.JWT_SECRET || '').trim();
  if (!secret || secret.length < 32 || WEAK_JWT_SECRETS.has(secret)) {
    throw new Error(
      'JWT_SECRET must be set in Backend/.env to a strong random secret (at least 32 characters, not a placeholder/default).'
    );
  }
  return secret;
};

module.exports = { getJwtSecret };
