const { verifyToken } = require('../utils/jwt');

// Verifies the bearer token and attaches { id, role, name, email } to
// req.user. Every route below this in the chain can trust req.user — this
// is the one and only place a token is checked.
function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ error: 'Missing or malformed Authorization header.' });
  }
  try {
    req.user = verifyToken(token);
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token.' });
  }
}

// Role check. This is the server-side half of "the difference must be
// enforced on the server, not just hidden in the interface" — the frontend
// also hides buttons a technician shouldn't see, but hiding a button is a
// UX nicety, not security. This middleware is the actual enforcement.
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: `This action requires role: ${roles.join(' or ')}.` });
    }
    next();
  };
}

module.exports = { requireAuth, requireRole };
