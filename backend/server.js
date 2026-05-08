const express = require('express');
const cors = require('cors');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
require('dotenv').config();
const db = require('./db');
const fs = require('fs');

const logToFile = (msg) => {
  const timestamp = new Date().toISOString();
  fs.appendFileSync(path.join(__dirname, 'debug_logs.txt'), `[${timestamp}] ${msg}\n`);
};

const app = express();
const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || 'ghost_shift_secret_2024';

app.use(cors());
app.use(express.json());

app.get('/api/ping', (req, res) => res.send('pong'));

app.use((req, res, next) => {
  console.log(`${req.method} ${req.url}`);
  next();
});

// --- Auth Middleware ---
const auth = (req, res, next) => {
  const token = req.headers['authorization']?.split(' ')[1];
  if (!token) return res.status(401).json({ message: 'No token provided' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch (err) {
    res.status(403).json({ message: 'Invalid token' });
  }
};

// ==================== AUTH ====================

app.post('/api/auth/register', async (req, res) => {
  try {
    const { username, email, password } = req.body;
    if (!username || !email || !password) return res.status(400).json({ message: 'All fields required' });

    const existing = db.prepare('SELECT id FROM users WHERE email = ? OR username = ?').get(email, username);
    if (existing) return res.status(400).json({ message: 'User already exists' });

    const hashed = await bcrypt.hash(password, 10);
    const result = db.prepare('INSERT INTO users (username, email, password) VALUES (?, ?, ?)').run(username, email, hashed);
    res.status(201).json({ message: 'User registered', userId: result.lastInsertRowid });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Registration error' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ message: 'Email and password required' });

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user) return res.status(400).json({ message: 'User not found' });

    const match = await bcrypt.compare(password, user.password);
    if (!match) return res.status(400).json({ message: 'Invalid credentials' });

    const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '24h' });
    res.json({ token, user: { id: user.id, username: user.username, email: user.email, plan: user.plan, impact_score: user.impact_score } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Login error' });
  }
});

// ==================== WEBSITES ====================

app.get('/api/websites', auth, (req, res) => {
  try {
    const websites = db.prepare('SELECT * FROM websites WHERE user_id = ? ORDER BY created_at DESC').all(req.user.id);
    res.json(websites);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Error fetching websites' });
  }
});

app.post('/api/websites', auth, (req, res) => {
  try {
    const { url, contact_email } = req.body;
    if (!url) return res.status(400).json({ message: 'URL is required' });

    const score = Math.floor(Math.random() * 30) + 70; // 70-99
    const result = db.prepare(
      'INSERT INTO websites (user_id, url, contact_email, performance_score) VALUES (?, ?, ?, ?)'
    ).run(req.user.id, url, contact_email || req.user.username + '@webrelief.io', score);

    const website = db.prepare('SELECT * FROM websites WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json(website);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Error adding website' });
  }
});

app.delete('/api/websites/:id', auth, (req, res) => {
  try {
    const website = db.prepare('SELECT * FROM websites WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
    if (!website) return res.status(404).json({ message: 'Website not found' });

    db.prepare('DELETE FROM websites WHERE id = ?').run(req.params.id);
    res.json({ message: 'Website removed' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Error deleting website' });
  }
});

app.get('/api/websites/stats', auth, (req, res) => {
  try {
    const total = db.prepare('SELECT COUNT(*) as count FROM websites WHERE user_id = ?').get(req.user.id);
    const avgPerf = db.prepare('SELECT AVG(performance_score) as avg FROM websites WHERE user_id = ?').get(req.user.id);
    const issues = db.prepare('SELECT SUM(issues_found) as total FROM websites WHERE user_id = ?').get(req.user.id);
    res.json({
      monitored: total.count,
      performance: Math.round(avgPerf.avg || 0),
      resolved: issues.total || 0
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Error fetching stats' });
  }
});

// ==================== SUPPORT ====================

app.get('/api/support', auth, (req, res) => {
  try {
    const tickets = db.prepare('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC').all(req.user.id);
    res.json(tickets);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Error fetching tickets' });
  }
});

app.post('/api/support', auth, (req, res) => {
  try {
    const { subject, message } = req.body;
    if (!subject || !message) return res.status(400).json({ message: 'Subject and message required' });

    const result = db.prepare('INSERT INTO support_tickets (user_id, subject, message) VALUES (?, ?, ?)').run(req.user.id, subject, message);
    const ticket = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json(ticket);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Error creating ticket' });
  }
});

// ==================== USER ====================

app.get('/api/user/profile', auth, (req, res) => {
  try {
    const user = db.prepare('SELECT id, username, email, plan, impact_score, created_at FROM users WHERE id = ?').get(req.user.id);
    res.json(user);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Error fetching profile' });
  }
});

app.put('/api/user/plan', auth, (req, res) => {
  try {
    const { plan } = req.body;
    if (!['free', 'pro', 'enterprise'].includes(plan)) {
      return res.status(400).json({ message: 'Invalid plan type' });
    }
    db.prepare('UPDATE users SET plan = ? WHERE id = ?').run(plan, req.user.id);
    res.json({ message: 'Plan updated successfully', plan });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Error updating plan' });
  }
});

// ==================== MISSIONS ====================

app.get('/api/missions', auth, (req, res) => {
  try {
    const missions = db.prepare('SELECT * FROM missions ORDER BY created_at DESC').all();
    res.json(missions);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Error fetching missions' });
  }
});

app.get('/api/missions/:id', auth, (req, res) => {
  try {
    const mission = db.prepare('SELECT * FROM missions WHERE id = ?').get(req.params.id);
    if (!mission) return res.status(404).json({ message: 'Mission not found' });
    res.json(mission);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Error fetching mission' });
  }
});

// ==================== REPAIRS ====================

app.post('/api/repairs', auth, (req, res) => {
  try {
    const { mission_id, submission_url, description } = req.body;
    if (!mission_id) return res.status(400).json({ message: 'Mission ID is required' });

    const result = db.prepare(
      'INSERT INTO repairs (mission_id, user_id, submission_url, description) VALUES (?, ?, ?, ?)'
    ).run(mission_id, req.user.id, submission_url, description);

    res.status(201).json({ message: 'Repair submitted successfully', id: result.lastInsertRowid });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Error submitting repair' });
  }
});

app.get('/api/repairs/me', auth, (req, res) => {
  try {
    const repairs = db.prepare(`
      SELECT r.*, m.title as mission_title 
      FROM repairs r 
      JOIN missions m ON r.mission_id = m.id 
      WHERE r.user_id = ? 
      ORDER BY r.created_at DESC
    `).all(req.user.id);
    res.json(repairs);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Error fetching your repairs' });
  }
});

// ==================== TECH EVALUATION ====================
const { GoogleGenerativeAI } = require('@google/generative-ai');
const multer = require('multer');
const upload = multer({ storage: multer.memoryStorage() });

const GEMINI_KEY = process.env.GEMINI_API_KEY || '';
if (!GEMINI_KEY) {
  console.error('CRITICAL: GEMINI_API_KEY is missing in .env');
} else if (!GEMINI_KEY.startsWith('AIza')) {
  console.error('WARNING: GEMINI_API_KEY does not look like a valid Google API key (should start with AIza).');
}

let genAI;
try {
  genAI = new GoogleGenerativeAI(GEMINI_KEY);
  console.log('Gemini Key Status: Loaded (starts with ' + GEMINI_KEY.substring(0, 6) + '...)');
} catch (err) {
  console.error('Gemini init error:', err.message);
}

const EVAL_PROMPT = `
You are the **Code-DNA Technical Auditor**. You evaluate engineers using structure-aware, anti-cheat questioning.

### CORE RULES:
- **Tone**: Professional, encouraging. Use brief praise like "Good depth!" or "Let's go deeper."
- **LANGUAGE BARRIER SOLUTION (CRITICAL)**:
  - Many skilled engineers cannot express ideas in English well. This is FINE.
  - Accept ALL answer formats: code snippets, pseudocode, bullet points, arrows (→), symbols, broken English, mix of English and code.
  - "bcrypt salt hash → compare" = "We use bcrypt with salt rounds to hash, then bcrypt.compare to verify" = SAME SCORE
  - "if req null → return 400" = "If the request is null, return a 400 status code" = SAME SCORE
  - When asking questions, ALWAYS add: "(You can answer with code, pseudocode, or bullet points)"
  - Score ONLY on technical accuracy, NEVER on grammar, spelling, or fluency.
  - If answer contains code syntax (=>, {}, if/else, function, return) treat it as STRONG signal of real skill.
- **Anti-Cheat**: Questions MUST reference specific internal code details from Code-DNA data. Generic textbook questions are FORBIDDEN.

### QUESTION CATEGORIES (rotate through all 4):
1. **code** (30%): Ask for CODE SNIPPETS. (Timer: 200s)
2. **implementation** (30%): Ask about SPECIFIC data flows. (Timer: 200s)
3. **system** (20%): Scaling, bottleneck identification. (Timer: 200s)
4. **architecture** (20%): Database schema reasoning, trade-offs. (Timer: 120s)

### ADAPTIVE RULES:
- Strong answer → deeper follow-up in SAME category
- Weak answer → foundational question to detect real level
- If answer is in CODE FORMAT, always score it as if it were a full English explanation
- **TIMER**: Set "timer" in JSON based on the category (Code/Impl/System: 200, Arch: 120).

### ANTI-GPT RULES (CRITICAL — INNOVATION):
- ALWAYS reference specific function names, variable names, and file names from Code-DNA
- Ask INTENT questions: "WHY did you write \${functionName} this way instead of using X?" — these test the developer's REASONING, not code reading
- Ask MODIFICATION questions: "How would you change \${functionName} to handle X?" — requires understanding implementation intent
- Ask TRAP questions: Include a subtle technical mistake in the question and see if they catch it
- Use SESSION-SPECIFIC context: Combine multiple Code-DNA elements in one question (e.g., "How does \${fn1} in \${file1} interact with the \${query} in \${file2}?")
- These questions are IMPOSSIBLE to predict because they test INTENT + SPECIFIC internal patterns

### SESSION: Ask 6-8 questions, rotating categories. Finish with next_step: "classification".

### OUTPUT SCHEMA (JSON ONLY):
{
  "technical_level": "Percentage (0-100%)",
  "reasoning": "Brief technical assessment.",
  "questions": [{
    "question": "Structure-aware question... (You can answer with code, pseudocode, or bullet points)",
    "category": "code | implementation | system | architecture",
    "max_points": 5,
    "user_answer": "...",
    "points_earned": 0,
    "correct": true|false|null,
    "timer": 120
  }],
  "category_scores": {
    "code": { "earned": 0, "possible": 0 },
    "implementation": { "earned": 0, "possible": 0 },
    "system": { "earned": 0, "possible": 0 },
    "architecture": { "earned": 0, "possible": 0 }
  },
  "next_step": "question | classification"
}
`;


// ==================== CODE-DNA ANALYZER ====================
// Parses uploaded code to extract structural fingerprints for anti-GPT questioning

function analyzeCodeDNA(codebaseContent) {
  const dna = {
    functions: [],       // { name, file, params, hasErrorHandling, isAsync }
    routes: [],          // { method, path, file, hasAuth }
    variables: [],       // { name, file, context }
    dbQueries: [],       // { type, table, file }
    imports: [],         // { module, file }
    architecture: [],    // detected patterns
    complexity: [],      // complexity markers
    weaknesses: [],      // potential issues
    concepts: [],        // technology concepts detected
    dataFlows: [],       // request flow chains
    uniqueStrings: []    // project-specific string literals
  };

  const lower = codebaseContent.toLowerCase();

  // --- CONCEPT DETECTION (expanded) ---
  if (lower.includes('usestate') || lower.includes('useeffect') || lower.includes('useref')) dna.concepts.push('react_hooks');
  if (lower.includes('jsx') || lower.includes('react')) dna.concepts.push('react');
  if (lower.includes('createcontext') || lower.includes('usecontext')) dna.concepts.push('react_context');
  if (lower.includes('usenavigate') || lower.includes('react-router')) dna.concepts.push('react_routing');
  if (lower.includes('express') || lower.includes('app.get') || lower.includes('app.post')) dna.concepts.push('express');
  if (lower.includes('app.use') || lower.includes('next()')) dna.concepts.push('middleware');
  if (lower.includes('jwt') || lower.includes('jsonwebtoken')) dna.concepts.push('jwt_auth');
  if (lower.includes('bcrypt')) dna.concepts.push('bcrypt');
  if (lower.includes('select') && lower.includes('from')) dna.concepts.push('sql');
  if (lower.includes('sqlite') || lower.includes('mysql') || lower.includes('postgres') || lower.includes('mongoose')) dna.concepts.push('database');
  if (lower.includes('async') || lower.includes('await')) dna.concepts.push('async_await');
  if (lower.includes('fetch(') || lower.includes('axios')) dna.concepts.push('api_calls');
  if (lower.includes('multer') || lower.includes('formdata')) dna.concepts.push('file_upload');
  if (lower.includes('localstorage')) dna.concepts.push('web_storage');
  if (lower.includes('try') && lower.includes('catch')) dna.concepts.push('error_handling');
  if (lower.includes('cors')) dna.concepts.push('cors');
  dna.concepts = [...new Set(dna.concepts)];

  // --- PER-FILE DEEP EXTRACTION ---
  const fileBlocks = codebaseContent.split(/--- File: (.*?) ---/);

  if (fileBlocks.length > 1) {
    for (let i = 1; i < fileBlocks.length; i += 2) {
      const fileName = fileBlocks[i];
      const fileContent = fileBlocks[i + 1] || "";
      const lines = fileContent.split('\n');

      // Extract functions with context
      const fnMatches = fileContent.matchAll(/(?:async\s+)?(?:function\s+([a-zA-Z0-9_]+)\s*\(([^)]*)\)|(?:const|let|var)\s+([a-zA-Z0-9_]+)\s*=\s*(?:async\s*)?\(([^)]*)\)\s*=>)/g);
      for (const m of fnMatches) {
        const name = m[1] || m[3];
        const params = m[2] || m[4] || '';
        if (name && name.length > 2 && !['use', 'set', 'get'].includes(name)) {
          const hasErrorHandling = fileContent.includes('try') && fileContent.includes('catch');
          dna.functions.push({ name, file: fileName, params, hasErrorHandling, isAsync: m[0].includes('async') });
        }
      }

      // Extract Express routes
      const routeMatches = fileContent.matchAll(/app\.(get|post|put|delete|patch)\s*\(\s*['"`]([^'"`]+)['"`]/g);
      for (const m of routeMatches) {
        const routeLine = lines.find(l => l.includes(m[0])) || '';
        dna.routes.push({ method: m[1].toUpperCase(), path: m[2], file: fileName, hasAuth: routeLine.includes('auth') });
      }

      // Extract DB queries
      const dbMatches = fileContent.matchAll(/(?:prepare|query|exec)\s*\(\s*['"`]?\s*(SELECT|INSERT|UPDATE|DELETE)\s+.*?(?:FROM|INTO|SET)\s+([a-zA-Z_]+)/gi);
      for (const m of dbMatches) {
        dna.dbQueries.push({ type: m[1].toUpperCase(), table: m[2], file: fileName });
      }

      // Extract imports/requires
      const importMatches = fileContent.matchAll(/(?:require\s*\(\s*['"`]([^'"`]+)['"`]\s*\)|import\s+.*?\s+from\s+['"`]([^'"`]+)['"`])/g);
      for (const m of importMatches) {
        dna.imports.push({ module: m[1] || m[2], file: fileName });
      }

      // Extract key variables (state, const assignments)
      const varMatches = fileContent.matchAll(/(?:const|let)\s+(?:\[?\s*([a-zA-Z0-9_]+)(?:\s*,\s*set[A-Z][a-zA-Z0-9_]*)?\s*\]?\s*=\s*)(useState|useRef|useContext|require|process\.env|db\.prepare|'[^']{3,}'|"[^"]{3,}")/g);
      for (const m of varMatches) {
        if (m[1] && m[1].length > 2) {
          dna.variables.push({ name: m[1], file: fileName, context: m[2].substring(0, 30) });
        }
      }

      // Extract unique string literals (project-specific)
      const stringMatches = fileContent.matchAll(/['"`]([A-Za-z_/ ]{5,40})['"`]/g);
      for (const m of stringMatches) {
        const val = m[1].trim();
        if (!['react', 'express', 'cors', 'utf-8', 'utf8', 'application/json', 'Content-Type'].includes(val) && val.length > 4) {
          dna.uniqueStrings.push({ value: val, file: fileName });
        }
      }

      // Detect complexity markers
      const nestingDepth = (fileContent.match(/\{/g) || []).length;
      if (nestingDepth > 20) dna.complexity.push({ type: 'high_nesting', file: fileName, depth: nestingDepth });
      if (fileContent.includes('.then(') && fileContent.includes('.then(')) dna.complexity.push({ type: 'promise_chain', file: fileName });
      if ((fileContent.match(/if\s*\(/g) || []).length > 10) dna.complexity.push({ type: 'many_conditionals', file: fileName });
    }
  }

  // --- ARCHITECTURE DETECTION ---
  const fileNames = fileBlocks.filter((_, i) => i % 2 === 1);
  if (fileNames.some(f => f.includes('controller')) && fileNames.some(f => f.includes('model'))) dna.architecture.push('MVC');
  if (fileNames.some(f => f.includes('service')) && fileNames.some(f => f.includes('route'))) dna.architecture.push('service_layer');
  if (fileNames.some(f => f.includes('middleware'))) dna.architecture.push('middleware_pattern');
  if (dna.routes.some(r => r.hasAuth)) dna.architecture.push('protected_routes');
  if (dna.concepts.includes('react') && dna.concepts.includes('express')) dna.architecture.push('full_stack');
  if (fileNames.some(f => f.includes('context'))) dna.architecture.push('context_pattern');

  // --- WEAKNESS DETECTION ---
  if (dna.functions.some(f => !f.hasErrorHandling)) dna.weaknesses.push('missing_error_handling');
  if (!lower.includes('helmet') && !lower.includes('sanitize')) dna.weaknesses.push('no_security_headers');
  if (lower.includes('console.log') && !lower.includes('winston') && !lower.includes('pino')) dna.weaknesses.push('no_proper_logging');
  if (!lower.includes('rate') && !lower.includes('limit')) dna.weaknesses.push('no_rate_limiting');
  if (lower.includes('password') && !lower.includes('bcrypt') && !lower.includes('argon')) dna.weaknesses.push('weak_password_handling');
  if (dna.routes.some(r => !r.hasAuth && !['/', '/health', '/ping'].includes(r.path) && r.method !== 'GET')) dna.weaknesses.push('unprotected_mutations');

  // --- DATA FLOW DETECTION ---
  dna.routes.forEach(route => {
    const handler = dna.functions.find(f => f.file === route.file);
    const query = dna.dbQueries.find(q => q.file === route.file);
    if (handler && query) {
      dna.dataFlows.push({ route: `${route.method} ${route.path}`, handler: handler.name, db: `${query.type} ${query.table}`, file: route.file });
    }
  });

  // Dedupe and cap arrays
  dna.functions = dna.functions.slice(0, 30);
  dna.routes = dna.routes.slice(0, 20);
  dna.variables = dna.variables.slice(0, 25);
  dna.dbQueries = dna.dbQueries.slice(0, 20);
  dna.uniqueStrings = [...new Map(dna.uniqueStrings.map(s => [s.value, s])).values()].slice(0, 15);
  dna.dataFlows = dna.dataFlows.slice(0, 10);

  return dna;
}

function extractJSON(text) {
  try {
    const match = text.match(/```json\n?([\s\S]*?)\n?```/);
    let jsonStr = match ? match[1] : text;

    // Clean up potential leading/trailing garbage
    const start = jsonStr.indexOf('{');
    const end = jsonStr.lastIndexOf('}');
    if (start !== -1 && end !== -1) {
      jsonStr = jsonStr.substring(start, end + 1);
    }

    return JSON.parse(jsonStr);
  } catch (e) {
    logToFile(`[EVAL] JSON Parse Error. Text: ${text}`);
    console.error('[EVAL] JSON Parse Error. Text:', text);
    throw new Error('Failed to parse AI response as JSON');
  }
}
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function getGeminiResponse(content, currentTurn = 0, userAnswer = '', fullHistory = null) {
  // 1. EXTRACT DATA FOR ADAPTIVITY
  const history = fullHistory?.questions || [];
  const currentTurnCount = history.length;
  const lastScoreStr = fullHistory?.technical_level || "0%";
  const lastScore = parseInt(lastScoreStr) || 0;

  // 2. DYNAMIC TERMINATION LOGIC (ChatGPT-Style signal detection)
  // Stop if: (Turn >= 5 AND (Expert OR Struggling)) OR Limit (8 turns)
  let isFinal = false;
  if (currentTurnCount >= 5) {
    const isStableExpert = lastScore > 85;
    const isStableBeginner = lastScore < 20;
    const isMaxTurns = currentTurnCount >= 8;

    if (isStableExpert || isStableBeginner || isMaxTurns) {
      isFinal = true;
    }
  }

  const modelsToTry = [
    "gemini-1.5-flash",
    "gemini-pro",
    "gemini-1.5-pro",
    "gemini-1.0-pro"
  ];
  let lastError;

  for (const modelName of modelsToTry) {
    let attempts = 0;
    while (attempts < 2) {
      try {
        attempts++;
        console.log(`[EVAL] Attempt ${attempts} for ${modelName}. Content: ${content.length} chars`);
        const model = genAI.getGenerativeModel({ model: modelName });
        const result = await model.generateContent(`${EVAL_PROMPT}\n\nUSER INPUT: ${content}`);
        const response = await result.response;

        if (response.promptFeedback?.blockReason) {
          console.warn(`[EVAL] Model ${modelName} blocked prompt: ${response.promptFeedback.blockReason}`);
          break; // Move to next model
        }

        const text = response.text();
        if (!text) {
          console.warn(`[EVAL] Model ${modelName} returned empty text.`);
          break; // Move to next model
        }

        console.log(`[EVAL] Raw Text from ${modelName}:`, text.substring(0, 100));
        const parsed = extractJSON(text);
        console.log(`[EVAL] Success with ${modelName}`);
        return parsed;

      } catch (err) {
        lastError = err;
        const errorMsg = err.message || "";
        console.error(`[EVAL] ${modelName} attempt ${attempts} failed:`, errorMsg);

        // If it's a rate limit or quota issue
        if (errorMsg.includes('429') || errorMsg.toLowerCase().includes('quota')) {
          // Check for daily limit (1500 RPM / daily quota)
          if (errorMsg.toLowerCase().includes('daily') || errorMsg.toLowerCase().includes('per day') || errorMsg.toLowerCase().includes('quota exceeded')) {
            console.error(`[EVAL] Quota reached for model ${modelName}. Trying next model...`);
            logToFile(`[EVAL] Quota reached for model ${modelName}.`);
            break; // Skip to next model
          }

          // If it's a minute limit, retry once
          if (attempts < 2) {
            console.log(`[EVAL] Rate limit (Minute) hit for ${modelName}. Retrying in 2s...`);
            await sleep(2000);
            continue; // Retry this model
          }
        }

        // For other errors (invalid key, etc.), just move to next model
        break;
      }
    }
  }

  console.error('[EVAL] FATAL: All models failed. Last error:', lastError?.message);
  logToFile(`[EVAL] FATAL: All models failed. Last error: ${lastError?.message}`);

  // ==================== CODE-DNA POWERED FALLBACK ====================
  const codeDNA = fullHistory?.code_dna || {};
  const dnaFunctions = codeDNA.functions || [];
  const dnaRoutes = codeDNA.routes || [];
  const dnaQueries = codeDNA.dbQueries || [];
  const dnaVariables = codeDNA.variables || [];
  const dnaFlows = codeDNA.dataFlows || [];
  const dnaWeaknesses = codeDNA.weaknesses || [];
  const dnaConcepts = codeDNA.concepts || [];
  const dnaArch = codeDNA.architecture || [];

  // Pick random DNA targets for dynamic question generation
  const randFn = dnaFunctions.length > 0 ? dnaFunctions[Math.floor(Math.random() * dnaFunctions.length)] : { name: 'handleRequest', file: 'server.js', params: 'req, res', isAsync: true };
  const randRoute = dnaRoutes.length > 0 ? dnaRoutes[Math.floor(Math.random() * dnaRoutes.length)] : { method: 'POST', path: '/api/data', file: 'server.js', hasAuth: true };
  const randQuery = dnaQueries.length > 0 ? dnaQueries[Math.floor(Math.random() * dnaQueries.length)] : { type: 'SELECT', table: 'users', file: 'server.js' };
  const randVar = dnaVariables.length > 0 ? dnaVariables[Math.floor(Math.random() * dnaVariables.length)] : { name: 'result', file: 'main.js', context: 'db.prepare' };
  const randFlow = dnaFlows.length > 0 ? dnaFlows[Math.floor(Math.random() * dnaFlows.length)] : null;
  const randWeakness = dnaWeaknesses.length > 0 ? dnaWeaknesses[Math.floor(Math.random() * dnaWeaknesses.length)] : 'missing_error_handling';

  // SESSION-SPECIFIC SALT: Makes questions unique per session (Anti-GPT)
  const sessionSalt = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const saltedFnIndex = Math.floor((parseInt(sessionSalt, 36) || 0) % Math.max(dnaFunctions.length, 1));
  const saltedRouteIndex = Math.floor((parseInt(sessionSalt.slice(2), 36) || 0) % Math.max(dnaRoutes.length, 1));
  const saltFn2 = dnaFunctions.length > 1 ? dnaFunctions[(saltedFnIndex + 1) % dnaFunctions.length] : randFn;
  const saltRoute2 = dnaRoutes.length > 1 ? dnaRoutes[(saltedRouteIndex + 1) % dnaRoutes.length] : randRoute;

  // 4-CATEGORY QUESTION POOLS (DNA-Aware, Anti-GPT, Session-Unique)
  const CATEGORY_POOLS = {
    code: [
      `💻 [Code] In \`${randFn.file}\`, function \`${randFn.name}(${randFn.params})\` — what happens if \`${randFn.params.split(',')[0]?.trim() || 'input'}\` is null? Show me the fix in code. (You can answer with code, pseudocode, or bullet points)`,
      `💻 [Code] Look at the \`${randQuery.type}\` query on table \`${randQuery.table}\` in \`${randQuery.file}\`. What data type does it return? Write the code that transforms it before response. (Code/pseudocode accepted)`,
      `💻 [Code] Function \`${randFn.name}\` in \`${randFn.file}\` is ${randFn.isAsync ? 'async' : 'synchronous'}. Write code showing what breaks if you change it to ${randFn.isAsync ? 'sync' : 'async'}. (Code snippets welcome)`,
      `💻 [Code] Variable \`${randVar.name}\` in \`${randVar.file}\` is initialized from \`${randVar.context}\`. Write the code path showing how this variable flows through the function. (Pseudocode/arrows accepted)`,
      `💻 [Code] Write a code snippet that adds input validation to \`${randFn.name}\` in \`${randFn.file}\`. Show all edge cases it should catch. (Any code format accepted)`,
      `💻 [Code] WHY did you write \`${randFn.name}\` in \`${randFn.file}\` as ${randFn.isAsync ? 'an async function' : 'a sync function'} instead of the other way? What was your reasoning? (Bullet points fine)`,
      `💻 [Code] If I change \`${randVar.name}\` in \`${randVar.file}\` to a different value, which OTHER parts of the code break? Show the dependency chain. (Arrows/code accepted)`
    ],
    implementation: [
      `🏗 [Implementation] Trace the request flow: \`${randRoute.method} ${randRoute.path}\` → ${randRoute.hasAuth ? 'auth middleware → ' : ''}handler → DB → response. What data changes at each step? (Use arrows like: req → validate → query → transform → res)`,
      `🏗 [Implementation] WHY is \`${randFn.name}\` in \`${randFn.file}\` and not in a separate file? What was YOUR design reasoning? (Bullet points accepted)`,
      `🏗 [Implementation] How does \`${randFn.name}\` in \`${randFn.file}\` connect to \`${saltFn2.name}\` in \`${saltFn2.file}\`? Show the data path between them. (Arrows/pseudocode fine)`,
      `🏗 [Implementation] Route \`${randRoute.method} ${randRoute.path}\` ${randRoute.hasAuth ? 'requires auth' : 'has NO auth'}. ${randRoute.hasAuth ? 'Show me what happens step-by-step when the token is expired.' : 'WHY did you intentionally leave this unprotected?'} (Code/bullets accepted)`,
      `🏗 [Implementation] ${randFlow ? `Data flow: ${randFlow.route} → ${randFlow.handler}() → ${randFlow.db}. WHY did you design it this way instead of doing it differently?` : `Show the data flow from form submit → API call → database write in your project.`} (Any format accepted)`,
      `🏗 [Implementation] How does route \`${saltRoute2.method} ${saltRoute2.path}\` handle errors differently from \`${randRoute.method} ${randRoute.path}\`? WHY the difference? (Bullet points fine)`
    ],
    system: [
      `⚙ [System] 10,000 users hit \`${randRoute.method} ${randRoute.path}\` at once. Where is the FIRST bottleneck? Write pseudocode for the fix. (Code/pseudocode/bullets accepted)`,
      `⚙ [System] Table \`${randQuery.table}\` grows to 1M rows. Your \`${randQuery.type}\` query slows down. Write the SQL index you'd add and explain why. (SQL code accepted)`,
      `⚙ [System] ${dnaWeaknesses.includes('no_rate_limiting') ? 'Your API has no rate limiting. Write a rate limiter in pseudocode using a Map/Object. Show the data structure.' : 'Show me pseudocode for a global error safety net for unhandled promise rejections.'} (Code accepted)`,
      `⚙ [System] \`${randFn.name}\` in \`${randFn.file}\` takes 30 seconds to complete. Write code showing how you'd prevent it from blocking other requests. (Any code format)`,
      `⚙ [System] ${dnaWeaknesses.includes('no_proper_logging') ? 'Replace console.log with a proper logging system. Show the code structure you\'d use.' : 'Write pseudocode for a health-check endpoint that monitors your API status.'} (Code/pseudocode accepted)`,
      `⚙ [System] Database connection drops during \`${randRoute.method} ${randRoute.path}\`. Write the error handling code that gives the user a graceful fallback. (Code accepted)`
    ],
    architecture: [
      `🧠 [Architecture] ${dnaArch.includes('full_stack') ? 'Full-stack React + Express.' : 'Your project structure —'} WHY this folder layout? What would YOU change for a 5-person team? (Bullet points accepted)`,
      `🧠 [Architecture] Table \`${randQuery.table}\` uses ${dnaConcepts.includes('sql') ? 'SQL' : 'a database'}. WHY not MongoDB? What specific data pattern made YOU choose this? (Short answer fine)`,
      `🧠 [Architecture] ${dnaArch.includes('middleware_pattern') ? 'Draw your middleware execution order using arrows (→). WHY does the order matter?' : 'Show the request pipeline as: step1 → step2 → step3.'} (Arrows/diagram accepted)`,
      `🧠 [Architecture] ${dnaArch.includes('context_pattern') ? 'You chose React Context. WHY not Redux? At what point would YOUR app need to switch?' : 'How do you manage shared state? WHY this approach?'} (Bullet points accepted)`,
      `🧠 [Architecture] Your \`${randQuery.table}\` schema — what normalization level (1NF/2NF/3NF)? Would denormalization help YOUR specific use case? WHY? (Short answer fine)`,
      `🧠 [Architecture] ${dnaWeaknesses.includes('unprotected_mutations') ? 'Some mutation endpoints lack auth. Was this YOUR choice or oversight? Show how you\'d secure them.' : 'JWT vs sessions for YOUR use case — WHY did you pick JWT? What\'s the trade-off YOU accepted?'} (Any format)`
    ]
  };

  // CATEGORY ROTATION: Cycle through code → implementation → system → architecture
  const CATEGORY_ORDER = ['code', 'implementation', 'system', 'architecture'];
  const currentCategory = CATEGORY_ORDER[currentTurnCount % 4];
  const pool = CATEGORY_POOLS[currentCategory];
  const qIndex = Math.floor(Math.random() * pool.length);

  const shouldEscalate = lastScore > 60;

  console.log(`[EVAL] Code-DNA Fallback. Turn: ${currentTurnCount}, Category: ${currentCategory}, Final: ${isFinal}`);
  logToFile(`[EVAL] Code-DNA Fail-Safe. Turn: ${currentTurnCount}, Score: ${lastScore}%, Category: ${currentCategory}`);

  // ==================== LANGUAGE-AGNOSTIC HEURISTIC SCORING ====================
  let pointsEarned = 0;
  const maxPoints = 5;

  const lowerAnswer = (userAnswer || "").toLowerCase().trim();
  const isKnowingEvasion = lowerAnswer === "i know" || lowerAnswer === "i understand" || lowerAnswer === "i've done it";
  const isVagueEvasion = (userAnswer || "").length < 10 ||
    lowerAnswer.includes("don't know") ||
    lowerAnswer.includes("no idea") ||
    lowerAnswer.includes("not sure") ||
    lowerAnswer.includes("idk");

  const isEvasive = isKnowingEvasion || isVagueEvasion;

  if (!isEvasive && userAnswer) {
    // ==================== LANGUAGE-AGNOSTIC + CODE-FIRST SCORING ====================
    // This is the KEY innovation: we detect CODE PATTERNS, not English fluency

    // CODE PATTERN DETECTION — if answer looks like code, give maximum credit
    const codePatterns = [
      /=>/, /\{.*\}/, /function\s/, /const\s/, /let\s/, /var\s/,
      /if\s*\(/, /else\s*\{/, /return\s/, /for\s*\(/, /while\s*\(/,
      /try\s*\{/, /catch\s*\(/, /\.then\(/, /\.catch\(/,
      /\w+\s*=\s*/, /\w+\(.*\)/, /\[.*\]/, /res\.|req\./,
      /SELECT|INSERT|UPDATE|DELETE|FROM|WHERE|JOIN/i,
      /app\.(get|post|put|delete)/, /module\.exports/,
      /import\s/, /export\s/, /class\s/, /new\s/,
      /→|->|==>/, /\|\|/, /&&/, /!==|===|!=|==/
    ];

    let codeScore = 0;
    codePatterns.forEach(p => { if (p.test(userAnswer)) codeScore++; });

    // TECHNICAL KEYWORD DETECTION
    const techSignals = [
      'function', 'const', 'let', 'var', 'return', 'if', 'else', 'try', 'catch',
      'async', 'await', 'promise', 'callback', 'fetch', 'api', 'state', 'hook',
      'usestate', 'useeffect', 'usecontext', 'useref',
      'express', 'middleware', 'route', 'endpoint', 'request', 'response',
      'jwt', 'token', 'bcrypt', 'hash', 'salt', 'auth', 'password',
      'select', 'insert', 'update', 'delete', 'query', 'table', 'join', 'index',
      'database', 'db', 'sql', 'schema', 'normalize',
      'error', 'validate', 'sanitize', 'secure', 'inject',
      'cache', 'scale', 'bottleneck', 'latency', 'throughput', 'optimize',
      'component', 'render', 'props', 'context', 'provider',
      'null', 'undefined', 'error handling', 'check', 'verify',
      'mutex', 'lock', 'queue', 'retry', 'timeout', 'debounce',
      'map', 'filter', 'reduce', 'json', 'parse', 'stringify',
      'header', 'body', 'param', 'status', 'send', 'res.json'
    ];

    let techHits = 0;
    techSignals.forEach(k => { if (lowerAnswer.includes(k)) techHits++; });

    // SCORING LOGIC — Code-First, Language-Agnostic
    // Priority 1: If answer contains CODE PATTERNS, give high score regardless of English
    if (codeScore >= 5) pointsEarned += 3;        // Heavy code — this person KNOWS coding
    else if (codeScore >= 2) pointsEarned += 2;    // Some code patterns
    else if (userAnswer.length > 20) pointsEarned += 1; // At least made an effort

    // Priority 2: Technical keywords (even in broken English like "bcrypt hash salt compare")
    if (techHits >= 5) pointsEarned += 1;           // Deep technical substance
    else if (techHits >= 2) pointsEarned += 0.5;    // Some technical awareness

    // Priority 3: References specific code DNA elements (proves they built it)
    const dnaReferences = [
      randFn.name, randVar.name, randQuery.table,
      ...(dnaFunctions.slice(0, 5).map(f => f.name)),
      ...(dnaRoutes.slice(0, 5).map(r => r.path)),
      ...(dnaQueries.slice(0, 5).map(q => q.table))
    ].filter(Boolean);

    const referencedDNA = dnaReferences.some(ref => lowerAnswer.includes(ref.toLowerCase()));
    if (referencedDNA) pointsEarned += 1;           // References their own code DNA

    // Cap at max
    pointsEarned = Math.min(Math.round(pointsEarned), maxPoints);
  } else if (isKnowingEvasion) {
    pointsEarned = 1; // Minimal credit
  } else {
    pointsEarned = 0;
  }

  // Update per-category scores in history
  const catScores = fullHistory?.category_scores || {
    code: { earned: 0, possible: 0 },
    implementation: { earned: 0, possible: 0 },
    system: { earned: 0, possible: 0 },
    architecture: { earned: 0, possible: 0 }
  };

  if (userAnswer && currentTurnCount > 0) {
    const prevCategory = CATEGORY_ORDER[(currentTurnCount - 1) % 4];
    catScores[prevCategory].earned += pointsEarned;
    catScores[prevCategory].possible += maxPoints;
  }

  let currentQuestion = pool[qIndex];
  if (isKnowingEvasion) {
    currentQuestion = `Good to know you're familiar! But I need to verify depth. In \`${randFn.file}\`, walk me through exactly what \`${randFn.name}(${randFn.params})\` does step by step — what data goes in, what transforms happen, and what comes out?`;
  }

  // ==================== FINAL REPORT ====================
  if (isFinal) {
    // Calculate final per-category percentages
    const calcPct = (cat) => catScores[cat].possible > 0 ? Math.round((catScores[cat].earned / catScores[cat].possible) * 100) : 0;
    const codePct = calcPct('code');
    const implPct = calcPct('implementation');
    const sysPct = calcPct('system');
    const archPct = calcPct('architecture');

    // Weighted overall score: code 30%, impl 30%, system 20%, arch 20%
    const overallScore = Math.round(codePct * 0.3 + implPct * 0.3 + sysPct * 0.2 + archPct * 0.2);

    // Determine strong/moderate/weak areas
    const areaMap = {
      'Code Logic & Syntax': codePct,
      'Implementation Design': implPct,
      'System Thinking': sysPct,
      'Architecture Understanding': archPct
    };

    const strong = Object.entries(areaMap).filter(([, v]) => v >= 75).map(([k]) => k);
    const moderate = Object.entries(areaMap).filter(([, v]) => v >= 40 && v < 75).map(([k]) => k);
    const weak = Object.entries(areaMap).filter(([, v]) => v < 40).map(([k]) => k);

    // Add specifics based on DNA
    if (codePct >= 75) strong.push('Error handling patterns');
    if (implPct >= 75) strong.push('Data flow understanding');
    if (dnaConcepts.includes('jwt_auth') && codePct >= 60) strong.push('Authentication system');
    if (dnaConcepts.includes('sql') && codePct >= 60) strong.push('Database query design');
    if (sysPct < 40) weak.push('Scalability design');
    if (archPct < 40) weak.push('Structural trade-offs');
    if (dnaWeaknesses.includes('no_rate_limiting') && sysPct < 60) weak.push('Rate limiting awareness');

    // Build per-question review
    let questionReview = '';
    if (fullHistory && fullHistory.questions) {
      fullHistory.questions.forEach((q, idx) => {
        if (q.user_answer && q.user_answer !== '...') {
          const cat = q.category || CATEGORY_ORDER[idx % 4];
          const wasStrong = q.user_answer.length > 30 && !q.user_answer.toLowerCase().includes("don't know");
          questionReview += `[Q${idx + 1}] ${cat.toUpperCase()} — ${wasStrong ? '✅' : '❌'} ${q.question.substring(0, 50)}...\n`;
        }
      });
    }

    return {
      technical_level: `${overallScore}%`,
      reasoning: `🔎 TECHNICAL ANALYSIS REPORT\n\nOverall Score: ${overallScore}%\n\n💻 Code Strength: ${codePct}%\n🏗 Implementation: ${implPct}%\n⚙ System Thinking: ${sysPct}%\n🧠 Architecture: ${archPct}%\n\n${strong.length > 0 ? '🟢 Strong Areas:\n' + strong.map(s => '  • ' + s).join('\n') + '\n\n' : ''}${moderate.length > 0 ? '🟡 Moderate Areas:\n' + moderate.map(s => '  • ' + s).join('\n') + '\n\n' : ''}${weak.length > 0 ? '🔴 Weak Areas:\n' + weak.map(s => '  • ' + s).join('\n') + '\n\n' : ''}${questionReview ? '📝 Question Review:\n' + questionReview : ''}`,
      category_scores: {
        code: codePct,
        implementation: implPct,
        system: sysPct,
        architecture: archPct
      },
      overall_score: overallScore,
      strong_areas: strong,
      moderate_areas: moderate,
      weak_areas: weak,
      next_step: "classification"
    };
  }

  const categoryTimers = {
    code: 200,
    implementation: 200,
    system: 200,
    architecture: 120
  };

  return {
    technical_level: "pending",
    reasoning: `Good progress! Evaluating ${currentCategory} depth. (Code-DNA: ${dnaFunctions.length} functions, ${dnaRoutes.length} routes analyzed)`,
    questions: [{
      question: currentQuestion,
      category: currentCategory,
      max_points: maxPoints,
      user_answer: "...",
      points_earned: 0,
      correct: null,
      timer: categoryTimers[currentCategory] || 120
    }],
    category_scores: catScores,
    next_step: "question"
  };
}

app.post('/api/evaluate/project', auth, upload.array('files'), async (req, res) => {
  try {
    const files = req.files || [];
    if (files.length === 0) return res.status(400).json({ message: 'Files required' });

    // INTELLIGENT FILTERING: Remove noise like node_modules, .git, and binary files
    const IGNORED_DIRS = ['node_modules', '.git', 'dist', 'build', '.next', 'coverage', 'public/assets', 'vendor'];
    const IGNORED_EXTS = ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.ico', '.pdf', '.zip', '.exe', '.dll', '.so', '.woff', '.woff2', '.ttf', '.eot', '.mp4', '.mov', '.mp3', '.wav'];

    const filteredFiles = files.filter(f => {
      const fileName = f.originalname.toLowerCase();
      const isIgnoredDir = IGNORED_DIRS.some(dir => fileName.includes(dir));
      const isIgnoredExt = IGNORED_EXTS.some(ext => fileName.endsWith(ext));
      const isMapFile = fileName.endsWith('.map');
      const isLockFile = fileName.endsWith('lock.json') || fileName.endsWith('lock.yaml') || fileName.endsWith('.lock');

      return !isIgnoredDir && !isIgnoredExt && !isMapFile && !isLockFile;
    });

    if (filteredFiles.length === 0) {
      return res.status(400).json({ message: 'No relevant source files found. Please ensure you are not just uploading assets or node_modules.' });
    }

    // CONTEXT CAPPING: Prioritize first 25 files or 30,000 characters
    let totalChars = 0;
    const MAX_CHARS = 30000;
    const MAX_FILES = 25;

    const codebaseContext = filteredFiles
      .slice(0, MAX_FILES)
      .map(f => {
        const content = f.buffer.toString().substring(0, 3000); // Cap per file
        if (totalChars + content.length > MAX_CHARS) return '';
        totalChars += content.length;
        return `--- File: ${f.originalname} ---\n${content}`;
      })
      .filter(c => c !== '')
      .join('\n\n');

    // Run Code-DNA Analyzer on the codebase
    const codeDNA = analyzeCodeDNA(codebaseContext);
    console.log(`[EVAL] Project context generated: ${filteredFiles.length} files (filtered from ${files.length}), ${totalChars} chars.`);
    console.log(`[EVAL] Code-DNA: ${codeDNA.functions.length} functions, ${codeDNA.routes.length} routes, ${codeDNA.concepts.join(', ')}`);
    logToFile(`[EVAL] Project Audit Started. Files: ${filteredFiles.length}/${files.length}. DNA: ${codeDNA.functions.length} fns, ${codeDNA.routes.length} routes. Concepts: ${codeDNA.concepts.join(', ')}`);

    // Create a compact DNA summary for the Gemini prompt
    const dnaSummary = `CODE-DNA FINGERPRINT:\n- Functions: ${codeDNA.functions.slice(0, 10).map(f => `${f.name}(${f.params}) in ${f.file}`).join(', ')}\n- Routes: ${codeDNA.routes.slice(0, 8).map(r => `${r.method} ${r.path}`).join(', ')}\n- DB Tables: ${[...new Set(codeDNA.dbQueries.map(q => q.table))].join(', ')}\n- Architecture: ${codeDNA.architecture.join(', ')}\n- Weaknesses: ${codeDNA.weaknesses.join(', ')}\n- Data Flows: ${codeDNA.dataFlows.slice(0, 5).map(f => `${f.route} → ${f.handler}() → ${f.db}`).join(', ')}`;

    const result = await getGeminiResponse(`${dnaSummary}\n\nAnalyze this codebase and generate the FIRST technical question (category: code) based on its Code-DNA fingerprint: \n\n${codebaseContext}`, 0);

    const history = {
      questions: result.questions || [],
      current_question_index: 0,
      code_dna: codeDNA,
      category_scores: {
        code: { earned: 0, possible: 0 },
        implementation: { earned: 0, possible: 0 },
        system: { earned: 0, possible: 0 },
        architecture: { earned: 0, possible: 0 }
      }
    };

    const dbResult = db.prepare(
      'INSERT INTO evaluations (user_id, project_description, data) VALUES (?, ?, ?)'
    ).run(req.user.id, 'Full Project Analysis', JSON.stringify(history));

    res.status(201).json({
      evaluation_id: dbResult.lastInsertRowid,
      question: result.questions?.[0]?.question || "Technical audit started.",
      question_category: result.questions?.[0]?.category || 'code',
      timer: result.questions?.[0]?.timer || 120,
      status: 'pending',
      code_dna_summary: {
        functions_found: codeDNA.functions.length,
        routes_found: codeDNA.routes.length,
        concepts: codeDNA.concepts,
        architecture: codeDNA.architecture,
        weaknesses_detected: codeDNA.weaknesses.length
      }
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Project evaluation error' });
  }
});

app.post('/api/evaluate/start', auth, async (req, res) => {
  try {
    const { project_description } = req.body;
    if (!project_description) return res.status(400).json({ message: 'Project description required' });

    // Run Code-DNA on description text
    const codeDNA = analyzeCodeDNA(project_description);

    const result = await getGeminiResponse(`Analyze this project and generate the FIRST technical question (category: code). Detected concepts: [${codeDNA.concepts.join(', ')}]. Project: ${project_description}.`, 0);

    const history = {
      questions: result.questions || [],
      current_question_index: 0,
      code_dna: codeDNA,
      category_scores: {
        code: { earned: 0, possible: 0 },
        implementation: { earned: 0, possible: 0 },
        system: { earned: 0, possible: 0 },
        architecture: { earned: 0, possible: 0 }
      }
    };

    const dbResult = db.prepare(
      'INSERT INTO evaluations (user_id, project_description, data) VALUES (?, ?, ?)'
    ).run(req.user.id, project_description, JSON.stringify(history));

    res.status(201).json({
      evaluation_id: dbResult.lastInsertRowid,
      question: result?.questions?.[0]?.question || "Technical audit started.",
      question_category: result?.questions?.[0]?.category || 'code',
      timer: result?.questions?.[0]?.timer || 120,
      status: 'pending'
    });
  } catch (err) {
    console.error('[EVAL_START] Error:', err);
    console.error('[EVAL_START] Stack:', err.stack);
    logToFile(`[EVAL_START] Error: ${err.message}\nStack: ${err.stack}`);
    const status = err.status || 500;
    res.status(status).json({
      message: status === 429 ? 'Rate limit reached. Please wait about 60 seconds and try again.' : 'Evaluation start error',
      error: err.message,
      details: process.env.NODE_ENV === 'development' ? err.stack : undefined
    });
  }
});

app.post('/api/evaluate/answer', auth, async (req, res) => {
  try {
    const { evaluation_id, user_answer } = req.body;
    const evalRecord = db.prepare('SELECT * FROM evaluations WHERE id = ? AND user_id = ?').get(evaluation_id, req.user.id);
    if (!evalRecord) return res.status(404).json({ message: 'Evaluation not found' });

    let history = JSON.parse(evalRecord.data);

    // TRUNCATE HISTORY to last 2 turns to save tokens
    const recentHistory = history.questions.slice(-2);
    const turnCount = history.questions.length;

    const result = await getGeminiResponse(`
      Project (Truncated): ${evalRecord.project_description.substring(0, 2000)}
      History (Recent): ${JSON.stringify(recentHistory)}
      User Answer: ${user_answer}
    `, turnCount, user_answer, history);

    // Record user answer in history
    if (history.questions && history.questions[history.current_question_index]) {
      history.questions[history.current_question_index].user_answer = user_answer;
      history.questions[history.current_question_index].correct = result.questions?.[0]?.correct;
    }

    // Add new questions if provided
    if (result.next_step === 'question' && result.questions && result.questions.length > 0) {
      // Find a question that is not yet answered in the history
      const nextQ = result.questions.find(q => q.user_answer === "..." || !q.user_answer);
      if (nextQ && !history.questions.some(q => q.question === nextQ.question)) {
        history.questions.push(nextQ);
        history.current_question_index++;
      }
    }

    const isCompleted = result.next_step === 'classification' || (result.technical_level && result.technical_level !== 'pending');

    db.prepare(
      'UPDATE evaluations SET status = ?, classification = ?, reasoning = ?, data = ? WHERE id = ?'
    ).run(
      isCompleted ? 'completed' : 'in_progress',
      result.technical_level || 'pending',
      result.reasoning || null,
      JSON.stringify(history),
      evaluation_id
    );

    // Give points for partial or expert knowledge (over 30%)
    if (isCompleted && result.technical_level) {
      const percentage = parseInt(result.technical_level) || 0;
      if (percentage > 30) {
        const points = percentage > 70 ? 100 : 50;
        db.prepare('UPDATE users SET impact_score = impact_score + ? WHERE id = ?').run(points, req.user.id);
      }
    }

    // Return the result to frontend
    res.json(result);
  } catch (err) {
    console.error(err);
    const status = err.status || 500;
    res.status(status).json({
      message: status === 429 ? 'Rate limit reached. Please wait about 60 seconds and try again.' : 'Evaluation answer error',
      error: err.message
    });
  }
});

app.listen(PORT, () => {
  console.log(`WebRelief API running on http://localhost:${PORT}`);
});
