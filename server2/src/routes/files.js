const express = require('express');
const multer = require('multer');
const path = require('path');
const pool = require('../config/database');
const { verifyToken } = require('../middleware/auth');

const router = express.Router({ mergeParams: true });
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const allowedTypes = new Map([
  ['.pdf', 'application/pdf'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.png', 'image/png'],
  ['.webp', 'image/webp'],
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: 1, fields: 1, fieldSize: 160 },
  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    if (allowedTypes.get(extension) !== file.mimetype) {
      const error = new Error('Choose a PDF, JPEG, PNG, or WebP file.');
      error.code = 'FILE_TYPE';
      callback(error);
      return;
    }
    callback(null, true);
  },
});

let filesTableReady;
function ensureFilesTable() {
  if (!filesTableReady) {
    filesTableReady = pool.query(`
      CREATE TABLE IF NOT EXISTS room_files (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        original_name VARCHAR(255) NOT NULL,
        content_type VARCHAR(100) NOT NULL,
        note VARCHAR(160),
        file_data BYTEA NOT NULL,
        size_bytes INTEGER NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `).catch((error) => {
      filesTableReady = null;
      throw error;
    });
  }
  return filesTableReady;
}

function hasValidSignature(file) {
  const data = file.buffer;
  switch (file.mimetype) {
    case 'application/pdf':
      return data.subarray(0, 5).toString('ascii') === '%PDF-';
    case 'image/jpeg':
      return data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
    case 'image/png':
      return data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case 'image/webp':
      return data.subarray(0, 4).toString('ascii') === 'RIFF' &&
        data.subarray(8, 12).toString('ascii') === 'WEBP';
    default:
      return false;
  }
}

router.use(verifyToken);

router.use(async (req, res, next) => {
  try {
    await ensureFilesTable();
    const membership = await pool.query(
      'SELECT 1 FROM room_members WHERE room_id = $1 AND user_id = $2',
      [req.params.roomId, req.user.id]
    );
    if (membership.rows.length === 0) {
      return res.status(403).json({ error: 'Join this study room to access its shared files' });
    }
    return next();
  } catch (error) {
    console.error('[Files] Room access check error:', error);
    return res.status(500).json({ error: 'Could not verify room access' });
  }
});

router.get('/', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT f.id, f.original_name, f.content_type, f.note, f.size_bytes,
             f.created_at, u.username AS uploaded_by
      FROM room_files f
      JOIN users u ON u.id = f.user_id
      WHERE f.room_id = $1
      ORDER BY f.created_at DESC
    `, [req.params.roomId]);
    return res.status(200).json({ files: result.rows });
  } catch (error) {
    console.error('[Files] List error:', error);
    return res.status(500).json({ error: 'Could not load shared files' });
  }
});

router.post('/', (req, res, next) => {
  upload.single('file')(req, res, (error) => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'Files must be 10 MB or smaller' });
    }
    if (error.code === 'FILE_TYPE') {
      return res.status(400).json({ error: error.message });
    }
    if (error instanceof multer.MulterError) {
      return res.status(400).json({ error: 'Upload one supported file at a time' });
    }
    console.error('[Files] Upload parsing error:', error);
    return res.status(500).json({ error: 'Could not process this upload' });
  });
}, async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Choose a PDF or photo to share' });
  }
  if (!hasValidSignature(req.file)) {
    return res.status(400).json({ error: 'This file does not match its PDF or image type' });
  }

  const originalName = path.basename(req.file.originalname.replace(/\\/g, '/')).slice(0, 255);
  const note = typeof req.body.note === 'string' ? req.body.note.trim().slice(0, 160) : '';

  try {
    const result = await pool.query(`
      INSERT INTO room_files
        (room_id, user_id, original_name, content_type, note, file_data, size_bytes)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING id, original_name, content_type, note, size_bytes, created_at
    `, [
      req.params.roomId,
      req.user.id,
      originalName,
      req.file.mimetype,
      note || null,
      req.file.buffer,
      req.file.size,
    ]);
    return res.status(201).json({ file: { ...result.rows[0], uploaded_by: req.user.username } });
  } catch (error) {
    console.error('[Files] Save error:', error);
    return res.status(500).json({ error: 'Could not save this shared file' });
  }
});

router.get('/:fileId', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT original_name, content_type, file_data
      FROM room_files
      WHERE id = $1 AND room_id = $2
    `, [req.params.fileId, req.params.roomId]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Shared file not found' });
    }
    const file = result.rows[0];
    res.set('X-Content-Type-Options', 'nosniff');
    res.type(file.content_type);
    res.attachment(file.original_name);
    return res.send(file.file_data);
  } catch (error) {
    console.error('[Files] Download error:', error);
    return res.status(500).json({ error: 'Could not download this shared file' });
  }
});

module.exports = router;
