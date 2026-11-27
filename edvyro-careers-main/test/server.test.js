/**
 * EdVyro Careers - Automated Test Suite
 * Powered by Node.js built-in `node:test` and `node:assert` modules.
 * In-memory request dispatcher ensures 100% offline, cross-platform sandbox reliability.
 */

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

// Import server components and helpers
const {
  server,
  validateApplication,
  loadInternshipsData,
  internships,
  applications
} = require('../server.js');

before(() => {
  // Ensure seed data is loaded into memory
  loadInternshipsData();
});

/**
 * In-memory HTTP dispatcher to test server routes without network socket restrictions
 */
function request(options = {}) {
  const {
    method = 'GET',
    url = '/',
    headers = {},
    body = null
  } = options;

  return new Promise((resolve) => {
    const req = new EventEmitter();
    req.method = method;
    req.url = url;
    req.headers = { host: 'localhost', ...headers };
    req.destroy = () => {};

    let responseStatusCode = 200;
    let responseHeaders = {};
    let responseBody = '';

    const res = new EventEmitter();
    res.writeHead = (statusCode, headers = {}) => {
      responseStatusCode = statusCode;
      responseHeaders = { ...responseHeaders, ...headers };
    };
    res.setHeader = (key, val) => {
      responseHeaders[key.toLowerCase()] = val;
    };
    res.getHeader = (key) => responseHeaders[key.toLowerCase()];
    res.write = (chunk) => {
      responseBody += chunk;
    };
    res.end = (chunk) => {
      if (chunk) responseBody += chunk;
      let json = null;
      try {
        json = JSON.parse(responseBody);
      } catch (_) {}
      resolve({
        status: responseStatusCode,
        headers: responseHeaders,
        text: responseBody,
        body: json
      });
    };

    server.emit('request', req, res);

    // Emit payload data
    if (body !== null) {
      req.emit('data', typeof body === 'string' ? body : JSON.stringify(body));
    }
    req.emit('end');
  });
}

// ===========================================================================
// SECTION 1: Unit Tests for Validation Logic
// ===========================================================================
test('Validation: Rejects missing or blank applicant name', () => {
  const payload = {
    internshipId: 'INT-101',
    fullName: '   ',
    email: 'valid@university.edu',
    whyYou: 'I have extensive hands-on experience with modern JavaScript.'
  };
  const errors = validateApplication(payload);
  assert.ok(errors.some(e => e.includes('Full name is required')));
});

test('Validation: Rejects invalid email formats', () => {
  const invalidEmails = ['plainaddress', '@missingusername.com', 'username@.com', 'user@domain'];
  for (const email of invalidEmails) {
    const payload = {
      internshipId: 'INT-101',
      fullName: 'John Doe',
      email: email,
      whyYou: 'Passionate about frontend development and component libraries.'
    };
    const errors = validateApplication(payload);
    assert.ok(errors.some(e => e.includes('valid email address is required')), `Failed to reject: ${email}`);
  }
});

test('Validation: Rejects unsafe portfolio URLs (e.g. javascript: schemes)', () => {
  const unsafeUrls = ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'file:///etc/passwd'];
  for (const badUrl of unsafeUrls) {
    const payload = {
      internshipId: 'INT-101',
      fullName: 'Aman Verma',
      email: 'aman@college.edu',
      portfolioUrl: badUrl,
      whyYou: 'Excited about contributing to full stack engineering.'
    };
    const errors = validateApplication(payload);
    assert.ok(errors.some(e => e.includes('Portfolio URL must use http:// or https://') || e.includes('valid, well-formed URL')), `Failed to catch unsafe URL: ${badUrl}`);
  }
});

test('Validation: Accepts valid HTTPS and HTTP URLs', () => {
  const validUrls = ['https://github.com/developer', 'http://myportfolio.dev'];
  for (const goodUrl of validUrls) {
    const payload = {
      internshipId: 'INT-101',
      fullName: 'Priya Sharma',
      email: 'priya@college.edu',
      portfolioUrl: goodUrl,
      whyYou: 'Solid background in React and accessible design systems.'
    };
    const errors = validateApplication(payload);
    assert.equal(errors.length, 0, `Unexpected errors for: ${goodUrl}`);
  }
});

test('Validation: Rejects short "Why You" statements (< 10 chars)', () => {
  const payload = {
    internshipId: 'INT-101',
    fullName: 'Sara Khan',
    email: 'sara@college.edu',
    whyYou: 'Too short'
  };
  const errors = validateApplication(payload);
  assert.ok(errors.some(e => e.includes('Why You" statement of at least 10 characters')));
});

test('Validation: Rejects non-existent internship ID', () => {
  const payload = {
    internshipId: 'INT-999-FAKE',
    fullName: 'Sara Khan',
    email: 'sara@college.edu',
    whyYou: 'I have strong software engineering skills and love teamwork.'
  };
  const errors = validateApplication(payload);
  assert.ok(errors.some(e => e.includes('does not exist')));
});

// ===========================================================================
// SECTION 2: API Endpoints & Envelope Structure Tests
// ===========================================================================
test('GET /api/internships: Returns 200 with predictable response envelope', async () => {
  const res = await request({ method: 'GET', url: '/api/internships' });
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'success');
  assert.ok(Array.isArray(res.body.data));
  assert.equal(res.body.data.length, 5);
  assert.deepEqual(res.body.pagination, {
    page: 1,
    limit: 6,
    total: 5,
    totalPages: 1
  });
  assert.ok(typeof res.body.message === 'string');
});

test('GET /api/internships?search=frontend: Matches INT-101', async () => {
  const res = await request({ method: 'GET', url: '/api/internships?search=frontend' });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.length, 1);
  assert.equal(res.body.data[0].id, 'INT-101');
});

test('GET /api/internships?domain=UI/UX: Matches INT-103', async () => {
  const res = await request({ method: 'GET', url: '/api/internships?domain=UI/UX' });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.length, 1);
  assert.equal(res.body.data[0].id, 'INT-103');
});

test('GET /api/internships?mode=Hybrid: Matches INT-102', async () => {
  const res = await request({ method: 'GET', url: '/api/internships?mode=Hybrid' });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.length, 1);
  assert.equal(res.body.data[0].id, 'INT-102');
});

test('GET /api/internships/INT-104: Returns single data analyst internship', async () => {
  const res = await request({ method: 'GET', url: '/api/internships/INT-104' });
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'success');
  assert.equal(res.body.data.id, 'INT-104');
  assert.equal(res.body.data.title, 'Data Analyst Intern');
});

test('GET /api/internships/INT-999: Returns 404 error envelope for invalid ID', async () => {
  const res = await request({ method: 'GET', url: '/api/internships/INT-999' });
  assert.equal(res.status, 404);
  assert.equal(res.body.status, 'error');
  assert.equal(res.body.data, null);
  assert.ok(res.body.message.includes('not found'));
});

// ===========================================================================
// SECTION 3: Application Submission & Duplicate Check Tests
// ===========================================================================
test('POST /api/applications: Rejects malformed payload with 400', async () => {
  const res = await request({
    method: 'POST',
    url: '/api/applications',
    body: { fullName: '' }
  });
  assert.equal(res.status, 400);
  assert.equal(res.body.status, 'error');
});

test('POST /api/applications: Successfully submits valid application (201)', async () => {
  const applicationPayload = {
    internshipId: 'INT-101',
    fullName: 'Candidate One',
    email: 'candidate.one@university.edu',
    portfolioUrl: 'https://github.com/candidate1',
    whyYou: 'Strong background in web development and CSS layouts.'
  };

  const res = await request({
    method: 'POST',
    url: '/api/applications',
    body: applicationPayload
  });

  assert.equal(res.status, 201);
  assert.equal(res.body.status, 'success');
  assert.ok(res.body.data.applicationId.startsWith('APP-'));
  assert.equal(res.body.data.internshipId, 'INT-101');
});

test('POST /api/applications: Rejects duplicate application with same email + ID (409 Conflict)', async () => {
  const duplicatePayload = {
    internshipId: 'INT-101',
    fullName: 'Candidate One Again',
    email: 'candidate.one@university.edu', // Same email and same internshipId
    portfolioUrl: 'https://github.com/candidate1',
    whyYou: 'Trying to submit again for the same role.'
  };

  const res = await request({
    method: 'POST',
    url: '/api/applications',
    body: duplicatePayload
  });

  assert.equal(res.status, 409);
  assert.equal(res.body.status, 'error');
  assert.ok(res.body.message.includes('Duplicate application'));
});

// ===========================================================================
// SECTION 4: Static File Serving (public/ directory)
// ===========================================================================
test('Static Server: GET / returns 200 OK and text/html', async () => {
  const res = await request({ method: 'GET', url: '/' });
  assert.equal(res.status, 200);
  assert.ok(res.headers['Content-Type'].includes('text/html'));
  assert.ok(res.text.includes('EdVyro Careers'));
});

test('Static Server: GET /styles.css returns 200 OK and text/css', async () => {
  const res = await request({ method: 'GET', url: '/styles.css' });
  assert.equal(res.status, 200);
  assert.ok(res.headers['Content-Type'].includes('text/css'));
});

test('Static Server: GET /app.js returns 200 OK and application/javascript', async () => {
  const res = await request({ method: 'GET', url: '/app.js' });
  assert.equal(res.status, 200);
  assert.ok(res.headers['Content-Type'].includes('application/javascript'));
});
