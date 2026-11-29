require('dotenv').config();
const http    = require('http');
const https   = require('https');
const fs      = require('fs');
const os      = require('os');
const express = require('express');
const cors    = require('cors');
const path    = require('path');

// Route imports
const authRoutes        = require('./routes/auth');
const roomRoutes        = require('./routes/rooms');
const roomFileRoutes    = require('./routes/files');
const leaderboardRoutes = require('./routes/leaderboard');
const focusRoutes       = require('./routes/focus');

// Socket.IO + Redis pub/sub handler
const { initSocket } = require('./socket/socketHandler');

// -------------------------------------------------------
// Helper: Get local network IPv4 address
// -------------------------------------------------------
function getLocalIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return 'localhost';
}

// -------------------------------------------------------
// App setup
// -------------------------------------------------------
const app = express();
const server = http.createServer(app);

const PORT       = process.env.PORT       || 3001;
const HTTPS_PORT = process.env.HTTPS_PORT || 3443;
const SERVER_ID  = process.env.SERVER_ID  || 'server1';

// -------------------------------------------------------
// Middleware
// -------------------------------------------------------
app.use(cors({
  origin: true, // Allow requests from any origin (phone IP, localhost, tunnel)
  credentials: true,
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.resolve(__dirname, '../../frontend')));

// Request logger
app.use((req, _res, next) => {
  console.log(`[${SERVER_ID}] ${req.method} ${req.path}`);
  next();
});

// -------------------------------------------------------
// REST API Routes
// -------------------------------------------------------
app.use('/api/auth',        authRoutes);
app.use('/api/rooms/:roomId/files', roomFileRoutes);
app.use('/api/rooms',       roomRoutes);
app.use('/api/leaderboard', leaderboardRoutes);
app.use('/api/focus',       focusRoutes);

// Health check
app.get('/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    server: SERVER_ID,
    timestamp: new Date().toISOString(),
  });
});

// Network info endpoint (frontend can display connection URLs)
app.get('/api/network-info', (_req, res) => {
  const localIp = getLocalIp();
  res.status(200).json({
    localIp,
    httpPort: PORT,
    httpsPort: HTTPS_PORT,
    httpUrl: `http://${localIp}:${PORT}`,
    httpsUrl: `https://${localIp}:${HTTPS_PORT}`,
  });
});

// 404 handler
app.use((_req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

// -------------------------------------------------------
// Start Socket.IO
// -------------------------------------------------------
const io = initSocket(server);

// -------------------------------------------------------
// HTTPS Server Setup (enables camera/mic on other devices)
// -------------------------------------------------------
let httpsServer = null;
const certPath = path.resolve(__dirname, '../../../certs/cert.pem');
const keyPath  = path.resolve(__dirname, '../../../certs/key.pem');
const localCertPath = path.resolve(__dirname, '../../certs/cert.pem');
const localKeyPath  = path.resolve(__dirname, '../../certs/key.pem');

const actualCert = fs.existsSync(localCertPath) ? localCertPath : (fs.existsSync(certPath) ? certPath : null);
const actualKey  = fs.existsSync(localKeyPath)  ? localKeyPath  : (fs.existsSync(keyPath)  ? keyPath  : null);

if (actualCert && actualKey) {
  try {
    httpsServer = https.createServer({
      key: fs.readFileSync(actualKey),
      cert: fs.readFileSync(actualCert),
    }, app);
    io.attach(httpsServer);
  } catch (err) {
    console.warn(`[${SERVER_ID}] Could not initialize HTTPS server:`, err.message);
  }
}

// -------------------------------------------------------
// Start servers
// -------------------------------------------------------
server.listen(PORT, '0.0.0.0', () => {
  const localIp = getLocalIp();
  console.log(`\n🚀 StudySync ${SERVER_ID} is live!`);
  console.log(`   💻 Local HTTP:    http://localhost:${PORT}`);
  console.log(`   📱 Network HTTP:  http://${localIp}:${PORT}`);
  if (httpsServer) {
    httpsServer.listen(HTTPS_PORT, '0.0.0.0', () => {
      console.log(`   🔒 Local HTTPS:   https://localhost:${HTTPS_PORT}`);
      console.log(`   📱 Phone / Other: https://${localIp}:${HTTPS_PORT} (Camera & mic enabled)`);
      console.log(`\n   💡 TIP FOR OTHER DEVICES:`);
      console.log(`   Open https://${localIp}:${HTTPS_PORT} on your phone or tablet.`);
      console.log(`   Tap 'Advanced' -> 'Proceed' once to accept the local SSL cert.\n`);
    });
  }
});

module.exports = { app, server, httpsServer };
