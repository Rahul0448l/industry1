/**
 * EdVyro Careers - Responsive Internship Board
 * Backend Server built with pure Node.js (strictly built-in `http` module, NO Express).
 * Beginner-friendly, well-commented, and secure.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

// Configuration: Default port 3000, customizable via PORT environment variable
const PORT = parseInt(process.env.PORT, 10) || 3000;
const HOST = '0.0.0.0';

// Paths to directories
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_FILE = path.join(__dirname, 'data', 'internships.json');

// MIME types lookup table for serving static frontend assets
const MIME_TYPES = {
  '.html': 'text/html; charset=UTF-8',
  '.css': 'text/css; charset=UTF-8',
  '.js': 'application/javascript; charset=UTF-8',
  '.json': 'application/json; charset=UTF-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

// In-memory data stores
let internships = [];
const applications = []; // In-memory store for submitted applications

/**
 * Load seed dataset from data/internships.json on startup
 */
function loadInternshipsData() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    internships = Array.isArray(parsed.internships) ? parsed.internships : [];
    console.log(`[INIT] Successfully loaded ${internships.length} internships from ${DATA_FILE}`);
  } catch (err) {
    console.error('[ERROR] Failed to load internships data file:', err.message);
    internships = [];
  }
}

/**
 * Standard API response envelope helper
 * Every JSON API response adheres strictly to this contract.
 */
function sendJson(res, statusCode, { status, data = null, pagination = null, message = '' }) {
  const payload = JSON.stringify({
    status,
    data,
    pagination,
    message
  });

  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=UTF-8',
    'X-Content-Type-Options': 'nosniff',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(payload);
}

/**
 * Minimal, privacy-preserving logger
 * RULE: Logs must NEVER contain passwords, tokens, or applicant details.
 * Log ONLY HTTP method, request path, and resulting status code.
 */
function logRequest(method, pathname, statusCode) {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] ${method} ${pathname} -> ${statusCode}`);
}

/**
 * Helper to safely parse JSON request body with maximum size guard (1 MB)
 */
function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    const MAX_SIZE = 1e6; // ~1 MB guard to protect server memory

    req.on('data', chunk => {
      body += chunk;
      if (body.length > MAX_SIZE) {
        reject(new Error('Payload too large. Maximum 1 MB allowed.'));
        req.destroy();
      }
    });

    req.on('end', () => {
      if (!body.trim()) {
        return resolve({});
      }
      try {
        const parsed = JSON.parse(body);
        resolve(parsed);
      } catch (err) {
        reject(new Error('Invalid JSON format in request body.'));
      }
    });

    req.on('error', err => reject(err));
  });
}

/**
 * Server-side application validation helper
 */
function validateApplication(data) {
  const errors = [];

  // 1. Internship ID validation
  if (!data.internshipId || typeof data.internshipId !== 'string') {
    errors.push('Internship ID is required.');
  } else {
    const exists = internships.some(i => i.id.toUpperCase() === data.internshipId.trim().toUpperCase());
    if (!exists) {
      errors.push(`Internship with ID "${data.internshipId}" does not exist.`);
    }
  }

  // 2. Full Name validation (required, non-blank, minimum 2 characters)
  if (!data.fullName || typeof data.fullName !== 'string' || data.fullName.trim().length < 2) {
    errors.push('Full name is required (minimum 2 characters).');
  }

  // 3. Email validation (required, valid email pattern)
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!data.email || typeof data.email !== 'string' || !emailRegex.test(data.email.trim())) {
    errors.push('A valid email address is required (e.g., student@university.edu).');
  }

  // 4. Portfolio / GitHub URL (optional, but strictly safe protocol http/https if provided)
  if (data.portfolioUrl && typeof data.portfolioUrl === 'string' && data.portfolioUrl.trim() !== '') {
    const trimmedUrl = data.portfolioUrl.trim();
    try {
      const parsedUrl = new URL(trimmedUrl);
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        errors.push('Portfolio URL must use http:// or https:// (unsafe schemes like javascript: are prohibited).');
      }
    } catch (_) {
      errors.push('Portfolio URL must be a valid, well-formed URL (e.g., https://github.com/username).');
    }
  }

  // 5. Why You statement (required, minimum 10 characters)
  if (!data.whyYou || typeof data.whyYou !== 'string' || data.whyYou.trim().length < 10) {
    errors.push('Please provide a "Why You" statement of at least 10 characters.');
  }

  return errors;
}

/**
 * Static file server handler
 */
function serveStaticFile(req, res, pathname) {
  // Normalize path and prevent directory traversal
  let safePath = path.normalize(pathname).replace(/^(\.\.[\/\\])+/, '');
  if (safePath === '/' || safePath === '\\') {
    safePath = '/index.html';
  }

  const filePath = path.join(PUBLIC_DIR, safePath);

  // Verify the resolved file is inside the public folder
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=UTF-8' });
    res.end('403 Forbidden');
    logRequest(req.method, pathname, 403);
    return;
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      // 404 Not Found for static assets
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=UTF-8' });
      res.end('404 Not Found');
      logRequest(req.method, pathname, 404);
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stats.size,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache' // Convenient for local development
    });

    const stream = fs.createReadStream(filePath);
    stream.pipe(res);
    logRequest(req.method, pathname, 200);
  });
}

/**
 * Main HTTP Request Dispatcher
 */
const server = http.createServer(async (req, res) => {
  const host = req.headers.host || 'localhost';
  const reqUrl = new URL(req.url, `http://${host}`);
  const pathname = reqUrl.pathname;
  const method = req.method;

  // Handle CORS preflight requests
  if (method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    res.end();
    return;
  }

  // =========================================================================
  // API ROUTE 1: GET /api/internships (List with search, filters, pagination)
  // =========================================================================
  if (method === 'GET' && pathname === '/api/internships') {
    const search = (reqUrl.searchParams.get('search') || '').trim().toLowerCase();
    const domain = (reqUrl.searchParams.get('domain') || '').trim().toLowerCase();
    const mode = (reqUrl.searchParams.get('mode') || '').trim().toLowerCase();
    const page = Math.max(1, parseInt(reqUrl.searchParams.get('page'), 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(reqUrl.searchParams.get('limit'), 10) || 6));

    let filtered = [...internships];

    // Search filter (matches title, domain, or skills)
    if (search) {
      filtered = filtered.filter(item => {
        const titleMatch = item.title.toLowerCase().includes(search);
        const domainMatch = item.domain.toLowerCase().includes(search);
        const skillsMatch = Array.isArray(item.skills) && item.skills.some(s => s.toLowerCase().includes(search));
        const locationMatch = (item.location || '').toLowerCase().includes(search);
        return titleMatch || domainMatch || skillsMatch || locationMatch;
      });
    }

    // Domain filter
    if (domain && domain !== 'all') {
      filtered = filtered.filter(item => item.domain.toLowerCase() === domain);
    }

    // Work Mode filter (Remote, Hybrid, On-site)
    if (mode && mode !== 'all') {
      filtered = filtered.filter(item => item.mode.toLowerCase() === mode);
    }

    // Pagination calculations
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const currentPage = Math.min(page, totalPages);
    const startIndex = (currentPage - 1) * limit;
    const paginatedItems = filtered.slice(startIndex, startIndex + limit);

    sendJson(res, 200, {
      status: 'success',
      data: paginatedItems,
      pagination: {
        page: currentPage,
        limit,
        total,
        totalPages
      },
      message: 'Internships retrieved successfully.'
    });

    logRequest(method, pathname, 200);
    return;
  }

  // =========================================================================
  // API ROUTE 2: GET /api/internships/:id (Single internship details)
  // =========================================================================
  if (method === 'GET' && pathname.startsWith('/api/internships/')) {
    const id = pathname.replace('/api/internships/', '').trim().toUpperCase();
    const found = internships.find(i => i.id.toUpperCase() === id);

    if (!found) {
      sendJson(res, 404, {
        status: 'error',
        data: null,
        pagination: null,
        message: `Internship with ID "${id}" was not found.`
      });
      logRequest(method, pathname, 404);
      return;
    }

    sendJson(res, 200, {
      status: 'success',
      data: found,
      pagination: null,
      message: 'Internship details retrieved successfully.'
    });
    logRequest(method, pathname, 200);
    return;
  }

  // =========================================================================
  // API ROUTE 3: POST /api/applications (Submit candidate application)
  // =========================================================================
  if (method === 'POST' && pathname === '/api/applications') {
    try {
      const data = await parseJsonBody(req);

      // 1. Server-side validation
      const validationErrors = validateApplication(data);
      if (validationErrors.length > 0) {
        sendJson(res, 400, {
          status: 'error',
          data: null,
          pagination: null,
          message: validationErrors.join(' ')
        });
        logRequest(method, pathname, 400);
        return;
      }

      // 2. Duplicate Application Check (Reject if same email + same internshipId)
      const normalizedEmail = data.email.trim().toLowerCase();
      const normalizedInternshipId = data.internshipId.trim().toUpperCase();

      const isDuplicate = applications.some(app =>
        app.email.toLowerCase() === normalizedEmail &&
        app.internshipId.toUpperCase() === normalizedInternshipId
      );

      if (isDuplicate) {
        sendJson(res, 409, {
          status: 'error',
          data: null,
          pagination: null,
          message: 'Duplicate application: You have already applied for this internship position.'
        });
        logRequest(method, pathname, 409);
        return;
      }

      // 3. Save new application
      const newApplication = {
        applicationId: `APP-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`,
        internshipId: normalizedInternshipId,
        fullName: data.fullName.trim(),
        email: normalizedEmail,
        portfolioUrl: (data.portfolioUrl || '').trim(),
        whyYou: data.whyYou.trim(),
        appliedAt: new Date().toISOString()
      };

      applications.push(newApplication);

      sendJson(res, 201, {
        status: 'success',
        data: {
          applicationId: newApplication.applicationId,
          internshipId: newApplication.internshipId,
          appliedAt: newApplication.appliedAt
        },
        pagination: null,
        message: 'Application submitted successfully! Our talent team will review your profile.'
      });

      logRequest(method, pathname, 201);
      return;
    } catch (err) {
      sendJson(res, 400, {
        status: 'error',
        data: null,
        pagination: null,
        message: err.message || 'Malformed request body.'
      });
      logRequest(method, pathname, 400);
      return;
    }
  }

  // =========================================================================
  // Static Frontend File Serving (public/ directory)
  // =========================================================================
  if (method === 'GET' || method === 'HEAD') {
    serveStaticFile(req, res, pathname);
    return;
  }

  // Method not allowed
  res.writeHead(405, { 'Content-Type': 'text/plain; charset=UTF-8' });
  res.end('405 Method Not Allowed');
  logRequest(method, pathname, 405);
});

// Export server and helper methods for automated testing
module.exports = {
  server,
  internships,
  applications,
  validateApplication,
  loadInternshipsData
};

// Start listening if run directly via `node server.js`
if (require.main === module) {
  loadInternshipsData();
  server.listen(PORT, HOST, () => {
    console.log(`====================================================`);
    console.log(`  EdVyro Careers Internship Board Server Running!   `);
    console.log(`  URL: http://localhost:${PORT}                     `);
    console.log(`  Environment: ${process.env.NODE_ENV || 'development'} `);
    console.log(`====================================================`);
  });
}
