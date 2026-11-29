require('dotenv').config();
const http    = require('http');
const https   = require('https');
const fs      = require('fs');
const os      = require('os');
const express = require('express');
const cors    = require('cors');
const path    = require('path');

const authRoutes        = require('./routes/auth');
const roomRoutes        = require('./routes/rooms');
const roomFileRoutes    = require('./routes/files');
const leaderboardRoutes = require('./routes/leaderboard');
const focusRoutes       = require('./routes/focus');
const { initSocket }    = require('./socket/socketHandler');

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

const app    = express();
const server = http.createServer(app);

const PORT       = process.env.PORT       || 3002;
const HTTPS_PORT = process.env.HTTPS_PORT || 3444;
const SERVER_ID  = process.env.SERVER_ID  || 'server2';

app.use(cors({
  origin: true,
  credentials: true,
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.resolve(__dirname, '../../frontend')));

app.use((req, _res, next) => {
  console.log(`[${SERVER_ID}] ${req.method} ${req.path}`);
  next();
});

app.use('/api/auth',        authRoutes);
app.use('/api/rooms/:roomId/files', roomFileRoutes);
app.use('/api/rooms',       roomRoutes);
app.use('/api/leaderboard', leaderboardRoutes);
app.use('/api/focus',       focusRoutes);

app.get('/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    server: SERVER_ID,
    timestamp: new Date().toISOString(),
  });
});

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

app.use((_req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

const io = initSocket(server);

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

server.listen(PORT, '0.0.0.0', () => {
  const localIp = getLocalIp();
  console.log(`\n🚀 StudySync ${SERVER_ID} is live!`);
  console.log(`   💻 Local HTTP:    http://localhost:${PORT}`);
  console.log(`   📱 Network HTTP:  http://${localIp}:${PORT}`);
  if (httpsServer) {
    httpsServer.listen(HTTPS_PORT, '0.0.0.0', () => {
      console.log(`   🔒 Local HTTPS:   https://localhost:${HTTPS_PORT}`);
      console.log(`   📱 Phone / Other: https://${localIp}:${HTTPS_PORT} (Camera & mic enabled)`);
    });
  }
});

module.exports = { app, server, httpsServer };
