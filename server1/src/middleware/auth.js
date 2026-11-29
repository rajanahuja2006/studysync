const jwt = require('jsonwebtoken');

/**
 * Middleware: verifyToken
 * Checks the Authorization header for a valid JWT.
 * If valid, attaches the decoded payload to req.user.
 * Every protected route uses this middleware.
 */
const verifyToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];

  // Header must be: "Bearer <token>"
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided' });
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded; // { id, username, email, iat, exp }
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Token expired' });
    }
    return res.status(403).json({ error: 'Invalid token' });
  }
};

module.exports = { verifyToken };
